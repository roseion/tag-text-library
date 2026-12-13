import { subtreeIds } from '@shared/filter.ts';
import { MAX_TAG_NAME_LENGTH } from '@shared/tagTree.ts';
import type { TagInfo, TextRecord } from '@shared/types.ts';

export interface TagOption {
  id: string;
  /** 完整路径：候选列表里不一定列出了它的上级，只看名字和缩进会不知道它在哪 */
  label: string;
}

/** 新建、移动、合并时可选的标签：excludeId 自己和它的全部下级除外——标签不能挂到或并入自己的下级里。按标签树的原有顺序。 */
export function tagOptions(tagInfos: TagInfo[], excludeId?: string): TagOption[] {
  const blocked = excludeId ? subtreeIds(tagInfos, excludeId) : null;
  return tagInfos.filter((info) => !blocked?.has(info.id)).map((info) => ({ id: info.id, label: info.path }));
}

/** 标签名的问题；没有问题时返回 null。规则与标签树一致，只是让提示更早出现。 */
export function tagNameProblem(raw: string): string | null {
  if (raw.trim() === '') return '请填写标签名';
  if (raw.includes('/')) return '标签名不能包含 /';
  if (Array.from(raw.trim()).length > MAX_TAG_NAME_LENGTH) return `标签名不能超过 ${MAX_TAG_NAME_LENGTH} 个字符`;
  return null;
}

/** 改名后的完整路径：只有最后一级变了。 */
export function renamedPath(path: string, name: string): string {
  return `${path.slice(0, path.lastIndexOf('/') + 1)}${name}`;
}

export interface DeleteImpact {
  /** 会被去掉的标签路径 */
  removedPaths: string[];
  /** 带有这些标签的文本数 */
  affectedTexts: number;
  /** 去掉后一个标签都不剩、会进入「未分类」的文本数 */
  untaggedAfter: number;
  /** 它下面还有多少个下级标签（与是否连同删除无关） */
  childTags: number;
}

/** 删除标签前算清楚影响，写进确认框。删除只解除标签，不动文本。 */
export function deleteImpact(tagInfos: TagInfo[], texts: TextRecord[], id: string, cascade: boolean): DeleteImpact {
  const idOf = new Map(tagInfos.map((info) => [info.path, info.id] as const));
  const subtree = subtreeIds(tagInfos, id);
  const removed = cascade ? subtree : new Set([id]);
  // 树里不存在的标签路径不算在 removed 里，所以失效标签会让文本继续留在原处，不会算成“未分类”
  const taggedWithRemoved = (text: TextRecord): boolean => text.tags.some((path) => removed.has(idOf.get(path) ?? ''));
  const affected = texts.filter(taggedWithRemoved);
  return {
    removedPaths: tagInfos.filter((info) => removed.has(info.id)).map((info) => info.path),
    affectedTexts: affected.length,
    untaggedAfter: affected.filter((text) => text.tags.every((path) => removed.has(idOf.get(path) ?? ''))).length,
    childTags: subtree.size - 1,
  };
}

export interface InvalidTagGroup {
  path: string;
  /** 引用了这个失效标签的文本 key */
  keys: string[];
}

/** 把文本引用的失效标签按路径归并，供「待整理」逐个处理。 */
export function invalidTagGroups(texts: TextRecord[]): InvalidTagGroup[] {
  const groups = new Map<string, string[]>();
  for (const text of texts) {
    for (const path of text.invalidTags) {
      groups.set(path, [...(groups.get(path) ?? []), text.key]);
    }
  }
  return [...groups].map(([path, keys]) => ({ path, keys }));
}
