<script setup lang="ts">
import { computed } from 'vue';
import { hueForPath, swatch } from '../lib/tagColor.ts';
import { store, tagInfos, toggleTag } from '../store.ts';

const props = defineProps<{ path: string }>();

const info = computed(() => tagInfos.value.find((item) => item.path === props.path));
const hue = computed(() => hueForPath(props.path, tagInfos.value));
const colors = computed(() => (hue.value === null ? null : swatch(hue.value)));
const selected = computed(() => info.value !== undefined && store.filter.tagIds.includes(info.value.id));
</script>

<template>
  <button
    v-if="colors"
    type="button"
    class="chip"
    :class="{ selected }"
    :style="{ background: selected ? colors.solid : colors.bg, color: selected ? '#fff' : colors.fg }"
    :title="`按标签「${path}」筛选`"
    @click.stop="info && toggleTag(info.id)"
  >
    {{ path }}
  </button>
  <span v-else class="chip missing" :title="`标签「${path}」不在标签树里`">{{ path }} ?</span>
</template>

<style scoped>
.chip {
  display: inline-flex;
  align-items: center;
  max-width: 100%;
  height: 22px;
  padding: 0 8px;
  overflow: hidden;
  border: 0;
  border-radius: 11px;
  font-size: 12px;
  line-height: 1;
  text-overflow: ellipsis;
  white-space: nowrap;
  transition: background 0.12s, color 0.12s;
}

button.chip:hover {
  filter: brightness(0.96);
}

.chip.missing {
  color: var(--warn);
  background: var(--warn-soft);
  border: 1px dashed #e3c68a;
}
</style>
