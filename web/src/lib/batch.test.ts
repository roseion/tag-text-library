import { describe, expect, it } from 'vitest';
import type { BatchOp, TextRecord } from '@shared/types.ts';
import { applyBatch, batchImpact, tagsInSelection } from './batch.ts';

const text = (key: string, tags: string[]): TextRecord => ({
  key,
  id: key,
  title: key,
  body: '',
  tags,
  invalidTags: [],
  created: null,
  updated: null,
  source: null,
  note: null,
  file: `${key}.md`,
});

const texts = [text('a', ['软件']), text('b', ['软件', '办公']), text('c', ['办公']), text('d', [])];
const keys = ['a', 'b', 'c'];

describe('applyBatch', () => {
  it('加标签：接在后面，已有的不重复', () => {
    expect(applyBatch(['软件'], { addTags: ['办公', '软件'] })).toEqual(['软件', '办公']);
  });

  it('去标签', () => {
    expect(applyBatch(['软件', '办公'], { removeTags: ['软件'] })).toEqual(['办公']);
    expect(applyBatch(['软件'], { removeTags: ['软件'] })).toEqual([]);
  });

  it('换标签：换出来的重复只留一个', () => {
    expect(applyBatch(['软件', '办公'], { replace: [{ from: '软件', to: '办公' }] })).toEqual(['办公']);
    expect(applyBatch(['软件'], { replace: [{ from: '软件', to: '技术' }] })).toEqual(['技术']);
  });

  it('同一次操作里先去、再换、最后加', () => {
    expect(applyBatch(['软件', '办公'], { removeTags: ['办公'], replace: [{ from: '软件', to: '技术' }], addTags: ['写作'] })).toEqual([
      '技术',
      '写作',
    ]);
  });
});

describe('batchImpact', () => {
  it('加标签：只统计真的会变的文本', () => {
    // 只有 a 原本没有「办公」；b、c 已经带着它，加了也不变
    expect(batchImpact(texts, { keys, addTags: ['办公'] })).toEqual({ total: 3, changed: 1, untaggedAfter: 0 });
  });

  it('去标签：算出会因此进入「未分类」的文本数', () => {
    expect(batchImpact(texts, { keys, removeTags: ['软件'] })).toEqual({ total: 3, changed: 2, untaggedAfter: 1 });
    expect(batchImpact(texts, { keys, removeTags: ['软件', '办公'] })).toEqual({ total: 3, changed: 3, untaggedAfter: 3 });
  });

  it('换标签与删除', () => {
    expect(batchImpact(texts, { keys: ['a', 'b'], replace: [{ from: '软件', to: '办公' }] })).toEqual({ total: 2, changed: 2, untaggedAfter: 0 });
    expect(batchImpact(texts, { keys: ['a', 'c', '不存在'], delete: true })).toEqual({ total: 2, changed: 2, untaggedAfter: 0 });
  });

  it('没有选任何文本时都是 0', () => {
    expect(batchImpact(texts, { keys: [], addTags: ['办公'] })).toEqual({ total: 0, changed: 0, untaggedAfter: 0 });
  });
});

describe('tagsInSelection', () => {
  it('统计选中文本身上每个标签各有多少条文本带着，多的在前', () => {
    // 条数相同时按拼音排，所以「办公」在「软件」前
    expect(tagsInSelection(texts, keys)).toEqual([
      { path: '办公', count: 2 },
      { path: '软件', count: 2 },
    ]);
    expect(tagsInSelection(texts, ['a', 'b'])).toEqual([
      { path: '软件', count: 2 },
      { path: '办公', count: 1 },
    ]);
  });

  it('条数相同时按标签路径的先后排；没有选中项时为空', () => {
    expect(tagsInSelection(texts, ['b', 'd']).map((item) => item.path)).toEqual(['办公', '软件']);
    expect(tagsInSelection(texts, [])).toEqual([]);
  });
});
