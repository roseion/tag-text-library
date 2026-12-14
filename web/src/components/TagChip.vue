<script setup lang="ts">
import { computed } from 'vue';
import { hueForPath, swatch } from '../lib/tagColor.ts';
import { isDark, store, tagInfos, toggleTag } from '../store.ts';

/**
 * 默认是列表里的筛选按钮，点一下按这个标签筛选。
 * removable：编辑器里的“已选标签”，点一下移除，不在标签树里的也能移除。
 * decorative：只用来展示（比如批量操作的候选列表），点了不做任何事。
 */
const props = defineProps<{ path: string; removable?: boolean; decorative?: boolean }>();
const emit = defineEmits<{ remove: [path: string] }>();

const info = computed(() => tagInfos.value.find((item) => item.path === props.path));
const hue = computed(() => hueForPath(props.path, tagInfos.value));
const colors = computed(() => (hue.value === null ? null : swatch(hue.value, isDark.value)));
const selected = computed(() => info.value !== undefined && store.filter.tagIds.includes(info.value.id));
const tint = computed(() => (colors.value ? { background: selected.value ? colors.value.solid : colors.value.bg, color: selected.value ? '#fff' : colors.value.fg } : undefined));
const hint = computed(() => {
  if (props.removable) return colors.value ? `移除标签「${props.path}」` : `标签「${props.path}」不在标签树里，点一下移除`;
  return colors.value ? `按标签「${props.path}」筛选` : `标签「${props.path}」不在标签树里`;
});
const interactive = computed(() => !props.decorative && (props.removable === true || colors.value !== null));

function onClick(): void {
  if (props.removable) emit('remove', props.path);
  else if (info.value) toggleTag(info.value.id);
}
</script>

<template>
  <button
    v-if="interactive"
    type="button"
    class="chip"
    :class="{ selected, missing: !colors, removable }"
    :style="tint"
    :title="hint"
    :aria-label="removable ? hint : undefined"
    @click.stop="onClick"
  >
    <span class="text">{{ path }}</span>
    <span v-if="removable" class="mark" aria-hidden="true">×</span>
  </button>
  <span v-else class="chip" :class="{ missing: !colors }" :style="tint" :title="hint">
    <span class="text">{{ path }}</span>
    <span v-if="!colors" class="mark" aria-hidden="true">?</span>
  </span>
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
  white-space: nowrap;
  transition: background 0.12s, color 0.12s;
}

button.chip:hover {
  filter: brightness(0.96);
}

.chip.missing {
  color: var(--warn);
  background: var(--warn-soft);
  border: 1px dashed var(--warn-line);
}

.text {
  overflow: hidden;
  min-width: 0;
  text-overflow: ellipsis;
}

.mark {
  margin-left: 5px;
  font-size: 13px;
  line-height: 1;
}

.chip.removable .mark {
  opacity: 0.75;
}
</style>
