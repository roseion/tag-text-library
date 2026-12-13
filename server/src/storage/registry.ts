import fs from 'node:fs';
import path from 'node:path';
import type { LibraryMeta } from '../../../shared/types.ts';
import { writeTextAtomic } from './fs.ts';
import { normalizeTextsDir } from './libraryDir.ts';

const registryFile = (dataRoot: string): string => path.join(dataRoot, 'libraries.json');

/** 读取库的登记表。文件不存在或内容损坏时当作空表，不让一个坏文件拖垮整个应用。 */
export function readRegistry(dataRoot: string): LibraryMeta[] {
  const target = registryFile(dataRoot);
  if (!fs.existsSync(target)) return [];
  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(target, 'utf8'));
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is LibraryMeta =>
          typeof item === 'object' && item !== null &&
          typeof (item as LibraryMeta).id === 'string' && typeof (item as LibraryMeta).path === 'string',
      )
      // 早先版本登记的库没有记文本目录，按默认的 texts 算；手改坏的值也在这里纠正
      .map((item) => ({ ...item, textsDir: normalizeTextsDir(item.textsDir) }));
  } catch {
    return [];
  }
}

export function writeRegistry(dataRoot: string, libraries: LibraryMeta[]): void {
  writeTextAtomic(registryFile(dataRoot), `${JSON.stringify(libraries, null, 2)}\n`);
}
