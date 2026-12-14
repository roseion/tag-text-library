import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

let dataRoot: string;
let settingsFile: string;

beforeEach(() => {
  dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'taglib-api-'));
  settingsFile = path.join(dataRoot, 'settings.json');
});

afterEach(() => {
  fs.rmSync(dataRoot, { recursive: true, force: true });
});

type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE' | 'PUT';

const call = async (app: FastifyInstance, method: Method, url: string, payload?: unknown) => {
  const res = await app.inject({ method, url, payload: payload as object });
  return { status: res.statusCode, body: (res.body ? JSON.parse(res.body) : {}) as Record<string, any> };
};

const openApp = () => buildApp({ dataRoot, settingsFile });

/** 连上事件流；close() 断开。 */
async function connectEvents(baseUrl: string) {
  const controller = new AbortController();
  const res = await fetch(`${baseUrl}/api/events`, { signal: controller.signal });
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  return {
    contentType: res.headers.get('content-type'),
    read: async (): Promise<string | null> => {
      const { value, done } = await reader.read();
      return done ? null : decoder.decode(value);
    },
    close: () => controller.abort(),
  };
}

/** 一直读事件流，直到某一块内容满足条件，或超时。 */
async function readUntil(events: Awaited<ReturnType<typeof connectEvents>>, done: (chunk: string) => boolean, timeoutMs: number) {
  let received = '';
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const chunk = await Promise.race([
      events.read(),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), Math.max(1, deadline - Date.now()))),
    ]);
    if (chunk === null) break;
    received += chunk;
    if (done(received)) return received;
  }
  return received;
}

describe('接口', () => {
  it('完整流程：建库、建标签、建文本、改标签、撤销', async () => {
    const app = await openApp();
    const base = '/api/libraries';

    const lib = (await call(app, 'POST', base, { name: '库' })).body;
    const tag = (await call(app, 'POST', `${base}/${lib.id}/tags`, { parentId: null, name: '软件' })).body;
    expect(tag.path).toBe('软件');

    const rejected = await call(app, 'POST', `${base}/${lib.id}/texts`, { title: 'a', body: '', tags: [] });
    expect(rejected.status).toBe(400);
    expect(rejected.body).toEqual({ error: { code: 'TAG_REQUIRED', message: '至少选择一个标签' } });

    const text = (await call(app, 'POST', `${base}/${lib.id}/texts`, { title: 'a', body: '正文', tags: ['软件'] })).body;
    expect(text.tags).toEqual(['软件']);

    const renamed = await call(app, 'POST', `${base}/${lib.id}/tags/${tag.id}/rename`, { name: '技术' });
    expect(renamed.body.tagInfos.map((t: { path: string }) => t.path)).toEqual(['技术']);

    const state = (await call(app, 'GET', `${base}/${lib.id}`)).body;
    expect(state.texts[0].tags).toEqual(['技术']);
    expect(state.undo.label).toContain('重命名');

    expect((await call(app, 'POST', `${base}/${lib.id}/undo`)).body).toEqual({ undone: true });
    expect((await call(app, 'POST', `${base}/${lib.id}/undo`)).body).toEqual({ undone: false });
    await app.close();
  });

  it('找不到的库返回 404 与中文信息', async () => {
    const app = await openApp();
    const res = await call(app, 'GET', '/api/libraries/nope');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: { code: 'LIBRARY_NOT_FOUND', message: '库不存在' } });
    const missing = await app.inject({ method: 'GET', url: '/api/nothing' });
    expect(missing.statusCode).toBe(404);
    await app.close();
  });

  it('请求体不是合法 JSON 时返回 400', async () => {
    const app = await openApp();
    const res = await app.inject({ method: 'POST', url: '/api/libraries', payload: '{bad json', headers: { 'content-type': 'application/json' } });
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body)).toEqual({ error: { code: 'INVALID_INPUT', message: '请求内容不合法' } });
    await app.close();
  });

  it('批量操作与粘贴导入', async () => {
    const app = await openApp();
    const lib = (await call(app, 'POST', '/api/libraries', { name: '库' })).body;
    await call(app, 'POST', `/api/libraries/${lib.id}/tags`, { parentId: null, name: 'A' });
    await call(app, 'POST', `/api/libraries/${lib.id}/tags`, { parentId: null, name: 'B' });
    const imported = await call(app, 'POST', `/api/libraries/${lib.id}/import/paste`, {
      items: [{ title: '甲', body: '1' }, { title: '乙', body: '2' }],
    });
    expect(imported.body).toEqual({ imported: 2 });

    const keys = (await call(app, 'GET', `/api/libraries/${lib.id}`)).body.texts.map((t: { key: string }) => t.key);
    expect((await call(app, 'POST', `/api/libraries/${lib.id}/texts/batch`, { keys, addTags: ['A'] })).body).toEqual({ affected: 2 });
    expect((await call(app, 'POST', `/api/libraries/${lib.id}/sources/batch`, { keys, source: '小红书' })).body).toEqual({ affected: 2 });
    expect((await call(app, 'GET', `/api/libraries/${lib.id}`)).body.texts.map((t: { source: string | null }) => t.source)).toEqual([
      '小红书',
      '小红书',
    ]);
    const bad = await call(app, 'POST', `/api/libraries/${lib.id}/texts/batch`, { keys, addTags: ['不存在'] });
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('TAG_NOT_FOUND');
    await app.close();
  });

  it('上传文件导入', async () => {
    const app = await openApp();
    const lib = (await call(app, 'POST', '/api/libraries', { name: '库' })).body;
    const boundary = '----taglib-boundary';
    const payload = Buffer.concat([
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="files"; filename="提示.md"\r\nContent-Type: text/markdown\r\n\r\n第一段\r\n`,
      ),
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="files"; filename="说明.txt"\r\nContent-Type: text/plain\r\n\r\n第二段\r\n`,
      ),
      Buffer.from(`--${boundary}--\r\n`),
    ]);
    const res = await app.inject({
      method: 'POST',
      url: `/api/libraries/${lib.id}/import/files`,
      payload,
      headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
    });
    expect(res.statusCode).toBe(201);
    expect(JSON.parse(res.body)).toEqual({ imported: 2 });

    const state = (await call(app, 'GET', `/api/libraries/${lib.id}`)).body;
    // texts/ 的文件名按拼音排序
    expect(state.texts.map((t: { title: string; tags: string[] }) => [t.title, t.tags])).toEqual([
      ['说明', []],
      ['提示', []],
    ]);
    await app.close();
  });

  it('事件流端点返回 text/event-stream，应用内的改动会推送', async () => {
    const app = await openApp();
    const url = await app.listen({ port: 0, host: '127.0.0.1' });
    const events = await connectEvents(url);
    expect(events.contentType).toContain('text/event-stream');

    // 新建库会通知“库列表变了”，之后对库内容的改动会带上库 id
    const lib = (await call(app, 'POST', '/api/libraries', { name: '库' })).body;
    expect(await readUntil(events, (text) => text.includes('"libraryId":"*"'), 8000)).toContain('event: change');
    await call(app, 'POST', `/api/libraries/${lib.id}/tags`, { parentId: null, name: '软件' });
    expect(await readUntil(events, (text) => text.includes(lib.id), 8000)).toContain('event: change');
    events.close();
    await app.close();
  });

  it('外部改动文件后会推送变更', async () => {
    const app = await openApp();
    const url = await app.listen({ port: 0, host: '127.0.0.1' });
    const lib = (await call(app, 'POST', '/api/libraries', { name: '库' })).body;
    // 先把建库引起的通知读完，避免和后面的断言混淆
    await new Promise((resolve) => setTimeout(resolve, 600));

    const events = await connectEvents(url);
    fs.writeFileSync(path.join(lib.path, 'texts', '外来的.md'), '内容');
    const received = await readUntil(events, (text) => text.includes(lib.id), 8000);
    expect(received).toContain('event: change');
    events.close();
    await app.close();
  });

  it('库列表带计数；设置接口返回当前数据目录', async () => {
    const app = await openApp();
    await call(app, 'POST', '/api/libraries', { name: '库' });
    expect((await call(app, 'GET', '/api/libraries')).body).toMatchObject([{ name: '库', textCount: 0, tagCount: 0 }]);
    expect((await call(app, 'GET', '/api/settings')).body).toEqual({ dataRoot: path.resolve(dataRoot) });
    await app.close();
  });

  it('备份导出与导入恢复接口', async () => {
    const app = await openApp();
    const lib = (await call(app, 'POST', '/api/libraries', { name: '工作库' })).body;
    await call(app, 'POST', `/api/libraries/${lib.id}/tags`, { parentId: null, name: '通用' });
    await call(app, 'POST', `/api/libraries/${lib.id}/texts`, {
      title: '测试条目',
      body: '正文内容\r\n',
      tags: ['通用'],
      note: '使用说明',
    });

    const exported = await app.inject({ method: 'GET', url: `/api/backup/export?libraryId=${encodeURIComponent(lib.id)}` });
    expect(exported.statusCode).toBe(200);
    expect(exported.headers['content-disposition']).toContain('attachment;');
    const bundle = JSON.parse(exported.body);
    expect(bundle.libraries).toHaveLength(1);

    const imported = await call(app, 'POST', '/api/backup/import', {
      bundle,
      plans: [{ index: 0, mode: 'create' }],
    });
    expect(imported.status).toBe(201);
    expect(imported.body).toMatchObject({ imported: 1, overwritten: 0 });
    expect((await call(app, 'GET', '/api/libraries')).body).toHaveLength(2);
    await app.close();
  });

  const webRoot = path.resolve(__dirname, '../../dist/web');

  it.skipIf(!fs.existsSync(path.join(webRoot, 'index.html')))('构建了前端时，首页返回页面而不是 404', async () => {
    const app = await openApp();
    const res = await app.inject({ method: 'GET', url: '/' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/html');
    expect(res.body).toContain('<div id="app"></div>');
    await app.close();
  });
});
