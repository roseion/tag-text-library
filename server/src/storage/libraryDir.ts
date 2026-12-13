import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import type { TagNode } from '../../../shared/types.ts';
import { newTagId } from '../ids.ts';
import { writeTextAtomic } from './fs.ts';

export const LIBRARY_FILE = 'library.yaml';
export const TAGS_FILE = 'tags.yaml';
export const TEXTS_DIR = 'texts';
export const TRASH_DIR = '.trash';
export const HISTORY_DIR = '.history';

const collator = new Intl.Collator('zh-Hans-CN');

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** 建立一个库文件夹需要的结构；已经存在的文件一律不动。 */
export function initLibraryFolder(dir: string, meta: { id: string; name: string; createdAt: string }): void {
  fs.mkdirSync(path.join(dir, TEXTS_DIR), { recursive: true });
  const libraryFile = path.join(dir, LIBRARY_FILE);
  if (!fs.existsSync(libraryFile)) {
    writeTextAtomic(libraryFile, YAML.stringify(meta, { lineWidth: 0 }));
  }
  const tagsFile = path.join(dir, TAGS_FILE);
  if (!fs.existsSync(tagsFile)) writeTextAtomic(tagsFile, 'version: 1\ntags: []\n');
  // 库里的文件以“原样保存”为承诺：日后用 Git 管理时也不能让换行符被改写
  const attributes = path.join(dir, '.gitattributes');
  if (!fs.existsSync(attributes)) fs.writeFileSync(attributes, '* -text\n', 'utf8');
}

export function readLibraryFile(dir: string): Record<string, unknown> {
  const target = path.join(dir, LIBRARY_FILE);
  if (!fs.existsSync(target)) return {};
  try {
    const parsed: unknown = YAML.parse(fs.readFileSync(target, 'utf8'));
    return isObject(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export function writeLibraryFile(dir: string, meta: { id: string; name: string; createdAt: string }): void {
  writeTextAtomic(path.join(dir, LIBRARY_FILE), YAML.stringify(meta, { lineWidth: 0 }));
}

/** 只接受结构合法的节点；手改文件导致缺 id 的节点就地补一个。 */
function toNodes(value: unknown): TagNode[] {
  if (!Array.isArray(value)) return [];
  return value.filter(isObject).map((item) => ({
    id: typeof item.id === 'string' && item.id ? item.id : newTagId(),
    name: typeof item.name === 'string' ? item.name.trim() : '未命名',
    children: toNodes(item.children),
  }));
}

export function readTagTree(dir: string): TagNode[] {
  const target = path.join(dir, TAGS_FILE);
  if (!fs.existsSync(target)) return [];
  try {
    const parsed: unknown = YAML.parse(fs.readFileSync(target, 'utf8'));
    return toNodes(isObject(parsed) ? parsed.tags : []);
  } catch {
    return [];
  }
}

export function writeTagTree(dir: string, tags: TagNode[]): void {
  writeTextAtomic(path.join(dir, TAGS_FILE), YAML.stringify({ version: 1, tags }, { lineWidth: 0 }));
}

/** texts/ 第一层的 .md 与 .txt 文件名，按拼音排序。 */
export function listTextFilenames(dir: string): string[] {
  const target = path.join(dir, TEXTS_DIR);
  if (!fs.existsSync(target)) return [];
  return fs
    .readdirSync(target)
    .filter((name) => /\.(md|txt)$/i.test(name))
    .sort(collator.compare);
}
