<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import type { TagInfo } from '@shared/types.ts';
import * as api from '../api.ts';
import ModalDialog from '../components/ModalDialog.vue';
import TagChip from '../components/TagChip.vue';
import {
  deleteImpact,
  invalidTagGroups,
  renamedPath,
  tagNameProblem,
  tagOptions,
  type InvalidTagGroup,
} from '../lib/tagAdmin.ts';
import { formatDateTime } from '../lib/format.ts';
import { isComposing } from '../lib/keys.ts';
import { hueForPath, swatch } from '../lib/tagColor.ts';
import { allTexts, confirm, describeError, isDark, refreshState, store, tagInfos, toast, undoLast } from '../store.ts';

type Dialog = 'none' | 'create' | 'rename' | 'move' | 'merge' | 'delete';

/** 下拉框里“顶层”这一项的值 */
const TOP = '__top__';
const titles: Record<Dialog, string> = {
  none: '',
  create: '新建标签',
  rename: '重命名标签',
  move: '移动标签',
  merge: '合并标签',
  delete: '删除标签',
};
const submitText: Record<Dialog, string> = { none: '', create: '新建', rename: '改名', move: '移动', merge: '合并', delete: '删除' };

const dialog = ref<Dialog>('none');
/** 正在被重命名 / 移动 / 合并 / 删除的标签；新建时为空 */
const target = ref<TagInfo | null>(null);
const name = ref('');
const parentId = ref('');
const mergeTargetId = ref('');
const cascade = ref(false);
const error = ref('');
const working = ref(false);
const nameInput = ref<HTMLInputElement | null>(null);

const libraryId = computed(() => store.state?.library.id ?? '');
const topCount = computed(() => tagInfos.value.filter((info) => info.depth === 0).length);
const groups = computed(() => invalidTagGroups(allTexts.value));

const infoById = (id: string): TagInfo | undefined => tagInfos.value.find((info) => info.id === id);
const colorOf = (info: TagInfo): string => swatch(hueForPath(info.path, tagInfos.value) ?? 0, isDark.value).solid;
/** 上级的路径，给缩进后的子标签当上下文。 */
const parentPathOf = (info: TagInfo): string => info.path.slice(0, Math.max(0, info.path.length - info.name.length - 1));

// ---------- 对话框里的派生状态 ----------

const trimmedName = computed(() => name.value.trim());
const nameIssue = computed(() => tagNameProblem(name.value));
const parentInfo = computed(() => (parentId.value === TOP ? null : infoById(parentId.value)));
const parentChosen = computed(() => parentId.value === TOP || parentInfo.value !== undefined);
const createPath = computed(() => {
  if (!trimmedName.value || !parentChosen.value) return '';
  const parent = parentInfo.value?.path;
  return parent ? `${parent}/${trimmedName.value}` : trimmedName.value;
});

const moveOptions = computed(() => {
  const current = target.value;
  // 现在的上级不用列出来：移过去等于没动
  return current ? tagOptions(tagInfos.value, current.id).filter((option) => option.id !== current.parentId) : [];
});
const movePath = computed(() => {
  const current = target.value;
  if (!current || !parentChosen.value) return '';
  const parent = parentInfo.value?.path;
  return parent ? `${parent}/${current.name}` : current.name;
});

const mergeOptions = computed(() => (target.value ? tagOptions(tagInfos.value, target.value.id) : []));
const mergeTarget = computed(() => infoById(mergeTargetId.value));

const impact = computed(() => (target.value ? deleteImpact(tagInfos.value, allTexts.value, target.value.id, cascade.value) : null));
const childTags = computed(() => (target.value ? tagInfos.value.filter((info) => info.path.startsWith(`${target.value!.path}/`)) : []));

/** 保存按钮能不能点。 */
const canSubmit = computed(() => {
  switch (dialog.value) {
    case 'create':
      return !nameIssue.value && parentChosen.value;
    case 'rename':
      return !nameIssue.value && trimmedName.value !== target.value?.name;
    case 'move':
      return parentChosen.value;
    case 'merge':
      return mergeTarget.value !== undefined;
    case 'delete':
      return impact.value !== null && (impact.value.childTags === 0 || cascade.value);
    default:
      return false;
  }
});

/** 字段下面的一句提醒。 */
const problem = computed(() => {
  if (dialog.value === 'create' || dialog.value === 'rename') return nameIssue.value;
  return null;
});

// ---------- 打开与提交 ----------

function open(kind: Dialog, info?: TagInfo): void {
  target.value = info ?? null;
  name.value = kind === 'rename' ? (info?.name ?? '') : '';
  // 从某一行的“加下级”进来时，上级已经选好
  parentId.value = kind === 'create' && info ? info.id : '';
  mergeTargetId.value = '';
  cascade.value = false;
  error.value = '';
  dialog.value = kind;
}

watch(dialog, async (kind) => {
  if (kind === 'none') return;
  await nextTick();
  if (kind === 'create' || kind === 'rename') {
    nameInput.value?.focus();
    if (kind === 'rename') nameInput.value?.select();
  }
});

async function submit(): Promise<void> {
  if (working.value || !canSubmit.value) return;
  const current = target.value;
  error.value = '';
  working.value = true;
  try {
    switch (dialog.value) {
      case 'create': {
        const created = await api.createTag(libraryId.value, { parentId: parentId.value === TOP ? null : parentId.value, name: trimmedName.value });
        toast('ok', `已新建标签「${created.path}」`);
        await refreshState();
        break;
      }
      case 'rename': {
        const path = renamedPath(current!.path, trimmedName.value);
        store.state = await api.renameTag(libraryId.value, current!.id, trimmedName.value);
        toast('ok', `已改名为「${path}」，${current!.subtreeCount} 条文本的标签已同步`);
        break;
      }
      case 'move': {
        store.state = await api.moveTag(libraryId.value, current!.id, parentId.value === TOP ? null : parentId.value);
        toast('ok', `已移动到「${movePath.value}」，${current!.subtreeCount} 条文本的标签已同步`);
        break;
      }
      case 'merge': {
        const into = mergeTarget.value!.path;
        store.state = await api.mergeTag(libraryId.value, current!.id, mergeTargetId.value);
        toast('ok', `已把「${current!.name}」合并到「${into}」`);
        break;
      }
      case 'delete': {
        // 影响数要在删除前记下来：删完标签就不在树里了
        const { untaggedAfter } = impact.value!;
        store.state = await api.deleteTag(libraryId.value, current!.id, cascade.value);
        toast('ok', `已删除标签「${current!.path}」${untaggedAfter > 0 ? `，${untaggedAfter} 条文本进入未分类` : ''}`);
        break;
      }
      default:
        return;
    }
    dialog.value = 'none';
  } catch (failure) {
    // 服务端给出的是中文说明（比如“同级下已有同名标签”），留在对话框里
    error.value = describeError(failure);
  } finally {
    working.value = false;
  }
}

// ---------- 待整理 ----------

/** 按路径把缺的标签补建出来，引用它的文本随即归位。 */
async function fixCreate(group: InvalidTagGroup): Promise<void> {
  try {
    store.state = await api.ensureTags(libraryId.value, [group.path]);
    toast('ok', `已补建标签「${group.path}」，${group.keys.length} 条文本已归位`);
  } catch (failure) {
    toast('error', describeError(failure));
  }
}

async function fixRemove(group: InvalidTagGroup): Promise<void> {
  const ok = await confirm({
    title: `去掉标签「${group.path}」？`,
    message: `会从 ${group.keys.length} 条文本里去掉这个标签。去掉后一个标签都不剩的文本会进入「未分类」。`,
    okText: '去掉',
    danger: true,
  });
  if (!ok) return;
  try {
    await api.batchTexts(libraryId.value, { keys: group.keys, removeTags: [group.path] });
    await refreshState();
    toast('ok', `已从 ${group.keys.length} 条文本里去掉「${group.path}」`);
  } catch (failure) {
    toast('error', describeError(failure));
  }
}
</script>

<template>
  <section class="tag-manager" aria-label="标签管理">
    <header class="manager-head">
      <div class="summary">
        <h1>标签树</h1>
        <p class="muted">
          共 <span class="num">{{ tagInfos.length }}</span> 个标签，<span class="num">{{ topCount }}</span> 个顶层。
          调整标签树会同步改写文本文件头部的标签行，正文不动，每一步都可以撤销。
        </p>
      </div>
      <button class="btn btn-primary" type="button" @click="open('create')">新建标签</button>
    </header>

    <div v-if="store.state?.undo" class="undo-strip" role="status">
      <span>
        上一步「{{ store.state.undo.label }}」（<span class="num">{{ formatDateTime(store.state.undo.createdAt) }}</span
        >）改动过的文件可以恢复原样。
      </span>
      <button class="btn btn-sm" type="button" @click="undoLast">撤销上一步：{{ store.state.undo.label }}</button>
    </div>

    <div class="manager-body">
      <div class="panel tree-panel">
        <ul v-if="tagInfos.length" class="rows">
          <li
            v-for="info in tagInfos"
            :key="info.id"
            class="tag-row"
            :class="{ top: info.depth === 0 }"
            :style="{ '--depth': info.depth, '--swatch': colorOf(info) }"
          >
            <span class="dot" aria-hidden="true"></span>
            <span class="name">{{ info.name }}</span>
            <span v-if="info.depth > 0" class="parent" :title="parentPathOf(info)">{{ parentPathOf(info) }}</span>
            <span class="counts" :title="`直接挂这个标签的文本数 / 连同全部下级的文本数`">
              直接 <span class="num">{{ info.directCount }}</span>
              <span class="sep">·</span>
              含下级 <span class="num">{{ info.subtreeCount }}</span>
            </span>
            <span class="row-actions">
              <button class="btn btn-ghost btn-sm" type="button" :aria-label="`在「${info.path}」下新建标签`" @click="open('create', info)">
                加下级
              </button>
              <button class="btn btn-ghost btn-sm" type="button" :aria-label="`重命名「${info.path}」`" @click="open('rename', info)">
                重命名
              </button>
              <button class="btn btn-ghost btn-sm" type="button" :aria-label="`移动「${info.path}」`" @click="open('move', info)">移动</button>
              <button class="btn btn-ghost btn-sm" type="button" :aria-label="`合并「${info.path}」`" @click="open('merge', info)">合并</button>
              <button
                class="btn btn-ghost btn-sm danger"
                type="button"
                :aria-label="`删除「${info.path}」`"
                @click="open('delete', info)"
              >
                删除
              </button>
            </span>
          </li>
        </ul>
        <div v-else class="empty">
          <strong>还没有标签</strong>
          <span>点「新建标签」开始。一般先建几个顶层大类，比如「软件」「办公」，再在大类下面加下级。</span>
          <button class="btn btn-primary" type="button" @click="open('create')">新建标签</button>
        </div>
      </div>

      <aside class="panel fix-panel" aria-label="待整理">
        <h2>待整理</h2>
        <p class="muted panel-note">文本引用了标签树里没有的标签时会列在这里。</p>
        <p v-if="!groups.length" class="all-clear">没有需要整理的标签。</p>
        <ul v-else class="fix-list">
          <li v-for="group in groups" :key="group.path" class="fix-item">
            <div class="fix-head">
              <TagChip :path="group.path" />
              <span class="muted"><span class="num">{{ group.keys.length }}</span> 条文本</span>
            </div>
            <div class="fix-actions">
              <button class="btn btn-sm" type="button" :aria-label="`补建标签「${group.path}」`" @click="fixCreate(group)">补建标签</button>
              <button class="btn btn-sm" type="button" :aria-label="`从文本里去掉标签「${group.path}」`" @click="fixRemove(group)">移除</button>
            </div>
          </li>
        </ul>
      </aside>
    </div>

    <ModalDialog :open="dialog !== 'none'" :title="titles[dialog]" width="480px" @close="dialog = 'none'">
      <!-- 新建 -->
      <template v-if="dialog === 'create'">
        <div class="field">
          <label for="tag-name">标签名</label>
          <input
            id="tag-name"
            ref="nameInput"
            v-model="name"
            class="input"
            maxlength="60"
            placeholder="例如：软件开发"
            @keydown.enter="!isComposing($event) && canSubmit && submit()"
          />
        </div>
        <div class="field">
          <label for="tag-parent">放在哪个标签下面</label>
          <select id="tag-parent" v-model="parentId" class="select">
            <option value="" disabled>请选择上级，或选「顶层」</option>
            <option :value="TOP">顶层（不隶属任何标签）</option>
            <option v-for="option in tagOptions(tagInfos)" :key="option.id" :value="option.id">{{ option.label }}</option>
          </select>
        </div>
        <p class="hint">
          完整路径：<strong>{{ createPath || '…' }}</strong>
        </p>
      </template>

      <!-- 重命名 -->
      <template v-else-if="dialog === 'rename' && target">
        <div class="field">
          <label for="tag-name">新名称</label>
          <input
            id="tag-name"
            ref="nameInput"
            v-model="name"
            class="input"
            maxlength="60"
            @keydown.enter="!isComposing($event) && canSubmit && submit()"
          />
        </div>
        <p class="hint">
          路径从 <strong>{{ target.path }}</strong> 变成 <strong>{{ renamedPath(target.path, trimmedName || target.name) }}</strong>。
          <template v-if="target.subtreeCount > 0">
            连同下级共 <span class="num">{{ target.subtreeCount }}</span> 条文本，文件头部的标签行会同步更新，正文不动。
          </template>
          <template v-else>目前没有文本使用这个标签。</template>
        </p>
      </template>

      <!-- 移动 -->
      <template v-else-if="dialog === 'move' && target">
        <p class="hint">
          把 <strong>{{ target.path }}</strong>{{ childTags.length > 0 ? `（连同 ${childTags.length} 个下级标签）` : '' }} 移到哪里？
        </p>
        <div class="field">
          <label for="tag-parent">新的上级</label>
          <select id="tag-parent" v-model="parentId" class="select">
            <option value="" disabled>请选择</option>
            <option v-if="target.parentId !== null" :value="TOP">顶层（不隶属任何标签）</option>
            <option v-for="option in moveOptions" :key="option.id" :value="option.id">{{ option.label }}</option>
          </select>
        </div>
        <p class="hint">
          <template v-if="movePath">
            路径变成 <strong>{{ movePath }}</strong>。
            <template v-if="target.subtreeCount > 0">
              连同下级共 <span class="num">{{ target.subtreeCount }}</span> 条文本，文件头部的标签行会同步更新，正文不动。
            </template>
          </template>
          <template v-else>选好新的上级后会在这里预览新的路径。</template>
        </p>
      </template>

      <!-- 合并 -->
      <template v-else-if="dialog === 'merge' && target">
        <p class="hint">
          把 <strong>{{ target.path }}</strong> 合并进另一个标签。
          <template v-if="childTags.length > 0">它的 {{ childTags.length }} 个下级标签会一起并入目标（同名的合并）。</template>
        </p>
        <div class="field">
          <label for="tag-parent">合并到</label>
          <select id="tag-parent" v-model="mergeTargetId" class="select">
            <option value="" disabled>请选择目标标签</option>
            <option v-for="option in mergeOptions" :key="option.id" :value="option.id">{{ option.label }}</option>
          </select>
        </div>
        <p class="hint">
          <template v-if="mergeTarget">
            带 <strong>{{ target.name }}</strong> 的 <span class="num">{{ target.directCount }}</span> 条文本会改挂到
            <strong>{{ mergeTarget.path }}</strong>（已有的不重复），然后 <strong>{{ target.name }}</strong> 这个标签会消失。
          </template>
          <template v-else>选好目标标签后会在这里说明影响。</template>
        </p>
      </template>

      <!-- 删除 -->
      <template v-else-if="dialog === 'delete' && target && impact">
        <p class="hint">
          删除标签 <strong>{{ target.path }}</strong>。
        </p>
        <ul class="impact">
          <li v-if="impact.childTags > 0">
            它下面还有 <span class="num">{{ impact.childTags }}</span> 个下级标签：<span class="muted">{{ childTags.map((info) => info.name).join('、') }}</span>
          </li>
          <li>
            <span class="num">{{ impact.affectedTexts }}</span> 条文本会去掉这些标签，文本本身不会被删除
          </li>
          <li v-if="impact.untaggedAfter > 0" class="warn">
            其中 <span class="num">{{ impact.untaggedAfter }}</span> 条会因此一个标签都不剩，进入「未分类」
          </li>
        </ul>
        <label v-if="impact.childTags > 0" class="cascade">
          <input v-model="cascade" type="checkbox" />
          连同 {{ impact.childTags }} 个子标签一起删除
        </label>
      </template>

      <p v-if="problem" class="dialog-note">{{ problem }}</p>
      <p v-if="error" class="dialog-error" role="alert">{{ error }}</p>

      <template #footer>
        <button class="btn" type="button" @click="dialog = 'none'">取消</button>
        <button
          class="btn"
          :class="dialog === 'delete' ? 'btn-danger' : 'btn-primary'"
          type="button"
          :disabled="!canSubmit || working"
          @click="submit"
        >
          {{ submitText[dialog] }}
        </button>
      </template>
    </ModalDialog>
  </section>
</template>

<style scoped>
.tag-manager {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
}

.manager-head {
  display: flex;
  flex: none;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  padding: 16px 20px 12px;
}

.summary {
  min-width: 0;
}

.manager-head h1 {
  font-size: 16px;
  font-weight: 600;
  line-height: 1.4;
}

.summary p {
  margin-top: 2px;
  font-size: 13px;
  line-height: 1.6;
}

.undo-strip {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin: 0 20px 12px;
  padding: 8px 12px;
  border: 1px solid var(--accent-line);
  border-radius: var(--radius);
  background: var(--accent-soft);
  color: var(--accent-hover);
  font-size: 13px;
}

.manager-body {
  display: grid;
  flex: 1;
  grid-template-columns: minmax(0, 1fr) 304px;
  gap: 16px;
  min-height: 0;
  padding: 0 20px 24px;
  overflow: auto;
  align-items: start;
}

.panel {
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--surface);
}

/* ---------- 标签树 ---------- */

.rows {
  margin: 0;
  padding: 6px;
  list-style: none;
}

.tag-row {
  display: flex;
  align-items: center;
  gap: 10px;
  height: 40px;
  padding: 0 6px 0 calc(10px + var(--depth) * 22px);
  border-radius: var(--radius-sm);
}

.tag-row:hover {
  background: var(--surface-2);
}

.tag-row.top {
  margin-top: 2px;
}

.dot {
  flex: none;
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: var(--swatch);
}

.name {
  flex: none;
  max-width: 46%;
  overflow: hidden;
  font-size: 14px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tag-row.top .name {
  font-weight: 600;
}

.parent {
  overflow: hidden;
  flex: 1;
  min-width: 0;
  color: var(--ink-3);
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tag-row.top .parent {
  flex: 1;
}

.counts {
  flex: none;
  color: var(--ink-3);
  font-size: 12px;
}

.counts .num {
  color: var(--ink-2);
}

.sep {
  margin: 0 5px;
}

.row-actions {
  display: flex;
  flex: none;
  gap: 1px;
  margin-left: auto;
}

.row-actions .btn {
  color: var(--ink-2);
}

.row-actions .btn:hover {
  color: var(--ink);
}

.row-actions .btn.danger:hover {
  background: var(--danger-soft);
  color: var(--danger);
}

/* ---------- 待整理 ---------- */

.fix-panel {
  position: sticky;
  top: 0;
  padding: 14px 14px 16px;
}

.fix-panel h2 {
  font-size: 14px;
  font-weight: 600;
}

.panel-note {
  margin-top: 2px;
  font-size: 12px;
  line-height: 1.6;
}

.all-clear {
  margin-top: 10px;
  color: var(--ink-3);
  font-size: 13px;
}

.fix-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin: 12px 0 0;
  padding: 0;
  list-style: none;
}

.fix-item {
  padding: 10px 12px;
  border: 1px solid var(--warn-line);
  border-radius: var(--radius-sm);
  background: var(--warn-surface);
}

.fix-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 12px;
}

.fix-actions {
  display: flex;
  gap: 6px;
  margin-top: 8px;
}

/* ---------- 对话框内容 ---------- */

.hint {
  margin-bottom: 14px;
  color: var(--ink-2);
  font-size: 13px;
  line-height: 1.7;
}

.hint strong {
  color: var(--ink);
  font-weight: 600;
}

.impact {
  margin: 0 0 14px;
  padding-left: 18px;
  color: var(--ink-2);
  font-size: 13px;
  line-height: 1.8;
}

.impact .warn {
  color: var(--warn);
}

.cascade {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  border-radius: var(--radius-sm);
  background: var(--surface-2);
  font-size: 13px;
  cursor: pointer;
}

.cascade input {
  width: 15px;
  height: 15px;
  margin: 0;
  accent-color: var(--danger);
}

.dialog-note,
.dialog-error {
  color: var(--warn);
  font-size: 13px;
}

.dialog-error {
  color: var(--danger);
}

@media (max-width: 900px) {
  .manager-body {
    grid-template-columns: minmax(0, 1fr);
  }

  .fix-panel {
    position: static;
  }
}
</style>
