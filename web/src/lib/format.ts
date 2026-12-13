const pad = (value: number): string => String(value).padStart(2, '0');

/** 把 ISO 时间显示成本地时间的“年-月-日 时:分”；没有或无效时返回空字符串。 */
export function formatDateTime(iso: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

const SIZE_UNITS = ['KB', 'MB', 'GB'];

/** 文件大小：不足 1KB 用字节，之后保留一位小数（去掉末尾的 0）。 */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < SIZE_UNITS.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${Number(value.toFixed(1))} ${SIZE_UNITS[unit]}`;
}
