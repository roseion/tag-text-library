<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { countTagNodes, findLibraryConflict, parseBackupBundle } from '@shared/backup.ts';
import type { BackupBundle, BackupImportMode, BackupImportPlan, LibraryMeta } from '@shared/types.ts';
import * as api from '../api.ts';
import ModalDialog from '../components/ModalDialog.vue';
import { confirm, describeError, isDark, loadLibraries, openLibrary, store, toast } from '../store.ts';
import { formatDateTime } from '../lib/format.ts';
import { hueOf, swatch } from '../lib/tagColor.ts';
import { isComposing } from '../lib/keys.ts';

type Dialog = 'none' | 'create' | 'rename' | 'open' | 'importBackup';

interface BackupPreviewRow {
  index: number;
  name: string;
  textCount: number;
  tagCount: number;
  checked: boolean;
  conflict: LibraryMeta | null;
  mode: BackupImportMode;
}

const dialog = ref<Dialog>('none');
const name = ref('');
const renameId = ref('');
const manualPath = ref('');
const dataRoot = ref('');
const working = ref(false);
const backupFileInput = ref<HTMLInputElement | null>(null);
const backupPreview = ref<{ filename: string; bundle: BackupBundle; rows: BackupPreviewRow[] } | null>(null);

onMounted(async () => {
  await loadLibraries();
  try {
    dataRoot.value = (await api.getSettings()).dataRoot;
  } catch {
    // 读不到设置不影响使用
  }
});

async function run(action: () => Promise<void>, done?: string): Promise<void> {
  working.value = true;
  try {
    await action();
    if (done) toast('ok', done);
  } catch (error) {
    toast('error', describeError(error));
  } finally {
    working.value = false;
  }
}

function startCreate(): void {
  name.value = '';
  dialog.value = 'create';
}

function submitCreate(): void {
  void run(async () => {
    const meta = await api.createLibrary(name.value);
    dialog.value = 'none';
    await loadLibraries();
    await openLibrary(meta.id);
  }, '已新建库');
}

function startRename(id: string): void {
  renameId.value = id;
  name.value = store.libraries.find((library) => library.id === id)?.name ?? '';
  dialog.value = 'rename';
}

function submitRename(): void {
  void run(async () => {
    await api.renameLibrary(renameId.value, name.value);
    dialog.value = 'none';
    await loadLibraries();
  }, '已重命名');
}

async function remove(id: string): Promise<void> {
  const ok = await confirm({
    title: '移除这个库？',
    message: '只是从列表里移除，磁盘上的文件不会被删除。以后可以用“打开文件夹”重新加回来。',
    okText: '移除',
    danger: true,
  });
  if (!ok) return;
  await run(async () => {
    await api.removeLibrary(id);
    await loadLibraries();
  }, '已移除');
}

async function openFolder(): Promise<void> {
  const picked = await api.pickFolder();
  if (picked) {
    await openPath(picked);
    return;
  }
  manualPath.value = '';
  dialog.value = 'open';
}

function openPath(path: string): Promise<void> {
  return run(async () => {
    const meta = await api.openLibraryFolder(path);
    dialog.value = 'none';
    await loadLibraries();
    await openLibrary(meta.id);
  }, '已打开');
}

async function changeDataRoot(): Promise<void> {
  const picked = await api.pickFolder();
  if (!picked) return;
  const ok = await confirm({
    title: '把数据目录改成这个文件夹？',
    message: `${picked}\n\n库列表会改为显示这个文件夹里的库；它里面现在没有库的话，列表会是空的。\n原来目录里的库不会被移动或删除，把数据目录改回去就还能看到。`,
    okText: '更改',
  });
  if (!ok) return;
  await run(async () => {
    dataRoot.value = (await api.setSettings(picked)).dataRoot;
    await loadLibraries();
    toast('ok', '已更改数据目录');
  });
}

const colorOf = (id: string) => swatch(hueOf(id), isDark.value);

async function open(id: string): Promise<void> {
  try {
    await openLibrary(id);
  } catch (error) {
    toast('error', describeError(error));
    await loadLibraries().catch(() => undefined);
  }
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function exportBackup(libraryId?: string): Promise<void> {
  if (working.value) return;
  await run(async () => {
    const { blob, filename } = await api.exportBackupFile(libraryId);
    triggerDownload(blob, filename);
    toast('ok', `已导出备份：${filename}`);
  });
}

function pickBackupFile(): void {
  backupFileInput.value?.click();
}

async function onBackupFilePicked(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  try {
    const raw = await file.text();
    const bundle = parseBackupBundle(raw);
    if (bundle.libraries.length === 0) {
      toast('error', '这份备份文件里没有任何库');
      return;
    }
    const rows: BackupPreviewRow[] = bundle.libraries.map((entry, index) => ({
      index,
      name: entry.name,
      textCount: entry.texts.length,
      tagCount: countTagNodes(entry.tags),
      checked: true,
      conflict: findLibraryConflict(entry, store.libraries),
      mode: 'create',
    }));
    backupPreview.value = { filename: file.name, bundle, rows };
    dialog.value = 'importBackup';
  } catch (error) {
    toast('error', describeError(error));
  }
}

const selectedBackupRows = computed(() => backupPreview.value?.rows.filter((row) => row.checked) ?? []);
const overwriteBackupCount = computed(
  () => selectedBackupRows.value.filter((row) => row.conflict !== null && row.mode === 'overwrite').length,
);
const previewTotalTexts = computed(() =>
  (backupPreview.value?.rows ?? []).reduce((sum, row) => sum + row.textCount, 0),
);

async function submitImportBackup(): Promise<void> {
  const preview = backupPreview.value;
  if (!preview || working.value) return;
  const plans: BackupImportPlan[] = preview.rows
    .filter((row) => row.checked)
    .map((row) =>
      row.conflict && row.mode === 'overwrite'
        ? { index: row.index, mode: 'overwrite', targetLibraryId: row.conflict.id }
        : { index: row.index, mode: 'create' },
    );
  if (plans.length === 0) {
    toast('error', '请至少勾选一个要导入的库');
    return;
  }
  await run(async () => {
    const res = await api.importBackup(preview.bundle, plans);
    dialog.value = 'none';
    backupPreview.value = null;
    await loadLibraries();
    const parts: string[] = [];
    if (res.imported > 0) parts.push(`新建 ${res.imported} 个库`);
    if (res.overwritten > 0) parts.push(`覆盖 ${res.overwritten} 个库`);
    toast('ok', `导入完成：${parts.join('，')}`);
  });
}
</script>

<template>
  <section class="libraries">
    <header class="page-head">
      <div>
        <h1>我的库</h1>
        <p class="muted">每个库是一个文件夹，标签树和所有文本都在里面。</p>
      </div>
      <div class="page-actions">
        <button class="btn" type="button" title="切换明暗模式与皮肤" @click="store.themeOpen = true">外观</button>
        <button
          class="btn"
          type="button"
          :disabled="working || !store.libraries.length"
          title="将所有库的标签树与文本导出为单个 JSON 备份文件"
          @click="exportBackup()"
        >
          导出全部备份
        </button>
        <button class="btn" type="button" :disabled="working" @click="pickBackupFile">导入备份</button>
        <button class="btn" type="button" @click="openFolder">打开文件夹</button>
        <button class="btn btn-primary" type="button" @click="startCreate">新建库</button>
        <input
          ref="backupFileInput"
          type="file"
          accept=".json,application/json"
          class="sr-file"
          @change="onBackupFilePicked"
        />
      </div>
    </header>

    <div v-if="store.libraries.length" class="cards">
      <article
        v-for="library in store.libraries"
        :key="library.id"
        class="card"
        role="button"
        tabindex="0"
        :aria-label="`打开库「${library.name}」`"
        @click="open(library.id)"
        @keydown.enter="open(library.id)"
        @keydown.space.prevent="open(library.id)"
      >
        <div class="card-title">
          <span class="swatch" :style="{ background: colorOf(library.id).solid }" aria-hidden="true"></span>
          <h2>{{ library.name }}</h2>
        </div>
        <p class="card-stats">
          <span class="num">{{ library.textCount }}</span> 条文本 · <span class="num">{{ library.tagCount }}</span> 个标签
        </p>
        <p class="card-path" :title="library.path">{{ library.path }}</p>
        <div class="card-actions" @click.stop>
          <button class="btn btn-ghost btn-sm" type="button" :disabled="working" @click="exportBackup(library.id)">
            导出
          </button>
          <button class="btn btn-ghost btn-sm" type="button" @click="startRename(library.id)">重命名</button>
          <button class="btn btn-ghost btn-sm danger" type="button" @click="remove(library.id)">移除</button>
        </div>
      </article>
    </div>
    <div v-else class="empty">
      <strong>还没有库</strong>
      <span>新建一个库，或者打开一个已有的文件夹。</span>
    </div>

    <footer class="settings">
      <span class="muted">数据目录</span>
      <code class="num" :title="dataRoot">{{ dataRoot || '读取中…' }}</code>
      <button class="btn btn-ghost btn-sm" type="button" @click="changeDataRoot">更改</button>
    </footer>

    <ModalDialog :open="dialog === 'create'" title="新建库" @close="dialog = 'none'">
      <div class="field">
        <label for="new-library-name">库名</label>
        <input
          id="new-library-name"
          v-model="name"
          class="input"
          placeholder="例如：AI提示词库"
          maxlength="80"
          @keydown.enter="!isComposing($event) && submitCreate()"
        />
      </div>
      <p class="muted">会在数据目录下新建一个同名的文件夹。</p>
      <template #footer>
        <button class="btn" type="button" @click="dialog = 'none'">取消</button>
        <button class="btn btn-primary" type="button" :disabled="working || !name.trim()" @click="submitCreate">
          新建
        </button>
      </template>
    </ModalDialog>

    <ModalDialog :open="dialog === 'rename'" title="重命名库" @close="dialog = 'none'">
      <div class="field">
        <label for="rename-library-name">库名</label>
        <input
          id="rename-library-name"
          v-model="name"
          class="input"
          maxlength="80"
          @keydown.enter="!isComposing($event) && submitRename()"
        />
      </div>
      <p class="muted">只改显示的名字，文件夹名不变。</p>
      <template #footer>
        <button class="btn" type="button" @click="dialog = 'none'">取消</button>
        <button class="btn btn-primary" type="button" :disabled="working || !name.trim()" @click="submitRename">
          保存
        </button>
      </template>
    </ModalDialog>

    <ModalDialog :open="dialog === 'open'" title="打开文件夹作为库" @close="dialog = 'none'">
      <div class="field">
        <label for="open-library-path">文件夹路径</label>
        <input
          id="open-library-path"
          v-model="manualPath"
          class="input"
          placeholder="D:\资料\我的文本"
          @keydown.enter="!isComposing($event) && manualPath && openPath(manualPath)"
        />
      </div>
      <p class="muted">
        文件夹里已有的文件不会被移动，只会补上库文件（library.yaml、tags.yaml）。如果文件夹里直接放着 .md / .txt
        文件，它们就是这个库里的文本；没有的话，文本会放在新建的 texts 子文件夹里。
      </p>
      <template #footer>
        <button class="btn" type="button" @click="dialog = 'none'">取消</button>
        <button class="btn btn-primary" type="button" :disabled="working || !manualPath.trim()" @click="openPath(manualPath)">
          打开
        </button>
      </template>
    </ModalDialog>

    <ModalDialog
      :open="dialog === 'importBackup' && backupPreview !== null"
      title="导入备份"
      width="560px"
      @close="dialog = 'none'"
    >
      <template v-if="backupPreview">
        <p class="backup-summary">
          <strong>{{ backupPreview.filename }}</strong>
          <span v-if="backupPreview.bundle.exportedAt" class="muted">
            · 导出于 <span class="num">{{ formatDateTime(backupPreview.bundle.exportedAt) }}</span>
          </span>
          <span class="muted">
            · 共 <span class="num">{{ backupPreview.rows.length }}</span> 个库、<span class="num">{{ previewTotalTexts }}</span>
            条文本
          </span>
        </p>

        <ul class="backup-list">
          <li v-for="row in backupPreview.rows" :key="row.index" class="backup-item" :class="{ unchecked: !row.checked }">
            <label class="backup-item-head">
              <input v-model="row.checked" type="checkbox" class="backup-check" />
              <span class="backup-item-name">{{ row.name }}</span>
              <span class="muted num">{{ row.textCount }} 条文本 · {{ row.tagCount }} 个标签</span>
            </label>
            <div v-if="row.checked && row.conflict" class="backup-conflict">
              <p class="conflict-note">与本机库「{{ row.conflict.name }}」重名或同 ID：</p>
              <div class="conflict-modes">
                <label class="conflict-opt">
                  <input v-model="row.mode" type="radio" :name="`backup-mode-${row.index}`" value="create" />
                  <span>存为新库（推荐，不动现有数据）</span>
                </label>
                <label class="conflict-opt danger">
                  <input v-model="row.mode" type="radio" :name="`backup-mode-${row.index}`" value="overwrite" />
                  <span>覆盖原库（旧数据自动归档到 .trash）</span>
                </label>
              </div>
            </div>
          </li>
        </ul>
      </template>

      <template #footer>
        <button class="btn" type="button" @click="dialog = 'none'">取消</button>
        <button
          class="btn"
          :class="overwriteBackupCount > 0 ? 'btn-danger' : 'btn-primary'"
          type="button"
          :disabled="working || selectedBackupRows.length === 0"
          @click="submitImportBackup"
        >
          {{
            working
              ? '导入中…'
              : overwriteBackupCount > 0
                ? `开始导入（含覆盖 ${overwriteBackupCount} 个库）`
                : `开始导入（${selectedBackupRows.length} 个库）`
          }}
        </button>
      </template>
    </ModalDialog>
  </section>
</template>

<style scoped>
.libraries {
  width: 100%;
  max-width: 1120px;
  margin: 0 auto;
  padding: 32px 32px 24px;
  overflow: auto;
}

.page-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 24px;
}

.page-head h1 {
  font-size: 24px;
  font-weight: 600;
  letter-spacing: 0.01em;
}

.page-actions {
  display: flex;
  flex-shrink: 0;
  gap: 8px;
}

.cards {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
  gap: 16px;
}

.card {
  position: relative;
  display: grid;
  align-content: start;
  gap: 4px;
  min-height: 132px;
  padding: 16px 16px 12px;
  overflow: hidden;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: var(--radius);
  cursor: pointer;
  transition: border-color 0.12s, box-shadow 0.12s;
}

.card:hover {
  border-color: var(--line-strong);
  box-shadow: var(--shadow-1);
}

.card-title {
  display: flex;
  align-items: center;
  gap: 10px;
}

.card-title h2 {
  overflow: hidden;
  font-size: 17px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.swatch {
  flex: none;
  width: 12px;
  height: 12px;
  border-radius: 3px;
}

.card-stats {
  padding-left: 22px;
  color: var(--ink-2);
}

.card-path {
  overflow: hidden;
  padding-left: 22px;
  color: var(--ink-3);
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.card-actions {
  display: flex;
  justify-content: flex-end;
  gap: 2px;
  margin-top: 4px;
  opacity: 0;
  transition: opacity 0.12s;
}

.card:hover .card-actions,
.card:focus-within .card-actions {
  opacity: 1;
}

.card-actions .danger {
  color: var(--danger);
}

.settings {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 28px;
  padding-top: 14px;
  border-top: 1px solid var(--line);
  font-size: 13px;
}

.settings code {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--ink);
}

.sr-file {
  display: none;
}

.backup-summary {
  margin-bottom: 12px;
  font-size: 13px;
  line-height: 1.6;
}

.backup-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-height: 50vh;
  margin: 0;
  padding: 0;
  overflow: auto;
  list-style: none;
}

.backup-item {
  padding: 10px 12px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--surface);
}

.backup-item.unchecked {
  opacity: 0.55;
  background: var(--surface-2);
}

.backup-item-head {
  display: flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
}

.backup-check {
  flex: none;
  width: 15px;
  height: 15px;
  margin: 0;
  accent-color: var(--accent);
}

.backup-item-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.backup-conflict {
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px dashed var(--line);
}

.conflict-note {
  margin-bottom: 6px;
  color: var(--warn);
  font-size: 12px;
}

.conflict-modes {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.conflict-opt {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  cursor: pointer;
}

.conflict-opt input {
  margin: 0;
  accent-color: var(--accent);
}

.conflict-opt.danger {
  color: var(--danger);
}

.conflict-opt.danger input {
  accent-color: var(--danger);
}

@media (max-width: 720px) {
  .libraries {
    padding: 20px 16px;
  }

  .page-head {
    flex-direction: column;
  }
}
</style>
