import YAML from 'yaml';

export interface ParsedTextFile {
  meta: Record<string, unknown>;
  body: string;
  hasFrontmatter: boolean;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** 解析带头部的 Markdown。首行与后面某一行都是 --- 才算有头部；正文按原样返回，不改动任何一个字节。 */
export function parseTextFile(content: string): ParsedTextFile {
  const text = content.startsWith('\uFEFF') ? content.slice(1) : content;
  const whole: ParsedTextFile = { meta: {}, body: text, hasFrontmatter: false };
  // 按行切分但保留每行自己的换行符，这样拼回正文时逐字节一致
  const lines = text.split(/(?<=\n)/);
  if (lines[0]?.trimEnd() !== '---') return whole;
  const end = lines.findIndex((line, index) => index > 0 && line.trimEnd() === '---');
  if (end === -1) return whole;
  try {
    const meta = YAML.parse(lines.slice(1, end).join(''));
    if (!isObject(meta)) return whole;
    return { meta, body: lines.slice(end + 1).join(''), hasFrontmatter: true };
  } catch {
    return whole;
  }
}

/** 头部字段按给定顺序逐行输出，长字符串不折行；正文原样接在后面。 */
export function serializeTextFile(meta: Record<string, unknown>, body: string): string {
  return `---\n${YAML.stringify(meta, { lineWidth: 0 })}---\n${body}`;
}
