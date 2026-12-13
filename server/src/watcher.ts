import path from 'node:path';
import chokidar, { type FSWatcher } from 'chokidar';
import type { LibraryMeta } from '../../shared/types.ts';

// 软删除和快照目录里的进进出出不用通知界面；.tmp 是写入过程中的临时文件
const IGNORED = [/(^|[/\\])\.(trash|history)([/\\]|$)/, /\.tmp$/];

const asKey = (target: string): string => path.resolve(target).split(path.sep).join('/').toLowerCase();

/** 监听各个库文件夹；文件一变就（防抖后）告诉外界哪个库变了。应用自己的写入和外部编辑都走这里。 */
export class LibraryWatcher {
  private readonly watcher: FSWatcher;
  private readonly dirs = new Map<string, { id: string; raw: string }>();
  private readonly pending = new Set<string>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private closed = false;

  constructor(
    private readonly onChange: (libraryId: string) => void,
    private readonly debounceMs = 200,
  ) {
    this.watcher = chokidar.watch([], {
      ignoreInitial: true,
      depth: 1,
      ignored: IGNORED,
      awaitWriteFinish: { stabilityThreshold: 120 },
    });
    this.watcher.on('all', (_event, file) => this.enqueue(file));
  }

  /** 让监听范围与当前的库列表保持一致。 */
  sync(libraries: LibraryMeta[]): void {
    const wanted = new Map(libraries.map((library) => [asKey(library.path), { id: library.id, raw: library.path }]));
    for (const key of [...this.dirs.keys()]) {
      if (!wanted.has(key)) {
        this.watcher.unwatch(this.dirs.get(key)!.raw);
        this.dirs.delete(key);
      }
    }
    for (const [key, value] of wanted) {
      if (!this.dirs.has(key)) {
        this.dirs.set(key, value);
        this.watcher.add(value.raw);
      }
    }
  }

  close(): void {
    this.closed = true;
    if (this.timer) clearTimeout(this.timer);
    this.watcher.close();
  }

  private enqueue(file: string): void {
    if (this.closed || typeof file !== 'string') return;
    const key = asKey(file);
    for (const [dir, value] of this.dirs) {
      if (key === dir || key.startsWith(`${dir}/`)) {
        this.pending.add(value.id);
        this.schedule();
        return;
      }
    }
  }

  private schedule(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      const ids = [...this.pending];
      this.pending.clear();
      for (const id of ids) this.onChange(id);
    }, this.debounceMs);
  }
}
