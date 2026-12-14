<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import type { FilterMode, SortKey, SpecialView, TextRecord } from '@shared/types.ts';
import TagChip from '../components/TagChip.vue';
import TagTreeNode from '../components/TagTreeNode.vue';
import BatchBar from '../components/BatchBar.vue';
import { copyText } from '../lib/clipboard.ts';
import { formatDateTime } from '../lib/format.ts';
import { hueForPath, swatch } from '../lib/tagColor.ts';
import { textSnippet, type TextLayout } from '../lib/viewMode.ts';
import {
  allTexts,
  clearSelection,
  isDark,
  openNote,
  openReader,
  selectAllVisible,
  setTextLayout,
  store,
  tagInfos,
  toast,
  updateFilter,
  visibleTexts,
} from '../store.ts';

const searchEl = ref<HTMLInputElement | null>(null);
const copiedKey = ref('');
let copiedTimer: number | null = null;

const query = computed({ get: () => store.filter.query, set: (value: string) => updateFilter({ query: value }) });
const includeDescendants = computed({
  get: () => store.filter.includeDescendants,
  set: (value: boolean) => updateFilter({ includeDescendants: value }),
});
const mode = computed({ get: () => store.filter.mode, set: (value: FilterMode) => updateFilter({ mode: value }) });
const sort = computed({ get: () => store.filter.sort, set: (value: SortKey) => updateFilter({ sort: value }) });
const layout = computed<TextLayout>(() => store.textLayout);

const topTags = computed(() => store.state?.tags ?? []);
const selectedInfos = computed(() => tagInfos.value.filter((info) => store.filter.tagIds.includes(info.id)));
const isFiltering = computed(
  () => store.filter.tagIds.length > 0 || store.filter.query.trim() !== '' || store.filter.special !== 'none',
);

const counts = computed(() => {
  const texts = allTexts.value;
  return {
    all: texts.length,
    untagged: texts.filter((text) => text.tags.length === 0).length,
    invalid: texts.filter((text) => text.invalidTags.length > 0).length,
  };
});

/** 文本左侧的色边：取它各个标签所属顶层类别的颜色，最多四种。 */
function edges(record: TextRecord): string[] {
  const hues = [
    ...new Set(
      record.tags.map((path) => hueForPath(path, tagInfos.value)).filter((hue): hue is number => hue !== null),
    ),
  ].slice(0, 4);
  return hues.length ? hues.map((hue) => swatch(hue, isDark.value).solid) : ['var(--line-strong)'];
}

function snippet(record: TextRecord, max = 90): string {
  return textSnippet(record.body, max);
}

async function copy(record: TextRecord): Promise<void> {
  if (!(await copyText(record.body))) {
    toast('error', '复制失败，请打开文本后手动复制');
    return;
  }
  copiedKey.value = record.key;
  if (copiedTimer !== null) window.clearTimeout(copiedTimer);
  copiedTimer = window.setTimeout(() => {
    copiedKey.value = '';
  }, 1400);
}

function showSpecial(special: SpecialView): void {
  updateFilter({ special, tagIds: [] });
}

function clearFilters(): void {
  updateFilter({ tagIds: [], query: '', special: 'none' });
}

const isSelected = (key: string): boolean => store.selection.includes(key);
const allVisibleSelected = computed(() => visibleTexts.value.every((text) => store.selection.includes(text.key)));

function toggleSelected(key: string, checked: boolean): void {
  store.selection = checked ? [...store.selection, key] : store.selection.filter((item) => item !== key);
}

// 按 / 直接跳到搜索框
const onKey = (event: KeyboardEvent): void => {
  if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return;
  const target = event.target as HTMLElement | null;
  if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
  event.preventDefault();
  searchEl.value?.focus();
  searchEl.value?.select();
};

onMounted(() => window.addEventListener('keydown', onKey));
onBeforeUnmount(() => window.removeEventListener('keydown', onKey));
</script>

<template>
  <div class="text-view">
    <aside class="sidebar" aria-label="标签">
      <div class="specials">
        <button
          type="button"
          class="special"
          :class="{ active: !isFiltering }"
          @click="clearFilters"
        >
          <span class="name">全部</span>
          <span class="num count">{{ counts.all }}</span>
        </button>
        <button
          type="button"
          class="special"
          :class="{ active: store.filter.special === 'untagged' }"
          @click="showSpecial('untagged')"
        >
          <span class="name">未分类</span>
          <span class="num count" :class="{ alert: counts.untagged > 0 }">{{ counts.untagged }}</span>
        </button>
        <button
          v-if="counts.invalid > 0"
          type="button"
          class="special warn"
          :class="{ active: store.filter.special === 'invalid' }"
          @click="showSpecial('invalid')"
        >
          <span class="name">待整理</span>
          <span class="num count">{{ counts.invalid }}</span>
        </button>
      </div>
      <div class="tree">
        <TagTreeNode v-for="node in topTags" :key="node.id" :node="node" :depth="0" />
        <p v-if="!topTags.length" class="tree-hint">
          还没有标签。<br />
          先到「标签管理」里建一棵标签树。
        </p>
      </div>
      <label class="descendants">
        <input v-model="includeDescendants" type="checkbox" />
        筛选时包含子标签
      </label>
    </aside>

    <section class="content">
      <div class="toolbar">
        <input
          ref="searchEl"
          v-model="query"
          class="input search"
          type="search"
          placeholder="搜索标题、正文、标签、来源、备注（按 / 跳到这里）"
          aria-label="搜索"
        />
        <div v-if="selectedInfos.length > 1" class="mode" role="group" aria-label="多个标签的组合方式">
          <button type="button" :class="{ active: mode === 'or' }" title="满足任一标签" @click="mode = 'or'">或</button>
          <button type="button" :class="{ active: mode === 'and' }" title="同时满足所有标签" @click="mode = 'and'">且</button>
        </div>
        <select v-model="sort" class="select sort" aria-label="排序">
          <option value="updated">最近更新</option>
          <option value="created">最近创建</option>
          <option value="title">按标题</option>
        </select>
        <div class="layout-switch" role="group" aria-label="显示模式">
          <button
            type="button"
            :class="{ active: layout === 'list' }"
            :aria-pressed="layout === 'list'"
            title="列表模式"
            @click="setTextLayout('list')"
          >
            <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
              <path fill="currentColor" d="M2 3.25h12v1.5H2zm0 4h12v1.5H2zm0 4h12v1.5H2z" />
            </svg>
            <span>列表</span>
          </button>
          <button
            type="button"
            :class="{ active: layout === 'card' }"
            :aria-pressed="layout === 'card'"
            title="卡片模式"
            @click="setTextLayout('card')"
          >
            <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
              <path fill="currentColor" d="M2 2h5.25v5.25H2zm6.75 0H14v5.25H8.75zM2 8.75h5.25V14H2zm6.75 0H14V14H8.75z" />
            </svg>
            <span>卡片</span>
          </button>
        </div>
      </div>

      <div v-if="selectedInfos.length" class="active-tags">
        <span class="muted">按标签</span>
        <TagChip v-for="info in selectedInfos" :key="info.id" :path="info.path" />
        <button type="button" class="btn btn-ghost btn-sm" @click="updateFilter({ tagIds: [] })">清除标签</button>
      </div>

      <p class="result-line">
        <span class="num">{{ visibleTexts.length }}</span> 条文本
        <template v-if="isFiltering && visibleTexts.length !== counts.all">
          （共 <span class="num">{{ counts.all }}</span> 条）
          <button type="button" class="link" @click="clearFilters">清除筛选</button>
        </template>
        <button v-if="visibleTexts.length && allVisibleSelected" type="button" class="link" @click="clearSelection">
          取消全选
        </button>
        <button v-else-if="visibleTexts.length" type="button" class="link" @click="selectAllVisible">全选</button>
      </p>

      <template v-if="visibleTexts.length">
        <ul v-if="layout === 'list'" class="list">
          <li v-for="record in visibleTexts" :key="record.key" class="row" :class="{ picked: isSelected(record.key) }">
            <span class="edge" aria-hidden="true">
              <i v-for="(color, index) in edges(record)" :key="index" :style="{ background: color }"></i>
            </span>
            <input
              type="checkbox"
              class="pick"
              :checked="isSelected(record.key)"
              :aria-label="`选择「${record.title}」`"
              @change="toggleSelected(record.key, ($event.target as HTMLInputElement).checked)"
            />
            <div
              class="body"
              role="button"
              tabindex="0"
              :aria-label="`打开「${record.title}」`"
              @click="openReader(record)"
              @keydown.enter.prevent="openReader(record)"
            >
              <span class="row-top">
                <span class="title">{{ record.title }}</span>
                <span class="tags">
                  <TagChip v-for="path in record.tags.slice(0, 6)" :key="path" :path="path" />
                  <span v-if="record.tags.length > 6" class="num more">+{{ record.tags.length - 6 }}</span>
                </span>
              </span>
              <span class="row-bottom">
                <span class="snippet">{{ snippet(record) || '（正文为空）' }}</span>
                <span class="meta num">{{ formatDateTime(record.updated) }}</span>
              </span>
            </div>
            <button
              v-if="record.note"
              type="button"
              class="note-btn"
              :title="record.note"
              @click="openNote(record)"
            >
              备注
            </button>
            <button type="button" class="copy" :class="{ done: copiedKey === record.key }" @click="copy(record)">
              {{ copiedKey === record.key ? '已复制' : '复制' }}
            </button>
          </li>
        </ul>

        <ul v-else class="list cards">
          <li v-for="record in visibleTexts" :key="record.key" class="card" :class="{ picked: isSelected(record.key) }">
            <span class="card-edge" aria-hidden="true">
              <i v-for="(color, index) in edges(record)" :key="index" :style="{ background: color }"></i>
            </span>
            <div class="card-inner">
              <div class="card-head">
                <input
                  type="checkbox"
                  class="pick"
                  :checked="isSelected(record.key)"
                  :aria-label="`选择「${record.title}」`"
                  @change="toggleSelected(record.key, ($event.target as HTMLInputElement).checked)"
                />
                <button
                  type="button"
                  class="card-title"
                  :title="record.title"
                  @click="openReader(record)"
                >
                  {{ record.title }}
                </button>
              </div>
              <div
                class="card-preview"
                role="button"
                tabindex="0"
                :aria-label="`打开「${record.title}」`"
                @click="openReader(record)"
                @keydown.enter.prevent="openReader(record)"
              >
                <p class="card-snippet">{{ snippet(record, 220) || '（正文为空）' }}</p>
              </div>
              <div class="card-tags">
                <TagChip v-for="path in record.tags.slice(0, 2)" :key="path" :path="path" />
                <span v-if="record.tags.length > 2" class="num more">+{{ record.tags.length - 2 }}</span>
              </div>
              <div class="card-foot">
                <span class="meta num">{{ formatDateTime(record.updated) }}</span>
                <div class="card-actions">
                  <button
                    v-if="record.note"
                    type="button"
                    class="note-btn note-btn-sm"
                    :title="record.note"
                    @click="openNote(record)"
                  >
                    备注
                  </button>
                  <button type="button" class="copy copy-sm" :class="{ done: copiedKey === record.key }" @click="copy(record)">
                    {{ copiedKey === record.key ? '已复制' : '复制' }}
                  </button>
                </div>
              </div>
            </div>
          </li>
        </ul>
      </template>

      <div v-else class="empty">
        <strong>{{ counts.all === 0 ? '还没有文本' : '没有符合条件的文本' }}</strong>
        <span v-if="counts.all === 0">点右上角的「新建文本」，或者用「导入」把已有的文件导进来。</span>
        <span v-else>换个搜索词，或者放宽标签条件。</span>
        <button v-if="isFiltering" type="button" class="btn" @click="clearFilters">清除筛选</button>
      </div>

      <BatchBar />
    </section>
  </div>
</template>

<style scoped>
.text-view {
  display: flex;
  flex: 1;
  min-height: 0;
}

/* ---------- 左栏：标签 ---------- */

.sidebar {
  display: flex;
  flex: none;
  flex-direction: column;
  width: 264px;
  background: var(--surface);
  border-right: 1px solid var(--line);
}

.specials {
  padding: 10px 8px 6px;
  border-bottom: 1px solid var(--line);
}

.special {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  height: 30px;
  padding: 0 10px;
  border: 0;
  border-radius: var(--radius-sm);
  background: transparent;
  text-align: left;
}

.special:hover {
  background: var(--surface-2);
}

.special.active {
  background: var(--accent-soft);
  color: var(--accent-hover);
  font-weight: 600;
}

.special.warn .name {
  color: var(--warn);
}

.count {
  color: var(--ink-3);
  font-size: 12px;
}

.count.alert {
  color: var(--warn);
  font-weight: 600;
}

.special.active .count {
  color: var(--accent-hover);
}

.tree {
  flex: 1;
  min-height: 0;
  padding: 6px 0;
  overflow: auto;
}

.tree-hint {
  padding: 12px 16px;
  color: var(--ink-3);
  font-size: 13px;
  line-height: 1.7;
}

.descendants {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 16px;
  border-top: 1px solid var(--line);
  color: var(--ink-2);
  font-size: 13px;
  cursor: pointer;
}

.descendants input {
  accent-color: var(--accent);
}

/* ---------- 右侧：列表 ---------- */

.content {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
}

.toolbar {
  display: flex;
  gap: 8px;
  padding: 12px 20px 8px;
}

.search {
  flex: 1;
  height: 36px;
}

.mode {
  display: flex;
  overflow: hidden;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius-sm);
}

.mode button {
  width: 40px;
  border: 0;
  background: var(--surface);
}

.mode button + button {
  border-left: 1px solid var(--line-strong);
}

.mode button.active {
  background: var(--accent);
  color: var(--on-accent);
}

.sort {
  width: 124px;
  height: 36px;
}

.layout-switch {
  display: flex;
  flex: none;
  height: 36px;
  overflow: hidden;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius-sm);
}

.layout-switch button {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 0 11px;
  border: 0;
  background: var(--surface);
  color: var(--ink-2);
  font-size: 13px;
  white-space: nowrap;
  transition: background 0.12s, color 0.12s;
}

.layout-switch button:hover:not(.active) {
  background: var(--surface-2);
  color: var(--ink);
}

.layout-switch button + button {
  border-left: 1px solid var(--line-strong);
}

.layout-switch button.active {
  background: var(--accent);
  color: var(--on-accent);
}

.active-tags {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  padding: 0 20px 6px;
  font-size: 13px;
}

.result-line {
  padding: 2px 20px 8px;
  color: var(--ink-2);
  font-size: 13px;
}

.link {
  margin-left: 6px;
  padding: 0;
  border: 0;
  background: none;
  color: var(--accent);
}

.list {
  flex: 1;
  min-height: 0;
  margin: 0;
  padding: 0 20px 24px;
  overflow: auto;
  list-style: none;
}

.row {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 8px;
  padding: 10px 12px 10px 0;
  overflow: hidden;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: var(--radius);
  transition: border-color 0.12s, box-shadow 0.12s;
}

.row:hover {
  border-color: var(--line-strong);
  box-shadow: var(--shadow-1);
}

.row.picked {
  border-color: var(--accent);
}

.edge {
  display: flex;
  align-self: stretch;
  flex: none;
  flex-direction: column;
  gap: 1px;
  width: 4px;
}

.edge i {
  flex: 1;
}

.pick {
  flex: none;
  width: 15px;
  height: 15px;
  margin: 0;
  accent-color: var(--accent);
}

.body {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  padding: 0 4px;
  cursor: pointer;
}

.row-top {
  display: flex;
  align-items: baseline;
  gap: 10px;
  min-width: 0;
}

.title {
  overflow: hidden;
  min-width: 0;
  font-size: 15px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tags {
  display: flex;
  flex: none;
  flex-wrap: wrap;
  gap: 4px;
  justify-content: flex-end;
  margin-left: auto;
}

.more {
  align-self: center;
  color: var(--ink-3);
  font-size: 12px;
}

.row-bottom {
  display: flex;
  align-items: baseline;
  gap: 12px;
  min-width: 0;
}

.snippet {
  overflow: hidden;
  flex: 1;
  min-width: 0;
  color: var(--ink-2);
  font-size: 13px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.meta {
  flex: none;
  color: var(--ink-3);
  font-size: 12px;
}

.copy {
  flex: none;
  min-width: 66px;
  height: 30px;
  padding: 0 12px;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius-sm);
  background: var(--surface);
  font-size: 13px;
  transition: background 0.12s, border-color 0.12s, color 0.12s;
}

.copy:hover {
  background: var(--surface-2);
  border-color: var(--accent);
  color: var(--accent-hover);
}

.copy.done {
  background: var(--accent);
  border-color: var(--accent);
  color: var(--on-accent);
}

.copy-sm {
  min-width: 58px;
  height: 26px;
  padding: 0 10px;
  font-size: 12px;
}

.note-btn {
  flex: none;
  height: 30px;
  padding: 0 10px;
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  background: var(--surface-2);
  color: var(--ink-2);
  font-size: 13px;
  transition: background 0.12s, border-color 0.12s, color 0.12s;
}

.note-btn:hover {
  border-color: var(--accent);
  background: var(--accent-soft);
  color: var(--accent-hover);
}

.note-btn-sm {
  height: 26px;
  padding: 0 8px;
  font-size: 12px;
}

.card-actions {
  display: flex;
  flex: none;
  align-items: center;
  gap: 6px;
}

/* ---------- 卡片模式 ---------- */

.cards {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
  gap: 12px;
  align-content: start;
}

.card {
  display: flex;
  flex-direction: column;
  height: 196px;
  overflow: hidden;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: var(--radius);
  transition: border-color 0.12s, box-shadow 0.12s;
}

.card:hover {
  border-color: var(--line-strong);
  box-shadow: var(--shadow-1);
}

.card.picked {
  border-color: var(--accent);
}

.card-edge {
  display: flex;
  flex: none;
  gap: 1px;
  height: 4px;
}

.card-edge i {
  flex: 1;
}

.card-inner {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 8px;
  min-height: 0;
  padding: 10px 12px;
}

.card-head {
  display: flex;
  flex: none;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.card-title {
  flex: 1;
  min-width: 0;
  padding: 0;
  border: 0;
  background: none;
  overflow: hidden;
  color: var(--ink);
  font-size: 15px;
  font-weight: 600;
  text-align: left;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.card-title:hover {
  color: var(--accent-hover);
}

.card-preview {
  flex: 1;
  min-height: 0;
  overflow: hidden;
  cursor: pointer;
}

.card-snippet {
  display: -webkit-box;
  overflow: hidden;
  color: var(--ink-2);
  font-size: 13px;
  line-height: 1.5;
  word-break: break-word;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 4;
}

.card-tags {
  display: flex;
  flex: none;
  align-items: center;
  gap: 4px;
  height: 22px;
  overflow: hidden;
}

.card-tags :deep(.chip) {
  min-width: 0;
  flex-shrink: 1;
}

.card-foot {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-top: 8px;
  border-top: 1px solid var(--line);
}

@media (max-width: 860px) {
  .sidebar {
    display: none;
  }
}
</style>
