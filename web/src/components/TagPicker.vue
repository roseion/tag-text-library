<script setup lang="ts">
import { computed, ref } from 'vue';
import { inTreeOrder, pickerRows } from '../lib/editor.ts';
import { hueOf, swatch } from '../lib/tagColor.ts';
import { isDark, store, tagInfos } from '../store.ts';

const props = defineProps<{ selected: string[] }>();
const emit = defineEmits<{ 'update:selected': [paths: string[]] }>();

// 手动展开的分支；勾选带出来的展开不算在这里
const opened = ref(new Set<string>());

const pathOf = computed(() => new Map(tagInfos.value.map((info) => [info.id, info.path] as const)));
const infoOf = computed(() => new Map(tagInfos.value.map((info) => [info.id, info] as const)));
const selectedIds = computed(() => {
  const byPath = new Map(tagInfos.value.map((info) => [info.path, info.id] as const));
  return new Set(props.selected.map((path) => byPath.get(path)).filter((id): id is string => id !== undefined));
});
const rows = computed(() => pickerRows(store.state?.tags ?? [], selectedIds.value, opened.value));

const isChecked = (id: string): boolean => selectedIds.value.has(id);

function toggleOpen(id: string): void {
  const next = new Set(opened.value);
  if (!next.delete(id)) next.add(id);
  opened.value = next;
}

/** 勾选或取消一个标签。标签彼此独立：勾了上级只是把它的下级展开，不会替用户勾选它们。 */
function toggle(id: string, checked: boolean): void {
  const path = pathOf.value.get(id);
  if (!path) return;
  const next = checked ? [...props.selected, path] : props.selected.filter((item) => item !== path);
  emit('update:selected', inTreeOrder(next, tagInfos.value));
}
</script>

<template>
  <div class="picker">
    <p v-if="!rows.length" class="picker-empty">
      这个库还没有标签。可以直接在上方输入框手填新标签，或到「标签管理」里先建一棵标签树。
    </p>
    <div v-else class="picker-list" role="group" aria-label="选择标签">
      <div
        v-for="row in rows"
        :key="row.id"
        class="picker-row"
        :class="{ checked: isChecked(row.id) }"
        :style="{ '--depth': row.depth, '--swatch': swatch(hueOf(row.id), isDark).solid }"
      >
        <button
          v-if="row.hasChildren"
          class="caret"
          type="button"
          :aria-expanded="row.expanded"
          :aria-label="`${row.expanded ? '折叠' : '展开'}「${pathOf.get(row.id)}」`"
          :disabled="row.locked"
          :title="row.locked ? '这个分支里有已选的标签，不能折叠' : undefined"
          @click="toggleOpen(row.id)"
        ></button>
        <span v-else class="caret-spacer" aria-hidden="true"></span>
        <label class="check">
          <input
            type="checkbox"
            :checked="isChecked(row.id)"
            :aria-label="pathOf.get(row.id)"
            @change="toggle(row.id, ($event.target as HTMLInputElement).checked)"
          />
          <span class="dot" aria-hidden="true"></span>
          <span class="name">{{ row.name }}</span>
          <span class="count num" :title="`有 ${infoOf.get(row.id)?.directCount ?? 0} 条文本直接挂着这个标签`">
            {{ infoOf.get(row.id)?.directCount ?? 0 }}
          </span>
        </label>
      </div>
    </div>
  </div>
</template>

<style scoped>
.picker {
  overflow: hidden;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--surface);
}

.picker-list {
  max-height: 248px;
  overflow: auto;
  padding: 4px;
}

.picker-empty {
  padding: 14px 16px;
  color: var(--ink-3);
  font-size: 13px;
  line-height: 1.7;
}

.picker-row {
  display: flex;
  align-items: center;
  gap: 2px;
  height: 32px;
  margin-left: calc(var(--depth) * 18px);
  padding-right: 8px;
  border-radius: var(--radius-sm);
  transition: background 0.12s;
}

.picker-row:hover {
  background: var(--surface-2);
}

.picker-row.checked {
  background: var(--accent-soft);
}

.caret {
  display: grid;
  flex: none;
  place-items: center;
  width: 20px;
  height: 20px;
  padding: 0;
  border: 0;
  border-radius: 3px;
  background: transparent;
  color: var(--ink-3);
  line-height: 1;
}

/* 箭头用边框画，比 ▸ 这类字符在任何缩放下都清晰 */
.caret::before {
  width: 6px;
  height: 6px;
  border-right: 1.5px solid currentColor;
  border-bottom: 1.5px solid currentColor;
  content: '';
  transform: rotate(-45deg);
  transition: transform 0.12s;
}

.caret[aria-expanded='true']::before {
  transform: rotate(45deg) translate(1px, 1px);
}

.caret:not(:disabled):hover {
  background: var(--surface-3);
  color: var(--ink);
}

.caret:disabled {
  visibility: hidden;
}

.caret-spacer {
  flex: none;
  width: 20px;
}

.check {
  display: flex;
  align-items: center;
  align-self: stretch;
  gap: 8px;
  flex: 1;
  min-width: 0;
  margin-left: 4px;
  cursor: pointer;
}

.check input {
  flex: none;
  width: 15px;
  height: 15px;
  margin: 0;
  accent-color: var(--accent);
}

.dot {
  flex: none;
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: var(--swatch);
}

.name {
  overflow: hidden;
  flex: 1;
  min-width: 0;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.picker-row.checked .name {
  color: var(--accent-hover);
  font-weight: 600;
}

.count {
  color: var(--ink-3);
  font-size: 12px;
}

.picker-row.checked .count {
  color: var(--accent-hover);
}
</style>
