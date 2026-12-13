<script setup lang="ts">
import ConfirmDialog from './components/ConfirmDialog.vue';
import ToastHost from './components/ToastHost.vue';
import LibraryListView from './views/LibraryListView.vue';
import { store } from './store.ts';
</script>

<template>
  <div class="app">
    <main class="main">
      <LibraryListView v-if="store.view === 'libraries'" />
    </main>
    <ConfirmDialog />
    <ToastHost />
  </div>
</template>

<style>
.app {
  display: flex;
  flex-direction: column;
  height: 100%;
}

.main {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
}
</style>
