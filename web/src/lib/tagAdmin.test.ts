import { describe, expect, it } from 'vitest';
import type { TagInfo, TextRecord } from '@shared/types.ts';
import { deleteImpact, invalidTagGroups, renamedPath, tagNameProblem, tagOptions } from './tagAdmin.ts';

// 软件 → 软件开发 → 初期；网络搜索
const infos: TagInfo[] = [
  { id: 'soft', name: '软件', parentId: null, path: '软件', depth: 0, directCount: 0, subtreeCount: 0 },
  { id: 'dev', name: '软件开发', parentId: 'soft', path: '软件/软件开发', depth: 1, directCount: 0, subtreeCount: 0 },
  { id: 'early', name: '初期', parentId: 'dev', path: '软件/软件开发/初期', depth: 2, directCount: 0, subtreeCount: 0 },
  { id: 'web', name: '网络搜索', parentId: null, path: '网络搜索', depth: 0, directCount: 0, subtreeCount: 0 },
];

const text = (key: string, tags: string[], invalidTags: string[] = []): TextRecord => ({
  key,
  id: key,
  title: key,
  body: '',
  tags,
  invalidTags,
  created: null,
  updated: null,
  source: null,
  note: null,
  file: `${key}.md`,
});

const texts = [
  text('t1', ['软件/软件开发']),
  text('t2', ['软件/软件开发', '办公']),
  text('t3', ['软件/软件开发/初期']),
  text('t4', ['办公']),
  text('t5', ['软件/软件开发/初期', '软件/软件开发']),
];

describe('tagOptions', () => {
  it('按标签树的顺序列出全部标签，用完整路径当选项文字', () => {
    expect(tagOptions(infos)).toEqual([
      { id: 'soft', label: '软件' },
      { id: 'dev', label: '软件/软件开发' },
      { id: 'early', label: '软件/软件开发/初期' },
      { id: 'web', label: '网络搜索' },
    ]);
  });

  it('排除指定标签自己及它的全部下级：标签不能挂到或并入自己的下级里', () => {
    expect(tagOptions(infos, 'soft').map((option) => option.id)).toEqual(['web']);
    expect(tagOptions(infos, 'dev').map((option) => option.id)).toEqual(['soft', 'web']);
    expect(tagOptions(infos, 'early').map((option) => option.id)).toEqual(['soft', 'dev', 'web']);
  });
});

describe('tagNameProblem', () => {
  it('空、含斜杠、超长时给出提示；正常时没有问题', () => {
    expect(tagNameProblem('   ')).toBe('请填写标签名');
    expect(tagNameProblem('软件/开发')).toBe('标签名不能包含 /');
    expect(tagNameProblem('标'.repeat(51))).toBe('标签名不能超过 50 个字符');
    expect(tagNameProblem(' 软件 ')).toBeNull();
    expect(tagNameProblem('标'.repeat(50))).toBeNull();
  });
});

describe('renamedPath', () => {
  it('只替换最后一级的名字', () => {
    expect(renamedPath('软件/软件开发', '软件工程')).toBe('软件/软件工程');
    expect(renamedPath('办公', '写作')).toBe('写作');
  });
});

describe('deleteImpact', () => {
  it('只删自己：统计直接受影响的文本，以及会因此变成未分类的文本', () => {
    expect(deleteImpact(infos, texts, 'dev', false)).toEqual({
      removedPaths: ['软件/软件开发'],
      affectedTexts: 3,
      untaggedAfter: 1,
      childTags: 1,
    });
  });

  it('连同子标签：下级的标签和文本也算进去', () => {
    expect(deleteImpact(infos, texts, 'dev', true)).toEqual({
      removedPaths: ['软件/软件开发', '软件/软件开发/初期'],
      affectedTexts: 4,
      // t1、t3 只带这个子树里的标签；t5 的两个标签也都在子树里
      untaggedAfter: 3,
      childTags: 1,
    });
  });

  it('还带着别的标签（包括失效标签）的文本不会算成未分类', () => {
    // 失效标签也记在 tags 里，只是不在标签树中
    const mixed = [text('m1', ['软件/软件开发', '办公']), text('m2', ['软件/软件开发', '旧标签'], ['旧标签'])];
    expect(deleteImpact(infos, mixed, 'dev', false)).toMatchObject({ affectedTexts: 2, untaggedAfter: 0 });
  });

  it('删顶层标签时覆盖整棵子树', () => {
    expect(deleteImpact(infos, texts, 'soft', true)).toMatchObject({ affectedTexts: 4, childTags: 2 });
  });

  it('没有任何文本使用时都是 0', () => {
    expect(deleteImpact(infos, texts, 'web', false)).toEqual({ removedPaths: ['网络搜索'], affectedTexts: 0, untaggedAfter: 0, childTags: 0 });
  });
});

describe('invalidTagGroups', () => {
  it('把失效标签按路径归并，并记下引用它的文本', () => {
    const groups = invalidTagGroups([
      text('a', ['软件'], ['旧标签']),
      text('b', ['软件', '软件/测试'], ['旧标签', '软件/测试']),
      text('c', ['软件']),
    ]);
    expect(groups).toEqual([
      { path: '旧标签', keys: ['a', 'b'] },
      { path: '软件/测试', keys: ['b'] },
    ]);
  });

  it('没有失效标签时为空', () => {
    expect(invalidTagGroups([text('a', ['软件'])])).toEqual([]);
  });
});
