import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { writeTextAtomic } from './fs.ts';
import { HISTORY_DIR } from './libraryDir.ts';

const MANIFEST = 'manifest.json';
const KEEP = 20;

export interface HistoryEntry {
  /** 相对库文件夹的路径，统一用 / 分隔 */
  file: string;
  /** modify：改动前已存在，有备份；create：本次操作新建，撤销时删除 */
  action: 'modify' | 'create';
  backup: string | null;
}

export interface Snapshot {
  label: string;
  createdAt: string;
  undone: boolean;
  entries: HistoryEntry[];
  dir: string;
}

const toPosix = (value: string): string => value.split(path.sep).join('/');

type Manifest = Pick<Snapshot, 'label' | 'createdAt' | 'undone' | 'entries'>;

const writeManifest = (dir: string, manifest: Manifest): void => {
  writeTextAtomic(path.join(dir, MANIFEST), `${JSON.stringify(manifest, null, 2)}\n`);
};

/** 一次操作开始时登记将要改动的文件；出错时整体回滚，成功后留下可撤销的快照。 */
export class SnapshotWriter {
  private readonly entries = new Map<string, HistoryEntry>();
  private readonly dir: string;

  constructor(
    private readonly libraryDir: string,
    private readonly label: string,
  ) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    this.dir = path.join(libraryDir, HISTORY_DIR, `${stamp}-${randomBytes(3).toString('hex')}`);
  }

  /** 在改动一个文件之前调用：已存在就先备份，不存在则记为本次新建。同一个文件只登记一次。 */
  track(file: string): void {
    const rel = toPosix(path.relative(this.libraryDir, file));
    if (this.entries.has(rel)) return;
    if (fs.existsSync(file)) {
      fs.mkdirSync(this.dir, { recursive: true });
      const backup = `b${this.entries.size}`;
      fs.copyFileSync(file, path.join(this.dir, backup));
      this.entries.set(rel, { file: rel, action: 'modify', backup });
    } else {
      this.entries.set(rel, { file: rel, action: 'create', backup: null });
    }
  }

  commit(): void {
    fs.mkdirSync(this.dir, { recursive: true });
    writeManifest(this.dir, {
      label: this.label,
      createdAt: new Date().toISOString(),
      undone: false,
      entries: [...this.entries.values()],
    });
    pruneHistory(path.dirname(this.dir), KEEP);
  }

  /** 把已登记的文件恢复原状，并丢掉这次快照。 */
  rollback(): void {
    for (const entry of this.entries.values()) {
      const target = path.join(this.libraryDir, ...entry.file.split('/'));
      if (entry.action === 'modify' && entry.backup !== null) {
        fs.copyFileSync(path.join(this.dir, entry.backup), target);
      } else {
        fs.rmSync(target, { force: true });
      }
    }
    fs.rmSync(this.dir, { recursive: true, force: true });
  }
}

/** 最近一次操作留下的、尚未撤销的快照。只认最新的一步。 */
export function loadLatestSnapshot(libraryDir: string): Snapshot | null {
  const root = path.join(libraryDir, HISTORY_DIR);
  if (!fs.existsSync(root)) return null;
  const latest = fs
    .readdirSync(root)
    .filter((name) => fs.statSync(path.join(root, name)).isDirectory())
    .sort()
    .at(-1);
  if (!latest) return null;
  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(path.join(root, latest, MANIFEST), 'utf8'));
    if (typeof parsed !== 'object' || parsed === null) return null;
    const manifest = parsed as { label?: unknown; createdAt?: unknown; undone?: unknown; entries?: unknown };
    if (manifest.undone !== false || !Array.isArray(manifest.entries)) return null;
    return {
      label: typeof manifest.label === 'string' ? manifest.label : '上一步操作',
      createdAt: typeof manifest.createdAt === 'string' ? manifest.createdAt : '',
      undone: false,
      entries: manifest.entries as HistoryEntry[],
      dir: path.join(root, latest),
    };
  } catch {
    return null;
  }
}

/** 恢复快照并把标记为已撤销，避免同一快照被恢复第二次。 */
export function applySnapshot(libraryDir: string, snapshot: Snapshot): void {
  for (const entry of snapshot.entries) {
    const target = path.join(libraryDir, ...entry.file.split('/'));
    if (entry.action === 'modify' && entry.backup !== null) {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.copyFileSync(path.join(snapshot.dir, entry.backup), target);
    } else {
      fs.rmSync(target, { force: true });
    }
  }
  const { dir, ...rest } = snapshot;
  writeManifest(dir, { ...rest, undone: true });
}

/**
 * 文本被删除后，把它从最近一次可撤销的快照里拿掉：否则撤销更早的操作时，
 * 会把已经删掉的文件原样恢复回来。拿掉后快照里什么都不剩，这份快照就作废。
 * removed 是相对库文件夹的路径（统一用 / 分隔）。
 */
export function forgetFiles(libraryDir: string, removed: readonly string[]): void {
  const snapshot = loadLatestSnapshot(libraryDir);
  if (!snapshot) return;
  const kept = snapshot.entries.filter((entry) => !removed.includes(entry.file));
  if (kept.length === snapshot.entries.length) return;
  const { dir, ...rest } = snapshot;
  if (kept.length > 0) {
    for (const entry of snapshot.entries) {
      if (!kept.includes(entry) && entry.backup !== null) fs.rmSync(path.join(dir, entry.backup), { force: true });
    }
  }
  writeManifest(dir, { ...rest, entries: kept, undone: kept.length === 0 });
}

/** 只保留最近 keep 个快照目录。 */
export function pruneHistory(historyDir: string, keep = KEEP): void {
  if (!fs.existsSync(historyDir)) return;
  const dirs = fs
    .readdirSync(historyDir)
    .filter((name) => fs.statSync(path.join(historyDir, name)).isDirectory())
    .sort();
  for (const name of dirs.slice(0, Math.max(0, dirs.length - keep))) {
    fs.rmSync(path.join(historyDir, name), { recursive: true, force: true });
  }
}
