<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { isComposing } from '../lib/keys.ts';

const props = defineProps<{ open: boolean; title: string; width?: string; zIndex?: number }>();
const emit = defineEmits<{ close: [] }>();
const overlay = ref<HTMLElement | null>(null);

const layer = (element: HTMLElement): number => Number(getComputedStyle(element).zIndex) || 0;

// Esc 关闭。输入法组字时的 Esc 是给输入法的；已经处理过的按键不再管。
// 对话框可能叠着开（比如上面再压一个确认框），只响应最上面那一层。
function onKeydown(event: KeyboardEvent): void {
  if (!props.open || event.key !== 'Escape' || isComposing(event) || event.defaultPrevented) return;
  const opened = [...document.querySelectorAll<HTMLElement>('.overlay')];
  // 层级相同时后挂到页面上的在上面的
  const topmost = opened.reduce((top, element) => (layer(element) >= layer(top) ? element : top));
  if (topmost !== overlay.value) return;
  event.preventDefault();
  emit('close');
}

onMounted(() => window.addEventListener('keydown', onKeydown));
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown));
</script>

<template>
  <Teleport to="body">
    <div v-if="open" ref="overlay" class="overlay" :style="{ zIndex: zIndex ?? undefined }" @mousedown.self="emit('close')">
      <div class="dialog" role="dialog" aria-modal="true" :aria-label="title" :style="{ width: width ?? '440px' }">
        <header class="dialog-head">
          <h2>{{ title }}</h2>
          <button class="btn btn-ghost btn-sm" type="button" aria-label="关闭" @click="emit('close')">✕</button>
        </header>
        <div class="dialog-body">
          <slot />
        </div>
        <footer v-if="$slots.footer" class="dialog-foot">
          <slot name="footer" />
        </footer>
      </div>
    </div>
  </Teleport>
</template>
