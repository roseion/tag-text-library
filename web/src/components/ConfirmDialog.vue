<script setup lang="ts">
import { onBeforeUnmount, onMounted } from 'vue';
import ModalDialog from './ModalDialog.vue';
import { isComposing } from '../lib/keys.ts';
import { resolveConfirm, store } from '../store.ts';

// Esc 等于“取消”。输入法组字时的 Esc 是给输入法的；下面一层（比如编辑抽屉）处理过的也不再管
function onKeydown(event: KeyboardEvent): void {
  if (!store.confirm || event.key !== 'Escape' || isComposing(event) || event.defaultPrevented) return;
  event.preventDefault();
  resolveConfirm(false);
}

onMounted(() => window.addEventListener('keydown', onKeydown));
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown));
</script>

<template>
  <ModalDialog
    :open="store.confirm !== null"
    :title="store.confirm?.title ?? ''"
    width="420px"
    @close="resolveConfirm(false)"
  >
    <template v-if="store.confirm">
      <p v-if="store.confirm.message" class="confirm-message">{{ store.confirm.message }}</p>
      <div class="confirm-actions">
        <button class="btn" type="button" @click="resolveConfirm(false)">取消</button>
        <button
          class="btn"
          :class="store.confirm.danger ? 'btn-danger' : 'btn-primary'"
          type="button"
          @click="resolveConfirm(true)"
        >
          {{ store.confirm.okText }}
        </button>
      </div>
    </template>
  </ModalDialog>
</template>

<style scoped>
.confirm-message {
  color: var(--ink-2);
  white-space: pre-line;
}

.confirm-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 18px;
}
</style>
