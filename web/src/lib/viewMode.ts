export type TextLayout = 'list' | 'card';

export const TEXT_LAYOUT_KEY = 'taglib.textLayout';

/** 解析本地保存的文本展示模式；无记录或异常值一律回退默认的列表模式。 */
export function parseTextLayout(raw: string | null | undefined): TextLayout {
  return raw === 'card' ? 'card' : 'list';
}

/** 折叠多余空白并按上限截断正文，用于列表或卡片预览。 */
export function textSnippet(body: string, max: number): string {
  const text = body.replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max)}…` : text;
}
