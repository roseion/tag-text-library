import { describe, expect, it } from 'vitest';
import {
  TagTreeError,
  createTag,
  deleteTag,
  diffTrees,
  ensureTagPaths,
  flattenTags,
  isDescendant,
  mergeTag,
  moveTag,
  remapTags,
  renameTag,
  tagPathMap,
} from './tagTree.ts';
import type { TagNode } from './types.ts';

const fixture = (): TagNode[] => [
  {
    id: 'soft',
    name: '软件',
    children: [{ id: 'dev', name: '软件开发', children: [{ id: 'early', name: '初期', children: [] }] }],
  },
  { id: 'web', name: '网络搜索', children: [] },
];

const codeOf = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    if (e instanceof TagTreeError) return e.code;
    throw e;
  }
  throw new Error('应当抛出 TagTreeError');
};

const paths = (tags: TagNode[]) => flattenTags(tags).map((t) => t.path);
const ids = (tags: TagNode[]) => flattenTags(tags).map((t) => t.node.id);

let seq = 0;
const newId = () => `n${++seq}`;

describe('flattenTags / tagPathMap / isDescendant', () => {
  it('按前序列出节点，路径用 / 连接各级名称', () => {
    const flat = flattenTags(fixture());
    expect(flat.map((t) => t.path)).toEqual(['软件', '软件/软件开发', '软件/软件开发/初期', '网络搜索']);
    expect(flat.map((t) => t.depth)).toEqual([0, 1, 2, 0]);
    expect(flat[2].parentId).toBe('dev');
    expect(tagPathMap(fixture()).get('early')).toBe('软件/软件开发/初期');
  });

  it('判断祖先关系', () => {
    expect(isDescendant(fixture(), 'soft', 'early')).toBe(true);
    expect(isDescendant(fixture(), 'early', 'soft')).toBe(false);
    expect(isDescendant(fixture(), 'soft', 'soft')).toBe(false);
  });
});

describe('createTag', () => {
  it('可在顶层或指定上级下新建', () => {
    const t1 = createTag(fixture(), { parentId: null, name: '写作' }, newId);
    expect(flattenTags(t1).at(-1)).toMatchObject({ path: '写作', parentId: null });
    expect(paths(createTag(fixture(), { parentId: 'dev', name: '测试' }, newId))).toContain('软件/软件开发/测试');
  });

  it('同级重名（忽略大小写）时拒绝', () => {
    expect(codeOf(() => createTag(fixture(), { parentId: null, name: '软件' }, newId))).toBe('DUPLICATE_SIBLING');
    const latin: TagNode[] = [{ id: 'a', name: 'AI', children: [] }];
    expect(codeOf(() => createTag(latin, { parentId: null, name: ' ai ' }, newId))).toBe('DUPLICATE_SIBLING');
  });

  it('名称为空、超长或含 / 时拒绝', () => {
    expect(codeOf(() => createTag(fixture(), { parentId: null, name: '   ' }, newId))).toBe('INVALID_NAME');
    expect(codeOf(() => createTag(fixture(), { parentId: null, name: '字'.repeat(51) }, newId))).toBe('INVALID_NAME');
    expect(codeOf(() => createTag(fixture(), { parentId: null, name: 'a/b' }, newId))).toBe('INVALID_NAME');
  });

  it('上级不存在时拒绝', () => {
    expect(codeOf(() => createTag(fixture(), { parentId: 'nope', name: 'x' }, newId))).toBe('NOT_FOUND');
  });
});

describe('renameTag', () => {
  it('改名后整棵子树的路径随之变化', () => {
    const next = renameTag(fixture(), 'dev', '研发');
    expect(paths(next)).toEqual(['软件', '软件/研发', '软件/研发/初期', '网络搜索']);
  });

  it('改成自己的原名是允许的', () => {
    expect(paths(renameTag(fixture(), 'dev', '软件开发'))).toEqual(paths(fixture()));
  });

  it('同级重名、名称非法、节点不存在时拒绝', () => {
    expect(codeOf(() => renameTag(fixture(), 'web', '软件'))).toBe('DUPLICATE_SIBLING');
    expect(codeOf(() => renameTag(fixture(), 'web', ''))).toBe('INVALID_NAME');
    expect(codeOf(() => renameTag(fixture(), 'nope', 'x'))).toBe('NOT_FOUND');
  });
});

describe('moveTag', () => {
  it('换上级后子树跟着走，也可以移到顶层', () => {
    expect(tagPathMap(moveTag(fixture(), 'web', 'soft')).get('web')).toBe('软件/网络搜索');
    expect(tagPathMap(moveTag(fixture(), 'early', null)).get('early')).toBe('初期');
  });

  it('移到原来的位置是无操作', () => {
    expect(moveTag(fixture(), 'web', null)).toEqual(fixture());
  });

  it('不能移到自己或自己的后代下', () => {
    expect(codeOf(() => moveTag(fixture(), 'soft', 'early'))).toBe('MOVE_INTO_DESCENDANT');
    expect(codeOf(() => moveTag(fixture(), 'soft', 'soft'))).toBe('MOVE_INTO_DESCENDANT');
  });

  it('目标同级重名时拒绝', () => {
    const dup: TagNode[] = [
      { id: 'p', name: 'P', children: [{ id: 'c1', name: 'A', children: [] }] },
      { id: 'q', name: 'Q', children: [{ id: 'c2', name: 'A', children: [] }] },
    ];
    expect(codeOf(() => moveTag(dup, 'c2', 'p'))).toBe('DUPLICATE_SIBLING');
  });
});

describe('mergeTag', () => {
  it('源标签消失，子标签并入目标', () => {
    const { tags, mergedInto } = mergeTag(fixture(), 'dev', 'web');
    expect(ids(tags)).toEqual(['soft', 'web', 'early']);
    expect(tagPathMap(tags).get('early')).toBe('网络搜索/初期');
    expect(mergedInto.get('dev')).toBe('web');
  });

  it('目标下有同名子标签时递归合并', () => {
    const tree: TagNode[] = [
      { id: 'A', name: 'A', children: [{ id: 'X', name: 'x', children: [] }, { id: 'Y', name: 'y', children: [] }] },
      { id: 'B', name: 'B', children: [{ id: 'X2', name: 'x', children: [] }] },
    ];
    const { tags, mergedInto } = mergeTag(tree, 'A', 'B');
    expect(ids(tags)).toEqual(['B', 'X2', 'Y']);
    expect(mergedInto.get('X')).toBe('X2');
  });

  it('源与目标相同或不存在时拒绝', () => {
    expect(codeOf(() => mergeTag(fixture(), 'web', 'web'))).toBe('SAME_NODE');
    expect(codeOf(() => mergeTag(fixture(), 'nope', 'web'))).toBe('NOT_FOUND');
    expect(codeOf(() => mergeTag(fixture(), 'web', 'nope'))).toBe('NOT_FOUND');
  });

  it('不能合并到自己的下级里：否则移除源标签时会连同目标一起删掉', () => {
    expect(codeOf(() => mergeTag(fixture(), 'soft', 'dev'))).toBe('MERGE_INTO_DESCENDANT');
    expect(codeOf(() => mergeTag(fixture(), 'soft', 'early'))).toBe('MERGE_INTO_DESCENDANT');
  });
});

describe('deleteTag', () => {
  it('删除叶子节点', () => {
    expect(ids(deleteTag(fixture(), 'web'))).toEqual(['soft', 'dev', 'early']);
  });

  it('有子标签时必须显式级联', () => {
    expect(codeOf(() => deleteTag(fixture(), 'soft'))).toBe('HAS_CHILDREN');
    expect(ids(deleteTag(fixture(), 'soft', true))).toEqual(['web']);
  });

  it('节点不存在时拒绝', () => {
    expect(codeOf(() => deleteTag(fixture(), 'nope'))).toBe('NOT_FOUND');
  });
});

describe('ensureTagPaths', () => {
  it('按路径补建缺失的层级，已有的保持不动', () => {
    let n = 0;
    const next = ensureTagPaths(fixture(), ['软件/测试', '新顶级/子', '网络搜索'], () => `t${++n}`);
    expect(flattenTags(next).map((t) => `${t.node.id}:${t.path}`)).toEqual([
      'soft:软件',
      'dev:软件/软件开发',
      'early:软件/软件开发/初期',
      't1:软件/测试',
      'web:网络搜索',
      't2:新顶级',
      't3:新顶级/子',
    ]);
  });

  it('忽略空路径', () => {
    expect(ensureTagPaths(fixture(), ['', ' '], newId)).toEqual(fixture());
  });

  it('同级已存在大小写不同的同名标签时复用原节点，不重复创建', () => {
    let n = 0;
    const base = ensureTagPaths(fixture(), ['AI'], () => `b${++n}`);
    const next = ensureTagPaths(base, ['ai', 'ai/写作'], () => `t${++n}`);
    const topAi = next.filter((node) => node.name.toLowerCase() === 'ai');
    expect(topAi).toHaveLength(1);
    expect(topAi[0].name).toBe('AI');
    expect(topAi[0].children.map((c) => c.name)).toEqual(['写作']);
  });
});

describe('diffTrees / remapTags', () => {
  it('改名：旧路径映射到新路径，其余标签不受影响', () => {
    const before = fixture();
    const change = diffTrees(before, renameTag(before, 'dev', '研发'));
    expect([...change.changes]).toEqual([
      ['软件/软件开发', '软件/研发'],
      ['软件/软件开发/初期', '软件/研发/初期'],
    ]);
    expect(remapTags(['软件/软件开发/初期', '网络搜索'], change)).toEqual(['软件/研发/初期', '网络搜索']);
  });

  it('合并：源标签的文本改挂目标，重复的去掉', () => {
    const before = fixture();
    const { tags, mergedInto } = mergeTag(before, 'early', 'web');
    const change = diffTrees(before, tags, mergedInto);
    expect(change.changes.get('软件/软件开发/初期')).toBe('网络搜索');
    expect(remapTags(['软件/软件开发/初期', '网络搜索'], change)).toEqual(['网络搜索']);
  });

  it('级联删除：被删路径从文本上移除', () => {
    const before = fixture();
    const change = diffTrees(before, deleteTag(before, 'soft', true));
    expect(change.changes.get('软件/软件开发/初期')).toBeNull();
    expect(remapTags(['软件/软件开发/初期', '网络搜索'], change)).toEqual(['网络搜索']);
    expect(remapTags(['软件'], change)).toEqual([]);
  });
});

describe('不可变性', () => {
  it('所有操作都返回新树，不修改入参', () => {
    const t = fixture();
    const snapshot = JSON.stringify(t);
    createTag(t, { parentId: null, name: 'x' }, newId);
    renameTag(t, 'dev', '研发');
    moveTag(t, 'web', 'soft');
    mergeTag(t, 'dev', 'web');
    deleteTag(t, 'soft', true);
    ensureTagPaths(t, ['a/b'], newId);
    expect(JSON.stringify(t)).toBe(snapshot);
  });
});
