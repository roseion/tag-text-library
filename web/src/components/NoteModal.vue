<script setup lang="ts">
import ModalDialog from './ModalDialog.vue';
import { copyText } from '../lib/clipboard.ts';
import { closeNote, openEdit, store, toast } from '../store.ts';

function editCurrent(): void {
  const record = store.noteView;
  if (!record) return;
  closeNote();
  openEdit(record);
}

async function copyBody(): Promise<void> {
  const record = store.noteView;
  if (!record) return;
  if (await copyText(record.body)) toast('ok', '已复制正文');
  else toast('error', '复制失败，请打开文本后手动复制');
}
</script>

<template>
  <ModalDialog
    :open="store.noteView !== null"
    :title="store.noteView ? `备注 · ${store.noteView.title}` : '备注'"
    width="520px"
    @close="closeNote"
  >
    <p v-if="store.noteView" class="note-content">{{ store.noteView.note }}</p>
    <template #footer>
      <button type="button" class="btn" @click="editCurrent">去编辑</button>
      <button type="button" class="btn" @click="copyBody">复制正文</button>
      <button type="button" class="btn btn-primary" @click="closeNote">关闭</button>
    </template>
  </ModalDialog>
</template>

<style scoped>
.note-content {
  max-height: 55vh;
  overflow: auto;
  padding: 12px 14px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--surface-2);
  color: var(--ink);
  font-size: 14px;
  line-height: 1.7;
  white-space: pre-wrap;
  word-break: break-word;
}
</style>
