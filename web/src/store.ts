import { computed, reactive } from 'vue';
import { filterTexts } from '@shared/filter.ts';
import {
  defaultFilter,
  type FilterState,
  type LibraryState,
  type LibrarySummary,
  type TagInfo,
  type TextInput,
  type TextRecord,
} from '@shared/types.ts';
import * as api from './api.ts';

export type View = 'libraries' | 'texts' | 'tags';

export interface Toast {
  id: number;
  kind: 'ok' | 'error';
  text: string;
}

export interface EditorState {
  open: boolean;
  mode: 'create' | 'edit';
  /** 编辑时是文本的 key */
  key: string;
  title: string;
  body: string;
  source: string;
  tags: string[];
  saving: boolean;
}

interface ConfirmRequest {
  title: string;
  message: string;
  okText: string;
  danger: boolean;
  resolve: (ok: boolean) => void;
}

const LAST_LIBRARY = 'taglib.lastLibrary';
const filterKey = (libraryId: string): string => `taglib.filter.${libraryId}`;

export const store = reactive({
  view: 'libraries' as View,
  libraries: [] as LibrarySummary[],
  state: null as LibraryState | null,
  filter: { ...defaultFilter } as FilterState,
  selection: [] as string[],
  toasts: [] as Toast[],
  editor: {
    open: false,
    mode: 'create',
    key: '',
    title: '',
    body: '',
    source: '',
    tags: [],
    saving: false,
  } as EditorState,
  importOpen: false,
  confirm: null as ConfirmRequest | null,
});

// ---------- 派生数据 ----------

export const tagInfos = computed<TagInfo[]>(() => store.state?.tagInfos ?? []);
export const allTexts = computed<TextRecord[]>(() => store.state?.texts ?? []);
export const visibleTexts = computed<TextRecord[]>(() => filterTexts(allTexts.value, tagInfos.value, store.filter));

// ---------- 提示与确认 ----------

let toastSeq = 0;

export function toast(kind: 'ok' | 'error', text: string): void {
  const id = ++toastSeq;
  store.toasts.push({ id, kind, text });
  window.setTimeout(() => {
    store.toasts = store.toasts.filter((item) => item.id !== id);
  }, kind === 'ok' ? 2200 : 6000);
}

export const describeError = (error: unknown): string => (error instanceof Error ? error.message : '操作失败，请重试');

export function confirm(options: { title: string; message?: string; okText?: string; danger?: boolean }): Promise<boolean> {
  return new Promise((resolve) => {
    store.confirm = {
      title: options.title,
      message: options.message ?? '',
      okText: options.okText ?? '确定',
      danger: options.danger ?? false,
      resolve,
    };
  });
}

export function resolveConfirm(ok: boolean): void {
  const current = store.confirm;
  store.confirm = null;
  current?.resolve(ok);
}

// ---------- 库与视图 ----------

export async function loadLibraries(): Promise<void> {
  store.libraries = await api.listLibraries();
}

export async function refreshState(): Promise<void> {
  if (!store.state) return;
  store.state = await api.getState(store.state.library.id);
  store.selection = store.selection.filter((key) => store.state!.texts.some((text) => text.key === key));
}

export async function openLibrary(id: string): Promise<void> {
  store.state = await api.getState(id);
  const saved = window.localStorage.getItem(filterKey(id));
  store.filter = { ...defaultFilter, ...(saved ? (JSON.parse(saved) as Partial<FilterState>) : {}) };
  store.selection = [];
  store.view = 'texts';
  window.localStorage.setItem(LAST_LIBRARY, id);
}

export async function showLibraries(): Promise<void> {
  store.view = 'libraries';
  store.state = null;
  store.selection = [];
  store.importOpen = false;
  store.editor.open = false;
  await loadLibraries();
}

export async function setView(view: View): Promise<void> {
  if (view === 'libraries') return showLibraries();
  store.view = view;
}

export async function renameCurrentLibrary(name: string): Promise<void> {
  if (!store.state) return;
  store.state.library = await api.renameLibrary(store.state.library.id, name);
  toast('ok', '已重命名');
}

/** 撤销最近一次标签或批量操作。 */
export async function undoLast(): Promise<void> {
  if (!store.state) return;
  try {
    const { undone } = await api.undo(store.state.library.id);
    await refreshState();
    toast('ok', undone ? '已撤销' : '没有可撤销的操作');
  } catch (error) {
    toast('error', describeError(error));
  }
}

/** 启动时回到上次打开的库。 */
export async function boot(): Promise<void> {
  try {
    await loadLibraries();
    const last = window.localStorage.getItem(LAST_LIBRARY);
    if (last && store.libraries.some((library) => library.id === last)) await openLibrary(last);
  } catch (error) {
    toast('error', describeError(error));
  }
}

// ---------- 筛选 ----------

export function updateFilter(patch: Partial<FilterState>): void {
  Object.assign(store.filter, patch);
  if (store.state) window.localStorage.setItem(filterKey(store.state.library.id), JSON.stringify(store.filter));
}

/** 点一个标签筛选。additive 为真时是“再选一个”，否则只保留这一个；再点一次取消。 */
export function toggleTag(id: string, additive = false): void {
  const current = store.filter.tagIds;
  const next = additive
    ? current.includes(id)
      ? current.filter((item) => item !== id)
      : [...current, id]
    : current.length === 1 && current[0] === id
      ? []
      : [id];
  updateFilter({ tagIds: next, special: 'none' });
}

// ---------- 编辑器 ----------

export function openCreate(): void {
  Object.assign(store.editor, {
    open: true,
    mode: 'create',
    key: '',
    title: '',
    body: '',
    source: '',
    tags: [],
    saving: false,
  });
}

export function openEdit(record: TextRecord): void {
  Object.assign(store.editor, {
    open: true,
    mode: 'edit',
    key: record.key,
    title: record.title,
    body: record.body,
    source: record.source ?? '',
    tags: [...record.tags],
    saving: false,
  });
}

export function closeEditor(): void {
  store.editor.open = false;
}

export async function saveEditor(): Promise<boolean> {
  const editor = store.editor;
  if (!store.state) return false;
  editor.saving = true;
  const creating = editor.mode === 'create';
  const input: TextInput = { title: editor.title, body: editor.body, tags: editor.tags, source: editor.source || null };
  try {
    if (creating) await api.createText(store.state.library.id, input);
    else await api.updateText(store.state.library.id, editor.key, input);
    editor.open = false;
    await refreshState();
    toast('ok', creating ? '已新建' : '已保存');
    return true;
  } catch (error) {
    toast('error', describeError(error));
    return false;
  } finally {
    editor.saving = false;
  }
}

// ---------- 实时刷新 ----------

/** 接上服务器的变更通知：库里的文件被改动后自动刷新界面。 */
export function connectEvents(): void {
  const events = new EventSource('/api/events');
  const pending = new Set<string>();
  let timer: number | null = null;
  events.addEventListener('change', (event) => {
    try {
      pending.add((JSON.parse((event as MessageEvent).data) as { libraryId: string }).libraryId);
    } catch {
      return;
    }
    if (timer !== null) window.clearTimeout(timer);
    timer = window.setTimeout(async () => {
      timer = null;
      const ids = [...pending];
      pending.clear();
      const current = store.state?.library.id;
      // '*' 表示库列表本身变了；通知里出现不认识的库 id 也说明列表旧了
      const listChanged = ids.includes('*') || ids.some((id) => !store.libraries.some((library) => library.id === id));
      try {
        if (listChanged) await loadLibraries();
        if (current && (ids.includes('*') || ids.includes(current))) await refreshState();
      } catch {
        // 下一次通知会再试
      }
    }, 150);
  });
}
