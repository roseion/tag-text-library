const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;
const MAX_LENGTH = 80;

/** 把标题变成 Windows 上合法的文件名（不含扩展名）。 */
export function sanitizeFilename(title: string): string {
  const cleaned = title
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .replace(/[. ]+$/g, '');
  const limited = Array.from(cleaned).slice(0, MAX_LENGTH).join('').replace(/[. ]+$/g, '');
  if (!limited) return '未命名';
  return WINDOWS_RESERVED.test(limited) ? `_${limited}` : limited;
}

/** 在已被占用的文件名里找出不冲突的一个，重名时在扩展名前追加 ` (2)`、` (3)`。 */
export function uniqueFilename(name: string, taken: Iterable<string>): string {
  const used = new Set(Array.from(taken, (item) => item.toLowerCase()));
  if (!used.has(name.toLowerCase())) return name;
  const dot = name.lastIndexOf('.');
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : '';
  for (let n = 2; ; n++) {
    const candidate = `${stem} (${n})${ext}`;
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
}
