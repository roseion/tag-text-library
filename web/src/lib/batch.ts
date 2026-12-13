import type { BatchOp, TextRecord } from '@shared/types.ts';

const collator = new Intl.Collator('zh-Hans-CN');

const list = <T>(value: T[] | undefined): T[] => (Array.isArray(value) ? value : []);

/** 一条文本的标签经过一次批量操作后变成什么。规则与服务端一致：去掉的滤掉、换掉的替换、新加的接在后面，重复的只留一个。 */
export function applyBatch(tags: readonly string[], op: Pick<BatchOp, 'addTags' | 'removeTags' | 'replace'>): string[] {
  const remove = new Set(list(op.removeTags));
  const replace = new Map(list(op.replace).map((item) => [item.from, item.to] as const));
  return [...new Set([...tags.filter((tag) => !remove.has(tag)).map((tag) => replace.get(tag) ?? tag), ...list(op.addTags)])];
}

export interface BatchImpact {
  /** 选中的文本数 */
  total: number;
  /** 标签确实会变的文本数 */
  changed: number;
  /** 操作后一个标签都不剩、进入「未分类」的文本数 */
  untaggedAfter: number;
}

/** 批量操作前算清楚影响，写进确认框。 */
export function batchImpact(texts: TextRecord[], op: BatchOp): BatchImpact {
  const chosen = new Set(op.keys);
  const targets = texts.filter((text) => chosen.has(text.key));
  if (op.delete) return { total: targets.length, changed: targets.length, untaggedAfter: 0 };
  let changed = 0;
  let untaggedAfter = 0;
  for (const text of targets) {
    const next = applyBatch(text.tags, op);
    if (next.length === text.tags.length && next.every((tag, index) => tag === text.tags[index])) continue;
    changed += 1;
    if (next.length === 0) untaggedAfter += 1;
  }
  return { total: targets.length, changed, untaggedAfter };
}

export interface TagUsage {
  path: string;
  count: number;
}

/** 选中的文本身上现有的标签，各有多少条文本带着。给“去掉哪个”“把哪个换掉”的列表用。 */
export function tagsInSelection(texts: TextRecord[], keys: readonly string[]): TagUsage[] {
  const chosen = new Set(keys);
  const counts = new Map<string, number>();
  for (const text of texts) {
    if (!chosen.has(text.key)) continue;
    for (const path of new Set(text.tags)) counts.set(path, (counts.get(path) ?? 0) + 1);
  }
  return [...counts]
    .map(([path, count]) => ({ path, count }))
    .sort((a, b) => b.count - a.count || collator.compare(a.path, b.path));
}
