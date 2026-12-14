import fs from 'node:fs';
import path from 'node:path';
import { parseBackupBundle, uniqueLibraryName } from '../../shared/backup.ts';
import { buildTagInfos } from '../../shared/filter.ts';
import { sanitizeFilename, uniqueFilename } from '../../shared/filename.ts';
import * as tree from '../../shared/tagTree.ts';
import {
  BACKUP_FORMAT,
  BACKUP_VERSION,
  DEFAULT_TEXTS_DIR,
  type BackupBundle,
  type BackupImportPlan,
  type BackupImportResult,
  type BackupLibraryEntry,
  type BatchOp,
  type BatchSourceOp,
  type LibraryMeta,
  type LibraryState,
  type LibrarySummary,
  type TagNode,
  type TextInput,
  type TextRecord,
} from '../../shared/types.ts';
import { AppError } from './errors.ts';
import { newLibraryId, newTagId, newTextId } from './ids.ts';
import { parseTextFile, serializeTextFile } from './storage/frontmatter.ts';
import { writeTextAtomic } from './storage/fs.ts';
import { applySnapshot, forgetFiles, loadLatestSnapshot, SnapshotWriter } from './storage/history.ts';
import {
  initLibraryFolder,
  listTextFilenames,
  normalizeTextsDir,
  readLibraryFile,
  readTagTree,
  TAGS_FILE,
  TEXTS_DIR,
  TRASH_DIR,
  writeLibraryFile,
  writeTagTree,
} from './storage/libraryDir.ts';
import { readRegistry, writeRegistry } from './storage/registry.ts';

type ChangeListener = (libraryId: string) => void;

/** 把领域层的错误翻译成带中文说明的业务错误。 */
const toAppError = (error: unknown): unknown =>
  error instanceof tree.TagTreeError ? new AppError(error.code, error.message) : error;

const asTrimmed = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

const asNote = (value: unknown): string | null => {
  if (typeof value !== 'string') return null;
  const clean = value.replace(/\r\n?/g, '\n').trim();
  return clean || null;
};

const samePath = (a: string, b: string): boolean => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();

const stamp = (): string => new Date().toISOString().replace(/[:.]/g, '-');

/** 库的文本目录；textsDir 为 '.' 时就是库文件夹本身。 */
const textsDirOf = (library: LibraryMeta): string => path.join(library.path, library.textsDir);

/**
 * 文本放在库文件夹的哪个子目录。已经是库的文件夹沿用原来的设置；
 * 第一次打开的普通文件夹如果直接放着 .md / .txt 而没有 texts/，就把文件夹本身当作文本目录，原有文件原地不动。
 */
function pickTextsDir(dir: string, recorded: unknown): string {
  if (typeof recorded === 'string' && asTrimmed(recorded)) return normalizeTextsDir(recorded);
  if (fs.existsSync(path.join(dir, TEXTS_DIR))) return DEFAULT_TEXTS_DIR;
  const hasTexts = fs.readdirSync(dir).some((name) => /\.(md|txt)$/i.test(name) && fs.statSync(path.join(dir, name)).isFile());
  return hasTexts ? '.' : DEFAULT_TEXTS_DIR;
}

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
    note: asNote(meta.note),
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
  note: string | null;
}): Record<string, unknown> {
  const meta: Record<string, unknown> = { ...fields };
  if (!fields.source) delete meta.source;
  if (!fields.note) delete meta.note;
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

  /** libraryId 为 '*' 表示库列表本身变了（新建、打开、重命名、移除）。 */
  private notify(libraryId: string): void {
    for (const listener of this.listeners) listener(libraryId);
  }

  // ---------- 库 ----------

  listLibraries(): LibrarySummary[] {
    return readRegistry(this.dataRoot).map((library) => {
      if (!fs.existsSync(library.path)) return { ...library, textCount: 0, tagCount: 0 };
      const { tags, texts } = this.scan(library);
      return { ...library, textCount: texts.length, tagCount: tree.flattenTags(tags).length };
    });
  }

  /** 只读登记表，不扫描文件。给文件监听同步范围用。 */
  metas(): LibraryMeta[] {
    return readRegistry(this.dataRoot);
  }

  createLibrary(name: string): LibraryMeta {
    const folder = uniqueFilename(sanitizeFilename(name), fs.existsSync(this.dataRoot) ? fs.readdirSync(this.dataRoot) : []);
    const meta: LibraryMeta = {
      id: newLibraryId(),
      name: asTrimmed(name) || folder,
      path: path.join(this.dataRoot, folder),
      createdAt: new Date().toISOString(),
      textsDir: DEFAULT_TEXTS_DIR,
    };
    initLibraryFolder(meta.path, meta);
    this.saveRegistry([...readRegistry(this.dataRoot), meta]);
    this.notify('*');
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
      textsDir: pickTextsDir(target, saved.textsDir),
    };
    initLibraryFolder(target, meta);
    this.saveRegistry([...libraries, meta]);
    this.notify('*');
    return meta;
  }

  renameLibrary(id: string, name: string): LibraryMeta {
    const clean = asTrimmed(name);
    if (!clean) throw new AppError('INVALID_INPUT', '请填写库名');
    const library = this.meta(id);
    const next = { ...library, name: clean };
    this.saveRegistry(readRegistry(this.dataRoot).map((item) => (item.id === id ? next : item)));
    writeLibraryFile(library.path, next);
    this.notify('*');
    return next;
  }

  removeLibrary(id: string): void {
    this.meta(id);
    this.saveRegistry(readRegistry(this.dataRoot).filter((item) => item.id !== id));
    this.notify('*');
  }

  getState(id: string): LibraryState {
    const library = this.meta(id);
    const { tags, texts } = this.scan(library);
    const snapshot = loadLatestSnapshot(library.path);
    return {
      library,
      tags,
      tagInfos: buildTagInfos(tags, texts),
      texts,
      undo: snapshot ? { label: snapshot.label, createdAt: snapshot.createdAt } : null,
    };
  }

  // ---------- 标签 ----------

  createTag(id: string, input: { parentId: string | null; name: string }): { id: string; path: string } {
    let createdId = '';
    const next = this.changeTree(id, '新建标签', (before) => {
      const after = tree.createTag(before, input, () => (createdId = newTagId()));
      return { after };
    });
    return { id: createdId, path: tree.tagPathMap(next).get(createdId)! };
  }

  /** 按路径补建缺失的标签层级。 */
  ensureTags(id: string, paths: string[]): TagNode[] {
    const list = Array.isArray(paths) ? paths.map(asTrimmed).filter(Boolean) : [];
    return this.changeTree(id, '补建标签', (before) => ({ after: tree.ensureTagPaths(before, list, newTagId) }));
  }

  renameTag(id: string, tagId: string, name: string): TagNode[] {
    return this.changeTree(id, '重命名标签', (before) => ({ after: tree.renameTag(before, tagId, name) }));
  }

  moveTag(id: string, tagId: string, newParentId: string | null): TagNode[] {
    return this.changeTree(id, '移动标签', (before) => ({ after: tree.moveTag(before, tagId, newParentId) }));
  }

  mergeTag(id: string, sourceId: string, targetId: string): TagNode[] {
    return this.changeTree(id, '合并标签', (before) => {
      const { tags, mergedInto } = tree.mergeTag(before, sourceId, targetId);
      return { after: tags, mergedInto };
    });
  }

  deleteTag(id: string, tagId: string, cascade = false): TagNode[] {
    return this.changeTree(id, '删除标签', (before) => ({ after: tree.deleteTag(before, tagId, cascade) }));
  }

  /** 撤销最近一次可撤销的操作。 */
  undo(id: string): boolean {
    const library = this.meta(id);
    const snapshot = loadLatestSnapshot(library.path);
    if (!snapshot) return false;
    applySnapshot(library.path, snapshot);
    this.notify(library.id);
    return true;
  }

  /**
   * 标签树操作的统一流程：算出新树与路径映射 → 快照将要改动的文件 → 写 tags.yaml →
   * 只重写受影响文本文件头部的那几行标签。正文原样读出、原样写回，任何一步出错都整体回滚。
   */
  private changeTree(
    id: string,
    label: string,
    mutate: (before: TagNode[]) => { after: TagNode[]; mergedInto?: Map<string, string> },
  ): TagNode[] {
    const library = this.meta(id);
    const before = readTagTree(library.path);
    let plan: { after: TagNode[]; mergedInto?: Map<string, string> };
    try {
      plan = mutate(before);
    } catch (error) {
      throw toAppError(error);
    }
    const change = tree.diffTrees(before, plan.after, plan.mergedInto);
    const affected = this.scan(library).texts.filter((text) => text.tags.some((tag) => change.changes.has(tag)));

    const snapshot = new SnapshotWriter(library.path, label);
    try {
      snapshot.track(path.join(library.path, TAGS_FILE));
      const files = affected.map((text) => {
        const file = path.join(textsDirOf(library), text.file);
        snapshot.track(file);
        return { file, text };
      });
      writeTagTree(library.path, plan.after);
      for (const { file, text } of files) {
        const { meta, body } = parseTextFile(fs.readFileSync(file, 'utf8'));
        writeTextAtomic(file, serializeTextFile({ ...meta, tags: tree.remapTags(text.tags, change) }, body));
      }
      snapshot.commit();
    } catch (error) {
      snapshot.rollback();
      throw error;
    }
    this.notify(library.id);
    return plan.after;
  }

  // ---------- 文本 ----------

  createText(id: string, input: TextInput): TextRecord {
    const library = this.meta(id);
    const title = requireTitle(input.title);
    const tags = this.requireTags(library, input.tags);
    const body = typeof input.body === 'string' ? input.body : '';
    const now = new Date().toISOString();
    const meta = buildMeta({
      id: newTextId(),
      title,
      tags,
      created: now,
      updated: now,
      source: asTrimmed(input.source) || null,
      note: asNote(input.note),
    });
    const file = uniqueFilename(`${sanitizeFilename(title)}.md`, listTextFilenames(textsDirOf(library)));
    this.writeTextFile(library, file, meta, body);
    this.notify(library.id);
    return this.saved(library, file);
  }

  updateText(id: string, key: string, patch: Partial<TextInput>): TextRecord {
    const library = this.meta(id);
    const record = this.findRecord(library, key);
    const title = patch.title !== undefined ? requireTitle(patch.title) : record.title;
    const body = typeof patch.body === 'string' ? patch.body : record.body;
    const tags = patch.tags !== undefined ? this.requireTags(library, patch.tags, record) : record.tags;
    const source = patch.source !== undefined ? asTrimmed(patch.source) || null : record.source;
    const note = patch.note !== undefined ? asNote(patch.note) : record.note;
    const meta = buildMeta({
      id: record.id ?? newTextId(),
      title,
      tags,
      created: record.created ?? new Date().toISOString(),
      updated: new Date().toISOString(),
      source,
      note,
    });
    const file = uniqueFilename(
      `${sanitizeFilename(title)}.md`,
      listTextFilenames(textsDirOf(library)).filter((name) => name !== record.file),
    );
    // 先写新文件再删旧文件：写失败时原文还在
    this.writeTextFile(library, file, meta, body);
    if (file !== record.file) fs.rmSync(path.join(textsDirOf(library), record.file), { force: true });
    this.notify(library.id);
    return this.saved(library, file);
  }

  /** 删除文本是移入 .trash，不走快照。 */
  deleteText(id: string, key: string): void {
    const library = this.meta(id);
    const record = this.findRecord(library, key);
    this.moveToTrash(library, record.file);
    this.notify(library.id);
  }

  /** 给一批文本加、去、替换标签，或整体删除。加的标签和替换的目标必须在树里存在；去掉后没有标签的进入未分类。 */
  batchTexts(id: string, op: BatchOp): { affected: number } {
    const library = this.meta(id);
    const keys = new Set(Array.isArray(op?.keys) ? op.keys.map(asTrimmed).filter(Boolean) : []);
    const targets = this.scan(library).texts.filter((text) => keys.has(text.key));
    // 删除是移入 .trash，不走快照，也不占掉“撤销上一步”
    if (op?.delete) {
      for (const text of targets) this.moveToTrash(library, text.file);
      this.notify(library.id);
      return { affected: targets.length };
    }
    const known = this.knownTagPaths(library);
    const addTags = requireKnownTags(known, op?.addTags);
    const removeTags = (Array.isArray(op?.removeTags) ? op.removeTags : []).map(asTrimmed).filter(Boolean);
    const replace = (Array.isArray(op?.replace) ? op.replace : [])
      .map((item) => {
        const from = asTrimmed(item?.from);
        const [to] = requireKnownTags(known, [item?.to]);
        return { from, to };
      })
      .filter((item) => item.from !== '');

    const snapshot = new SnapshotWriter(library.path, '批量操作');
    try {
      const files = targets.map((text) => {
        const file = path.join(textsDirOf(library), text.file);
        snapshot.track(file);
        return { file, text };
      });
      for (const { file, text } of files) {
        const tags = [
          ...text.tags
            .filter((tag) => !removeTags.includes(tag))
            .map((tag) => replace.find((item) => item.from === tag)?.to ?? tag),
          ...addTags,
        ];
        const next = [...new Set(tags)];
        if (next.length === text.tags.length && next.every((tag, index) => tag === text.tags[index])) continue;
        const { meta, body } = parseTextFile(fs.readFileSync(file, 'utf8'));
        writeTextAtomic(file, serializeTextFile(withTags(meta, text, next), body));
      }
      snapshot.commit();
    } catch (error) {
      snapshot.rollback();
      throw error;
    }
    this.notify(library.id);
    return { affected: targets.length };
  }

  /** 批量修改或清空一批文本的来源。正文原样保留，写入前拍快照支持一步撤销。 */
  batchUpdateSource(id: string, op: BatchSourceOp): { affected: number } {
    const library = this.meta(id);
    const keys = new Set(Array.isArray(op?.keys) ? op.keys.map(asTrimmed).filter(Boolean) : []);
    const nextSource = asTrimmed(op?.source) || null;
    const targets = this.scan(library).texts.filter(
      (text) => keys.has(text.key) && (text.source ?? null) !== nextSource,
    );
    if (targets.length === 0) return { affected: 0 };

    const snapshot = new SnapshotWriter(library.path, nextSource ? '修改来源' : '清空来源');
    try {
      const files = targets.map((text) => {
        const file = path.join(textsDirOf(library), text.file);
        snapshot.track(file);
        return { file, text };
      });
      for (const { file, text } of files) {
        const { meta, body } = parseTextFile(fs.readFileSync(file, 'utf8'));
        writeTextAtomic(file, serializeTextFile(withSource(meta, text, nextSource), body));
      }
      snapshot.commit();
    } catch (error) {
      snapshot.rollback();
      throw error;
    }
    this.notify(library.id);
    return { affected: targets.length };
  }

  /** 把一批文件原样复制进库的文本目录。不加头部、不改内容，所以它们进入「未分类」，之后批量打标签。 */
  importFiles(id: string, files: { name: string; data: Buffer }[]): { imported: number } {
    const library = this.meta(id);
    const taken = new Set(listTextFilenames(textsDirOf(library)));
    const snapshot = new SnapshotWriter(library.path, '导入文件');
    let imported = 0;
    try {
      for (const item of Array.isArray(files) ? files : []) {
        // 浏览器选文件夹时 name 可能带相对路径，只取文件名
        const original = path.basename(asTrimmed(item?.name));
        if (!/\.(md|txt)$/i.test(original)) continue;
        const file = uniqueFilename(`${sanitizeFilename(original.replace(/\.(md|txt)$/i, ''))}.md`, taken);
        const target = path.join(textsDirOf(library), file);
        snapshot.track(target);
        writeTextAtomic(target, Buffer.from(item.data).toString('utf8'));
        taken.add(file);
        imported += 1;
      }
      if (imported > 0) snapshot.commit();
    } catch (error) {
      snapshot.rollback();
      throw error;
    }
    this.notify(library.id);
    return { imported };
  }

  /** 连续粘贴的多段文本，各存成一个文件。没填标题时取正文开头，标签为空。 */
  importPaste(id: string, items: { title?: string; body: string }[]): { imported: number } {
    const library = this.meta(id);
    const taken = new Set(listTextFilenames(textsDirOf(library)));
    const now = new Date().toISOString();
    const snapshot = new SnapshotWriter(library.path, '粘贴导入');
    let imported = 0;
    try {
      for (const item of Array.isArray(items) ? items : []) {
        const body = typeof item?.body === 'string' ? item.body : '';
        const title = asTrimmed(item?.title) || body.replace(/\s+/g, ' ').trim().slice(0, 20);
        if (!title) continue;
        const file = uniqueFilename(`${sanitizeFilename(title)}.md`, taken);
        const target = path.join(textsDirOf(library), file);
        snapshot.track(target);
        const meta = buildMeta({ id: newTextId(), title, tags: [], created: now, updated: now, source: null, note: null });
        writeTextAtomic(target, serializeTextFile(meta, body));
        taken.add(file);
        imported += 1;
      }
      if (imported > 0) snapshot.commit();
    } catch (error) {
      snapshot.rollback();
      throw error;
    }
    this.notify(library.id);
    return { imported };
  }

  // ---------- 备份导出与导入恢复 ----------

  /** 导出单个库或全部库的备份包（不含 .trash 和 .history），保留文件原文逐字节不变。 */
  exportBackup(libraryId?: string): BackupBundle {
    const targets: LibraryMeta[] = [];
    if (libraryId) {
      const lib = this.meta(libraryId);
      if (!fs.existsSync(lib.path)) throw new AppError('LIBRARY_MISSING', '库文件夹不存在，无法导出', 400);
      targets.push(lib);
    } else {
      for (const lib of readRegistry(this.dataRoot)) {
        if (fs.existsSync(lib.path)) targets.push(lib);
      }
    }

    const libraries: BackupLibraryEntry[] = targets.map((lib) => {
      const textsDir = textsDirOf(lib);
      const texts = listTextFilenames(textsDir).map((file) => ({
        file,
        content: fs.readFileSync(path.join(textsDir, file), 'utf8'),
      }));
      return {
        id: lib.id,
        name: lib.name,
        createdAt: lib.createdAt,
        tags: readTagTree(lib.path),
        texts,
      };
    });

    return {
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      exportedAt: new Date().toISOString(),
      libraries,
    };
  }

  /** 按用户确认的计划导入备份包。存为新库绝不触碰已有数据；覆盖原库前自动把旧数据归档进 .trash。 */
  importBackup(rawBundle: unknown, plans?: BackupImportPlan[]): BackupImportResult {
    let bundle: BackupBundle;
    try {
      bundle = parseBackupBundle(rawBundle);
    } catch (error) {
      throw new AppError('INVALID_BACKUP', error instanceof Error ? error.message : '备份文件格式不正确', 400);
    }

    const effectivePlans: BackupImportPlan[] =
      Array.isArray(plans) && plans.length > 0
        ? plans
        : bundle.libraries.map((_, index) => ({ index, mode: 'create' }));
    if (effectivePlans.length === 0) {
      throw new AppError('INVALID_INPUT', '请至少选择一个要导入的库', 400);
    }

    const seenIndex = new Set<number>();
    for (const plan of effectivePlans) {
      if (!Number.isInteger(plan.index) || plan.index < 0 || plan.index >= bundle.libraries.length) {
        throw new AppError('INVALID_INPUT', '导入计划包含无效的库序号', 400);
      }
      if (seenIndex.has(plan.index)) {
        throw new AppError('INVALID_INPUT', '导入计划包含重复的库序号', 400);
      }
      seenIndex.add(plan.index);
    }

    const assignTagIds = (nodes: TagNode[]): TagNode[] =>
      nodes.map((node) => ({
        id: node.id || newTagId(),
        name: node.name,
        children: assignTagIds(node.children),
      }));

    let imported = 0;
    let overwritten = 0;
    const libraries: LibraryMeta[] = [];

    for (const plan of effectivePlans) {
      const entry = bundle.libraries[plan.index];
      if (plan.mode === 'overwrite') {
        if (!plan.targetLibraryId) {
          throw new AppError('INVALID_INPUT', `库「${entry.name}」缺少覆盖目标`, 400);
        }
        const target = this.meta(plan.targetLibraryId);
        if (!fs.existsSync(target.path)) {
          throw new AppError('LIBRARY_MISSING', `目标库「${target.name}」的文件夹不存在`, 400);
        }
        const textsDir = textsDirOf(target);
        fs.mkdirSync(textsDir, { recursive: true });

        // 覆盖前先把旧标签树与旧文本整体归档进 .trash，防止误覆盖丢数据
        const archiveDir = path.join(target.path, TRASH_DIR, `before-restore-${stamp()}`);
        const oldFiles = listTextFilenames(textsDir);
        const tagsFile = path.join(target.path, TAGS_FILE);
        if (oldFiles.length > 0 || fs.existsSync(tagsFile)) {
          fs.mkdirSync(archiveDir, { recursive: true });
          if (fs.existsSync(tagsFile)) fs.copyFileSync(tagsFile, path.join(archiveDir, TAGS_FILE));
          for (const file of oldFiles) {
            fs.copyFileSync(path.join(textsDir, file), path.join(archiveDir, file));
          }
          for (const file of oldFiles) {
            fs.rmSync(path.join(textsDir, file), { force: true });
          }
        }

        writeTagTree(target.path, assignTagIds(entry.tags));
        const taken = new Set<string>();
        for (const item of entry.texts) {
          const file = uniqueFilename(item.file, taken);
          writeTextAtomic(path.join(textsDir, file), item.content);
          taken.add(file);
        }

        const updated: LibraryMeta = { ...target, name: entry.name };
        writeLibraryFile(target.path, {
          id: updated.id,
          name: updated.name,
          createdAt: updated.createdAt,
          textsDir: updated.textsDir,
        });
        const registry = readRegistry(this.dataRoot).map((lib) => (lib.id === updated.id ? updated : lib));
        this.saveRegistry(registry);
        this.notify(updated.id);
        overwritten += 1;
        libraries.push(updated);
      } else {
        const registry = readRegistry(this.dataRoot);
        const name = uniqueLibraryName(
          entry.name,
          registry.map((lib) => lib.name),
        );
        const existingDirs = fs.existsSync(this.dataRoot) ? fs.readdirSync(this.dataRoot) : [];
        const folder = uniqueFilename(sanitizeFilename(name), existingDirs);
        const dir = path.join(this.dataRoot, folder);
        const meta: LibraryMeta = {
          id: newLibraryId(),
          name,
          path: dir,
          createdAt: entry.createdAt || new Date().toISOString(),
          textsDir: DEFAULT_TEXTS_DIR,
        };
        try {
          fs.mkdirSync(dir, { recursive: true });
          initLibraryFolder(dir, {
            id: meta.id,
            name: meta.name,
            createdAt: meta.createdAt,
            textsDir: meta.textsDir,
          });
          writeTagTree(dir, assignTagIds(entry.tags));
          const textsDir = textsDirOf(meta);
          const taken = new Set<string>();
          for (const item of entry.texts) {
            const file = uniqueFilename(item.file, taken);
            writeTextAtomic(path.join(textsDir, file), item.content);
            taken.add(file);
          }
          this.saveRegistry([...registry, meta]);
        } catch (error) {
          fs.rmSync(dir, { recursive: true, force: true });
          throw error;
        }
        imported += 1;
        libraries.push(meta);
      }
    }

    this.notify('*');
    return { imported, overwritten, libraries };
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
    const validPaths = new Set(tree.tagPathMap(tags).values());
    const seenIds = new Set<string>();
    const texts = listTextFilenames(textsDirOf(library)).map((file) => {
      const { meta, body } = parseTextFile(fs.readFileSync(path.join(textsDirOf(library), file), 'utf8'));
      return toRecord(file, meta, body, validPaths, seenIds);
    });
    return { tags, texts };
  }

  private findRecord(library: LibraryMeta, key: string): TextRecord {
    const record = this.scan(library).texts.find((text) => text.key === key);
    if (!record) throw new AppError('TEXT_NOT_FOUND', '文本不存在', 404);
    return record;
  }

  /**
   * 应用内保存必须至少有一个标签，标签要在树里存在。唯一的例外是文本上原有的失效标签：
   * 那是「待整理」的事，不该卡住改正文，也不该在保存时悄悄丢掉。
   */
  private requireTags(library: LibraryMeta, tags: unknown, current?: TextRecord): string[] {
    const list = Array.isArray(tags) ? tags.map(asTrimmed).filter(Boolean) : [];
    if (list.length === 0) throw new AppError('TAG_REQUIRED', '至少选择一个标签');
    const known = this.knownTagPaths(library);
    const missing = list.find((tag) => !known.has(tag) && !current?.tags.includes(tag));
    if (missing !== undefined) throw new AppError('TAG_NOT_FOUND', `有标签不存在：${missing}`);
    return [...new Set(list)];
  }

  /** 写完后从磁盘读回：返回的就是文件里实际存着的内容。 */
  private saved(library: LibraryMeta, file: string): TextRecord {
    const record = this.scan(library).texts.find((text) => text.file === file);
    if (!record) throw new Error(`文本写入后读不到：${file}`);
    return record;
  }

  private knownTagPaths(library: LibraryMeta): Set<string> {
    return new Set(tree.tagPathMap(readTagTree(library.path)).values());
  }

  private writeTextFile(library: LibraryMeta, file: string, meta: Record<string, unknown>, body: string): void {
    writeTextAtomic(path.join(textsDirOf(library), file), serializeTextFile(meta, body));
  }

  private moveToTrash(library: LibraryMeta, file: string): void {
    const source = path.join(textsDirOf(library), file);
    const trashDir = path.join(library.path, TRASH_DIR);
    fs.mkdirSync(trashDir, { recursive: true });
    fs.renameSync(source, path.join(trashDir, `${stamp()}-${file}`));
    // 已经删掉的文本不能再被“撤销”恢复回来。快照里记的是相对库文件夹的路径
    forgetFiles(library.path, [path.relative(library.path, source).split(path.sep).join('/')]);
  }
}

function requireTitle(title: unknown): string {
  const clean = asTrimmed(title);
  if (!clean) throw new AppError('TITLE_REQUIRED', '请填写标题');
  return clean;
}

/** 每个标签都必须在树里存在。 */
function requireKnownTags(known: Set<string>, tags: unknown): string[] {
  const list = [...new Set(Array.isArray(tags) ? tags.map(asTrimmed).filter(Boolean) : [])];
  const missing = list.find((tag) => !known.has(tag));
  if (missing !== undefined) throw new AppError('TAG_NOT_FOUND', `有标签不存在：${missing}`);
  return list;
}

/** 改写一条文本的标签。外部放进来的文件没有头部，应用第一次写它时把头部补全。 */
function withTags(meta: Record<string, unknown>, text: TextRecord, tags: string[]): Record<string, unknown> {
  if (typeof meta.id === 'string' && meta.id) return { ...meta, tags };
  const now = new Date().toISOString();
  return buildMeta({
    id: newTextId(),
    title: text.title,
    tags,
    created: text.created ?? now,
    updated: text.updated ?? now,
    source: text.source,
    note: text.note,
  });
}

/** 改写一条文本的来源。置空时删除 YAML 里的 source 字段；无头部的外部文件首次写入时补全头部。 */
function withSource(meta: Record<string, unknown>, text: TextRecord, source: string | null): Record<string, unknown> {
  if (typeof meta.id === 'string' && meta.id) {
    const next: Record<string, unknown> = { ...meta };
    if (source) next.source = source;
    else delete next.source;
    return next;
  }
  const now = new Date().toISOString();
  return buildMeta({
    id: newTextId(),
    title: text.title,
    tags: text.tags,
    created: text.created ?? now,
    updated: text.updated ?? now,
    source,
    note: text.note,
  });
}
