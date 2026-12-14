import { describe, expect, it } from 'vitest';
import { parseTextLayout, textSnippet } from './viewMode.ts';

describe('parseTextLayout', () => {
  it('识别 card 与 list，其余回退默认 list', () => {
    expect(parseTextLayout('card')).toBe('card');
    expect(parseTextLayout('list')).toBe('list');
    expect(parseTextLayout(null)).toBe('list');
    expect(parseTextLayout(undefined)).toBe('list');
    expect(parseTextLayout('')).toBe('list');
    expect(parseTextLayout('grid')).toBe('list');
  });
});

describe('textSnippet', () => {
  it('折叠空白并处理空文本', () => {
    expect(textSnippet('   \n\t  ', 20)).toBe('');
    expect(textSnippet('第一行\n\n  第二行\t第三行', 50)).toBe('第一行 第二行 第三行');
  });

  it('刚好等于上限不截断，超出上限截断并追加省略号', () => {
    expect(textSnippet('abcde', 5)).toBe('abcde');
    expect(textSnippet('abcdef', 5)).toBe('abcde…');
  });
});
