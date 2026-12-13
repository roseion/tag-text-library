import { describe, expect, it } from 'vitest';
import type { TagInfo, TagNode } from '@shared/types.ts';
import { editorProblem, inTreeOrder, pickerRows, textPatch } from './editor.ts';

const node = (id: string, name: string, children: TagNode[] = []): TagNode => ({ id, name, children });

const tree = [
  node('soft', '软件', [node('dev', '软件开发', [node('early', '初期'), node('test', '测试')])]),
  node('office', '办公', [node('write', '写作')]),
];

/** 把行列表压成便于比对的字符串：缩进表示层级，+ 表示这一行是展开的。 */
const outline = (selected: string[], opened: string[] = []): string[] =>
  pickerRows(tree, new Set(selected), new Set(opened)).map(
    (row) => `${'  '.repeat(row.depth)}${row.name}${row.expanded ? '+' : ''}`,
  );

describe('pickerRows', () => {
  it('没选任何标签时只显示顶层', () => {
    expect(outline([])).toEqual(['软件', '办公']);
  });

  it('勾选父级后展开它的下级供勾选', () => {
    expect(outline(['soft'])).toEqual(['软件+', '  软件开发', '办公']);
  });

  it('只勾选下级时，从顶层到它的分支一路展开', () => {
    expect(outline(['early'])).toEqual(['软件+', '  软件开发+', '    初期', '    测试', '办公']);
  });

  it('取消勾选父级后，只要下级还有选中的，分支保持展开', () => {
    expect(outline(['soft', 'test'])).toEqual(['软件+', '  软件开发+', '    初期', '    测试', '办公']);
    expect(outline(['test'])).toEqual(['软件+', '  软件开发+', '    初期', '    测试', '办公']);
  });

  it('手动展开的分支即使没有选中项也展开', () => {
    expect(outline([], ['office'])).toEqual(['软件', '办公+', '  写作']);
  });

  it('没有下级的标签不会展开', () => {
    const rows = pickerRows(tree, new Set(['write']), new Set());
    expect(rows.find((row) => row.id === 'write')).toMatchObject({ hasChildren: false, expanded: false, locked: false });
  });

  it('分支里有选中项时不能折叠，免得选了的标签被藏起来；手动展开的可以收回', () => {
    const byId = (selected: string[]) =>
      Object.fromEntries(pickerRows(tree, new Set(selected), new Set(['office'])).map((row) => [row.id, row]));
    expect(byId(['test'])).toMatchObject({ soft: { locked: true }, dev: { locked: true }, office: { expanded: true, locked: false } });
    expect(byId([])).toMatchObject({ soft: { locked: false }, office: { expanded: true, locked: false } });
  });
});

describe('editorProblem', () => {
  it('标题为空、没有标签时给出对应提示；都满足时没有问题', () => {
    expect(editorProblem({ title: '  ', tags: [] })).toBe('请填写标题');
    expect(editorProblem({ title: '标题', tags: [] })).toBe('至少选择一个标签');
    expect(editorProblem({ title: '标题', tags: ['软件'] })).toBeNull();
  });
});

describe('textPatch', () => {
  const original = { title: '旧标题', body: '第一行\n第二行\n', tags: ['软件', '办公'], source: 'https://x' };
  const draft = { ...original, source: original.source };

  it('没有改动时返回 null', () => {
    expect(textPatch(original, draft)).toBeNull();
  });

  it('只提交真正改动的字段', () => {
    expect(textPatch(original, { ...draft, title: '新标题' })).toEqual({ title: '新标题' });
    expect(textPatch(original, { ...draft, body: '改过的正文' })).toEqual({ body: '改过的正文' });
    expect(textPatch(original, { ...draft, tags: ['软件'] })).toEqual({ tags: ['软件'] });
    expect(textPatch(original, { ...draft, source: 'https://y' })).toEqual({ source: 'https://y' });
  });

  it('标题两端的空白、标签的先后顺序都不算改动', () => {
    expect(textPatch(original, { ...draft, title: '  旧标题 ' })).toBeNull();
    expect(textPatch(original, { ...draft, tags: ['办公', '软件'] })).toBeNull();
  });

  it('来源清空时提交 null', () => {
    expect(textPatch(original, { ...draft, source: '   ' })).toEqual({ source: null });
  });

  it('正文没动就不提交正文：浏览器会把 Windows 换行读成 \\n，不能因此改写文件', () => {
    const crlf = { ...original, body: '第一行\r\n第二行\r\n' };
    expect(textPatch(crlf, { ...draft, body: '第一行\n第二行\n' })).toBeNull();
  });

  it('正文改过之后仍保持文件原有的换行风格', () => {
    const crlf = { ...original, body: '第一行\r\n第二行\r\n' };
    expect(textPatch(crlf, { ...draft, body: '第一行\n改过的\n' })).toEqual({ body: '第一行\r\n改过的\r\n' });
    expect(textPatch(original, { ...draft, body: '第一行\n改过的\n' })).toEqual({ body: '第一行\n改过的\n' });
  });
});

describe('inTreeOrder', () => {
  const infos: TagInfo[] = [
    { id: 'soft', name: '软件', parentId: null, path: '软件', depth: 0, directCount: 0, subtreeCount: 0 },
    { id: 'dev', name: '软件开发', parentId: 'soft', path: '软件/软件开发', depth: 1, directCount: 0, subtreeCount: 0 },
    { id: 'office', name: '办公', parentId: null, path: '办公', depth: 0, directCount: 0, subtreeCount: 0 },
  ];

  it('按标签树的先后排列，不在树里的排在最后', () => {
    expect(inTreeOrder(['旧标签', '办公', '软件/软件开发', '软件'], infos)).toEqual(['软件', '软件/软件开发', '办公', '旧标签']);
  });
});
