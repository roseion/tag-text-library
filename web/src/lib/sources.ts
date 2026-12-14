import type { TextRecord } from '@shared/types.ts';

export const EMPTY_SOURCE_KEY = '__empty__';

export type SourceSortKey = 'count' | 'name' | 'updated';

export interface SourceGroup {
  key: string;
  label: string;
  isEmpty: boolean;
  isUrl: boolean;
  count: number;
  latestUpdated: string | null;
  texts: TextRecord[];
}

const collator = new Intl.Collator('zh-Hans-CN');

const byDateDesc = (a: string | null, b: string | null): number => (b ?? '').localeCompare(a ?? '');

/** 仅放行 http:// 与 https:// 网址，避免把 javascript: 或本地路径渲染为外链。 */
export function isHttpUrl(value: string | null | undefined): boolean {
  const clean = typeof value === 'string' ? value.trim() : '';
  return /^https?:\/\/\S+$/i.test(clean);
}

/** 按来源原文精确聚合文本；未填写或纯空白归入「未填写来源」并固定排在末尾。 */
export function buildSourceGroups(texts: readonly TextRecord[]): SourceGroup[] {
  const buckets = new Map<string, TextRecord[]>();
  for (const text of texts) {
    const clean = (text.source ?? '').trim();
    const key = clean || EMPTY_SOURCE_KEY;
    const list = buckets.get(key);
    if (list) list.push(text);
    else buckets.set(key, [text]);
  }

  const groups: SourceGroup[] = [];
  for (const [key, list] of buckets) {
    const sorted = [...list].sort((a, b) => byDateDesc(a.updated, b.updated));
    const isEmpty = key === EMPTY_SOURCE_KEY;
    const label = isEmpty ? '未填写来源' : key;
    groups.push({
      key,
      label,
      isEmpty,
      isUrl: !isEmpty && isHttpUrl(label),
      count: sorted.length,
      latestUpdated: sorted[0]?.updated ?? null,
      texts: sorted,
    });
  }
  return sortSourceGroups(groups, 'count');
}

function sortSourceGroups(groups: readonly SourceGroup[], sort: SourceSortKey): SourceGroup[] {
  return [...groups].sort((a, b) => {
    if (a.isEmpty !== b.isEmpty) return a.isEmpty ? 1 : -1;
    if (sort === 'name') return collator.compare(a.label, b.label);
    if (sort === 'updated') {
      const diff = byDateDesc(a.latestUpdated, b.latestUpdated);
      return diff !== 0 ? diff : collator.compare(a.label, b.label);
    }
    if (b.count !== a.count) return b.count - a.count;
    return collator.compare(a.label, b.label);
  });
}

/** 按关键词过滤来源并排序；「未填写来源」始终排在末尾。 */
export function filterSourceGroups(
  groups: readonly SourceGroup[],
  query: string,
  sort: SourceSortKey,
): SourceGroup[] {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const filtered =
    terms.length === 0
      ? groups
      : groups.filter((group) => {
          const lower = group.label.toLowerCase();
          return terms.every((term) => lower.includes(term));
        });
  return sortSourceGroups(filtered, sort);
}
