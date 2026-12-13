import fs from 'node:fs';
import path from 'node:path';

/** 先写临时文件再改名，避免写到一半时留下残缺的文件。目标被别的程序占用、改不了名时退回直接覆盖。 */
export function writeTextAtomic(target: string, content: string): void {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const tmp = `${target}.tmp`;
  try {
    fs.writeFileSync(tmp, content, 'utf8');
    fs.renameSync(tmp, target);
  } catch (error) {
    try {
      fs.rmSync(tmp, { force: true });
    } catch {
      // 临时文件本来就没写出来，忽略
    }
    if (!fs.existsSync(target)) throw error;
    fs.writeFileSync(target, content, 'utf8');
  }
}
