import { flattenTags } from './tagTree.ts';
import type { FilterState, TagInfo, TagNode, TextRecord } from './types.ts';

const collator = new Intl.Collator('zh-Hans-CN');

/** 把标签树打平并附上计数。只统计树里存在的标签；每个有效标签给自身记“直接”，给每一级祖先记“子树”。 */
export function buildTagInfos(tags: TagNode[], texts: TextRecord[]): TagInfo[] {
  const infos: TagInfo[] = flattenTags(tags).map((t) => ({
    id: t.node.id,
    name: t.node.name,
    parentId: t.parentId,
    path: t.path,
    depth: t.depth,
    directCount: 0,
    subtreeCount: 0,
  }));
  const byPath = new Map(infos.map((i) => [i.path, i] as const));
  const byId = new Map(infos.map((i) => [i.id, i] as const));
  for (const text of texts) {
    // 一条文本对每个标签最多计一次：它同时挂了上级和下级时，上级的子树计数不能重复加
    const counted = new Set<string>();
    for (const tag of new Set(text.tags)) {
      const own = byPath.get(tag);
      if (!own) continue;
      own.directCount += 1;
      let current: TagInfo | undefined = own;
      while (current) {
        if (!counted.has(current.id)) {
          counted.add(current.id);
          current.subtreeCount += 1;
        }
        current = current.parentId === null ? undefined : byId.get(current.parentId);
      }
    }
  }
  return infos;
}

/** 某个标签及其全部下级的 id 集合。 */
export function subtreeIds(tagInfos: TagInfo[], id: string): Set<string> {
  const childrenOf = new Map<string | null, string[]>();
  for (const info of tagInfos) {
    childrenOf.set(info.parentId, [...(childrenOf.get(info.parentId) ?? []), info.id]);
  }
  const out = new Set<string>();
  const stack = [id];
  while (stack.length > 0) {
    const current = stack.pop()!;
    if (out.has(current)) continue;
    out.add(current);
    stack.push(...(childrenOf.get(current) ?? []));
  }
  return out;
}

const byDateDesc = (a: string | null, b: string | null): number => (a ?? '').localeCompare(b ?? '');

function sortTexts(texts: TextRecord[], sort: FilterState['sort']): TextRecord[] {
  return [...texts].sort((a, b) => {
    if (sort === 'title') return collator.compare(a.title, b.title);
    if (sort === 'created') return byDateDesc(b.created, a.created);
    return byDateDesc(b.updated, a.updated);
  });
}

/** 按标签、搜索词和特殊视图筛选文本。全部在内存里完成，搜索用子串匹配，天然支持中文。 */
export function filterTexts(texts: TextRecord[], tagInfos: TagInfo[], filter: FilterState): TextRecord[] {
  const validPaths = new Set(tagInfos.map((t) => t.path));
  const idOfPath = new Map(tagInfos.map((t) => [t.path, t.id] as const));
  const groups = filter.tagIds.map((id) =>
    filter.includeDescendants ? subtreeIds(tagInfos, id) : new Set([id]),
  );
  const terms = filter.query.trim().toLowerCase().split(/\s+/).filter(Boolean);

  const result = texts.filter((text) => {
    if (filter.special === 'untagged' && text.tags.length !== 0) return false;
    if (filter.special === 'invalid' && text.invalidTags.length === 0) return false;
    if (filter.special === 'none' && groups.length > 0) {
      const owned = new Set(text.tags.filter((t) => validPaths.has(t)).map((t) => idOfPath.get(t)!));
      const hits = groups.map((group) => [...group].some((id) => owned.has(id)));
      if (filter.mode === 'and' ? !hits.every(Boolean) : !hits.some(Boolean)) return false;
    }
    if (terms.length > 0) {
      const haystack = `${text.title}\n${text.body}\n${text.tags.join('\n')}\n${text.source ?? ''}\n${text.note ?? ''}`.toLowerCase();
      if (!terms.every((term) => haystack.includes(term))) return false;
    }
    return true;
  });
  return sortTexts(result, filter.sort);
}
