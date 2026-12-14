<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import TagChip from './TagChip.vue';
import TagPicker from './TagPicker.vue';
import { editorProblem, inTreeOrder } from '../lib/editor.ts';
import { formatDateTime } from '../lib/format.ts';
import { isComposing } from '../lib/keys.ts';
import { isHttpUrl } from '../lib/sources.ts';
import {
  commitManualTagInput,
  deleteCurrent,
  editorDirty,
  removeNewTag,
  requestCloseEditor,
  saveEditor,
  store,
  tagInfos,
} from '../store.ts';

const editor = store.editor;
const panel = ref<HTMLElement | null>(null);
const titleInput = ref<HTMLInputElement | null>(null);

const creating = computed(() => editor.mode === 'create');
const record = computed(() =>
  editor.mode === 'edit' ? (store.state?.texts.find((text) => text.key === editor.key) ?? null) : null,
);
const validPaths = computed(() => new Set(tagInfos.value.map((info) => info.path)));
/** 不在标签树里的已选标签：保存时原样保留，等「待整理」里处理，但在这里可以先去掉。 */
const invalidTags = computed(() => editor.tags.filter((path) => !validPaths.value.has(path)));
const problem = computed(() =>
  editorProblem({
    title: editor.title,
    tags: editor.tags,
    newTags: editor.newTags,
    tagInput: editor.tagInput,
  }),
);
const status = computed(() => problem.value ?? (editorDirty.value ? '有未保存的改动' : 'Ctrl + Enter 保存'));

function onManualTagEnter(event: KeyboardEvent): void {
  if (isComposing(event) || event.ctrlKey || event.metaKey) return;
  event.preventDefault();
  void commitManualTagInput();
}

function removeTag(path: string): void {
  editor.tags = inTreeOrder(
    editor.tags.filter((item) => item !== path),
    tagInfos.value,
  );
}

/** 把 Tab 键限制在抽屉里，别跑到被遮住的页面上去。 */
function trapTab(event: KeyboardEvent): void {
  const root = panel.value;
  if (!root) return;
  const focusable = [
    ...root.querySelectorAll<HTMLInputElement | HTMLButtonElement | HTMLTextAreaElement>('input, textarea, button'),
  ].filter((element) => !element.disabled && element.offsetParent !== null);
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (!first) return;
  const outside = !root.contains(document.activeElement);
  if (event.shiftKey && (outside || document.activeElement === first)) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && (outside || document.activeElement === last)) {
    event.preventDefault();
    first.focus();
  }
}

function onKeydown(event: KeyboardEvent): void {
  // 监听挂在 window 上且常驻，抽屉关着时按键与它无关（否则会截走别处对话框的 Esc，
  // 甚至把已经放弃的草稿用 Ctrl+Enter 存进文件）
  if (!editor.open) return;
  // 输入法正在组字时的按键是给输入法的；确认框开在上面时按键归确认框处理
  if (isComposing(event) || store.confirm || event.defaultPrevented) return;
  if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
    event.preventDefault();
    void saveEditor();
  } else if (event.key === 'Escape') {
    event.preventDefault();
    void requestCloseEditor();
  } else if (event.key === 'Tab') {
    trapTab(event);
  }
}

// 组件常驻挂载、内容按需渲染，所以“打开后聚焦”要盯着打开状态，不能放在 onMounted 里
watch(
  () => editor.open,
  async (open) => {
    if (!open) return;
    await nextTick();
    titleInput.value?.focus();
  },
);

onMounted(() => window.addEventListener('keydown', onKeydown));
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown));
</script>

<template>
  <Teleport to="body">
    <div v-if="editor.open" class="drawer-overlay" @mousedown.self="requestCloseEditor">
      <aside
        ref="panel"
        class="drawer"
        role="dialog"
        aria-modal="true"
        :aria-label="creating ? '新建文本' : '编辑文本'"
      >
        <header class="drawer-head">
          <div class="head-text">
            <h2>{{ creating ? '新建文本' : '编辑文本' }}</h2>
            <p v-if="record" class="file">
              <span class="name">{{ record.file }}</span>
              <span class="sep">·</span>
              更新于 <span class="num">{{ formatDateTime(record.updated) }}</span>
            </p>
          </div>
          <button class="btn btn-ghost btn-sm" type="button" aria-label="关闭" @click="requestCloseEditor">✕</button>
        </header>

        <div class="drawer-body">
          <input
            ref="titleInput"
            v-model="editor.title"
            class="title-input"
            type="text"
            placeholder="标题"
            aria-label="标题"
          />
          <textarea
            v-model="editor.body"
            class="body-input"
            placeholder="正文"
            aria-label="正文"
            spellcheck="false"
          ></textarea>

          <textarea
            v-model="editor.note"
            class="note-input"
            rows="3"
            placeholder="备注（可选，不会被一键复制）：使用场景、注意事项或填写说明"
            aria-label="备注"
            spellcheck="false"
          ></textarea>

          <section class="tags-block">
            <div class="block-head">
              <h3>标签</h3>
              <span class="muted">勾选上级后会列出它的下级，可多选</span>
            </div>
            <div class="chosen">
              <TagChip v-for="path in editor.tags" :key="path" :path="path" removable @remove="removeTag" />
              <button
                v-for="name in editor.newTags"
                :key="`new:${name}`"
                type="button"
                class="new-chip"
                :title="`保存时新建为顶层标签「${name}」，点一下移除`"
                :aria-label="`移除待新建标签「${name}」`"
                @click="removeNewTag(name)"
              >
                <span class="new-badge" aria-hidden="true">新</span>
                <span class="new-text">{{ name }}</span>
                <span class="new-mark" aria-hidden="true">×</span>
              </button>
              <span v-if="!editor.tags.length && !editor.newTags.length" class="chosen-empty">还没有选择标签</span>
            </div>
            <p v-if="invalidTags.length" class="invalid-hint">
              有 {{ invalidTags.length }} 个标签不在标签树里。保存时会原样保留；也可以点 × 去掉，或到「标签管理」的「待整理」里补建。
            </p>
            <div class="manual-tag-row">
              <input
                v-model="editor.tagInput"
                class="input manual-tag-input"
                type="text"
                placeholder="手填新标签，多个用逗号分隔（新建为顶层，保存时生效）"
                aria-label="手填新标签"
                @keydown.enter="onManualTagEnter"
              />
              <button
                type="button"
                class="btn btn-sm"
                :disabled="!editor.tagInput.trim()"
                @click="commitManualTagInput"
              >
                添加
              </button>
            </div>
            <TagPicker :selected="editor.tags" @update:selected="editor.tags = $event" />
          </section>

          <div class="source-row">
            <input
              v-model="editor.source"
              class="input source-input"
              type="text"
              placeholder="来源（可选）：网址、书名或出处"
              aria-label="来源"
            />
            <a
              v-if="isHttpUrl(editor.source)"
              class="btn btn-sm source-open"
              :href="editor.source.trim()"
              target="_blank"
              rel="noopener noreferrer"
            >
              打开 ↗
            </a>
          </div>
        </div>

        <footer class="drawer-foot">
          <button v-if="!creating" class="btn btn-danger" type="button" @click="deleteCurrent">删除</button>
          <p class="status" role="status" :class="{ warn: !!problem }">{{ status }}</p>
          <button class="btn" type="button" @click="requestCloseEditor">取消</button>
          <button class="btn btn-primary" type="button" :disabled="!!problem || editor.saving" @click="saveEditor">
            {{ editor.saving ? '保存中…' : '保存' }}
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
  width: min(680px, 100vw);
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
  height: 52px;
  padding: 0 14px 0 24px;
  border-bottom: 1px solid var(--line);
}

.head-text {
  min-width: 0;
}

.drawer-head h2 {
  font-size: 15px;
  font-weight: 600;
  line-height: 1.3;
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
  padding: 18px 24px 24px;
  overflow: auto;
}

.title-input {
  width: 100%;
  flex: none;
  height: 40px;
  padding: 0 2px;
  border: 0;
  border-bottom: 1px solid transparent;
  border-radius: 0;
  background: transparent;
  font-size: 20px;
  font-weight: 600;
  line-height: 1.3;
}

.title-input::placeholder {
  color: var(--ink-3);
  font-weight: 400;
}

.title-input:hover {
  border-bottom-color: var(--line-strong);
}

.title-input:focus {
  border-bottom-color: var(--accent);
  outline: none;
}

.body-input {
  flex: 1 0 200px;
  min-height: 200px;
  padding: 12px 14px;
  border: 1px solid transparent;
  border-radius: var(--radius);
  background: var(--surface-2);
  resize: none;
  font-size: 14px;
  line-height: 1.75;
  tab-size: 4;
}

.body-input::placeholder {
  color: var(--ink-3);
}

.body-input:focus {
  background: var(--surface);
  border-color: var(--accent);
  outline: 2px solid var(--accent-soft);
  outline-offset: 0;
}

.note-input {
  flex: none;
  min-height: 76px;
  padding: 9px 12px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--surface);
  resize: vertical;
  font-size: 13px;
  line-height: 1.6;
}

.note-input::placeholder {
  color: var(--ink-3);
}

.note-input:focus {
  border-color: var(--accent);
  outline: 2px solid var(--accent-soft);
  outline-offset: 0;
}

.tags-block {
  display: flex;
  flex: none;
  flex-direction: column;
  gap: 8px;
}

.block-head {
  display: flex;
  align-items: baseline;
  gap: 10px;
}

.block-head h3 {
  color: var(--ink-2);
  font-size: 13px;
  font-weight: 600;
}

.block-head .muted {
  font-size: 12px;
}

.chosen {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  min-height: 22px;
}

.chosen-empty {
  color: var(--ink-3);
  font-size: 13px;
  line-height: 22px;
}

.new-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  max-width: 100%;
  height: 22px;
  padding: 0 8px 0 5px;
  overflow: hidden;
  border: 1px dashed var(--accent);
  border-radius: 11px;
  background: var(--accent-soft);
  color: var(--accent-hover);
  font-size: 12px;
  line-height: 1;
  white-space: nowrap;
  transition: filter 0.12s;
}

.new-chip:hover {
  filter: brightness(0.96);
}

.new-badge {
  flex: none;
  padding: 1px 4px;
  border-radius: 8px;
  background: var(--accent);
  color: var(--on-accent);
  font-size: 10px;
  line-height: 1.2;
}

.new-text {
  overflow: hidden;
  min-width: 0;
  text-overflow: ellipsis;
}

.new-mark {
  font-size: 13px;
  line-height: 1;
  opacity: 0.75;
}

.manual-tag-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.manual-tag-input {
  flex: 1;
  min-width: 0;
}

.invalid-hint {
  color: var(--warn);
  font-size: 12px;
  line-height: 1.6;
}

.source-row {
  display: flex;
  flex: none;
  align-items: center;
  gap: 8px;
}

.source-input {
  flex: 1;
  min-width: 0;
}

.source-open {
  text-decoration: none;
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

.status {
  flex: 1;
  color: var(--ink-3);
  font-size: 13px;
}

.status.warn {
  color: var(--warn);
}
</style>
