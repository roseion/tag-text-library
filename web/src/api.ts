import type {
  BackupBundle,
  BackupImportPlan,
  BackupImportResult,
  BatchOp,
  BatchSourceOp,
  LibraryMeta,
  LibraryState,
  LibrarySummary,
  TextInput,
  TextRecord,
} from '@shared/types.ts';

/** 接口返回的错误：message 是服务器给出的中文说明，直接给用户看。 */
export class ApiError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(message: string, code: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
  }
}

const libraryUrl = (id: string): string => `/api/libraries/${encodeURIComponent(id)}`;
const textUrl = (id: string, key: string): string => `${libraryUrl(id)}/texts/${encodeURIComponent(key)}`;

async function read<T>(res: Response): Promise<T> {
  if (res.status === 204) return undefined as T;
  const data = (await res.json().catch(() => ({}))) as { error?: { code?: string; message?: string } };
  if (!res.ok) {
    throw new ApiError(data.error?.message ?? `请求失败（${res.status}）`, data.error?.code ?? 'UNKNOWN', res.status);
  }
  return data as T;
}

async function send<T>(method: string, url: string, payload?: unknown): Promise<T> {
  const init: RequestInit =
    payload === undefined
      ? { method }
      : { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) };
  return read<T>(await fetch(url, init));
}

const get = <T>(url: string): Promise<T> => send<T>('GET', url);
const post = <T>(url: string, payload: unknown = {}): Promise<T> => send<T>('POST', url, payload);
const put = <T>(url: string, payload: unknown): Promise<T> => send<T>('PATCH', url, payload);
const del = <T>(url: string): Promise<T> => send<T>('DELETE', url);

export const listLibraries = (): Promise<LibrarySummary[]> => get('/api/libraries');
export const createLibrary = (name: string): Promise<LibraryMeta> => post('/api/libraries', { name });
export const openLibraryFolder = (path: string): Promise<LibraryMeta> => post('/api/libraries/open', { path });
export const renameLibrary = (id: string, name: string): Promise<LibraryMeta> => put(libraryUrl(id), { name });
export const removeLibrary = (id: string): Promise<void> => del(libraryUrl(id));
export const getState = (id: string): Promise<LibraryState> => get(libraryUrl(id));
export const undo = (id: string): Promise<{ undone: boolean }> => post(`${libraryUrl(id)}/undo`);

export const createText = (id: string, input: TextInput): Promise<TextRecord> => post(`${libraryUrl(id)}/texts`, input);
export const updateText = (id: string, key: string, patch: Partial<TextInput>): Promise<TextRecord> =>
  put(textUrl(id, key), patch);
export const deleteText = (id: string, key: string): Promise<void> => del(textUrl(id, key));
export const batchTexts = (id: string, op: BatchOp): Promise<{ affected: number }> =>
  post(`${libraryUrl(id)}/texts/batch`, op);
export const batchUpdateSource = (id: string, op: BatchSourceOp): Promise<{ affected: number }> =>
  post(`${libraryUrl(id)}/sources/batch`, op);

export const createTag = (id: string, input: { parentId: string | null; name: string }): Promise<{ id: string; path: string }> =>
  post(`${libraryUrl(id)}/tags`, input);
export const ensureTags = (id: string, paths: string[]): Promise<LibraryState> =>
  post(`${libraryUrl(id)}/tags/ensure`, { paths });
export const renameTag = (id: string, tagId: string, name: string): Promise<LibraryState> =>
  post(`${libraryUrl(id)}/tags/${tagId}/rename`, { name });
export const moveTag = (id: string, tagId: string, parentId: string | null): Promise<LibraryState> =>
  post(`${libraryUrl(id)}/tags/${tagId}/move`, { parentId });
export const mergeTag = (id: string, tagId: string, targetId: string): Promise<LibraryState> =>
  post(`${libraryUrl(id)}/tags/${tagId}/merge`, { targetId });
export const deleteTag = (id: string, tagId: string, cascade: boolean): Promise<LibraryState> =>
  post(`${libraryUrl(id)}/tags/${tagId}/delete`, { cascade });

export async function importFiles(id: string, files: File[]): Promise<{ imported: number }> {
  const form = new FormData();
  for (const file of files) form.append('files', file, file.name);
  return read(await fetch(`${libraryUrl(id)}/import/files`, { method: 'POST', body: form }));
}
export const importPaste = (id: string, items: { title: string; body: string }[]): Promise<{ imported: number }> =>
  post(`${libraryUrl(id)}/import/paste`, { items });

export const pickFolder = async (): Promise<string | null> => (await post<{ path: string | null }>('/api/system/pick-folder')).path;
export const getSettings = (): Promise<{ dataRoot: string }> => get('/api/settings');
export const setSettings = (dataRoot: string): Promise<{ dataRoot: string }> => post('/api/settings', { dataRoot });

export async function exportBackupFile(libraryId?: string): Promise<{ blob: Blob; filename: string }> {
  const url = libraryId ? `/api/backup/export?libraryId=${encodeURIComponent(libraryId)}` : '/api/backup/export';
  const res = await fetch(url);
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: { code?: string; message?: string } };
    throw new ApiError(data.error?.message ?? `导出失败（${res.status}）`, data.error?.code ?? 'UNKNOWN', res.status);
  }
  const disposition = res.headers.get('content-disposition') ?? '';
  const utf8Match = disposition.match(/filename\*=UTF-8''([^;]+)/i);
  const asciiMatch = disposition.match(/filename="([^"]+)"/i);
  const filename = utf8Match
    ? decodeURIComponent(utf8Match[1])
    : asciiMatch
      ? asciiMatch[1]
      : 'taglib-backup.json';
  return { blob: await res.blob(), filename };
}

export const importBackup = (bundle: BackupBundle, plans: BackupImportPlan[]): Promise<BackupImportResult> =>
  post('/api/backup/import', { bundle, plans });
