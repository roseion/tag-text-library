<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import TagChip from './TagChip.vue';
import { copyText } from '../lib/clipboard.ts';
import { formatDateTime } from '../lib/format.ts';
import { renderMarkdown } from '../lib/markdown.ts';
import { isHttpUrl } from '../lib/sources.ts';
import { closeReader, openEdit, readerRecord, store, toast } from '../store.ts';

const mode = ref<'preview' | 'raw'>('preview');
const copied = ref(false);
let copiedTimer: number | null = null;

const renderedHtml = computed(() => (readerRecord.value ? renderMarkdown(readerRecord.value.body) : ''));

// 打开另一条文本时重置回 Markdown 预览视图
watch(
  () => store.readerKey,
  () => {
    mode.value = 'preview';
    copied.value = false;
  },
);

async function copyBody(): Promise<void> {
  const record = readerRecord.value;
  if (!record) return;
  if (!(await copyText(record.body))) {
    toast('error', '复制失败，请切换到原文手动复制');
    return;
  }
  copied.value = true;
  if (copiedTimer !== null) window.clearTimeout(copiedTimer);
  copiedTimer = window.setTimeout(() => {
    copied.value = false;
  }, 1400);
}

function editCurrent(): void {
  const record = readerRecord.value;
  if (!record) return;
  openEdit(record);
}

function onKeydown(event: KeyboardEvent): void {
  if (!readerRecord.value) return;
  if (store.confirm || store.noteView || store.editor.open || event.defaultPrevented) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    closeReader();
  }
}

onMounted(() => window.addEventListener('keydown', onKeydown));
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown);
  if (copiedTimer !== null) window.clearTimeout(copiedTimer);
});
</script>

<template>
  <Teleport to="body">
    <div v-if="readerRecord" class="drawer-overlay" @mousedown.self="closeReader">
      <aside class="drawer" role="dialog" aria-modal="true" :aria-label="`阅读「${readerRecord.title}」`">
        <header class="drawer-head">
          <div class="head-text">
            <h2>{{ readerRecord.title }}</h2>
            <p class="file">
              <span class="name">{{ readerRecord.file }}</span>
              <span class="sep">·</span>
              更新于 <span class="num">{{ formatDateTime(readerRecord.updated) || '—' }}</span>
            </p>
          </div>
          <button class="btn btn-ghost btn-sm" type="button" aria-label="关闭" @click="closeReader">✕</button>
        </header>

        <div class="drawer-body">
          <div v-if="readerRecord.tags.length || readerRecord.source" class="meta-bar">
            <div v-if="readerRecord.tags.length" class="meta-tags">
              <TagChip v-for="path in readerRecord.tags" :key="path" :path="path" />
            </div>
            <div v-if="readerRecord.source" class="meta-source">
              <span class="meta-label">来源：</span>
              <a
                v-if="isHttpUrl(readerRecord.source)"
                class="source-link"
                :href="readerRecord.source"
                target="_blank"
                rel="noopener noreferrer"
              >
                {{ readerRecord.source }} ↗
              </a>
              <span v-else class="source-text">{{ readerRecord.source }}</span>
            </div>
          </div>

          <section v-if="readerRecord.note" class="note-box" aria-label="备注">
            <div class="note-box-head">备注（复制正文时不包含）</div>
            <p class="note-box-body">{{ readerRecord.note }}</p>
          </section>

          <section class="body-section">
            <div class="body-bar">
              <span class="body-label">正文</span>
              <div class="view-switch" role="group" aria-label="正文显示方式">
                <button
                  type="button"
                  :class="{ active: mode === 'preview' }"
                  :aria-pressed="mode === 'preview'"
                  @click="mode = 'preview'"
                >
                  预览
                </button>
                <button
                  type="button"
                  :class="{ active: mode === 'raw' }"
                  :aria-pressed="mode === 'raw'"
                  @click="mode = 'raw'"
                >
                  原文
                </button>
              </div>
            </div>

            <p v-if="!readerRecord.body" class="empty-body">（正文为空）</p>
            <div v-else-if="mode === 'preview'" class="md-body" v-html="renderedHtml"></div>
            <pre v-else class="raw-body">{{ readerRecord.body }}</pre>
          </section>
        </div>

        <footer class="drawer-foot">
          <span class="foot-hint">一键复制始终原样复制 Markdown 原文</span>
          <button class="btn" type="button" @click="editCurrent">编辑</button>
          <button class="btn btn-primary" type="button" @click="copyBody">
            {{ copied ? '已复制' : '复制正文' }}
          </button>
        </footer>
      </aside>
    </div>
  </Teleport>
</template>

<style scoped>
.drawer-overlay {
  position: fixed;
  inset: 0;
  z-index: 40;
  display: flex;
  justify-content: flex-end;
  background: var(--overlay);
  animation: fade-in 0.12s ease-out;
}

.drawer {
  display: flex;
  flex-direction: column;
  width: min(760px, 100vw);
  min-width: 0;
  background: var(--surface);
  box-shadow: var(--shadow-2);
  animation: slide-in 0.18s ease-out;
}

@keyframes slide-in {
  from {
    opacity: 0;
    transform: translateX(24px);
  }
}

.drawer-head {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: 56px;
  padding: 10px 14px 10px 24px;
  border-bottom: 1px solid var(--line);
}

.head-text {
  min-width: 0;
}

.drawer-head h2 {
  overflow: hidden;
  font-size: 17px;
  font-weight: 600;
  line-height: 1.35;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.file {
  overflow: hidden;
  color: var(--ink-3);
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.sep {
  margin: 0 6px;
}

.drawer-body {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 14px;
  min-height: 0;
  padding: 16px 24px 24px;
  overflow: auto;
}

.meta-bar {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--line);
}

.meta-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.meta-source {
  display: flex;
  align-items: baseline;
  gap: 4px;
  min-width: 0;
  font-size: 12px;
  color: var(--ink-2);
}

.meta-label {
  flex: none;
  color: var(--ink-3);
}

.source-link {
  overflow: hidden;
  color: var(--accent);
  text-decoration: none;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.source-link:hover {
  text-decoration: underline;
}

.source-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.note-box {
  padding: 10px 12px;
  border: 1px solid var(--line);
  border-left: 3px solid var(--accent);
  border-radius: var(--radius-sm);
  background: var(--surface-2);
}

.note-box-head {
  margin-bottom: 4px;
  color: var(--ink-3);
  font-size: 12px;
  font-weight: 600;
}

.note-box-body {
  color: var(--ink);
  font-size: 13px;
  line-height: 1.65;
  white-space: pre-wrap;
  word-break: break-word;
}

.body-section {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
}

.body-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.body-label {
  color: var(--ink-2);
  font-size: 13px;
  font-weight: 600;
}

.view-switch {
  display: flex;
  overflow: hidden;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius-sm);
}

.view-switch button {
  height: 26px;
  padding: 0 10px;
  border: 0;
  background: var(--surface);
  color: var(--ink-2);
  font-size: 12px;
}

.view-switch button + button {
  border-left: 1px solid var(--line-strong);
}

.view-switch button.active {
  background: var(--accent);
  color: var(--on-accent);
}

.empty-body {
  color: var(--ink-3);
  font-size: 14px;
}

.raw-body {
  margin: 0;
  padding: 14px 16px;
  overflow: auto;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--surface-2);
  color: var(--ink);
  font: 13px/1.7 var(--font-num);
  white-space: pre-wrap;
  word-break: break-word;
}

/* ---------- Markdown 渲染排版 ---------- */

.md-body {
  color: var(--ink);
  font-size: 14px;
  line-height: 1.75;
  word-break: break-word;
}

.md-body :deep(> :first-child) {
  margin-top: 0;
}

.md-body :deep(> :last-child) {
  margin-bottom: 0;
}

.md-body :deep(h1),
.md-body :deep(h2),
.md-body :deep(h3),
.md-body :deep(h4) {
  margin: 1.15em 0 0.5em;
  color: var(--ink);
  font-weight: 600;
  line-height: 1.35;
}

.md-body :deep(h1) {
  padding-bottom: 0.3em;
  border-bottom: 1px solid var(--line);
  font-size: 1.45em;
}

.md-body :deep(h2) {
  padding-bottom: 0.25em;
  border-bottom: 1px solid var(--line);
  font-size: 1.25em;
}

.md-body :deep(h3) {
  font-size: 1.1em;
}

.md-body :deep(p) {
  margin: 0 0 0.8em;
}

.md-body :deep(ul),
.md-body :deep(ol) {
  margin: 0 0 0.8em;
  padding-left: 1.6em;
}

.md-body :deep(li) {
  margin: 0.2em 0;
}

.md-body :deep(li.md-task-item) {
  list-style: none;
  margin-left: -1.35em;
}

.md-body :deep(.md-task-box) {
  margin: 0 6px 0 0;
  vertical-align: middle;
  accent-color: var(--accent);
}

.md-body :deep(blockquote) {
  margin: 0 0 0.9em;
  padding: 6px 14px;
  border-left: 3px solid var(--line-strong);
  border-radius: 0 var(--radius-sm) var(--radius-sm) 0;
  background: var(--surface-2);
  color: var(--ink-2);
}

.md-body :deep(blockquote > :last-child) {
  margin-bottom: 0;
}

.md-body :deep(code) {
  padding: 1px 5px;
  border-radius: 4px;
  background: var(--surface-3);
  font-family: var(--font-num);
  font-size: 0.9em;
}

.md-body :deep(pre) {
  margin: 0 0 0.9em;
  padding: 12px 14px;
  overflow: auto;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--surface-2);
  line-height: 1.6;
}

.md-body :deep(pre code) {
  padding: 0;
  background: transparent;
  font-size: 13px;
}

.md-body :deep(.md-table-wrap) {
  margin: 0 0 0.9em;
  overflow-x: auto;
}

.md-body :deep(table) {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
}

.md-body :deep(th),
.md-body :deep(td) {
  padding: 6px 10px;
  border: 1px solid var(--line);
  text-align: left;
  vertical-align: top;
}

.md-body :deep(th) {
  background: var(--surface-2);
  font-weight: 600;
}

.md-body :deep(hr) {
  margin: 1.1em 0;
  border: 0;
  border-top: 1px solid var(--line);
}

.md-body :deep(a) {
  color: var(--accent);
  text-decoration: none;
}

.md-body :deep(a:hover) {
  text-decoration: underline;
}

.drawer-foot {
  display: flex;
  flex: none;
  align-items: center;
  gap: 8px;
  padding: 12px 24px;
  border-top: 1px solid var(--line);
  background: var(--surface-2);
}

.foot-hint {
  flex: 1;
  color: var(--ink-3);
  font-size: 12px;
}
</style>
