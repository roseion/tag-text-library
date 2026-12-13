import fs from 'node:fs';
import path from 'node:path';
import { buildTagInfos } from '../../shared/filter.ts';
import { sanitizeFilename, uniqueFilename } from '../../shared/filename.ts';
import { createTag, flattenTags, tagPathMap, TagTreeError } from '../../shared/tagTree.ts';
import type {
  LibraryMeta,
  LibraryState,
  LibrarySummary,
  TagNode,
  TextInput,
  TextRecord,
} from '../../shared/types.ts';
import { AppError } from './errors.ts';
import { newLibraryId, newTagId, newTextId } from './ids.ts';
import { parseTextFile, serializeTextFile } from './storage/frontmatter.ts';
import { writeTextAtomic } from './storage/fs.ts';
import {
  initLibraryFolder,
  listTextFilenames,
  readLibraryFile,
  readTagTree,
  TEXTS_DIR,
  TRASH_DIR,
  writeLibraryFile,
  writeTagTree,
} from './storage/libraryDir.ts';
import { readRegistry, writeRegistry } from './storage/registry.ts';

type ChangeListener = (libraryId: string) => void;

/** 把领域层的错误翻译成带中文说明的业务错误。 */
const toAppError = (error: unknown): unknown =>
  error instanceof TagTreeError ? new AppError(error.code, error.message) : error;

const asTrimmed = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

const samePath = (a: string, b: string): boolean => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();

const stamp = (): string => new Date().toISOString().replace(/[:.]/g, '-');

/** 把磁盘上的一个文本文件变成内存里的记录。 */
function toRecord(
  file: string,
  meta: Record<string, unknown>,
  body: string,
  validPaths: Set<string>,
  seenIds: Set<string>,
): TextRecord {
  const tags = [...new Set(Array.isArray(meta.tags) ? meta.tags.map(asTrimmed).filter(Boolean) : [])];
  const id = asTrimmed(meta.id) || null;
  // 同一个 id 出现多次时（比如复制过文件），后来者退回用路径作标识
  const key = id && !seenIds.has(id) ? id : `path:${file}`;
  if (id) seenIds.add(id);
  return {
    key,
    id,
    title: asTrimmed(meta.title) || file.replace(/\.(md|txt)$/i, ''),
    body,
    tags,
    invalidTags: tags.filter((tag) => !validPaths.has(tag)),
    created: asTrimmed(meta.created) || null,
    updated: asTrimmed(meta.updated) || null,
    source: asTrimmed(meta.source) || null,
    file,
  };
}

/** 文件头部的字段顺序固定，方便人阅读和 diff。 */
function buildMeta(fields: {
  id: string;
  title: string;
  tags: string[];
  created: string;
  updated: string;
  source: string | null;
}): Record<string, unknown> {
  const meta: Record<string, unknown> = { ...fields };
  if (!fields.source) delete meta.source;
  return meta;
}

/** 一个库的全部操作：校验、落盘、通知。每次读取都直接读磁盘，几百个小文件只需几毫秒。 */
export class LibraryService {
  private readonly listeners = new Set<ChangeListener>();

  constructor(private readonly dataRoot: string) {}

  close(): void {
    this.listeners.clear();
  }

  on(_event: 'change', listener: ChangeListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(libraryId: string): void {
    for (const listener of this.listeners) listener(libraryId);
  }

  // ---------- 库 ----------

  listLibraries(): LibrarySummary[] {
    return readRegistry(this.dataRoot).map((library) => {
      if (!fs.existsSync(library.path)) return { ...library, textCount: 0, tagCount: 0 };
      const { tags, texts } = this.scan(library);
      return { ...library, textCount: texts.length, tagCount: flattenTags(tags).length };
    });
  }

  createLibrary(name: string): LibraryMeta {
    const folder = uniqueFilename(sanitizeFilename(name), fs.existsSync(this.dataRoot) ? fs.readdirSync(this.dataRoot) : []);
    const meta: LibraryMeta = {
      id: newLibraryId(),
      name: asTrimmed(name) || folder,
      path: path.join(this.dataRoot, folder),
      createdAt: new Date().toISOString(),
    };
    initLibraryFolder(meta.path, meta);
    this.saveRegistry([...readRegistry(this.dataRoot), meta]);
    return meta;
  }

  openLibrary(dir: string): LibraryMeta {
    const target = path.resolve(dir);
    if (!fs.existsSync(target) || !fs.statSync(target).isDirectory()) {
      throw new AppError('PATH_NOT_FOUND', '文件夹不存在');
    }
    const libraries = readRegistry(this.dataRoot);
    if (libraries.some((library) => samePath(library.path, target))) {
      throw new AppError('ALREADY_OPEN', '这个文件夹已经是已打开的库', 409);
    }
    const saved = readLibraryFile(target);
    const meta: LibraryMeta = {
      id: asTrimmed(saved.id) || newLibraryId(),
      name: asTrimmed(saved.name) || path.basename(target) || target,
      path: target,
      createdAt: asTrimmed(saved.createdAt) || new Date().toISOString(),
    };
    initLibraryFolder(target, meta);
    this.saveRegistry([...libraries, meta]);
    return meta;
  }

  renameLibrary(id: string, name: string): LibraryMeta {
    const clean = asTrimmed(name);
    if (!clean) throw new AppError('INVALID_INPUT', '请填写库名');
    const library = this.meta(id);
    const next = { ...library, name: clean };
    this.saveRegistry(readRegistry(this.dataRoot).map((item) => (item.id === id ? next : item)));
    writeLibraryFile(library.path, next);
    return next;
  }

  removeLibrary(id: string): void {
    this.meta(id);
    this.saveRegistry(readRegistry(this.dataRoot).filter((item) => item.id !== id));
  }

  getState(id: string): LibraryState {
    const library = this.meta(id);
    const { tags, texts } = this.scan(library);
    return { library, tags, tagInfos: buildTagInfos(tags, texts), texts, undo: null };
  }

  // ---------- 标签 ----------

  createTag(id: string, input: { parentId: string | null; name: string }): { id: string; path: string } {
    const library = this.meta(id);
    let createdId = '';
    let next: TagNode[];
    try {
      next = createTag(readTagTree(library.path), input, () => (createdId = newTagId()));
    } catch (error) {
      throw toAppError(error);
    }
    writeTagTree(library.path, next);
    this.notify(library.id);
    return { id: createdId, path: tagPathMap(next).get(createdId)! };
  }

  // ---------- 文本 ----------

  createText(id: string, input: TextInput): TextRecord {
    const library = this.meta(id);
    const title = requireTitle(input.title);
    const tags = this.requireTags(library, input.tags);
    const body = typeof input.body === 'string' ? input.body : '';
    const now = new Date().toISOString();
    const meta = buildMeta({ id: newTextId(), title, tags, created: now, updated: now, source: asTrimmed(input.source) || null });
    const file = uniqueFilename(`${sanitizeFilename(title)}.md`, listTextFilenames(library.path));
    this.writeTextFile(library, file, meta, body);
    this.notify(library.id);
    return toRecord(file, meta, body, new Set(), new Set());
  }

  updateText(id: string, key: string, patch: Partial<TextInput>): TextRecord {
    const library = this.meta(id);
    const record = this.findRecord(library, key);
    const title = patch.title !== undefined ? requireTitle(patch.title) : record.title;
    const body = typeof patch.body === 'string' ? patch.body : record.body;
    const tags = patch.tags !== undefined ? this.requireTags(library, patch.tags) : record.tags;
    const source = patch.source !== undefined ? asTrimmed(patch.source) || null : record.source;
    const meta = buildMeta({
      id: record.id ?? newTextId(),
      title,
      tags,
      created: record.created ?? new Date().toISOString(),
      updated: new Date().toISOString(),
      source,
    });
    const file = uniqueFilename(
      `${sanitizeFilename(title)}.md`,
      listTextFilenames(library.path).filter((name) => name !== record.file),
    );
    // 先写新文件再删旧文件：写失败时原文还在
    this.writeTextFile(library, file, meta, body);
    if (file !== record.file) fs.rmSync(path.join(library.path, TEXTS_DIR, record.file), { force: true });
    this.notify(library.id);
    return toRecord(file, meta, body, new Set(), new Set());
  }

  deleteText(id: string, key: string): void {
    const library = this.meta(id);
    const record = this.findRecord(library, key);
    this.moveToTrash(library, record.file);
    this.notify(library.id);
  }

  // ---------- 内部 ----------

  private meta(id: string): LibraryMeta {
    const library = readRegistry(this.dataRoot).find((item) => item.id === id);
    if (!library) throw new AppError('LIBRARY_NOT_FOUND', '库不存在', 404);
    return library;
  }

  private saveRegistry(libraries: LibraryMeta[]): void {
    writeRegistry(this.dataRoot, libraries);
  }

  /** 读取库文件夹里的标签树和全部文本。 */
  private scan(library: LibraryMeta): { tags: TagNode[]; texts: TextRecord[] } {
    const tags = readTagTree(library.path);
    const validPaths = new Set(tagPathMap(tags).values());
    const seenIds = new Set<string>();
    const texts = listTextFilenames(library.path).map((file) => {
      const { meta, body } = parseTextFile(fs.readFileSync(path.join(library.path, TEXTS_DIR, file), 'utf8'));
      return toRecord(file, meta, body, validPaths, seenIds);
    });
    return { tags, texts };
  }

  private findRecord(library: LibraryMeta, key: string): TextRecord {
    const record = this.scan(library).texts.find((text) => text.key === key);
    if (!record) throw new AppError('TEXT_NOT_FOUND', '文本不存在', 404);
    return record;
  }

  /** 应用内保存必须至少有一个标签，且每个标签都要在树里存在。 */
  private requireTags(library: LibraryMeta, tags: unknown): string[] {
    const list = [...new Set(Array.isArray(tags) ? tags.map(asTrimmed).filter(Boolean) : [])];
    if (list.length === 0) throw new AppError('TAG_REQUIRED', '至少选择一个标签');
    const known = new Set(tagPathMap(readTagTree(library.path)).values());
    const missing = list.find((tag) => !known.has(tag));
    if (missing !== undefined) throw new AppError('TAG_NOT_FOUND', `有标签不存在：${missing}`);
    return list;
  }

  private writeTextFile(library: LibraryMeta, file: string, meta: Record<string, unknown>, body: string): void {
    writeTextAtomic(path.join(library.path, TEXTS_DIR, file), serializeTextFile(meta, body));
  }

  private moveToTrash(library: LibraryMeta, file: string): void {
    const trashDir = path.join(library.path, TRASH_DIR);
    fs.mkdirSync(trashDir, { recursive: true });
    fs.renameSync(path.join(library.path, TEXTS_DIR, file), path.join(trashDir, `${stamp()}-${file}`));
  }
}

function requireTitle(title: unknown): string {
  const clean = asTrimmed(title);
  if (!clean) throw new AppError('TITLE_REQUIRED', '请填写标题');
  return clean;
}
