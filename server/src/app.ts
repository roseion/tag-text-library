import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import Fastify, { type FastifyInstance, type FastifyRequest } from 'fastify';
import fastifyStatic from '@fastify/static';
import multipart from '@fastify/multipart';
import { sanitizeFilename } from '../../shared/filename.ts';
import type { BackupImportPlan, BatchOp, BatchSourceOp, TextInput } from '../../shared/types.ts';
import { AppError } from './errors.ts';
import { LibraryService } from './libraryService.ts';
import { pickFolder } from './storage/picker.ts';
import { defaultSettingsFile, loadSettings, projectRoot, saveSettings, type Settings } from './settings.ts';
import { LibraryWatcher } from './watcher.ts';

export interface AppOptions {
  /** 显式指定数据根目录；不传则读设置文件 */
  dataRoot?: string;
  /** 设置文件的位置，默认在项目根目录 */
  settingsFile?: string;
}

const MAX_BODY = 32 * 1024 * 1024;
const HEARTBEAT_MS = 25_000;

type Params = { id: string; key: string; tagId: string };

const params = (request: FastifyRequest): Params => request.params as Params;
const body = <T extends object>(request: FastifyRequest): T => (request.body ?? {}) as T;
const text = (value: unknown): string => (typeof value === 'string' ? value : '');

export async function buildApp(options: AppOptions = {}): Promise<FastifyInstance> {
  const app = Fastify({ bodyLimit: MAX_BODY, logger: false });
  await app.register(multipart);
  const settingsFile = options.settingsFile ?? defaultSettingsFile();
  let settings: Settings = options.dataRoot
    ? { dataRoot: path.resolve(options.dataRoot) }
    : loadSettings(settingsFile);
  let service = new LibraryService(settings.dataRoot);

  // ---------- 变更通知（SSE）----------
  const clients = new Set<http.ServerResponse>();
  const push = (libraryId: string): void => {
    const frame = `event: change\ndata: ${JSON.stringify({ libraryId })}\n\n`;
    for (const response of clients) response.write(frame);
  };
  let watcher = new LibraryWatcher(push);
  let unsubscribe = service.on('change', push);
  const syncWatcher = (): void => watcher.sync(service.metas());
  syncWatcher();

  // ---------- 错误：统一成 { error: { code, message } }，message 是中文 ----------
  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof AppError) {
      return reply.code(error.status).send({ error: { code: error.code, message: error.message } });
    }
    const status = (error as { statusCode?: number }).statusCode;
    if (status === 413) {
      return reply.code(413).send({ error: { code: 'TOO_LARGE', message: '内容太大，超出限制' } });
    }
    if (status !== undefined && status >= 400 && status < 500) {
      return reply.code(status).send({ error: { code: 'INVALID_INPUT', message: '请求内容不合法' } });
    }
    return reply.code(500).send({ error: { code: 'INTERNAL', message: '服务器内部错误' } });
  });

  app.get('/api/events', (request, reply) => {
    reply.hijack();
    const response = reply.raw;
    response.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    });
    response.write(': 已连接\n\n');
    clients.add(response);
    const heartbeat = setInterval(() => response.write(': 心跳\n\n'), HEARTBEAT_MS);
    request.raw.on('close', () => {
      clearInterval(heartbeat);
      clients.delete(response);
    });
  });

  app.get('/api/health', async () => ({ ok: true }));

  // ---------- 库 ----------
  app.get('/api/libraries', async () => service.listLibraries());

  app.post('/api/libraries', async (request, reply) => {
    const meta = service.createLibrary(text(body<{ name?: unknown }>(request).name));
    syncWatcher();
    return reply.code(201).send(meta);
  });

  app.post('/api/libraries/open', async (request, reply) => {
    const meta = service.openLibrary(text(body<{ path?: unknown }>(request).path));
    syncWatcher();
    return reply.code(201).send(meta);
  });

  app.patch('/api/libraries/:id', async (request) =>
    service.renameLibrary(params(request).id, text(body<{ name?: unknown }>(request).name)),
  );

  app.delete('/api/libraries/:id', async (request, reply) => {
    service.removeLibrary(params(request).id);
    syncWatcher();
    return reply.code(204).send();
  });

  app.get('/api/libraries/:id', async (request) => service.getState(params(request).id));

  app.post('/api/libraries/:id/undo', async (request) => ({ undone: service.undo(params(request).id) }));

  // ---------- 文本 ----------
  const textBody = (request: FastifyRequest) => body<TextInput>(request);

  app.post('/api/libraries/:id/texts', async (request, reply) =>
    reply.code(201).send(service.createText(params(request).id, textBody(request))),
  );

  app.patch('/api/libraries/:id/texts/:key', async (request) => {
    const { id, key } = params(request);
    return service.updateText(id, key, textBody(request));
  });

  app.delete('/api/libraries/:id/texts/:key', async (request, reply) => {
    const { id, key } = params(request);
    service.deleteText(id, key);
    return reply.code(204).send();
  });

  app.post('/api/libraries/:id/texts/batch', async (request) =>
    service.batchTexts(params(request).id, body<BatchOp>(request)),
  );
  app.post('/api/libraries/:id/sources/batch', async (request) =>
    service.batchUpdateSource(params(request).id, body<BatchSourceOp>(request)),
  );

  // ---------- 标签 ----------
  app.post('/api/libraries/:id/tags', async (request, reply) =>
    reply.code(201).send(service.createTag(params(request).id, body<{ parentId: string | null; name: string }>(request))),
  );

  app.post('/api/libraries/:id/tags/ensure', async (request) => {
    const { id } = params(request);
    service.ensureTags(id, body<{ paths?: string[] }>(request).paths ?? []);
    return service.getState(id);
  });

  app.post('/api/libraries/:id/tags/:tagId/rename', async (request) => {
    const { id, tagId } = params(request);
    service.renameTag(id, tagId, text(body<{ name?: unknown }>(request).name));
    return service.getState(id);
  });

  app.post('/api/libraries/:id/tags/:tagId/move', async (request) => {
    const { id, tagId } = params(request);
    const { parentId } = body<{ parentId: string | null }>(request);
    service.moveTag(id, tagId, parentId ?? null);
    return service.getState(id);
  });

  app.post('/api/libraries/:id/tags/:tagId/merge', async (request) => {
    const { id, tagId } = params(request);
    service.mergeTag(id, tagId, text(body<{ targetId?: unknown }>(request).targetId));
    return service.getState(id);
  });

  app.post('/api/libraries/:id/tags/:tagId/delete', async (request) => {
    const { id, tagId } = params(request);
    service.deleteTag(id, tagId, body<{ cascade?: boolean }>(request).cascade === true);
    return service.getState(id);
  });

  // ---------- 导入 ----------
  app.post('/api/libraries/:id/import/files', async (request, reply) => {
    const { id } = params(request);
    const files: { name: string; data: Buffer }[] = [];
    const parts = request.files({ limits: { fileSize: MAX_BODY, files: 5000 } });
    for await (const part of parts) {
      if (part.file) files.push({ name: part.filename, data: await part.toBuffer() });
    }
    return reply.code(201).send(service.importFiles(id, files));
  });

  app.post('/api/libraries/:id/import/paste', async (request, reply) => {
    const { id } = params(request);
    const items = body<{ items?: { title?: string; body: string }[] }>(request).items ?? [];
    return reply.code(201).send(service.importPaste(id, items));
  });

  // ---------- 备份导出与导入恢复 ----------
  app.get('/api/backup/export', async (request, reply) => {
    const query = (request.query ?? {}) as { libraryId?: string };
    const libraryId = typeof query.libraryId === 'string' && query.libraryId.trim() ? query.libraryId.trim() : undefined;
    const bundle = service.exportBackup(libraryId);
    const day = new Date().toISOString().slice(0, 10);
    const baseName =
      libraryId && bundle.libraries[0]
        ? `${sanitizeFilename(bundle.libraries[0].name)}-backup-${day}.json`
        : `taglib-backup-${day}.json`;
    reply.header('content-type', 'application/json; charset=utf-8');
    reply.header(
      'content-disposition',
      `attachment; filename="taglib-backup-${day}.json"; filename*=UTF-8''${encodeURIComponent(baseName)}`,
    );
    return reply.send(`${JSON.stringify(bundle, null, 2)}\n`);
  });

  app.post('/api/backup/import', async (request, reply) => {
    const payload = body<{ bundle?: unknown; plans?: BackupImportPlan[] }>(request);
    const result = service.importBackup(payload.bundle, payload.plans);
    syncWatcher();
    return reply.code(201).send(result);
  });

  // ---------- 系统 ----------
  app.post('/api/system/pick-folder', async () => ({ path: await pickFolder() }));

  app.get('/api/settings', async () => ({ dataRoot: settings.dataRoot }));

  app.post('/api/settings', async (request) => {
    const next = text(body<{ dataRoot?: unknown }>(request).dataRoot).trim();
    if (!next || !fs.existsSync(next) || !fs.statSync(next).isDirectory()) {
      throw new AppError('PATH_NOT_FOUND', '文件夹不存在');
    }
    settings = { dataRoot: path.resolve(next) };
    saveSettings(settingsFile, settings);
    watcher.close();
    unsubscribe();
    service.close();
    service = new LibraryService(settings.dataRoot);
    watcher = new LibraryWatcher(push);
    unsubscribe = service.on('change', push);
    syncWatcher();
    push('*');
    return settings;
  });

  // ---------- 静态页面（构建产物存在时）----------
  const webRoot = path.join(projectRoot, 'dist', 'web');
  const hasWeb = fs.existsSync(path.join(webRoot, 'index.html'));
  if (hasWeb) await app.register(fastifyStatic, { root: webRoot });
  app.setNotFoundHandler((request, reply) => {
    if (!hasWeb || request.url.startsWith('/api/')) {
      return reply.code(404).send({ error: { code: 'NOT_FOUND', message: '接口不存在' } });
    }
    return reply.type('text/html').sendFile('index.html');
  });

  app.addHook('onClose', async () => {
    watcher.close();
    unsubscribe();
    service.close();
    for (const response of clients) response.end();
    clients.clear();
    app.server.closeAllConnections();
  });

  return app;
}
