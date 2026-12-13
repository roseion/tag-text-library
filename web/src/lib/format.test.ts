import { describe, expect, it } from 'vitest';
import { formatBytes, formatDateTime } from './format.ts';

describe('formatBytes', () => {
  it('不足 1KB 用字节，之后依次用 KB、MB，保留一位小数并去掉多余的 0', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1024)).toBe('1 KB');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(3 * 1024 * 1024 + 300 * 1024)).toBe('3.3 MB');
  });
});

describe('formatDateTime', () => {
  it('按本地时间显示到分钟', () => {
    expect(formatDateTime(new Date(2026, 11, 13, 9, 5).toISOString())).toBe('2026-12-13 09:05');
    expect(formatDateTime(new Date(2026, 0, 2, 23, 59).toISOString())).toBe('2026-01-02 23:59');
  });

  it('没有时间或时间无效时显示为空', () => {
    expect(formatDateTime(null)).toBe('');
    expect(formatDateTime('不是时间')).toBe('');
  });
});
