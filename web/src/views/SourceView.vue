<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { SortKey, TextRecord } from '@shared/types.ts';
import * as api from '../api.ts';
import ModalDialog from '../components/ModalDialog.vue';
import TagChip from '../components/TagChip.vue';
import { copyText } from '../lib/clipboard.ts';
import { formatDateTime } from '../lib/format.ts';
import { isComposing } from '../lib/keys.ts';
import {
  buildSourceGroups,
  EMPTY_SOURCE_KEY,
  filterSourceGroups,
  type SourceGroup,
  type SourceSortKey,
} from '../lib/sources.ts';
import { hueForPath, swatch } from '../lib/tagColor.ts';
import { textSnippet, type TextLayout } from '../lib/viewMode.ts';
import {
  allTexts,
  confirm,
  describeError,
  isDark,
  openNote,
  openReader,
  refreshState,
  setTextLayout,
  store,
  tagInfos,
  toast,
} from '../store.ts';

const collator = new Intl.Collator('zh-Hans-CN');

// ---------- 总览态 ----------

const sourceQuery = ref('');
const sourceSort = ref<SourceSortKey>('count');
const selectedKeys = ref<string[]>([]);

const allGroups = computed(() => buildSourceGroups(allTexts.value));
const visibleGroups = computed(() => filterSourceGroups(allGroups.value, sourceQuery.value, sourceSort.value));
const namedGroupCount = computed(() => allGroups.value.filter((group) => !group.isEmpty).length);
const emptyGroupCount = computed(() => allGroups.value.find((group) => group.isEmpty)?.count ?? 0);

const isGroupSelected = (key: string): boolean => selectedKeys.value.includes(key);
const allVisibleSelected = computed(
  () => visibleGroups.value.length > 0 && visibleGroups.value.every((group) => selectedKeys.value.includes(group.key)),
);

function toggleGroupSelected(key: string, checked: boolean): void {
  selectedKeys.value = checked ? [...selectedKeys.value, key] : selectedKeys.value.filter((item) => item !== key);
}

function selectAllVisibleGroups(): void {
  selectedKeys.value = visibleGroups.value.map((group) => group.key);
}

function clearGroupSelection(): void {
  selectedKeys.value = [];
}

const selectedGroups = computed(() => allGroups.value.filter((group) => selectedKeys.value.includes(group.key)));
const selectedTextKeys = computed(() => selectedGroups.value.flatMap((group) => group.texts.map((text) => text.key)));

// 刷新后剔除已经不存在的勾选来源
watch(allGroups, (groups) => {
  const existing = new Set(groups.map((group) => group.key));
  selectedKeys.value = selectedKeys.value.filter((key) => existing.has(key));
});

// ---------- 详情态 ----------

const activeKey = ref<string | null>(null);
const detailQuery = ref('');
const detailSort = ref<SortKey>('updated');
const copiedKey = ref('');
let copiedTimer: number | null = null;

const layout = computed<TextLayout>(() => store.textLayout);
const activeGroup = computed<SourceGroup | null>(() =>
  activeKey.value === null ? null : (allGroups.value.find((group) => group.key === activeKey.value) ?? null),
);

watch(activeGroup, (group) => {
  if (activeKey.value !== null && group === null) {
    activeKey.value = null;
    detailQuery.value = '';
  }
});

// 切换库时回到来源总览
watch(
  () => store.state?.library.id,
  () => {
    activeKey.value = null;
    selectedKeys.value = [];
    sourceQuery.value = '';
    detailQuery.value = '';
  },
);

function openGroup(key: string): void {
  activeKey.value = key;
  detailQuery.value = '';
}

function backToOverview(): void {
  activeKey.value = null;
  detailQuery.value = '';
}

const detailTexts = computed<TextRecord[]>(() => {
  const group = activeGroup.value;
  if (!group) return [];
  const terms = detailQuery.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const filtered =
    terms.length === 0
      ? group.texts
      : group.texts.filter((text) => {
          const haystack = `${text.title}\n${text.body}\n${text.tags.join('\n')}\n${text.note ?? ''}`.toLowerCase();
          return terms.every((term) => haystack.includes(term));
        });
  return [...filtered].sort((a, b) => {
    if (detailSort.value === 'title') return collator.compare(a.title, b.title);
    if (detailSort.value === 'created') return (b.created ?? '').localeCompare(a.created ?? '');
    return (b.updated ?? '').localeCompare(a.updated ?? '');
  });
});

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

// ---------- 修改 / 合并来源弹窗 ----------

const editDialog = ref<{
  open: boolean;
  sourceKeys: string[];
  textKeys: string[];
  target: string;
  working: boolean;
}>({
  open: false,
  sourceKeys: [],
  textKeys: [],
  target: '',
  working: false,
});

function openEditSources(groups: SourceGroup[]): void {
  if (!groups.length) return;
  const single = groups.length === 1 ? groups[0] : null;
  editDialog.value = {
    open: true,
    sourceKeys: groups.map((group) => group.key),
    textKeys: groups.flatMap((group) => group.texts.map((text) => text.key)),
    target: single && !single.isEmpty ? single.label : '',
    working: false,
  };
}

const existingNamedGroups = computed(() =>
  allGroups.value.filter(
    (group) => !group.isEmpty && !(editDialog.value.sourceKeys.length === 1 && editDialog.value.sourceKeys[0] === group.key),
  ),
);

const mergeTargetGroup = computed(() => {
  const target = editDialog.value.target.trim();
  if (!target) return null;
  const found = allGroups.value.find((group) => !group.isEmpty && group.key === target);
  if (!found) return null;
  if (editDialog.value.sourceKeys.length === 1 && editDialog.value.sourceKeys[0] === found.key) return null;
  return found;
});

async function submitEditSources(): Promise<void> {
  if (!store.state || editDialog.value.working) return;
  const nextSource = editDialog.value.target.trim() || null;
  const textKeys = editDialog.value.textKeys;
  if (!textKeys.length) {
    editDialog.value.open = false;
    return;
  }
  editDialog.value.working = true;
  try {
    const { affected } = await api.batchUpdateSource(store.state.library.id, {
      keys: textKeys,
      source: nextSource,
    });
    editDialog.value.open = false;
    clearGroupSelection();
    await refreshState();
    if (activeKey.value !== null && editDialog.value.sourceKeys.includes(activeKey.value)) {
      activeKey.value = nextSource ?? EMPTY_SOURCE_KEY;
    }
    toast('ok', affected > 0 ? `已更新 ${affected} 条文本的来源` : '来源没有变化');
  } catch (error) {
    toast('error', describeError(error));
  } finally {
    editDialog.value.working = false;
  }
}

async function clearSelectedSources(): Promise<void> {
  if (!store.state) return;
  const groups = selectedGroups.value.filter((group) => !group.isEmpty);
  const textKeys = groups.flatMap((group) => group.texts.map((text) => text.key));
  if (!textKeys.length) {
    toast('ok', '选中的来源本来就没有填写出处');
    return;
  }
  const ok = await confirm({
    title: `清空这 ${textKeys.length} 条文本的来源？`,
    message: '清空后这些文本会归入「未填写来源」，不会修改正文，可在顶栏一键撤销。',
    okText: '清空来源',
    danger: true,
  });
  if (!ok) return;
  try {
    const { affected } = await api.batchUpdateSource(store.state.library.id, {
      keys: textKeys,
      source: null,
    });
    clearGroupSelection();
    await refreshState();
    toast('ok', `已清空 ${affected} 条文本的来源`);
  } catch (error) {
    toast('error', describeError(error));
  }
}
</script>

<template>
  <div class="source-view">
    <!-- 一级：来源总览 -->
    <section v-if="activeGroup === null" class="pane">
      <div class="toolbar">
        <input
          v-model="sourceQuery"
          class="input search"
          type="search"
          placeholder="搜索来源名称或路径（支持多个关键词，按空格分隔）"
          aria-label="搜索来源"
        />
        <select v-model="sourceSort" class="select sort" aria-label="排序">
          <option value="count">按条数最多</option>
          <option value="name">按名称</option>
          <option value="updated">最近更新</option>
        </select>
      </div>

      <p class="result-line">
        共 <span class="num">{{ namedGroupCount }}</span> 个来源
        <template v-if="emptyGroupCount > 0">
          （另有 <span class="num">{{ emptyGroupCount }}</span> 条未填写来源）
        </template>
        <template v-if="sourceQuery.trim() && visibleGroups.length !== allGroups.length">
          · 当前匹配 <span class="num">{{ visibleGroups.length }}</span> 项
          <button type="button" class="link" @click="sourceQuery = ''">清除搜索</button>
        </template>
        <button v-if="visibleGroups.length && allVisibleSelected" type="button" class="link" @click="clearGroupSelection">
          取消全选
        </button>
        <button v-else-if="visibleGroups.length" type="button" class="link" @click="selectAllVisibleGroups">
          全选当前
        </button>
      </p>

      <ul v-if="visibleGroups.length" class="source-grid">
        <li
          v-for="group in visibleGroups"
          :key="group.key"
          class="source-card"
          :class="{ picked: isGroupSelected(group.key), empty: group.isEmpty }"
        >
          <div class="source-card-top">
            <input
              type="checkbox"
              class="pick"
              :checked="isGroupSelected(group.key)"
              :aria-label="`选择来源「${group.label}」`"
              @change="toggleGroupSelected(group.key, ($event.target as HTMLInputElement).checked)"
            />
            <button
              type="button"
              class="source-title"
              :title="group.label"
              @click="openGroup(group.key)"
            >
              {{ group.label }}
            </button>
            <span class="num source-count">{{ group.count }} 条</span>
          </div>

          <div
            class="source-card-body"
            role="button"
            tabindex="0"
            :aria-label="`查看来源「${group.label}」下的文本`"
            @click="openGroup(group.key)"
            @keydown.enter.prevent="openGroup(group.key)"
          >
            <span class="meta">最近更新 <span class="num">{{ formatDateTime(group.latestUpdated) || '—' }}</span></span>
          </div>

          <div class="source-card-foot">
            <a
              v-if="group.isUrl"
              class="link-btn"
              :href="group.label"
              target="_blank"
              rel="noopener noreferrer"
              @click.stop
            >
              打开 ↗
            </a>
            <span v-else class="meta">{{ group.isEmpty ? '无出处记录' : '文本出处' }}</span>
            <button type="button" class="btn btn-sm" @click.stop="openEditSources([group])">
              {{ group.isEmpty ? '统一填写' : '修改来源' }}
            </button>
          </div>
        </li>
      </ul>

      <div v-else class="empty-state">
        <strong>{{ allTexts.length === 0 ? '这个库还没有文本' : '没有匹配的来源' }}</strong>
        <span v-if="allTexts.length === 0">新建或导入文本后，这里会按来源自动归类汇总。</span>
        <span v-else>换个关键词试试，或清空搜索查看全部来源。</span>
        <button v-if="sourceQuery.trim()" type="button" class="btn" @click="sourceQuery = ''">清除搜索</button>
      </div>

      <div v-if="selectedKeys.length > 0" class="batch-bar" role="region" aria-label="批量修改来源">
        <span class="batch-summary">
          已选 <strong class="num">{{ selectedKeys.length }}</strong> 个来源（共
          <strong class="num">{{ selectedTextKeys.length }}</strong> 条文本）
        </span>
        <div class="batch-actions">
          <button type="button" class="btn btn-primary btn-sm" @click="openEditSources(selectedGroups)">
            修改 / 合并来源
          </button>
          <button type="button" class="btn btn-danger btn-sm" @click="clearSelectedSources">清空来源</button>
          <button type="button" class="btn btn-ghost btn-sm" @click="clearGroupSelection">取消选择</button>
        </div>
      </div>
    </section>

    <!-- 二级：某个来源下的全部文本 -->
    <section v-else class="pane">
      <div class="detail-head">
        <button type="button" class="btn btn-ghost btn-sm" @click="backToOverview">‹ 返回所有来源</button>
        <h2 class="detail-title" :title="activeGroup.label">{{ activeGroup.label }}</h2>
        <span class="num badge">{{ activeGroup.count }} 条</span>
        <div class="detail-head-actions">
          <a
            v-if="activeGroup.isUrl"
            class="btn btn-sm"
            :href="activeGroup.label"
            target="_blank"
            rel="noopener noreferrer"
          >
            打开链接 ↗
          </a>
          <button type="button" class="btn btn-sm" @click="openEditSources([activeGroup])">
            {{ activeGroup.isEmpty ? '统一填写来源' : '修改该来源' }}
          </button>
        </div>
      </div>

      <div class="toolbar">
        <input
          v-model="detailQuery"
          class="input search"
          type="search"
          placeholder="在此来源内搜索标题、正文、标签、备注"
          aria-label="在此来源内搜索"
        />
        <select v-model="detailSort" class="select sort" aria-label="排序">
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

      <p class="result-line">
        <span class="num">{{ detailTexts.length }}</span> 条文本
        <template v-if="detailQuery.trim() && detailTexts.length !== activeGroup.count">
          （该来源共 <span class="num">{{ activeGroup.count }}</span> 条）
          <button type="button" class="link" @click="detailQuery = ''">清除搜索</button>
        </template>
      </p>

      <template v-if="detailTexts.length">
        <ul v-if="layout === 'list'" class="list">
          <li v-for="record in detailTexts" :key="record.key" class="row">
            <span class="edge" aria-hidden="true">
              <i v-for="(color, index) in edges(record)" :key="index" :style="{ background: color }"></i>
            </span>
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
          <li v-for="record in detailTexts" :key="record.key" class="card">
            <span class="card-edge" aria-hidden="true">
              <i v-for="(color, index) in edges(record)" :key="index" :style="{ background: color }"></i>
            </span>
            <div class="card-inner">
              <div class="card-head">
                <button type="button" class="card-title" :title="record.title" @click="openReader(record)">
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

      <div v-else class="empty-state">
        <strong>没有符合条件的文本</strong>
        <span>换个搜索词试试。</span>
        <button type="button" class="btn" @click="detailQuery = ''">清除搜索</button>
      </div>
    </section>

    <!-- 修改 / 合并来源弹窗 -->
    <ModalDialog
      :open="editDialog.open"
      :title="editDialog.sourceKeys.length > 1 ? '批量修改 / 合并来源' : '修改来源'"
      width="480px"
      @close="editDialog.open = false"
    >
      <p class="dialog-lead">
        将影响 <strong class="num">{{ editDialog.textKeys.length }}</strong> 条文本（来自
        <strong class="num">{{ editDialog.sourceKeys.length }}</strong> 个来源），正文保持原样不变，可在顶栏一键撤销。
      </p>
      <div class="field">
        <label for="target-source-input">目标来源名</label>
        <input
          id="target-source-input"
          v-model="editDialog.target"
          class="input"
          type="text"
          placeholder="输入新来源名，或留空以清空来源"
          @keydown.enter="!isComposing($event) && submitEditSources()"
        />
      </div>
      <p v-if="mergeTargetGroup" class="merge-hint">
        将与已有来源「{{ mergeTargetGroup.label }}」（现有 <span class="num">{{ mergeTargetGroup.count }}</span> 条）合并。
      </p>
      <p v-else-if="!editDialog.target.trim()" class="warn-hint">
        留空将清空这 {{ editDialog.textKeys.length }} 条文本的来源，归入「未填写来源」。
      </p>

      <div v-if="existingNamedGroups.length" class="quick-pick">
        <span class="muted">或点选已有来源直接合并：</span>
        <div class="quick-list">
          <button
            v-for="group in existingNamedGroups.slice(0, 16)"
            :key="group.key"
            type="button"
            class="quick-chip"
            :class="{ active: editDialog.target.trim() === group.label }"
            :title="group.label"
            @click="editDialog.target = group.label"
          >
            <span class="quick-text">{{ group.label }}</span>
            <span class="num quick-count">{{ group.count }}</span>
          </button>
        </div>
      </div>

      <template #footer>
        <button type="button" class="btn" @click="editDialog.open = false">取消</button>
        <button
          type="button"
          class="btn"
          :class="editDialog.target.trim() ? 'btn-primary' : 'btn-danger'"
          :disabled="editDialog.working"
          @click="submitEditSources"
        >
          {{ editDialog.working ? '处理中…' : editDialog.target.trim() ? '确定修改' : '清空来源' }}
        </button>
      </template>
    </ModalDialog>
  </div>
</template>

<style scoped>
.source-view {
  display: flex;
  flex: 1;
  min-height: 0;
}

.pane {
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

.sort {
  width: 132px;
  height: 36px;
}

.result-line {
  padding: 2px 20px 8px;
  color: var(--ink-2);
  font-size: 13px;
}

.link {
  margin-left: 8px;
  padding: 0;
  border: 0;
  background: none;
  color: var(--accent);
}

/* ---------- 来源卡片网格 ---------- */

.source-grid {
  display: grid;
  flex: 1;
  grid-template-columns: repeat(auto-fill, minmax(270px, 1fr));
  gap: 12px;
  align-content: start;
  min-height: 0;
  margin: 0;
  padding: 0 20px 24px;
  overflow: auto;
  list-style: none;
}

.source-card {
  display: flex;
  flex-direction: column;
  height: 128px;
  padding: 12px;
  overflow: hidden;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: var(--radius);
  transition: border-color 0.12s, box-shadow 0.12s;
}

.source-card:hover {
  border-color: var(--line-strong);
  box-shadow: var(--shadow-1);
}

.source-card.picked {
  border-color: var(--accent);
}

.source-card.empty {
  border-style: dashed;
  background: var(--surface-2);
}

.source-card-top {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  min-height: 42px;
}

.pick {
  flex: none;
  width: 15px;
  height: 15px;
  margin: 3px 0 0;
  accent-color: var(--accent);
}

.source-title {
  flex: 1;
  min-width: 0;
  padding: 0;
  border: 0;
  background: none;
  display: -webkit-box;
  overflow: hidden;
  color: var(--ink);
  font-size: 14px;
  font-weight: 600;
  line-height: 1.45;
  text-align: left;
  word-break: break-all;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

.source-title:hover {
  color: var(--accent-hover);
}

.source-count {
  flex: none;
  padding: 2px 7px;
  border-radius: 10px;
  background: var(--surface-3);
  color: var(--ink-2);
  font-size: 12px;
  line-height: 1.4;
}

.source-card-body {
  flex: 1;
  display: flex;
  align-items: center;
  min-height: 0;
  cursor: pointer;
}

.source-card-foot {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-top: 8px;
  border-top: 1px solid var(--line);
}

.link-btn {
  color: var(--accent);
  font-size: 12px;
  text-decoration: none;
}

.link-btn:hover {
  text-decoration: underline;
}

/* ---------- 批量操作栏 ---------- */

.batch-bar {
  display: flex;
  flex: none;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 20px;
  border-top: 1px solid var(--line);
  background: var(--surface);
  box-shadow: var(--shadow-up);
}

.batch-summary {
  color: var(--ink-2);
  font-size: 13px;
}

.batch-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

/* ---------- 详情态 ---------- */

.detail-head {
  display: flex;
  flex: none;
  align-items: center;
  gap: 10px;
  padding: 12px 20px 4px;
  min-width: 0;
}

.detail-title {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  font-size: 16px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.detail-head-actions {
  display: flex;
  flex: none;
  align-items: center;
  gap: 8px;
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

.empty-state {
  display: flex;
  flex: 1;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 40px 20px;
  color: var(--ink-2);
  text-align: center;
}

.empty-state strong {
  color: var(--ink);
  font-size: 15px;
}

/* ---------- 弹窗 ---------- */

.dialog-lead {
  margin-bottom: 12px;
  color: var(--ink-2);
  font-size: 13px;
}

.merge-hint {
  margin-top: 8px;
  color: var(--accent-hover);
  font-size: 13px;
}

.warn-hint {
  margin-top: 8px;
  color: var(--warn);
  font-size: 13px;
}

.quick-pick {
  margin-top: 14px;
}

.quick-pick .muted {
  display: block;
  margin-bottom: 6px;
  font-size: 12px;
}

.quick-list {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  max-height: 132px;
  overflow: auto;
}

.quick-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 100%;
  height: 26px;
  padding: 0 9px;
  border: 1px solid var(--line-strong);
  border-radius: 13px;
  background: var(--surface);
  color: var(--ink-2);
  font-size: 12px;
}

.quick-chip:hover {
  border-color: var(--accent);
  color: var(--ink);
}

.quick-chip.active {
  border-color: var(--accent);
  background: var(--accent-soft);
  color: var(--accent-hover);
}

.quick-text {
  overflow: hidden;
  min-width: 0;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.quick-count {
  flex: none;
  color: var(--ink-3);
  font-size: 11px;
}
</style>
