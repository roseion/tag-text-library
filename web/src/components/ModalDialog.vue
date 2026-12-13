<script setup lang="ts">
defineProps<{ open: boolean; title: string; width?: string }>();
const emit = defineEmits<{ close: [] }>();
</script>

<template>
  <Teleport to="body">
    <div v-if="open" class="overlay" @mousedown.self="emit('close')">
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
