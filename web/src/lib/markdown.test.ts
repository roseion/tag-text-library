import { describe, expect, it } from 'vitest';
import { renderMarkdown } from './markdown.ts';

describe('renderMarkdown', () => {
  it('渲染标题、粗斜体、引用、代码块与带滚动容器的表格', () => {
    const src = [
      '# 一级标题',
      '',
      '**加粗** 与 *斜体*',
      '',
      '> 引用段',
      '',
      '```ts',
      'const a = 1;',
      '```',
      '',
      '| 列1 | 列2 |',
      '|---|---|',
      '| A | B |',
    ].join('\n');
    const html = renderMarkdown(src);
    expect(html).toContain('<h1>一级标题</h1>');
    expect(html).toContain('<strong>加粗</strong>');
    expect(html).toContain('<em>斜体</em>');
    expect(html).toContain('<blockquote>');
    expect(html).toContain('<pre><code class="language-ts">const a = 1;\n</code></pre>');
    expect(html).toContain('<div class="md-table-wrap"><table>');
    expect(html).toContain('</table>\n</div>');
  });

  it('渲染只读任务清单', () => {
    const html = renderMarkdown('- [ ] 待办项\n- [x] 已完成项');
    expect(html).toContain('class="md-task-item"');
    expect(html).toContain('<input type="checkbox" class="md-task-box" disabled>待办项');
    expect(html).toContain('<input type="checkbox" class="md-task-box" disabled checked>已完成项');
  });

  it('保留提示词尖括号标签并防御 XSS 与危险链接协议', () => {
    const src = [
      '<role>架构师</role>',
      '<script>alert(1)</script>',
      '<img src=x onerror=alert(1)>',
      '[危险链接](javascript:alert(1))',
      '[安全链接](https://example.com/docs)',
    ].join('\n');
    const html = renderMarkdown(src);
    expect(html).toContain('&lt;role&gt;架构师&lt;/role&gt;');
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<img');
    expect(html).not.toContain('href="javascript:');
    expect(html).toContain('[危险链接](javascript:alert(1))');
    expect(html).toContain('href="https://example.com/docs"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
  });
});
