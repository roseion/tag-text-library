<script setup lang="ts">
import { computed, ref } from 'vue';
import type { TagNode } from '@shared/types.ts';
import { flattenTags } from '@shared/tagTree.ts';
import { hueOf, swatch } from '../lib/tagColor.ts';
import { isDark, store, tagInfos, toggleTag } from '../store.ts';

const props = defineProps<{ node: TagNode; depth: number }>();

const collapsed = ref(false);

const info = computed(() => tagInfos.value.find((item) => item.id === props.node.id));
const selected = computed(() => info.value !== undefined && store.filter.tagIds.includes(info.value.id));
const color = computed(() => swatch(hueOf(props.node.id), isDark.value).solid);

// 折叠的分支里如果有被选中的标签，仍然展开，免得筛选条件看不见
const hidesSelection = computed(
  () => collapsed.value && flattenTags([props.node]).some((item) => store.filter.tagIds.includes(item.node.id)),
);
const expanded = computed(() => !collapsed.value || hidesSelection.value);
</script>

<template>
  <div class="branch">
    <div class="node" :class="{ selected }" :style="{ '--depth': depth, '--swatch': color }">
      <button
        v-if="node.children.length"
        class="caret"
        type="button"
        :aria-label="expanded ? `折叠「${node.name}」` : `展开「${node.name}」`"
        :aria-expanded="expanded"
        @click="collapsed = !collapsed"
      ></button>
      <span v-else class="caret-spacer" aria-hidden="true"></span>
      <button
        class="label"
        type="button"
        :aria-pressed="selected"
        :title="`${info?.path ?? node.name}　点击筛选，按住 Ctrl 可多选`"
        @click="toggleTag(node.id, $event.ctrlKey || $event.metaKey)"
      >
        <span class="dot" aria-hidden="true"></span>
        <span class="name">{{ node.name }}</span>
        <span class="count num">{{ info?.subtreeCount ?? 0 }}</span>
      </button>
    </div>
    <div v-if="node.children.length && expanded" class="children">
      <TagTreeNode v-for="child in node.children" :key="child.id" :node="child" :depth="depth + 1" />
    </div>
  </div>
</template>

<style scoped>
.branch {
  display: flex;
  flex-direction: column;
}

.node {
  display: flex;
  align-items: center;
  gap: 2px;
  height: 30px;
  margin: 1px 8px 1px calc(8px + var(--depth) * 14px);
  padding-right: 6px;
  border-radius: var(--radius-sm);
  transition: background 0.12s;
}

.node:hover {
  background: var(--surface-2);
}

.node.selected {
  background: var(--accent-soft);
}

.caret,
.label {
  border: 0;
  background: transparent;
  color: inherit;
}

.caret {
  display: grid;
  flex: none;
  place-items: center;
  width: 18px;
  height: 18px;
  padding: 0;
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

.caret:hover {
  background: var(--surface-3);
  color: var(--ink);
}

.caret-spacer {
  flex: none;
  width: 18px;
}

.label {
  display: flex;
  align-items: center;
  align-self: stretch;
  gap: 7px;
  min-width: 0;
  flex: 1;
  padding: 0 4px 0 0;
  border-radius: var(--radius-sm);
  text-align: left;
}

.node.selected .label {
  color: var(--accent-hover);
  font-weight: 600;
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
  text-overflow: ellipsis;
  white-space: nowrap;
}

.count {
  color: var(--ink-3);
  font-size: 12px;
  font-weight: 400;
}

.node.selected .count {
  color: var(--accent-hover);
}
</style>
