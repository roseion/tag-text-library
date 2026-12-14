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
import { editorProblem, inTreeOrder, parseManualTags, textPatch } from './lib/editor.ts';
import {
  DARK_SKIN_KEY,
  LIGHT_SKIN_KEY,
  THEME_MODE_KEY,
  parseDarkSkin,
  parseLightSkin,
  parseThemeMode,
  resolveSkin,
  resolveTheme,
  type DarkSkin,
  type LightSkin,
  type ResolvedTheme,
  type SkinId,
  type ThemeMode,
} from './lib/theme.ts';
import { TEXT_LAYOUT_KEY, parseTextLayout, type TextLayout } from './lib/viewMode.ts';

export type View = 'libraries' | 'texts' | 'sources' | 'tags';

export interface Toast {
  id: number;
  kind: 'ok' | 'error';
  text: string;
}

/** 编辑器里一条文本的草稿。 */
export interface EditorDraft {
  title: string;
  body: string;
  source: string;
  note: string;
  tags: string[];
}

export interface EditorState extends EditorDraft {
  open: boolean;
  mode: 'create' | 'edit';
  /** 编辑时是文本的 key */
  key: string;
  /** 本次手填、将在保存时新建为顶层标签的名称 */
  newTags: string[];
  /** 手填标签输入框的当前内容 */
  tagInput: string;
  /** 打开时的内容，用来判断有没有改动、哪些字段改了 */
  original: EditorDraft | null;
  saving: boolean;
}

interface ConfirmRequest {
  title: string;
  message: string;
  okText: string;
  cancelText: string | null;
  danger: boolean;
  resolve: (ok: boolean) => void;
}

const LAST_LIBRARY = 'taglib.lastLibrary';
const filterKey = (libraryId: string): string => `taglib.filter.${libraryId}`;

function loadTextLayout(): TextLayout {
  try {
    return parseTextLayout(window.localStorage.getItem(TEXT_LAYOUT_KEY));
  } catch {
    return 'list';
  }
}

function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // 忽略存储受限异常
  }
}

const mediaDark =
  typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-color-scheme: dark)')
    : null;

export const store = reactive({
  view: 'libraries' as View,
  textLayout: loadTextLayout() as TextLayout,
  themeOpen: false,
  theme: {
    mode: parseThemeMode(readStorage(THEME_MODE_KEY)) as ThemeMode,
    lightSkin: parseLightSkin(readStorage(LIGHT_SKIN_KEY)) as LightSkin,
    darkSkin: parseDarkSkin(readStorage(DARK_SKIN_KEY)) as DarkSkin,
    systemDark: mediaDark?.matches ?? false,
  },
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
    note: '',
    tags: [],
    newTags: [],
    tagInput: '',
    original: null,
    saving: false,
  } as EditorState,
  readerKey: null as string | null,
  noteView: null as TextRecord | null,
  importOpen: false,
  confirm: null as ConfirmRequest | null,
});

// ---------- 派生数据 ----------

export const tagInfos = computed<TagInfo[]>(() => store.state?.tagInfos ?? []);
export const allTexts = computed<TextRecord[]>(() => store.state?.texts ?? []);
export const visibleTexts = computed<TextRecord[]>(() => filterTexts(allTexts.value, tagInfos.value, store.filter));
export const sourceCount = computed<number>(
  () => new Set(allTexts.value.map((text) => (text.source ?? '').trim()).filter(Boolean)).size,
);
export const readerRecord = computed<TextRecord | null>(() =>
  store.readerKey ? (allTexts.value.find((text) => text.key === store.readerKey) ?? null) : null,
);
export const resolvedTheme = computed<ResolvedTheme>(() => resolveTheme(store.theme.mode, store.theme.systemDark));
export const isDark = computed<boolean>(() => resolvedTheme.value === 'dark');
export const activeSkin = computed<SkinId>(() =>
  resolveSkin(resolvedTheme.value, store.theme.lightSkin, store.theme.darkSkin),
);

function applyThemeToDom(): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.dataset.theme = resolvedTheme.value;
  root.dataset.skin = activeSkin.value;
  root.style.colorScheme = resolvedTheme.value;
}

applyThemeToDom();
mediaDark?.addEventListener('change', (event) => {
  store.theme.systemDark = event.matches;
  applyThemeToDom();
});

export function setThemeMode(mode: ThemeMode): void {
  store.theme.mode = mode;
  writeStorage(THEME_MODE_KEY, mode);
  applyThemeToDom();
}

export function setLightSkin(skin: LightSkin): void {
  store.theme.lightSkin = skin;
  writeStorage(LIGHT_SKIN_KEY, skin);
  if (store.theme.mode === 'dark') {
    store.theme.mode = 'light';
    writeStorage(THEME_MODE_KEY, 'light');
  }
  applyThemeToDom();
}

export function setDarkSkin(skin: DarkSkin): void {
  store.theme.darkSkin = skin;
  writeStorage(DARK_SKIN_KEY, skin);
  if (store.theme.mode === 'light') {
    store.theme.mode = 'dark';
    writeStorage(THEME_MODE_KEY, 'dark');
  }
  applyThemeToDom();
}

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

export function confirm(options: {
  title: string;
  message?: string;
  okText?: string;
  cancelText?: string | null;
  danger?: boolean;
}): Promise<boolean> {
  return new Promise((resolve) => {
    store.confirm = {
      title: options.title,
      message: options.message ?? '',
      okText: options.okText ?? '确定',
      cancelText: options.cancelText === undefined ? '取消' : options.cancelText,
      danger: options.danger ?? false,
      resolve,
    };
  });
}

export async function alertDialog(options: { title: string; message?: string; okText?: string }): Promise<void> {
  await confirm({
    title: options.title,
    message: options.message,
    okText: options.okText ?? '知道了',
    cancelText: null,
    danger: false,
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
  if (store.noteView) {
    const latest = store.state.texts.find((text) => text.key === store.noteView!.key) ?? null;
    store.noteView = latest && latest.note ? latest : null;
  }
  if (store.readerKey && !store.state.texts.some((text) => text.key === store.readerKey)) {
    store.readerKey = null;
  }
}

export async function openLibrary(id: string): Promise<void> {
  store.state = await api.getState(id);
  const saved = window.localStorage.getItem(filterKey(id));
  store.filter = { ...defaultFilter, ...(saved ? (JSON.parse(saved) as Partial<FilterState>) : {}) };
  store.selection = [];
  store.readerKey = null;
  store.noteView = null;
  store.view = 'texts';
  window.localStorage.setItem(LAST_LIBRARY, id);
}

export async function showLibraries(): Promise<void> {
  store.view = 'libraries';
  store.state = null;
  store.selection = [];
  store.importOpen = false;
  store.editor.open = false;
  store.readerKey = null;
  store.noteView = null;
  await loadLibraries();
}

export async function setView(view: View): Promise<void> {
  if (view === 'libraries') return showLibraries();
  store.view = view;
}

export function setTextLayout(layout: TextLayout): void {
  store.textLayout = layout;
  try {
    window.localStorage.setItem(TEXT_LAYOUT_KEY, layout);
  } catch {
    // 忽略存储受限异常
  }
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
  if (store.view === 'sources') store.view = 'texts';
  if (store.readerKey !== null) store.readerKey = null;
}

// ---------- 多选与批量操作 ----------

/** 选中当前列表里的全部文本（受筛选影响，不在列表里的不动）。 */
export function selectAllVisible(): void {
  store.selection = visibleTexts.value.map((text) => text.key);
}

export function clearSelection(): void {
  store.selection = [];
}

// ---------- 编辑器 ----------

const pickDraft = (draft: EditorDraft): EditorDraft => ({
  title: draft.title,
  body: draft.body,
  source: draft.source,
  note: draft.note,
  tags: [...draft.tags],
});

export function openReader(record: TextRecord): void {
  store.readerKey = record.key;
}

export function closeReader(): void {
  store.readerKey = null;
}

export function openNote(record: TextRecord): void {
  store.noteView = record;
}

export function closeNote(): void {
  store.noteView = null;
}

export function openCreate(): void {
  store.readerKey = null;
  Object.assign(store.editor, {
    open: true,
    mode: 'create',
    key: '',
    title: '',
    body: '',
    source: '',
    note: '',
    tags: [],
    newTags: [],
    tagInput: '',
    original: null,
    saving: false,
  });
}

export function openEdit(record: TextRecord): void {
  store.readerKey = null;
  const draft = pickDraft({
    title: record.title,
    body: record.body,
    source: record.source ?? '',
    note: record.note ?? '',
    tags: record.tags,
  });
  Object.assign(store.editor, {
    ...draft,
    open: true,
    mode: 'edit',
    key: record.key,
    newTags: [],
    tagInput: '',
    original: draft,
    saving: false,
  });
}

export function closeEditor(): void {
  store.editor.open = false;
}

export function removeNewTag(name: string): void {
  store.editor.newTags = store.editor.newTags.filter((item) => item !== name);
}

/** 解析并暂存手填的新标签。顶层重名弹窗拦截；子标签重名弹窗询问去勾选或仍建顶层。 */
export async function commitManualTagInput(): Promise<boolean> {
  const editor = store.editor;
  if (editor.tagInput.trim() === '') return true;
  const res = parseManualTags(editor.tagInput, tagInfos.value, editor.newTags, editor.tags);
  if (res.error) {
    toast('error', res.error);
    return false;
  }
  if (res.topDuplicates.length > 0) {
    const lines = res.topDuplicates.map((item) => `「${item.name}」已存在（顶层）`);
    await alertDialog({
      title: '已有标签重名',
      message: `${lines.join('\n')}\n\n请直接在下方标签树中勾选，或更换其他名称。`,
      okText: '知道了',
    });
    return false;
  }
  if (res.childDuplicates.length > 0) {
    const lines = res.childDuplicates.map((item) => `「${item.name}」已存在于「${item.paths.join('」「')}」`);
    const proceed = await confirm({
      title: '已有标签重名',
      message: `${lines.join('\n')}\n\n要仍将其新建为顶层标签，还是返回下方标签树勾选？`,
      okText: '仍建为顶层',
      cancelText: '去勾选已有标签',
    });
    if (!proceed) return false;
  }
  if (res.candidates.length > 0) {
    const existingLower = new Set(editor.newTags.map((item) => item.toLowerCase()));
    const added = res.candidates.filter((name) => !existingLower.has(name.toLowerCase()));
    editor.newTags = [...editor.newTags, ...added];
  }
  editor.tagInput = '';
  return true;
}

/** 编辑器里有没有还没保存的改动。 */
export const editorDirty = computed<boolean>(() => {
  const editor = store.editor;
  if (!editor.open) return false;
  const current = pickDraft(editor);
  const hasManual = editor.newTags.length > 0 || editor.tagInput.trim() !== '';
  return editor.original === null
    ? current.title !== '' ||
      current.body !== '' ||
      current.source !== '' ||
      current.note !== '' ||
      current.tags.length > 0 ||
      hasManual
    : JSON.stringify(current) !== JSON.stringify(editor.original) || hasManual;
});

/** 关闭编辑器；有未保存的改动时先问一句。 */
export async function requestCloseEditor(): Promise<void> {
  if (!editorDirty.value) {
    closeEditor();
    return;
  }
  if (await confirm({ title: '放弃未保存的改动？', okText: '放弃', danger: true })) closeEditor();
}

export async function saveEditor(): Promise<boolean> {
  const editor = store.editor;
  if (!store.state || editor.saving) return false;
  // 保存按钮在有问题时是灰的；这里再拦一道，是为了 Ctrl+Enter 也能给出提示
  const problem = editorProblem({
    title: editor.title,
    tags: editor.tags,
    newTags: editor.newTags,
    tagInput: editor.tagInput,
  });
  if (problem) {
    toast('error', problem);
    return false;
  }
  if (!(await commitManualTagInput())) return false;
  if (editor.tags.length + editor.newTags.length === 0) {
    toast('error', '至少选择一个标签');
    return false;
  }
  if (editor.newTags.length > 0) {
    const topByLower = new Map(
      tagInfos.value
        .filter((info) => info.parentId === null)
        .map((info) => [info.name.trim().toLowerCase(), info.path] as const),
    );
    const conflict = editor.newTags.filter((name) => topByLower.has(name.trim().toLowerCase()));
    if (conflict.length > 0) {
      const lines = conflict.map((name) => `「${name}」已存在（顶层）`);
      await alertDialog({
        title: '已有标签重名',
        message: `${lines.join('\n')}\n\n请直接在下方标签树中勾选，或移出待新建标签后更换名称。`,
        okText: '知道了',
      });
      return false;
    }
  }

  const creating = editor.mode === 'create';
  editor.saving = true;
  try {
    if (editor.newTags.length > 0) {
      const pending = [...editor.newTags];
      const nextState = await api.ensureTags(store.state.library.id, pending);
      // 先同步已落盘的新标签并清空 newTags：即使后续保存文本失败，重试也不会自己和自己重名
      store.state = nextState;
      const topByLower = new Map(
        nextState.tagInfos
          .filter((info) => info.parentId === null)
          .map((info) => [info.name.trim().toLowerCase(), info.path] as const),
      );
      const resolved = pending.map((name) => topByLower.get(name.trim().toLowerCase()) ?? name);
      editor.tags = inTreeOrder([...new Set([...editor.tags, ...resolved])], nextState.tagInfos);
      editor.newTags = [];
    }
    const draft = pickDraft(editor);
    // 编辑时只提交真正改动的字段；一处都没改就不打扰文件
    if (!creating && textPatch(editor.original!, draft) === null) {
      closeEditor();
      toast('ok', '没有改动');
      return true;
    }
    if (creating) await api.createText(store.state.library.id, draft);
    else await api.updateText(store.state.library.id, editor.key, textPatch(editor.original!, draft)!);
    closeEditor();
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

/** 删除正在编辑的文本。文件只是移进 .trash，所以确认框里说明去哪里找回。 */
export async function deleteCurrent(): Promise<void> {
  const editor = store.editor;
  if (!store.state || editor.mode !== 'edit') return;
  const ok = await confirm({
    title: `删除「${editor.original?.title ?? editor.title}」？`,
    message: '文件会移入库文件夹里的 .trash，需要时可以从那里找回。',
    okText: '删除',
    danger: true,
  });
  if (!ok) return;
  try {
    await api.deleteText(store.state.library.id, editor.key);
    closeEditor();
    await refreshState();
    toast('ok', '已删除');
  } catch (error) {
    toast('error', describeError(error));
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
