<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import * as api from '../api.ts';
import ModalDialog from './ModalDialog.vue';
import { formatBytes } from '../lib/format.ts';
import { splitPastedBlocks } from '../lib/paste.ts';
import { describeError, refreshState, setView, store, toast, updateFilter } from '../store.ts';

type Mode = 'files' | 'paste';

const mode = ref<Mode>('files');
const files = ref<File[]>([]);
const pasteText = ref('');
const firstLineAsTitle = ref(false);
const working = ref(false);
const error = ref('');

/** 只有这两种文件会被导入；选整个文件夹时其余的跳过 */
const importable = /\.(md|txt)$/i;
const picked = computed(() => files.value.filter((file) => importable.test(file.name)));
const skipped = computed(() => files.value.length - picked.value.length);
const blocks = computed(() => splitPastedBlocks(pasteText.value, firstLineAsTitle.value));
const amount = computed(() => (mode.value === 'files' ? picked.value.length : blocks.value.length));
const canSubmit = computed(() => amount.value > 0 && !working.value);

function pick(event: Event): void {
  const input = event.target as HTMLInputElement;
  const chosen = [...(input.files ?? [])];
  // 同一个文件再选一次也要能触发 change
  input.value = '';
  const known = new Set(files.value.map((file) => `${file.name}:${file.size}:${file.lastModified}`));
  files.value = [...files.value, ...chosen.filter((file) => !known.has(`${file.name}:${file.size}:${file.lastModified}`))];
}

function reset(): void {
  files.value = [];
  pasteText.value = '';
  firstLineAsTitle.value = false;
  error.value = '';
}

// 每次打开都从干净的状态开始
watch(
  () => store.importOpen,
  (open) => {
    if (open) reset();
  },
);

async function submit(): Promise<void> {
  if (!canSubmit.value || !store.state) return;
  working.value = true;
  error.value = '';
  try {
    const importingFiles = mode.value === 'files';
    const { imported } = importingFiles
      ? await api.importFiles(store.state.library.id, picked.value)
      : await api.importPaste(store.state.library.id, blocks.value);
    store.importOpen = false;
    await refreshState();
    toast('ok', `已导入 ${imported} 条，现在还没有标签`);
    // 导入的东西都在「未分类」里，直接带过去打标签
    await setView('texts');
    updateFilter({ special: 'untagged', tagIds: [], query: '' });
    reset();
  } catch (failure) {
    error.value = describeError(failure);
  } finally {
    working.value = false;
  }
}
</script>

<template>
  <ModalDialog
    :open="store.importOpen"
    title="导入"
    width="600px"
    @close="store.importOpen = false"
  >
    <div class="modes" role="tablist" aria-label="导入方式">
      <button
        type="button"
        role="tab"
        :aria-selected="mode === 'files'"
        :class="{ active: mode === 'files' }"
        @click="mode = 'files'"
      >
        选文件或文件夹
      </button>
      <button
        type="button"
        role="tab"
        :aria-selected="mode === 'paste'"
        :class="{ active: mode === 'paste' }"
        @click="mode = 'paste'"
      >
        粘贴文本
      </button>
    </div>

    <template v-if="mode === 'files'">
      <div class="pickers">
        <label class="btn">
          <input type="file" class="file-input" multiple accept=".md,.txt" @change="pick" />
          选择文件
        </label>
        <label class="btn">
          <input type="file" class="file-input" webkitdirectory @change="pick" />
          选择整个文件夹
        </label>
        <span class="muted">支持 .md 和 .txt</span>
      </div>
      <div v-if="files.length" class="file-list" aria-live="polite">
        <ul>
          <li v-for="file in picked.slice(0, 8)" :key="`${file.name}:${file.size}`" class="file-row">
            <span class="file-name" :title="file.webkitRelativePath || file.name">{{ file.webkitRelativePath || file.name }}</span>
            <span class="muted num">{{ formatBytes(file.size) }}</span>
          </li>
          <li v-if="picked.length > 8" class="muted more">还有 {{ picked.length - 8 }} 个文件……</li>
        </ul>
        <p v-if="skipped > 0" class="muted skipped">已跳过 {{ skipped }} 个不是 .md / .txt 的文件。</p>
      </div>
      <p v-else class="placeholder">还没有选择文件。文件会原样复制进这个库，你电脑上的原文件不会被移动或修改。</p>
    </template>

    <template v-else>
      <textarea
        v-model="pasteText"
        class="textarea paste"
        rows="9"
        placeholder="把文本粘贴到这里。段落之间空一行，就会分成多条；也可以把很多条一次性贴进来。"
        aria-label="要导入的文本"
      ></textarea>
      <label class="option">
        <input v-model="firstLineAsTitle" type="checkbox" />
        把每段的第一行当作标题
      </label>
      <div v-if="pasteText.trim()" class="preview" aria-live="polite">
        <p>
          会导入 <strong class="num">{{ blocks.length }}</strong> 条：
        </p>
        <ul>
          <li v-for="(block, index) in blocks.slice(0, 6)" :key="index" class="preview-row">
            <span class="preview-title">{{ block.title || block.body.replace(/\s+/g, ' ').slice(0, 20) || '（空）' }}</span>
          </li>
          <li v-if="blocks.length > 6" class="muted more">还有 {{ blocks.length - 6 }} 条……</li>
        </ul>
      </div>
    </template>

    <p class="note">导入的文本还没有标签，导入后会直接带你到「未分类」，可以多选后一次打好标签。</p>
    <p v-if="error" class="dialog-error" role="alert">{{ error }}</p>

    <template #footer>
      <button class="btn" type="button" @click="store.importOpen = false">取消</button>
      <button class="btn btn-primary" type="button" :disabled="!canSubmit" @click="submit">
        {{ working ? '导入中…' : `导入 ${amount} ${mode === 'files' ? '个文件' : '条'}` }}
      </button>
    </template>
  </ModalDialog>
</template>

<style scoped>
.modes {
  display: flex;
  gap: 2px;
  margin-bottom: 14px;
  border-bottom: 1px solid var(--line);
}

.modes button {
  margin-bottom: -1px;
  padding: 6px 12px 8px;
  border: 0;
  border-bottom: 2px solid transparent;
  background: none;
  color: var(--ink-2);
}

.modes button.active {
  border-bottom-color: var(--accent);
  color: var(--ink);
  font-weight: 600;
}

.file-input {
  display: none;
}

.pickers {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 10px;
}

.pickers .muted {
  font-size: 13px;
}

.file-list ul,
.preview ul {
  margin: 0;
  padding: 0;
  list-style: none;
}

.file-list {
  padding: 6px 10px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
}

.file-row,
.preview-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  padding: 3px 0;
  font-size: 13px;
}

.file-name,
.preview-title {
  overflow: hidden;
  min-width: 0;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.more {
  padding: 3px 0;
  font-size: 12px;
}

.skipped {
  margin-top: 4px;
  font-size: 12px;
}

.placeholder {
  padding: 18px 14px;
  border: 1px dashed var(--line-strong);
  border-radius: var(--radius);
  color: var(--ink-3);
  font-size: 13px;
  line-height: 1.7;
}

.paste {
  min-height: 170px;
  line-height: 1.7;
}

.option {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 10px;
  font-size: 13px;
  cursor: pointer;
}

.option input {
  width: 15px;
  height: 15px;
  margin: 0;
  accent-color: var(--accent);
}

.preview {
  margin-top: 10px;
  padding: 6px 10px;
  border-radius: var(--radius-sm);
  background: var(--surface-2);
  font-size: 13px;
}

.preview p {
  padding: 3px 0;
  color: var(--ink-2);
}

.note {
  margin-top: 14px;
  color: var(--ink-3);
  font-size: 12px;
  line-height: 1.6;
}

.dialog-error {
  color: var(--danger);
  font-size: 13px;
}
</style>
