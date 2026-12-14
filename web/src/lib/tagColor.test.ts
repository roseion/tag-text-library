import { describe, expect, it } from 'vitest';
import type { TagInfo } from '@shared/types.ts';
import { hueForPath, hueOf, swatch } from './tagColor.ts';

const info = (id: string, path: string, parentId: string | null, depth: number): TagInfo => ({
  id,
  name: path.split('/').at(-1)!,
  parentId,
  path,
  depth,
  directCount: 0,
  subtreeCount: 0,
});

const infos = [
  info('soft', '软件', null, 0),
  info('dev', '软件/软件开发', 'soft', 1),
  info('early', '软件/软件开发/初期', 'dev', 2),
  info('web', '网络搜索', null, 0),
];

describe('hueOf', () => {
  it('同一个 id 永远得到同一个色相', () => {
    expect(hueOf('tg_8Kd3jQ2mRz')).toBe(hueOf('tg_8Kd3jQ2mRz'));
  });

  it('色相在 0–359 之间，不同的 id 大多得到不同的色相', () => {
    const hues = new Set(Array.from({ length: 40 }, (_, i) => hueOf(`tg_${i}`)));
    for (const hue of hues) {
      expect(hue).toBeGreaterThanOrEqual(0);
      expect(hue).toBeLessThan(360);
    }
    expect(hues.size).toBeGreaterThan(30);
  });
});

describe('hueForPath', () => {
  it('标签取它顶层祖先的颜色', () => {
    expect(hueForPath('软件/软件开发/初期', infos)).toBe(hueOf('soft'));
    expect(hueForPath('软件', infos)).toBe(hueOf('soft'));
    expect(hueForPath('网络搜索', infos)).toBe(hueOf('web'));
  });

  it('树里没有的路径没有颜色', () => {
    expect(hueForPath('不存在', infos)).toBeNull();
  });
});

describe('swatch', () => {
  it('由色相派生出底色、文字色和实心色', () => {
    const colors = swatch(150);
    expect(colors.bg).toBe('hsl(150 55% 94%)');
    expect(colors.fg).toBe('hsl(150 45% 26%)');
    expect(colors.solid).toBe('hsl(150 50% 44%)');
  });

  it('深色模式下返回低饱和暗底与柔和亮字', () => {
    const darkColors = swatch(150, true);
    expect(darkColors.bg).toBe('hsl(150 34% 22%)');
    expect(darkColors.fg).toBe('hsl(150 70% 82%)');
    expect(darkColors.solid).toBe('hsl(150 52% 44%)');
  });
});
