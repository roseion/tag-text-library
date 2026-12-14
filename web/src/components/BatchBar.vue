<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { BatchOp } from '@shared/types.ts';
import * as api from '../api.ts';
import ModalDialog from './ModalDialog.vue';
import TagChip from './TagChip.vue';
import TagPicker from './TagPicker.vue';
import { batchImpact, tagsInSelection, type TagUsage } from '../lib/batch.ts';
import { inTreeOrder } from '../lib/editor.ts';
import { tagOptions } from '../lib/tagAdmin.ts';
import { clearSelection, describeError, refreshState, store, tagInfos, toast, visibleTexts } from '../store.ts';

type Action = 'add' | 'remove' | 'replace' | 'delete';

const titles: Record<Action, string> = { add: '给选中的文本加标签', remove: '去掉标签', replace: '替换标签', delete: '删除文本' };

const action = ref<Action | null>(null);
const addTags = ref<string[]>([]);
const removeTags = ref<string[]>([]);
const replaceFrom = ref('');
const replaceTo = ref('');
const working = ref(false);
const error = ref('');

const hiddenCount = computed(() => store.selection.filter((key) => !visibleTexts.value.some((text) => text.key === key)).length);
/** 选中的文本身上现有的标签，各有多少条文本带着。 */
const usage = computed<TagUsage[]>(() => tagsInSelection(store.state?.texts ?? [], store.selection));
const texts = computed(() => store.state?.texts ?? []);

/** 当前对话框对应的批量操作；还没选够时为 null。 */
const op = computed<BatchOp | null>(() => {
  const keys = [...store.selection];
  switch (action.value) {
    case 'add':
      return addTags.value.length > 0 ? { keys, addTags: inTreeOrder(addTags.value, tagInfos.value) } : null;
    case 'remove':
      return removeTags.value.length > 0 ? { keys, removeTags: [...removeTags.value] } : null;
    case 'replace':
      return replaceFrom.value !== '' && replaceTo.value !== '' && replaceFrom.value !== replaceTo.value
        ? { keys, replace: [{ from: replaceFrom.value, to: replaceTo.value }] }
        : null;
    case 'delete':
      return { keys, delete: true };
    default:
      return null;
  }
});
const impact = computed(() => (op.value ? batchImpact(texts.value, op.value) : null));

watch(action, () => {
  addTags.value = [];
  removeTags.value = [];
  replaceFrom.value = '';
  replaceTo.value = '';
  error.value = '';
});

function open(next: Action): void {
  action.value = next;
}

/** 操作完成后的一句总结。 */
function summary(done: BatchOp, changed: number, untaggedAfter: number): string {
  if (done.delete) return `已删除 ${changed} 条文本，文件在库文件夹的 .trash 里`;
  if (done.addTags) {
    if (changed === 0) return '选中的文本已经带着这些标签，没有改动';
    const tags = done.addTags;
    return tags.length > 1
      ? `已给 ${changed} 条文本加上 ${tags.length} 个标签`
      : `已给 ${changed} 条文本加上标签「${tags[0]}」`;
  }
  if (done.removeTags) return `已从 ${changed} 条文本里去掉标签${untaggedAfter > 0 ? `，其中 ${untaggedAfter} 条进入未分类` : ''}`;
  const change = done.replace?.[0];
  return change ? `已把「${change.from}」换成「${change.to}」，涉及 ${changed} 条文本` : '没有改动';
}

async function submit(): Promise<void> {
  const current = op.value;
  if (!current || !store.state || working.value) return;
  const { changed, untaggedAfter } = impact.value!;
  working.value = true;
  error.value = '';
  try {
    await api.batchTexts(store.state.library.id, current);
    action.value = null;
    clearSelection();
    await refreshState();
    toast('ok', summary(current, changed, untaggedAfter));
  } catch (failure) {
    error.value = describeError(failure);
  } finally {
    working.value = false;
  }
}
</script>

<template>
  <Transition name="bar">
    <div v-if="store.selection.length" class="batch-bar" role="region" aria-label="批量操作">
      <span class="count">
        已选 <span class="num">{{ store.selection.length }}</span> 条
        <span v-if="hiddenCount > 0" class="muted hidden">（其中 <span class="num">{{ hiddenCount }}</span> 条不在当前列表）</span>
      </span>
      <button class="btn btn-sm" type="button" @click="open('add')">加标签</button>
      <button class="btn btn-sm" type="button" :disabled="!usage.length" @click="open('remove')">去标签</button>
      <button class="btn btn-sm" type="button" :disabled="!usage.length" @click="open('replace')">替换</button>
      <button class="btn btn-sm danger" type="button" @click="open('delete')">删除</button>
      <button class="btn btn-ghost btn-sm" type="button" @click="clearSelection">取消选择</button>
    </div>
  </Transition>

  <ModalDialog :open="action !== null" :title="action ? titles[action] : ''" width="520px" @close="action = null">
    <template v-if="action === 'add'">
      <p class="hint">
        给选中的 <strong class="num">{{ store.selection.length }}</strong> 条文本加上勾选的标签，已经带着的不重复。
      </p>
      <TagPicker :selected="addTags" @update:selected="addTags = $event" />
      <p v-if="impact" class="dialog-note">
        会改动 <span class="num">{{ impact.changed }}</span> 条文本<template v-if="impact.changed === 0">：选中的文本已经带着这些标签</template>。
      </p>
    </template>

    <template v-else-if="action === 'remove'">
      <p class="hint">
        从选中的 <strong class="num">{{ store.selection.length }}</strong> 条文本里去掉勾选的标签。下面是它们现在带着的：
      </p>
      <div class="usage-list" role="group" aria-label="选择要去掉的标签">
        <label v-for="item in usage" :key="item.path" class="usage">
          <input v-model="removeTags" type="checkbox" :value="item.path" />
          <TagChip :path="item.path" decorative />
          <span class="muted"><span class="num">{{ item.count }}</span> 条</span>
        </label>
      </div>
      <p v-if="impact" class="dialog-note" :class="{ warn: impact.untaggedAfter > 0 }">
        会改动 <span class="num">{{ impact.changed }}</span> 条文本<template v-if="impact.untaggedAfter > 0"
          >，其中 <span class="num">{{ impact.untaggedAfter }}</span> 条会因此一个标签都不剩，进入「未分类」</template
        >。
      </p>
    </template>

    <template v-else-if="action === 'replace'">
      <p class="hint">把选中的文本身上的一个标签整体换成另一个。换成的标签必须在标签树里。</p>
      <div class="field">
        <label for="replace-from">把这个标签</label>
        <select id="replace-from" v-model="replaceFrom" class="select">
          <option value="" disabled>请选择</option>
          <option v-for="item in usage" :key="item.path" :value="item.path">{{ item.path }}（{{ item.count }} 条）</option>
        </select>
      </div>
      <div class="field">
        <label for="replace-to">换成</label>
        <select id="replace-to" v-model="replaceTo" class="select">
          <option value="" disabled>请选择</option>
          <option v-for="option in tagOptions(tagInfos)" :key="option.id" :value="option.label">{{ option.label }}</option>
        </select>
      </div>
      <p v-if="impact" class="dialog-note">会改动 <span class="num">{{ impact.changed }}</span> 条文本。</p>
    </template>

    <template v-else-if="action === 'delete'">
      <p class="hint">
        删除选中的 <strong class="num">{{ store.selection.length }}</strong> 条文本？
      </p>
      <ul class="impact">
        <li>文件会移入库文件夹里的 .trash，需要时可以从那里找回；</li>
        <li>文本本身不进撤销记录，删掉之后不能用「撤销」恢复。</li>
      </ul>
    </template>

    <p v-if="error" class="dialog-error" role="alert">{{ error }}</p>

    <template #footer>
      <button class="btn" type="button" @click="action = null">取消</button>
      <button
        class="btn"
        :class="action === 'delete' ? 'btn-danger' : 'btn-primary'"
        type="button"
        :disabled="!op || working"
        @click="submit"
      >
        {{ action === 'delete' ? '删除' : '确定' }}
      </button>
    </template>
  </ModalDialog>
</template>

<style scoped>
.batch-bar {
  display: flex;
  flex: none;
  align-items: center;
  gap: 8px;
  margin: 0 20px 16px;
  padding: 8px 8px 8px 14px;
  border: 1px solid var(--accent-line);
  border-radius: var(--radius);
  background: var(--accent-soft);
  box-shadow: var(--shadow-1);
}

.batch-bar .btn:last-child {
  margin-left: auto;
}

.batch-bar .btn.danger {
  color: var(--danger);
}

.batch-bar .btn.danger:hover {
  background: var(--danger-soft);
}

.count {
  margin-right: 4px;
  color: var(--accent-hover);
  font-size: 13px;
}

.hidden {
  font-size: 12px;
}

.bar-enter-active,
.bar-leave-active {
  transition: opacity 0.14s, transform 0.14s;
}

.bar-enter-from,
.bar-leave-to {
  opacity: 0;
  transform: translateY(8px);
}

.hint {
  margin-bottom: 12px;
  color: var(--ink-2);
  font-size: 13px;
  line-height: 1.7;
}

.usage-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
  max-height: 240px;
  margin-bottom: 12px;
  padding: 4px;
  overflow: auto;
  border: 1px solid var(--line);
  border-radius: var(--radius);
}

.usage {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 32px;
  padding: 0 8px;
  border-radius: var(--radius-sm);
  font-size: 13px;
  cursor: pointer;
}

.usage:hover {
  background: var(--surface-2);
}

.usage input {
  flex: none;
  width: 15px;
  height: 15px;
  margin: 0;
  accent-color: var(--accent);
}

.usage .chip {
  flex: 1;
}

.impact {
  margin: 0;
  padding-left: 18px;
  color: var(--ink-2);
  font-size: 13px;
  line-height: 1.8;
}

.dialog-note {
  margin-top: 10px;
  color: var(--ink-3);
  font-size: 13px;
}

.dialog-note.warn {
  color: var(--warn);
}

.dialog-error {
  color: var(--danger);
  font-size: 13px;
}
</style>
