<script setup lang="ts">
import ModalDialog from './ModalDialog.vue';
import { resolveConfirm, store } from '../store.ts';
</script>

<template>
  <ModalDialog
    :open="store.confirm !== null"
    :title="store.confirm?.title ?? ''"
    width="420px"
    :z-index="70"
    @close="resolveConfirm(false)"
  >
    <template v-if="store.confirm">
      <p v-if="store.confirm.message" class="confirm-message">{{ store.confirm.message }}</p>
      <div class="confirm-actions">
        <button v-if="store.confirm.cancelText !== null" class="btn" type="button" @click="resolveConfirm(false)">
          {{ store.confirm.cancelText }}
        </button>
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
