<script setup lang="ts">
import ModalDialog from './ModalDialog.vue';
import {
  DARK_SKINS,
  LIGHT_SKINS,
  type DarkSkin,
  type LightSkin,
  type ThemeMode,
} from '../lib/theme.ts';
import {
  resolvedTheme,
  setDarkSkin,
  setLightSkin,
  setThemeMode,
  store,
} from '../store.ts';

const modes: { value: ThemeMode; label: string }[] = [
  { value: 'system', label: '跟随系统' },
  { value: 'light', label: '浅色' },
  { value: 'dark', label: '深色' },
];
</script>

<template>
  <ModalDialog :open="store.themeOpen" title="外观与皮肤" width="560px" @close="store.themeOpen = false">
    <section class="theme-section">
      <div class="section-head">
        <h3>明暗模式</h3>
        <span v-if="store.theme.mode === 'system'" class="muted">
          当前系统为{{ store.theme.systemDark ? '深色' : '浅色' }}
        </span>
      </div>
      <div class="mode-group" role="group" aria-label="明暗模式">
        <button
          v-for="item in modes"
          :key="item.value"
          type="button"
          class="mode-btn"
          :class="{ active: store.theme.mode === item.value }"
          :aria-pressed="store.theme.mode === item.value"
          @click="setThemeMode(item.value)"
        >
          {{ item.label }}
        </button>
      </div>
    </section>

    <section class="theme-section">
      <div class="section-head">
        <h3>浅色皮肤</h3>
        <span class="muted">{{ resolvedTheme === 'light' ? '当前生效' : '浅色时生效' }}</span>
      </div>
      <div class="skin-grid">
        <button
          v-for="skin in LIGHT_SKINS"
          :key="skin.id"
          type="button"
          class="skin-card"
          :class="{ selected: store.theme.lightSkin === skin.id }"
          :aria-pressed="store.theme.lightSkin === skin.id"
          @click="setLightSkin(skin.id as LightSkin)"
        >
          <span class="skin-preview" :style="{ background: skin.preview.bg }">
            <span class="preview-panel" :style="{ background: skin.preview.surface }">
              <span class="preview-dot" :style="{ background: skin.preview.accent }"></span>
              <span class="preview-line" :style="{ background: skin.preview.ink }"></span>
            </span>
            <span class="preview-bar" :style="{ background: skin.preview.accent }"></span>
          </span>
          <span class="skin-meta">
            <span class="skin-name">
              {{ skin.name }}
              <span v-if="store.theme.lightSkin === skin.id" class="skin-check" aria-hidden="true">✓</span>
            </span>
            <span class="skin-desc">{{ skin.desc }}</span>
          </span>
        </button>
      </div>
    </section>

    <section class="theme-section">
      <div class="section-head">
        <h3>深色皮肤</h3>
        <span class="muted">{{ resolvedTheme === 'dark' ? '当前生效' : '深色时生效' }}</span>
      </div>
      <div class="skin-grid">
        <button
          v-for="skin in DARK_SKINS"
          :key="skin.id"
          type="button"
          class="skin-card"
          :class="{ selected: store.theme.darkSkin === skin.id }"
          :aria-pressed="store.theme.darkSkin === skin.id"
          @click="setDarkSkin(skin.id as DarkSkin)"
        >
          <span class="skin-preview" :style="{ background: skin.preview.bg }">
            <span class="preview-panel" :style="{ background: skin.preview.surface }">
              <span class="preview-dot" :style="{ background: skin.preview.accent }"></span>
              <span class="preview-line" :style="{ background: skin.preview.ink }"></span>
            </span>
            <span class="preview-bar" :style="{ background: skin.preview.accent }"></span>
          </span>
          <span class="skin-meta">
            <span class="skin-name">
              {{ skin.name }}
              <span v-if="store.theme.darkSkin === skin.id" class="skin-check" aria-hidden="true">✓</span>
            </span>
            <span class="skin-desc">{{ skin.desc }}</span>
          </span>
        </button>
      </div>
    </section>

    <template #footer>
      <button type="button" class="btn btn-primary" @click="store.themeOpen = false">完成</button>
    </template>
  </ModalDialog>
</template>

<style scoped>
.theme-section + .theme-section {
  margin-top: 18px;
}

.section-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 8px;
}

.section-head h3 {
  color: var(--ink);
  font-size: 13px;
  font-weight: 600;
}

.section-head .muted {
  font-size: 12px;
}

.mode-group {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  overflow: hidden;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius-sm);
}

.mode-btn {
  height: 34px;
  border: 0;
  background: var(--surface);
  color: var(--ink-2);
  font-size: 13px;
  transition: background 0.12s, color 0.12s;
}

.mode-btn + .mode-btn {
  border-left: 1px solid var(--line-strong);
}

.mode-btn:hover:not(.active) {
  background: var(--surface-2);
  color: var(--ink);
}

.mode-btn.active {
  background: var(--accent);
  color: var(--on-accent);
  font-weight: 600;
}

.skin-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
}

.skin-card {
  display: flex;
  flex-direction: column;
  padding: 8px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--surface);
  text-align: left;
  transition: border-color 0.12s, box-shadow 0.12s;
}

.skin-card:hover {
  border-color: var(--line-strong);
  box-shadow: var(--shadow-1);
}

.skin-card.selected {
  border-color: var(--accent);
  box-shadow: 0 0 0 1px var(--accent);
}

.skin-preview {
  display: flex;
  flex-direction: column;
  gap: 6px;
  height: 54px;
  padding: 7px;
  border-radius: var(--radius-sm);
  border: 1px solid rgb(128 128 128 / 18%);
}

.preview-panel {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: 1;
  padding: 0 7px;
  border-radius: 3px;
}

.preview-dot {
  flex: none;
  width: 8px;
  height: 8px;
  border-radius: 50%;
}

.preview-line {
  flex: 1;
  height: 5px;
  border-radius: 3px;
  opacity: 0.72;
}

.preview-bar {
  width: 42%;
  height: 5px;
  border-radius: 3px;
}

.skin-meta {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin-top: 8px;
}

.skin-name {
  display: flex;
  align-items: center;
  justify-content: space-between;
  color: var(--ink);
  font-size: 13px;
  font-weight: 600;
}

.skin-check {
  color: var(--accent);
  font-size: 13px;
}

.skin-desc {
  color: var(--ink-3);
  font-size: 11px;
  line-height: 1.45;
}

@media (max-width: 560px) {
  .skin-grid {
    grid-template-columns: 1fr;
  }
}
</style>
