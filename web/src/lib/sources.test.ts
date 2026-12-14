import { describe, expect, it } from 'vitest';
import type { TextRecord } from '@shared/types.ts';
import { buildSourceGroups, EMPTY_SOURCE_KEY, filterSourceGroups, isHttpUrl } from './sources.ts';

const rec = (key: string, source: string | null, updated: string): TextRecord => ({
  key,
  id: key,
  title: key,
  body: '',
  tags: ['A'],
  invalidTags: [],
  created: updated,
  updated,
  source,
  note: null,
  file: `${key}.md`,
});

describe('isHttpUrl', () => {
  it('仅识别 http 与 https 网址', () => {
    expect(isHttpUrl('https://github.com/a/b')).toBe(true);
    expect(isHttpUrl('  http://example.com/x  ')).toBe(true);
    expect(isHttpUrl('javascript:alert(1)')).toBe(false);
    expect(isHttpUrl('D:\\docs\\notes\\a.md')).toBe(false);
    expect(isHttpUrl('小红书')).toBe(false);
    expect(isHttpUrl(null)).toBe(false);
  });
});

describe('buildSourceGroups & filterSourceGroups', () => {
  const texts = [
    rec('t1', '小红书', '2026-12-13T10:00:00Z'),
    rec('t2', ' 小红书 ', '2026-12-14T10:00:00Z'),
    rec('t3', 'https://github.com/demo', '2026-12-12T10:00:00Z'),
    rec('t4', null, '2026-12-14T12:00:00Z'),
    rec('t5', '   ', '2026-12-11T10:00:00Z'),
    rec('t6', '知乎', '2026-12-14T11:00:00Z'),
  ];

  it('按原文精确聚合，空白/null 归入未填写来源并排末尾', () => {
    const groups = buildSourceGroups(texts);
    expect(groups.map((g) => [g.key, g.count, g.isUrl])).toEqual([
      ['小红书', 2, false],
      ['知乎', 1, false],
      ['https://github.com/demo', 1, true],
      [EMPTY_SOURCE_KEY, 2, false],
    ]);
    expect(groups[0].latestUpdated).toBe('2026-12-14T10:00:00Z');
    expect(groups[0].texts.map((t) => t.key)).toEqual(['t2', 't1']);
  });

  it('支持多词搜索与按名称/最近更新排序，未填写来源始终排最后', () => {
    const groups = buildSourceGroups(texts);
    expect(filterSourceGroups(groups, 'github demo', 'count').map((g) => g.key)).toEqual(['https://github.com/demo']);
    expect(filterSourceGroups(groups, '', 'updated').map((g) => g.key)).toEqual([
      '知乎',
      '小红书',
      'https://github.com/demo',
      EMPTY_SOURCE_KEY,
    ]);
    expect(filterSourceGroups(groups, '', 'name').map((g) => g.key)).toEqual([
      '小红书',
      '知乎',
      'https://github.com/demo',
      EMPTY_SOURCE_KEY,
    ]);
  });
});
