import { describe, expect, it } from 'vitest';
import { splitPastedBlocks } from './paste.ts';

describe('splitPastedBlocks', () => {
  it('按空行拆成多段，段内的单个换行保留', () => {
    expect(splitPastedBlocks('第一段\n第二行\n\n第二段')).toEqual([
      { title: '', body: '第一段\n第二行' },
      { title: '', body: '第二段' },
    ]);
  });

  it('兼容 Windows 换行，并忽略首尾和多余的空行', () => {
    expect(splitPastedBlocks('\r\n\r\n只有一段\r\n\r\n\r\n')).toEqual([{ title: '', body: '只有一段' }]);
    expect(splitPastedBlocks('')).toEqual([]);
  });

  it('选择“第一行作为标题”时，第一行是标题，其余是正文', () => {
    expect(splitPastedBlocks('写周报\n把下面的事项整理成周报\n\n一句话提示', true)).toEqual([
      { title: '写周报', body: '把下面的事项整理成周报' },
      { title: '一句话提示', body: '' },
    ]);
  });
});
