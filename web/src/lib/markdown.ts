import MarkdownIt from 'markdown-it';

const md = new MarkdownIt({
  html: false,
  linkify: true,
  breaks: true,
});

// 严格限制允许的链接协议，拦截 javascript: / vbscript: / data: 等危险协议
const SAFE_PROTOCOL = /^(https?:|mailto:)/i;
md.validateLink = (url: string): boolean => {
  const clean = url.trim();
  if (!clean) return false;
  if (SAFE_PROTOCOL.test(clean)) return true;
  // 不含协议冒号的相对路径或页内锚点允许通过
  return !/^[a-z][a-z0-9+.-]*:/i.test(clean);
};

// 外链统一在新标签页安全打开
const defaultLinkOpen = md.renderer.rules.link_open;
md.renderer.rules.link_open = (tokens, idx, options, env, self) => {
  const token = tokens[idx];
  const href = String(token.attrGet('href') ?? '');
  if (/^https?:\/\//i.test(href)) {
    token.attrSet('target', '_blank');
    token.attrSet('rel', 'noopener noreferrer');
  }
  return defaultLinkOpen ? defaultLinkOpen(tokens, idx, options, env, self) : self.renderToken(tokens, idx, options);
};

// 宽表格外包横向滚动容器，避免撑破抽屉布局
const defaultTableOpen = md.renderer.rules.table_open;
md.renderer.rules.table_open = (tokens, idx, options, env, self) => {
  const inner = defaultTableOpen ? defaultTableOpen(tokens, idx, options, env, self) : self.renderToken(tokens, idx, options);
  return `<div class="md-table-wrap">${inner}`;
};

const defaultTableClose = md.renderer.rules.table_close;
md.renderer.rules.table_close = (tokens, idx, options, env, self) => {
  const inner = defaultTableClose ? defaultTableClose(tokens, idx, options, env, self) : self.renderToken(tokens, idx, options);
  return `${inner}</div>`;
};

// 只读 GFM 任务清单（- [ ] / - [x]）：仅插入受控常量 HTML，不影响 html: false 的安全边界
md.core.ruler.after('inline', 'readonly_task_lists', (state) => {
  const tokens = state.tokens;
  for (let i = 0; i < tokens.length - 2; i += 1) {
    if (tokens[i].type !== 'list_item_open') continue;
    // 紧随 list_item_open 的通常是 paragraph_open -> inline
    let inlineIdx = i + 1;
    if (tokens[inlineIdx]?.type === 'paragraph_open') inlineIdx += 1;
    const inline = tokens[inlineIdx];
    if (!inline || inline.type !== 'inline' || !inline.children || inline.children.length === 0) continue;
    const first = inline.children[0];
    if (first.type !== 'text') continue;
    const match = first.content.match(/^\[([ xX])\]\s+/);
    if (!match) continue;

    first.content = first.content.slice(match[0].length);
    const checked = match[1].toLowerCase() === 'x';
    const box = new state.Token('html_inline', '', 0);
    box.content = checked
      ? '<input type="checkbox" class="md-task-box" disabled checked>'
      : '<input type="checkbox" class="md-task-box" disabled>';
    inline.children.unshift(box);
    tokens[i].attrJoin('class', 'md-task-item');
  }
});

/** 将 Markdown 正文渲染为只读安全 HTML（不修改原文，用于阅读预览）。 */
export function renderMarkdown(source: string): string {
  if (!source) return '';
  return md.render(source);
}
