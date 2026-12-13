export interface PastedBlock {
  title: string;
  body: string;
}

/** 把粘贴进来的一大段文字按空行拆成多条文本；选择“第一行作为标题”时，每段的第一行是标题。 */
export function splitPastedBlocks(text: string, firstLineAsTitle = false): PastedBlock[] {
  const blocks = text
    .replace(/\r\n?/g, '\n')
    .split(/\n\s*\n/)
    .map((block) => block.trim())
    .filter(Boolean);
  if (!firstLineAsTitle) return blocks.map((body) => ({ title: '', body }));
  return blocks.map((block) => {
    const newline = block.indexOf('\n');
    if (newline === -1) return { title: block, body: '' };
    return { title: block.slice(0, newline).trim(), body: block.slice(newline + 1).trim() };
  });
}
