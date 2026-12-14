<script setup lang="ts">
import { ref } from 'vue';
import ConfirmDialog from './components/ConfirmDialog.vue';
import ImportDialog from './components/ImportDialog.vue';
import ModalDialog from './components/ModalDialog.vue';
import NoteModal from './components/NoteModal.vue';
import ThemeModal from './components/ThemeModal.vue';
import ToastHost from './components/ToastHost.vue';
import LibraryListView from './views/LibraryListView.vue';
import SourceView from './views/SourceView.vue';
import TagManagerView from './views/TagManagerView.vue';
import TextView from './views/TextView.vue';
import TextEditorDrawer from './components/TextEditorDrawer.vue';
import TextReaderDrawer from './components/TextReaderDrawer.vue';
import { isComposing } from './lib/keys.ts';
import {
  allTexts,
  describeError,
  openCreate,
  renameCurrentLibrary,
  setView,
  showLibraries,
  sourceCount,
  store,
  toast,
  undoLast,
} from './store.ts';

const renaming = ref(false);
const name = ref('');

function startRename(): void {
  name.value = store.state?.library.name ?? '';
  renaming.value = true;
}

async function submitRename(): Promise<void> {
  try {
    await renameCurrentLibrary(name.value);
    renaming.value = false;
  } catch (error) {
    toast('error', describeError(error));
  }
}
</script>

<template>
  <div class="app">
    <header v-if="store.state" class="topbar">
      <button class="btn btn-ghost back" type="button" @click="showLibraries">‹ 所有库</button>
      <button class="library-name" type="button" title="重命名这个库" @click="startRename">
        {{ store.state.library.name }}
      </button>
      <nav class="tabs" aria-label="视图">
        <button type="button" :class="{ active: store.view === 'texts' }" @click="setView('texts')">
          文本<span class="num badge">{{ allTexts.length }}</span>
        </button>
        <button type="button" :class="{ active: store.view === 'sources' }" @click="setView('sources')">
          来源<span class="num badge">{{ sourceCount }}</span>
        </button>
        <button type="button" :class="{ active: store.view === 'tags' }" @click="setView('tags')">标签管理</button>
      </nav>
      <div class="actions">
        <button
          v-if="store.state.undo"
          class="btn"
          type="button"
          title="撤销最近一次标签或批量操作"
          @click="undoLast"
        >
          撤销：{{ store.state.undo.label }}
        </button>
        <button class="btn" type="button" title="切换明暗模式与皮肤" @click="store.themeOpen = true">外观</button>
        <button class="btn" type="button" @click="store.importOpen = true">导入</button>
        <button class="btn btn-primary" type="button" @click="openCreate">新建文本</button>
      </div>
    </header>

    <main class="main">
      <LibraryListView v-if="store.view === 'libraries'" />
      <TextView v-else-if="store.view === 'texts'" />
      <SourceView v-else-if="store.view === 'sources'" />
      <TagManagerView v-else-if="store.view === 'tags'" />
    </main>

    <ModalDialog :open="renaming" title="重命名库" @close="renaming = false">
      <div class="field">
        <label for="library-name">库名</label>
        <input
          id="library-name"
          v-model="name"
          class="input"
          maxlength="80"
          @keydown.enter="!isComposing($event) && name.trim() && submitRename()"
        />
      </div>
      <p class="muted">只改显示的名字，文件夹名不变。</p>
      <template #footer>
        <button class="btn" type="button" @click="renaming = false">取消</button>
        <button class="btn btn-primary" type="button" :disabled="!name.trim()" @click="submitRename">保存</button>
      </template>
    </ModalDialog>

    <TextReaderDrawer />
    <TextEditorDrawer />
    <NoteModal />
    <ThemeModal />
    <ImportDialog />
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

.topbar {
  display: flex;
  flex: none;
  align-items: center;
  gap: 14px;
  height: 52px;
  padding: 0 16px;
  background: var(--surface);
  border-bottom: 1px solid var(--line);
}

.back {
  color: var(--ink-2);
}

.library-name {
  max-width: 320px;
  overflow: hidden;
  padding: 4px 8px;
  border: 0;
  border-radius: var(--radius-sm);
  background: none;
  font-size: 16px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.library-name:hover {
  background: var(--surface-2);
}

.tabs {
  display: flex;
  align-self: stretch;
  gap: 2px;
  margin-left: 6px;
}

.tabs button {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 0 12px;
  border: 0;
  border-bottom: 2px solid transparent;
  background: none;
  color: var(--ink-2);
}

.tabs button:hover {
  color: var(--ink);
}

.tabs button.active {
  border-bottom-color: var(--accent);
  color: var(--ink);
  font-weight: 600;
}

.badge {
  padding: 0 6px;
  border-radius: 9px;
  background: var(--surface-3);
  color: var(--ink-2);
  font-size: 12px;
  font-weight: 400;
}

.actions {
  display: flex;
  gap: 8px;
  margin-left: auto;
}

@media (max-width: 720px) {
  .library-name {
    display: none;
  }

  .tabs button {
    padding: 0 8px;
  }
}
</style>
