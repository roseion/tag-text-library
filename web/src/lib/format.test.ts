import { describe, expect, it } from 'vitest';
import { formatDateTime } from './format.ts';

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
