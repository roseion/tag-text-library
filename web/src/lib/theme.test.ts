import { describe, expect, it } from 'vitest';
import {
  DARK_SKINS,
  LIGHT_SKINS,
  parseDarkSkin,
  parseLightSkin,
  parseThemeMode,
  resolveSkin,
  resolveTheme,
} from './theme.ts';

describe('theme', () => {
  it('明暗各有 3 套皮肤定义', () => {
    expect(LIGHT_SKINS).toHaveLength(3);
    expect(DARK_SKINS).toHaveLength(3);
  });

  it('解析保存的主题模式与皮肤，异常值安全回退', () => {
    expect(parseThemeMode('light')).toBe('light');
    expect(parseThemeMode('dark')).toBe('dark');
    expect(parseThemeMode('system')).toBe('system');
    expect(parseThemeMode(null)).toBe('system');
    expect(parseThemeMode('unknown')).toBe('system');

    expect(parseLightSkin('parchment')).toBe('parchment');
    expect(parseLightSkin('mist')).toBe('mist');
    expect(parseLightSkin('pine')).toBe('celadon');

    expect(parseDarkSkin('espresso')).toBe('espresso');
    expect(parseDarkSkin('obsidian')).toBe('obsidian');
    expect(parseDarkSkin('celadon')).toBe('pine');
  });

  it('跟随系统与双记忆皮肤解析正确', () => {
    expect(resolveTheme('system', false)).toBe('light');
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');

    expect(resolveSkin('light', 'parchment', 'obsidian')).toBe('parchment');
    expect(resolveSkin('dark', 'parchment', 'obsidian')).toBe('obsidian');
  });
});
