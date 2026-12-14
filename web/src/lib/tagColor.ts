import type { TagInfo } from '@shared/types.ts';

/** FNV-1a：把 id 稳定地映射成 0–359 的色相。同一个 id 永远是同一个颜色。 */
export function hueOf(id: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    hash ^= id.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash % 360;
}

/** 标签的颜色由它的顶层祖先决定：同一归属的标签同色，改名、搬家后颜色不变。 */
export function hueForPath(path: string, tagInfos: TagInfo[]): number | null {
  const byId = new Map(tagInfos.map((info) => [info.id, info] as const));
  let node: TagInfo | undefined = tagInfos.find((info) => info.path === path);
  if (!node) return null;
  const seen = new Set<string>();
  while (node.parentId !== null && !seen.has(node.id)) {
    seen.add(node.id);
    node = byId.get(node.parentId) ?? node;
  }
  return hueOf(node.id);
}

/** 由色相派生出三种可用的颜色：浅/暗底、对比字、实心。 */
export function swatch(hue: number, dark = false): { bg: string; fg: string; solid: string } {
  if (dark) {
    return {
      bg: `hsl(${hue} 34% 22%)`,
      fg: `hsl(${hue} 70% 82%)`,
      solid: `hsl(${hue} 52% 44%)`,
    };
  }
  return {
    bg: `hsl(${hue} 55% 94%)`,
    fg: `hsl(${hue} 45% 26%)`,
    solid: `hsl(${hue} 50% 44%)`,
  };
}
