import { describe, expect, it } from 'vitest';
import { parseTextFile, serializeTextFile } from '../src/storage/frontmatter.ts';

describe('parseTextFile', () => {
  it('解析头部与正文', () => {
    expect(parseTextFile('---\nid: a\ntitle: 标题\n---\n正文')).toEqual({
      meta: { id: 'a', title: '标题' },
      body: '正文',
      hasFrontmatter: true,
    });
  });

  it('没有头部时整篇都是正文', () => {
    expect(parseTextFile('没有头部\n第二行')).toEqual({ meta: {}, body: '没有头部\n第二行', hasFrontmatter: false });
  });

  it('正文逐字节保留：CRLF、末尾换行、空正文', () => {
    expect(parseTextFile('---\r\nid: a\r\n---\r\n正文1\r\n正文2').body).toBe('正文1\r\n正文2');
    expect(parseTextFile('---\nid: a\n---\nabc\n').body).toBe('abc\n');
    expect(parseTextFile('---\nid: a\n---\n').body).toBe('');
    expect(parseTextFile('---\nid: a\n---').body).toBe('');
  });

  it('正文里出现 --- 行不受影响', () => {
    expect(parseTextFile('---\nid: a\n---\n上\n---\n下').body).toBe('上\n---\n下');
  });

  it('头部不是合法 YAML 时按无头部处理', () => {
    expect(parseTextFile('---\nid: [未闭合\n---\n正文')).toMatchObject({
      hasFrontmatter: false,
      body: '---\nid: [未闭合\n---\n正文',
    });
  });

  it('容忍 UTF-8 BOM', () => {
    expect(parseTextFile('\uFEFF---\nid: a\n---\n正文')).toMatchObject({ hasFrontmatter: true, body: '正文' });
  });
});

describe('serializeTextFile', () => {
  it('字段顺序固定，列表逐行缩进', () => {
    expect(serializeTextFile({ id: 'a', tags: ['x', 'y'] }, '正文')).toBe('---\nid: a\ntags:\n  - x\n  - y\n---\n正文');
  });

  it('往返后正文不变', () => {
    for (const body of ['', '\n', 'abc', 'a\r\nb\r\n', '---\n分隔\n---', '  缩进  ']) {
      expect(parseTextFile(serializeTextFile({ id: 'a' }, body)).body).toBe(body);
    }
  });

  it('多行备注（含冒号与 --- 分隔线）往返后完整还原且正文逐字节不变', () => {
    const note = '适用场景：发版前核对\n---\n注意：不要删除占位符';
    const body = '正文第一行\r\n正文第二行\r\n';
    const parsed = parseTextFile(serializeTextFile({ id: 'a', note }, body));
    expect(parsed.hasFrontmatter).toBe(true);
    expect(parsed.meta.note).toBe(note);
    expect(parsed.body).toBe(body);
  });
});
