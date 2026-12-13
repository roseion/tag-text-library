import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeTextAtomic } from './storage/fs.ts';

/** 项目根目录，即 server/src 的上两级。 */
export const projectRoot: string = fileURLToPath(new URL('../../..', import.meta.url));

export interface Settings {
  /** 所有库文件夹的存放位置 */
  dataRoot: string;
}

export const defaultDataRoot = (): string => path.join(projectRoot, 'data');
export const defaultSettingsFile = (): string => path.join(projectRoot, 'local-settings.json');

export function loadSettings(file: string): Settings {
  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
    const dataRoot = (parsed as { dataRoot?: unknown } | null)?.dataRoot;
    if (typeof dataRoot === 'string' && dataRoot.trim()) return { dataRoot: path.resolve(dataRoot) };
  } catch {
    // 没有设置文件时用默认位置
  }
  return { dataRoot: defaultDataRoot() };
}

export function saveSettings(file: string, settings: Settings): void {
  writeTextAtomic(file, `${JSON.stringify(settings, null, 2)}\n`);
}
