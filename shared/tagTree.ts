import type { TagNode } from './types.ts';

export type TagTreeErrorCode =
  | 'INVALID_NAME'
  | 'DUPLICATE_SIBLING'
  | 'NOT_FOUND'
  | 'MOVE_INTO_DESCENDANT'
  | 'MERGE_INTO_DESCENDANT'
  | 'SAME_NODE'
  | 'HAS_CHILDREN';

const MESSAGES: Record<TagTreeErrorCode, string> = {
  INVALID_NAME: '标签名不能为空、不能超过 50 个字符，也不能包含 /',
  DUPLICATE_SIBLING: '同级下已有同名标签',
  NOT_FOUND: '标签不存在',
  MOVE_INTO_DESCENDANT: '不能把标签移到它自己的下级里',
  MERGE_INTO_DESCENDANT: '不能把标签合并到它自己的下级里',
  SAME_NODE: '合并的源标签和目标标签相同',
  HAS_CHILDREN: '该标签下还有子标签',
};

export class TagTreeError extends Error {
  readonly code: TagTreeErrorCode;

  constructor(code: TagTreeErrorCode) {
    super(MESSAGES[code]);
    this.name = 'TagTreeError';
    this.code = code;
  }
}

export const MAX_TAG_NAME_LENGTH = 50;

export interface TagFlat {
  node: TagNode;
  path: string;
  parentId: string | null;
  depth: number;
}

/** 一次标签树操作前后的差异：旧路径 → 新路径；值为 null 表示该标签被移除。 */
export interface TreeChange {
  changes: Map<string, string | null>;
}

/** 去掉首尾空白并校验标签名。 */
export function normalizeTagName(raw: string): string {
  const name = raw.trim();
  if (!name || name.includes('/') || Array.from(name).length > MAX_TAG_NAME_LENGTH) {
    throw new TagTreeError('INVALID_NAME');
  }
  return name;
}

/** 按前序列出所有节点（父在子前）。 */
export function flattenTags(tags: TagNode[]): TagFlat[] {
  const out: TagFlat[] = [];
  const walk = (nodes: TagNode[], prefix: string, parentId: string | null, depth: number): void => {
    for (const node of nodes) {
      const path = prefix ? `${prefix}/${node.name}` : node.name;
      out.push({ node, path, parentId, depth });
      walk(node.children, path, node.id, depth + 1);
    }
  };
  walk(tags, '', null, 0);
  return out;
}

/** id → 路径。 */
export function tagPathMap(tags: TagNode[]): Map<string, string> {
  return new Map(flattenTags(tags).map((t) => [t.node.id, t.path] as const));
}

/** nodeId 是否在 ancestorId 的子树里（不含 ancestorId 自己）。 */
export function isDescendant(tags: TagNode[], ancestorId: string, nodeId: string): boolean {
  const flat = flattenTags(tags);
  const byId = new Map(flat.map((t) => [t.node.id, t] as const));
  let current = byId.get(nodeId)?.parentId ?? null;
  while (current !== null) {
    if (current === ancestorId) return true;
    current = byId.get(current)?.parentId ?? null;
  }
  return false;
}

const sameName = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

function nodeById(tags: TagNode[], id: string): TagNode {
  const found = flattenTags(tags).find((t) => t.node.id === id);
  if (!found) throw new TagTreeError('NOT_FOUND');
  return found.node;
}

function siblingsOf(tags: TagNode[], parentId: string | null): TagNode[] {
  return parentId === null ? tags : nodeById(tags, parentId).children;
}

function assertNoDuplicate(siblings: TagNode[], name: string, exceptId?: string): void {
  if (siblings.some((n) => n.id !== exceptId && sameName(n.name, name))) {
    throw new TagTreeError('DUPLICATE_SIBLING');
  }
}

/** 返回一棵新树，其中 parentId 的子节点列表被替换为 update(原列表)。 */
function withSiblings(
  tags: TagNode[],
  parentId: string | null,
  update: (siblings: TagNode[]) => TagNode[],
): TagNode[] {
  if (parentId === null) return update(tags);
  const rebuild = (nodes: TagNode[]): TagNode[] =>
    nodes.map((n) => {
      if (n.id === parentId) return { ...n, children: update(n.children) };
      return n.children.length ? { ...n, children: rebuild(n.children) } : n;
    });
  return rebuild(tags);
}

function replaceNode(tags: TagNode[], id: string, update: (node: TagNode) => TagNode): TagNode[] {
  const parentId = flattenTags(tags).find((t) => t.node.id === id)?.parentId;
  if (parentId === undefined) throw new TagTreeError('NOT_FOUND');
  return withSiblings(tags, parentId, (siblings) => siblings.map((n) => (n.id === id ? update(n) : n)));
}

function removeNode(tags: TagNode[], id: string): TagNode[] {
  const parentId = flattenTags(tags).find((t) => t.node.id === id)?.parentId;
  if (parentId === undefined) throw new TagTreeError('NOT_FOUND');
  return withSiblings(tags, parentId, (siblings) => siblings.filter((n) => n.id !== id));
}

export function createTag(
  tags: TagNode[],
  input: { parentId: string | null; name: string },
  newId: () => string,
): TagNode[] {
  const name = normalizeTagName(input.name);
  const parentId = input.parentId ?? null;
  assertNoDuplicate(siblingsOf(tags, parentId), name);
  return withSiblings(tags, parentId, (siblings) => [...siblings, { id: newId(), name, children: [] }]);
}

export function renameTag(tags: TagNode[], id: string, name: string): TagNode[] {
  const next = normalizeTagName(name);
  assertNoDuplicate(siblingsOf(tags, flattenTags(tags).find((t) => t.node.id === id)?.parentId ?? null), next, id);
  return replaceNode(tags, id, (node) => ({ ...node, name: next }));
}

export function moveTag(tags: TagNode[], id: string, newParentId: string | null): TagNode[] {
  const target = newParentId ?? null;
  const node = nodeById(tags, id);
  const currentParent = flattenTags(tags).find((t) => t.node.id === id)?.parentId ?? null;
  if (target === id || (target !== null && isDescendant(tags, id, target))) {
    throw new TagTreeError('MOVE_INTO_DESCENDANT');
  }
  if (target === currentParent) return tags;
  assertNoDuplicate(siblingsOf(tags, target), node.name);
  const removed = removeNode(tags, id);
  return withSiblings(removed, target, (siblings) => [...siblings, node]);
}

/** 把 source 并入 target：同名子标签递归合并，其余子标签整体移过去。 */
export function mergeTag(
  tags: TagNode[],
  sourceId: string,
  targetId: string,
): { tags: TagNode[]; mergedInto: Map<string, string> } {
  if (sourceId === targetId) throw new TagTreeError('SAME_NODE');
  nodeById(tags, sourceId);
  nodeById(tags, targetId);
  // 目标在源的下级里时，移除源标签会连同目标（以及刚并进去的子标签）一起删掉
  if (isDescendant(tags, sourceId, targetId)) throw new TagTreeError('MERGE_INTO_DESCENDANT');

  const next: TagNode[] = structuredClone(tags);
  const mergedInto = new Map<string, string>();
  const locateIn = (tree: TagNode[], id: string): TagNode =>
    flattenTags(tree).find((t) => t.node.id === id)!.node;
  const walk = (source: TagNode, target: TagNode): void => {
    mergedInto.set(source.id, target.id);
    for (const child of source.children) {
      const existing = target.children.find((c) => sameName(c.name, child.name));
      if (existing) walk(child, existing);
      else target.children.push(child);
    }
  };
  walk(locateIn(next, sourceId), locateIn(next, targetId));
  return { tags: removeNode(next, sourceId), mergedInto };
}

export function deleteTag(tags: TagNode[], id: string, cascade = false): TagNode[] {
  if (nodeById(tags, id).children.length && !cascade) throw new TagTreeError('HAS_CHILDREN');
  return removeNode(tags, id);
}

/** 按路径补建缺失的层级；路径上已经存在的标签保持不动。 */
export function ensureTagPaths(tags: TagNode[], paths: string[], newId: () => string): TagNode[] {
  let next: TagNode[] = tags;
  for (const raw of paths) {
    if (!raw.trim()) continue;
    let parentId: string | null = null;
    for (const segment of raw.split('/').map((s) => s.trim()).filter(Boolean)) {
      const found: TagNode | undefined = siblingsOf(next, parentId).find((n) => sameName(n.name, segment));
      if (found) {
        parentId = found.id;
        continue;
      }
      const id = newId();
      next = withSiblings(next, parentId, (siblings) => [...siblings, { id, name: segment, children: [] }]);
      parentId = id;
    }
  }
  return next;
}

/** 比较操作前后的两棵树，得到每个旧路径的去向。被合并掉的节点沿 mergedInto 找到存活节点的新路径。 */
export function diffTrees(
  before: TagNode[],
  after: TagNode[],
  mergedInto: Map<string, string> = new Map(),
): TreeChange {
  const changes = new Map<string, string | null>();
  const afterMap = tagPathMap(after);
  for (const [id, oldPath] of tagPathMap(before)) {
    const newPath = afterMap.get(id);
    if (newPath !== undefined) {
      if (newPath !== oldPath) changes.set(oldPath, newPath);
      continue;
    }
    let target = mergedInto.get(id);
    while (target !== undefined && !afterMap.has(target)) target = mergedInto.get(target);
    changes.set(oldPath, target === undefined ? null : afterMap.get(target)!);
  }
  return { changes };
}

/** 按差异映射改写一条文本的标签；被移除的标签去掉，映射后重复的只留一个。 */
export function remapTags(tags: string[], change: TreeChange): string[] {
  const out: string[] = [];
  for (const tag of tags) {
    const mapped = change.changes.has(tag) ? change.changes.get(tag)! : tag;
    if (mapped !== null && !out.includes(mapped)) out.push(mapped);
  }
  return out;
}
