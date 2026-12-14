import { MAX_TAG_NAME_LENGTH } from '@shared/tagTree.ts';
import type { TagInfo, TagNode, TextInput } from '@shared/types.ts';

export interface TagConflict {
  name: string;
  /** 已有同名标签在标签树里的完整路径 */
  paths: string[];
}

export interface ManualTagParseResult {
  error: string | null;
  candidates: string[];
  topDuplicates: TagConflict[];
  childDuplicates: TagConflict[];
}

const SLASH_ERROR = '标签名不能包含 /，归属关系请在保存后到标签管理中整理';
const TOO_LONG_ERROR = `标签名不能超过 ${MAX_TAG_NAME_LENGTH} 个字符`;

function splitManualTagInput(raw: string): string[] {
  return raw
    .split(/[,，]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function validateManualNames(names: readonly string[]): string | null {
  for (const name of names) {
    if (name.includes('/')) return SLASH_ERROR;
    if (Array.from(name).length > MAX_TAG_NAME_LENGTH) return TOO_LONG_ERROR;
  }
  return null;
}

/**
 * 解析手动输入的新标签（英文/中文逗号分隔，禁止 /，默认建为顶层标签）。
 * 与顶层已有标签重名的进 topDuplicates（硬拦截）；仅与子标签重名的进 childDuplicates 且留在 candidates，由界面询问用户。
 */
export function parseManualTags(
  raw: string,
  tagInfos: readonly TagInfo[],
  existingNewTags: readonly string[] = [],
  existingSelectedTags: readonly string[] = [],
): ManualTagParseResult {
  const names = splitManualTagInput(raw);
  const error = validateManualNames(names);
  if (error) {
    return { error, candidates: [], topDuplicates: [], childDuplicates: [] };
  }

  const uniqueNames: string[] = [];
  const seenBatch = new Set<string>();
  for (const name of names) {
    const lower = name.toLowerCase();
    if (seenBatch.has(lower)) continue;
    seenBatch.add(lower);
    uniqueNames.push(name);
  }

  const topByLower = new Map<string, string>();
  const childByLower = new Map<string, string[]>();
  for (const info of tagInfos) {
    const lower = info.name.trim().toLowerCase();
    if (info.parentId === null) {
      topByLower.set(lower, info.path);
    } else {
      const list = childByLower.get(lower);
      if (list) list.push(info.path);
      else childByLower.set(lower, [info.path]);
    }
  }

  const alreadyPending = new Set<string>();
  for (const item of existingNewTags) alreadyPending.add(item.trim().toLowerCase());
  for (const item of existingSelectedTags) {
    if (!item.includes('/')) alreadyPending.add(item.trim().toLowerCase());
  }

  const candidates: string[] = [];
  const topDuplicates: TagConflict[] = [];
  const childDuplicates: TagConflict[] = [];

  for (const name of uniqueNames) {
    const lower = name.toLowerCase();
    const topPath = topByLower.get(lower);
    if (topPath !== undefined) {
      topDuplicates.push({ name, paths: [topPath] });
      continue;
    }
    if (alreadyPending.has(lower)) continue;
    const childPaths = childByLower.get(lower);
    if (childPaths && childPaths.length > 0) {
      childDuplicates.push({ name, paths: childPaths });
    }
    candidates.push(name);
  }

  return { error: null, candidates, topDuplicates, childDuplicates };
}

/** 保存前的第一处问题；没有问题时返回 null。与服务端的必填规则一致，只是让提示更早出现。 */
export function editorProblem(input: {
  title: string;
  tags: string[];
  newTags?: string[];
  tagInput?: string;
}): string | null {
  if (input.title.trim() === '') return '请填写标题';
  const rawItems = splitManualTagInput(input.tagInput ?? '');
  const manualError = validateManualNames(rawItems);
  if (manualError) return manualError;
  if (input.tags.length + (input.newTags?.length ?? 0) + rawItems.length === 0) return '至少选择一个标签';
  return null;
}

export interface PickerRow {
  id: string;
  name: string;
  depth: number;
  hasChildren: boolean;
  expanded: boolean;
  /** 分支里有选中项，不能折叠 */
  locked: boolean;
}

/**
 * 标签选择器逐行显示的标签。勾选了某个标签，它的下级就展开出来供勾选；
 * 分支里还有选中的标签时始终展开，免得选了的被收起来看不见。标签彼此独立，父子互不联动。
 */
export function pickerRows(
  tags: TagNode[],
  selectedIds: ReadonlySet<string>,
  opened: ReadonlySet<string>,
): PickerRow[] {
  const selected = selectedIds;
  const holdsSelection = (nodes: TagNode[]): boolean =>
    nodes.some((item) => selected.has(item.id) || holdsSelection(item.children));
  const rows: PickerRow[] = [];
  const walk = (nodes: TagNode[], depth: number): void => {
    for (const item of nodes) {
      const hasChildren = item.children.length > 0;
      const keptOpen = hasChildren && (selected.has(item.id) || holdsSelection(item.children));
      const expanded = keptOpen || opened.has(item.id);
      rows.push({ id: item.id, name: item.name, depth, hasChildren, expanded, locked: keptOpen });
      if (expanded) walk(item.children, depth + 1);
    }
  };
  walk(tags, 0);
  return rows;
}

/** 把选中的标签按标签树的先后排列，不在树里的排在最后。这样文件头部的标签顺序稳定。 */
export function inTreeOrder(paths: string[], tagInfos: TagInfo[]): string[] {
  const chosen = new Set(paths);
  const ordered = tagInfos.filter((info) => chosen.has(info.path)).map((info) => info.path);
  const known = new Set(ordered);
  return [...ordered, ...paths.filter((path) => !known.has(path))];
}

/** 浏览器的文本框会把 \r\n 和 \r 都读成 \n。 */
const toLf = (text: string): string => text.replace(/\r\n?/g, '\n');

const sameSet = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((item) => b.includes(item));

/**
 * 比较草稿和原文，算出真正改动的字段；没有改动时返回 null。
 * 正文没动就不提交，文件里原有的换行风格不会被浏览器的改写波及。
 */
export function textPatch(
  original: { title: string; body: string; tags: string[]; source: string | null; note?: string | null },
  draft: { title: string; body: string; tags: string[]; source: string; note?: string },
): Partial<TextInput> | null {
  const patch: Partial<TextInput> = {};
  if (draft.title.trim() !== original.title.trim()) patch.title = draft.title;
  if (toLf(draft.body) !== toLf(original.body)) {
    patch.body = original.body.includes('\r\n') ? toLf(draft.body).replace(/\n/g, '\r\n') : draft.body;
  }
  if (!sameSet(draft.tags, original.tags)) patch.tags = draft.tags;
  const source = draft.source.trim();
  if (source !== (original.source ?? '')) patch.source = source || null;
  if (draft.note !== undefined || original.note !== undefined) {
    const nextNote = toLf(draft.note ?? '').trim();
    const prevNote = toLf(original.note ?? '').trim();
    if (nextNote !== prevNote) patch.note = nextNote || null;
  }
  return Object.keys(patch).length > 0 ? patch : null;
}
