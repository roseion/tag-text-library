const pad = (value: number): string => String(value).padStart(2, '0');

/** 把 ISO 时间显示成本地时间的“年-月-日 时:分”；没有或无效时返回空字符串。 */
export function formatDateTime(iso: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
