import { describe, expect, it } from 'vitest';
import { buildTagInfos, filterTexts } from './filter.ts';
import { defaultFilter, type FilterState, type TextRecord, type TagNode } from './types.ts';

const tree: TagNode[] = [
  {
    id: 'soft',
    name: '软件',
    children: [{ id: 'dev', name: '软件开发', children: [{ id: 'early', name: '初期', children: [] }] }],
  },
  { id: 'web', name: '网络搜索', children: [] },
];
const knownTags = ['软件', '软件/软件开发', '软件/软件开发/初期', '网络搜索'];

const rec = (key: string, title: string, tags: string[], body = ''): TextRecord => ({
  key,
  id: key,
  title,
  body,
  tags,
  invalidTags: tags.filter((t) => !knownTags.includes(t)),
  created: '2026-01-01',
  updated: `2026-01-0${6 - Number(key.slice(1))}`,
  source: null,
  note: null,
  file: `${key}.md`,
});

const texts: TextRecord[] = [
  rec('t1', '需求文档', ['软件']),
  rec('t2', '写单元测试', ['软件/软件开发/初期', '网络搜索']),
  rec('t3', '搜索技巧', ['网络搜索'], 'Hello World'),
  rec('t4', '没标签的', []),
  rec('t5', '坏标签', ['不存在/标签']),
];

const withFilter = (patch: Partial<FilterState>) =>
  filterTexts(texts, buildTagInfos(tree, texts), { ...defaultFilter, ...patch });
const keys = (list: TextRecord[]) => list.map((t) => t.key);

describe('buildTagInfos', () => {
  it('给出路径、深度与两种计数', () => {
    const byId = Object.fromEntries(buildTagInfos(tree, texts).map((i) => [i.id, i]));
    expect(byId.soft).toMatchObject({ path: '软件', depth: 0, directCount: 1, subtreeCount: 2 });
    expect(byId.dev).toMatchObject({ path: '软件/软件开发', depth: 1, directCount: 0, subtreeCount: 1 });
    expect(byId.early).toMatchObject({ directCount: 1, subtreeCount: 1 });
    expect(byId.web).toMatchObject({ directCount: 2, subtreeCount: 2 });
  });

  it('一条文本带了同一子树里的多个标签时，祖先的子树计数只算一次', () => {
    const multi: TextRecord[] = [
      rec('m1', '两个标签都在软件下', ['软件/软件开发', '软件/软件开发/初期']),
      rec('m2', '只挂软件', ['软件']),
    ];
    const byId = Object.fromEntries(buildTagInfos(tree, multi).map((i) => [i.id, i]));
    // 按「软件」筛选列出来的是 2 条，这里的子树计数也必须是 2
    expect(byId.soft).toMatchObject({ directCount: 1, subtreeCount: 2 });
    expect(byId.dev).toMatchObject({ directCount: 1, subtreeCount: 1 });
    expect(byId.early).toMatchObject({ directCount: 1, subtreeCount: 1 });
  });
});

describe('filterTexts', () => {
  it('点一个标签默认包含子标签', () => {
    expect(keys(withFilter({ tagIds: ['soft'] }))).toEqual(['t1', 't2']);
    expect(keys(withFilter({ tagIds: ['soft'], includeDescendants: false }))).toEqual(['t1']);
  });

  it('多标签支持“或”与“且”', () => {
    expect(keys(withFilter({ tagIds: ['soft', 'web'] }))).toEqual(['t1', 't2', 't3']);
    expect(keys(withFilter({ tagIds: ['soft', 'web'], mode: 'and' }))).toEqual(['t2']);
  });

  it('搜索：多个词都要命中，不区分大小写，可搜标题、正文、标签、来源、备注', () => {
    expect(keys(withFilter({ query: '单元 网络搜索' }))).toEqual(['t2']);
    expect(keys(withFilter({ query: 'hello' }))).toEqual(['t3']);
    expect(keys(withFilter({ query: '完全不存在' }))).toEqual([]);
    const withSource = texts.map((item) => (item.key === 't1' ? { ...item, source: '小红书', note: '发版前核对用' } : item));
    expect(filterTexts(withSource, buildTagInfos(tree, withSource), { ...defaultFilter, query: '小红书' }).map((t) => t.key)).toEqual([
      't1',
    ]);
    expect(filterTexts(withSource, buildTagInfos(tree, withSource), { ...defaultFilter, query: '发版前' }).map((t) => t.key)).toEqual([
      't1',
    ]);
  });

  it('未分类与待整理', () => {
    expect(keys(withFilter({ special: 'untagged' }))).toEqual(['t4']);
    expect(keys(withFilter({ special: 'invalid' }))).toEqual(['t5']);
  });

  it('排序：更新时间倒序，标题按拼音', () => {
    expect(keys(withFilter({}))).toEqual(['t1', 't2', 't3', 't4', 't5']);
    expect(keys(withFilter({ sort: 'title' }))).toEqual(['t5', 't4', 't3', 't2', 't1']);
  });
});
