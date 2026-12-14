export const THEME_MODE_KEY = 'taglib.themeMode';
export const LIGHT_SKIN_KEY = 'taglib.lightSkin';
export const DARK_SKIN_KEY = 'taglib.darkSkin';

export type ThemeMode = 'system' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';
export type LightSkin = 'celadon' | 'parchment' | 'mist';
export type DarkSkin = 'pine' | 'espresso' | 'obsidian';
export type SkinId = LightSkin | DarkSkin;

export interface SkinOption {
  id: SkinId;
  theme: ResolvedTheme;
  name: string;
  desc: string;
  preview: {
    bg: string;
    surface: string;
    accent: string;
    ink: string;
  };
}

export const LIGHT_SKINS: readonly SkinOption[] = [
  {
    id: 'celadon',
    theme: 'light',
    name: '青瓷纸白',
    desc: '冷调纸白配松石青绿，干净理性',
    preview: { bg: '#eef1f1', surface: '#ffffff', accent: '#0e7c6b', ink: '#1b2426' },
  },
  {
    id: 'parchment',
    theme: 'light',
    name: '暖纸书墨',
    desc: '护眼米白书页配陶土棕，久读不累',
    preview: { bg: '#f1ebe0', surface: '#fbf8f2', accent: '#a6542b', ink: '#29221b' },
  },
  {
    id: 'mist',
    theme: 'light',
    name: '晴空雾蓝',
    desc: '清透冷灰白配效率钴蓝，利落现代',
    preview: { bg: '#ecf0f6', surface: '#ffffff', accent: '#2563eb', ink: '#172030' },
  },
];

export const DARK_SKINS: readonly SkinOption[] = [
  {
    id: 'pine',
    theme: 'dark',
    name: '松烟墨夜',
    desc: '深青炭灰配柔亮松石绿，沉静耐看',
    preview: { bg: '#101716', surface: '#172120', accent: '#2dd4bf', ink: '#e5efed' },
  },
  {
    id: 'espresso',
    theme: 'dark',
    name: '暖炭咖啡',
    desc: '温润深褐炭配琥珀金，夜间护眼不发冷',
    preview: { bg: '#151210', surface: '#1f1a17', accent: '#e5a44f', ink: '#efe8e0' },
  },
  {
    id: 'obsidian',
    theme: 'dark',
    name: '极夜曜黑',
    desc: '高对比午夜石墨配天蓝，代码质感',
    preview: { bg: '#0d1117', surface: '#161b22', accent: '#58a6ff', ink: '#e6edf3' },
  },
];

export function parseThemeMode(raw: string | null | undefined): ThemeMode {
  if (raw === 'light' || raw === 'dark' || raw === 'system') return raw;
  return 'system';
}

export function parseLightSkin(raw: string | null | undefined): LightSkin {
  if (raw === 'celadon' || raw === 'parchment' || raw === 'mist') return raw;
  return 'celadon';
}

export function parseDarkSkin(raw: string | null | undefined): DarkSkin {
  if (raw === 'pine' || raw === 'espresso' || raw === 'obsidian') return raw;
  return 'pine';
}

export function resolveTheme(mode: ThemeMode, systemDark: boolean): ResolvedTheme {
  if (mode === 'light' || mode === 'dark') return mode;
  return systemDark ? 'dark' : 'light';
}

export function resolveSkin(theme: ResolvedTheme, lightSkin: LightSkin, darkSkin: DarkSkin): SkinId {
  return theme === 'dark' ? darkSkin : lightSkin;
}
