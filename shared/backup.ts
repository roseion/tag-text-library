import {
  BACKUP_FORMAT,
  BACKUP_VERSION,
  type BackupBundle,
  type BackupLibraryEntry,
  type BackupTextEntry,
  type LibraryMeta,
  type TagNode,
} from './types.ts';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** 递归统计标签树节点总数。 */
export function countTagNodes(tags: readonly TagNode[]): number {
  let total = 0;
  for (const node of tags) {
    total += 1 + countTagNodes(node.children);
  }
  return total;
}

/** 校验备份里的文本文件名：只允许单层 .md/.txt 文件，严禁路径穿越。 */
export function isSafeBackupFilename(file: string): boolean {
  if (typeof file !== 'string') return false;
  const trimmed = file.trim();
  if (!trimmed || trimmed !== file) return false;
  if (trimmed === '.' || trimmed === '..') return false;
  if (/[\\/:\0]/.test(trimmed) || trimmed.includes('..')) return false;
  return /\.(md|txt)$/i.test(trimmed);
}

function parseTagNodes(value: unknown, label: string): TagNode[] {
  if (!Array.isArray(value)) throw new Error(`${label}的标签树格式不合法`);
  return value.map((item) => {
    if (!isRecord(item) || typeof item.name !== 'string' || !item.name.trim()) {
      throw new Error(`${label}存在无效的标签节点`);
    }
    const id = typeof item.id === 'string' && item.id.trim() ? item.id.trim() : '';
    const children = item.children === undefined ? [] : parseTagNodes(item.children, label);
    return { id, name: item.name.trim(), children };
  });
}

function parseTextEntries(value: unknown, label: string): BackupTextEntry[] {
  if (!Array.isArray(value)) throw new Error(`${label}的文本列表格式不合法`);
  return value.map((item) => {
    if (!isRecord(item) || typeof item.file !== 'string' || typeof item.content !== 'string') {
      throw new Error(`${label}存在损坏的文本条目`);
    }
    if (!isSafeBackupFilename(item.file)) {
      throw new Error(`${label}包含不安全的文件名：${item.file}`);
    }
    return { file: item.file, content: item.content };
  });
}

/** 解析并严格校验备份包（接受 JSON 字符串或已解析对象）。 */
export function parseBackupBundle(raw: unknown): BackupBundle {
  let data: unknown = raw;
  if (typeof raw === 'string') {
    try {
      data = JSON.parse(raw);
    } catch {
      throw new Error('备份文件不是合法的 JSON');
    }
  }
  if (!isRecord(data)) throw new Error('备份文件内容格式不正确');
  if (data.format !== BACKUP_FORMAT) throw new Error('这不是标签文本库的备份文件');
  if (data.version !== BACKUP_VERSION) throw new Error(`不支持的备份版本：${String(data.version)}`);
  if (!Array.isArray(data.libraries)) throw new Error('备份文件缺少库列表');

  const libraries: BackupLibraryEntry[] = data.libraries.map((item, idx) => {
    const label = `第 ${idx + 1} 个库`;
    if (!isRecord(item) || typeof item.name !== 'string' || !item.name.trim()) {
      throw new Error(`${label}缺少有效的库名称`);
    }
    const name = item.name.trim();
    const id = typeof item.id === 'string' ? item.id.trim() : '';
    const createdAt = typeof item.createdAt === 'string' ? item.createdAt : '';
    const tags = parseTagNodes(item.tags ?? [], `库「${name}」`);
    const texts = parseTextEntries(item.texts ?? [], `库「${name}」`);
    return { id, name, createdAt, tags, texts };
  });

  const exportedAt = typeof data.exportedAt === 'string' ? data.exportedAt : '';
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt,
    libraries,
  };
}

/** 检测备份中的库是否与本机已有库冲突：优先匹配 ID，其次忽略大小写匹配库名。 */
export function findLibraryConflict(
  entry: Pick<BackupLibraryEntry, 'id' | 'name'>,
  existing: readonly LibraryMeta[],
): LibraryMeta | null {
  if (entry.id) {
    const byId = existing.find((lib) => lib.id === entry.id);
    if (byId) return byId;
  }
  const lower = entry.name.trim().toLowerCase();
  return existing.find((lib) => lib.name.trim().toLowerCase() === lower) ?? null;
}

/** 存为新库时避免与本机已有库重名。 */
export function uniqueLibraryName(baseName: string, existingNames: readonly string[]): string {
  const clean = baseName.trim() || '未命名库';
  const taken = new Set(existingNames.map((name) => name.trim().toLowerCase()));
  if (!taken.has(clean.toLowerCase())) return clean;
  const first = `${clean} (备份)`;
  if (!taken.has(first.toLowerCase())) return first;
  for (let i = 2; ; i += 1) {
    const candidate = `${clean} (备份 ${i})`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
}
