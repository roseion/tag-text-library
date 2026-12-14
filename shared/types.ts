/** 标签树节点。标签的身份是 id，名称与路径只是显示。 */
export interface TagNode {
  id: string;
  name: string;
  children: TagNode[];
}

/** 标签树打平后的一行，带路径与计数。 */
export interface TagInfo {
  id: string;
  name: string;
  parentId: string | null;
  /** 从根到该节点的路径，各级名称用 / 连接 */
  path: string;
  /** 顶层为 0 */
  depth: number;
  /** 直接挂了这个标签的文本数 */
  directCount: number;
  /** 子树内的文本数（含所有下级） */
  subtreeCount: number;
}

/** 一条文本在内存里的样子。 */
export interface TextRecord {
  /** 有 id 时等于 id，否则为 `path:<文件名>` */
  key: string;
  id: string | null;
  title: string;
  body: string;
  /** 标签路径 */
  tags: string[];
  /** 树里已经不存在的标签路径 */
  invalidTags: string[];
  created: string | null;
  updated: string | null;
  source: string | null;
  note: string | null;
  /** texts/ 下的文件名 */
  file: string;
}

/** 应用自己新建的库，文本放在这个子目录里 */
export const DEFAULT_TEXTS_DIR = 'texts';

export interface LibraryMeta {
  id: string;
  name: string;
  /** 库文件夹的绝对路径 */
  path: string;
  createdAt: string;
  /**
   * 文本文件放在库文件夹的哪个子目录。应用新建的库是 texts；
   * 把一个直接放着 .md / .txt 的普通文件夹打开成库时是 .（文件夹本身），这样原有文件原地不动。
   */
  textsDir: string;
}

export interface LibrarySummary extends LibraryMeta {
  textCount: number;
  tagCount: number;
}

export interface UndoInfo {
  label: string;
  createdAt: string;
}

/** 整库状态：前端一次取回，筛选在浏览器端算。 */
export interface LibraryState {
  library: LibraryMeta;
  tags: TagNode[];
  tagInfos: TagInfo[];
  texts: TextRecord[];
  undo: UndoInfo | null;
}

export type FilterMode = 'and' | 'or';
export type SpecialView = 'none' | 'untagged' | 'invalid';
export type SortKey = 'updated' | 'created' | 'title';

export interface FilterState {
  tagIds: string[];
  mode: FilterMode;
  includeDescendants: boolean;
  query: string;
  special: SpecialView;
  sort: SortKey;
}

export const defaultFilter: FilterState = {
  tagIds: [],
  mode: 'or',
  includeDescendants: true,
  query: '',
  special: 'none',
  sort: 'updated',
};

export interface TextInput {
  title: string;
  body: string;
  tags: string[];
  source?: string | null;
  note?: string | null;
}

export interface BatchOp {
  keys: string[];
  addTags?: string[];
  removeTags?: string[];
  replace?: { from: string; to: string }[];
  delete?: boolean;
}

export interface BatchSourceOp {
  keys: string[];
  source: string | null;
}

export const BACKUP_FORMAT = 'tag-text-library-backup';
export const BACKUP_VERSION = 1;

export interface BackupTextEntry {
  file: string;
  content: string;
}

export interface BackupLibraryEntry {
  id: string;
  name: string;
  createdAt: string;
  tags: TagNode[];
  texts: BackupTextEntry[];
}

export interface BackupBundle {
  format: typeof BACKUP_FORMAT;
  version: typeof BACKUP_VERSION;
  exportedAt: string;
  libraries: BackupLibraryEntry[];
}

export type BackupImportMode = 'create' | 'overwrite';

export interface BackupImportPlan {
  index: number;
  mode: BackupImportMode;
  targetLibraryId?: string;
}

export interface BackupImportResult {
  imported: number;
  overwritten: number;
  libraries: LibraryMeta[];
}
