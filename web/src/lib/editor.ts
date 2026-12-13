import type { TagInfo, TagNode, TextInput } from '@shared/types.ts';

/** 保存前的第一处问题；没有问题时返回 null。与服务端的必填规则一致，只是让提示更早出现。 */
export function editorProblem(input: { title: string; tags: string[] }): string | null {
  if (input.title.trim() === '') return '请填写标题';
  if (input.tags.length === 0) return '至少选择一个标签';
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
  original: { title: string; body: string; tags: string[]; source: string | null },
  draft: { title: string; body: string; tags: string[]; source: string },
): Partial<TextInput> | null {
  const patch: Partial<TextInput> = {};
  if (draft.title.trim() !== original.title.trim()) patch.title = draft.title;
  if (toLf(draft.body) !== toLf(original.body)) {
    patch.body = original.body.includes('\r\n') ? toLf(draft.body).replace(/\n/g, '\r\n') : draft.body;
  }
  if (!sameSet(draft.tags, original.tags)) patch.tags = draft.tags;
  const source = draft.source.trim();
  if (source !== (original.source ?? '')) patch.source = source || null;
  return Object.keys(patch).length > 0 ? patch : null;
}
