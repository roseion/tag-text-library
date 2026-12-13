# 标签文本库 第一版 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 实现一个本地 Web 应用：以「库」为顶层，每个库一棵独立标签树，文本挂多标签、按标签筛选、一键原样复制，并支持标签树治理与批量改标签。

**Architecture:** 纯函数的领域模型放在 `shared/`（标签树、筛选、文件名），由后端测试、前后端共用。后端是 Fastify 提供的本地 REST API，直接读写库文件夹（纯 Markdown + YAML），不做数据库。前端是 Vue 3 单页，整库状态取回后在浏览器端即时筛选。库文件变化经 chokidar 监听后通过 SSE 通知前端刷新。

**Tech Stack:** Node.js 22、TypeScript、Fastify、yaml、chokidar、Vitest、Vue 3、Vite。

**Spec:** `docs/superpowers/specs/2026-12-13-tag-text-library-design.md`

## Global Constraints

- 文件头部的标签写人能读的路径（如 `软件/软件开发/初期`）；标签的身份是稳定 ID
- 标签树操作**只改 `tags.yaml` 和文本文件头部的标签行，正文逐字节不变**
- 应用内保存文本必须至少 1 个标签；新建标签必须指定上级或「顶层」
- 标签名：去首尾空白后非空、不超过 50 个字符、不含 `/`；同级不重名（忽略大小写）
- 文本文件名由标题生成，非法字符 `\ / : * ? " < > |` 替换为 `_`，最长 80 个字符，重名追加 ` (2)`
- 错误响应统一为 `{ error: { code, message } }`，`message` 为中文
- 界面文案用中性的“文本”，不写死“提示词”
- 不做：ZCode 斜杠命令同步、变量填表、全局快捷键、云同步、多用户

## 文件结构

```
shared/                       前后端共用的纯函数与类型
  types.ts                    全部共享类型
  tagTree.ts                  标签树模型：建/改名/移动/合并/删除、路径映射
  filter.ts                   标签计数、筛选、搜索、排序
  filename.ts                 文件名清理与去重
server/
  src/
    errors.ts                 AppError(code, message, status)
    ids.ts                    newTagId / newTextId
    storage/
      frontmatter.ts          解析与序列化 Markdown 头部
      registry.ts             libraries.json 读写
      libraryDir.ts           库文件夹结构、tags.yaml、texts/ 列目录
      history.ts              快照与撤销
      picker.ts               系统文件夹选择框
    libraryService.ts         所有库操作的编排（校验、落盘、快照、通知）
    watcher.ts                chokidar 监听 + 变更事件
    settings.ts               数据根目录设置
    app.ts                    buildApp()：Fastify 实例与路由
    main.ts                   启动入口：参数、静态资源、打开浏览器
  test/
    frontmatter.test.ts
    libraryService.test.ts
    api.test.ts
web/
  vite.config.ts
  src/
    main.ts  App.vue  api.ts  store.ts  styles.css
    views/LibraryListView.vue  views/TextView.vue  views/TagManagerView.vue
    components/TagTreeNode.vue  TagChip.vue  TagPicker.vue  TextEditorDrawer.vue  BatchBar.vue
    components/ImportDialog.vue  ModalDialog.vue  ConfirmDialog.vue  ToastHost.vue
    lib/                        界面背后的纯逻辑（可单测）：editor / tagAdmin / batch / tagColor / format / paste / keys
scripts/dev.mjs               同时启动接口服务与 Vite
scripts/start.mjs             「启动.cmd」的实际内容：检查 Node 版本、按需安装依赖、构建、启动
启动.cmd  README.md
```

---

### Task 1: 工程脚手架

**Files:**
- Create: `package.json`, `tsconfig.json`, `vitest.config.ts`, `.gitattributes`, `web/tsconfig.json`, `web/vite.config.ts`
- Test: `shared/smoke.test.ts`

- [x] **Step 1: 初始化 package.json 并安装依赖**

```json
{
  "name": "tag-text-library",
  "private": true,
  "version": "0.1.0",
  "type": "module",
  "engines": { "node": ">=20" },
  "scripts": {
    "dev": "node scripts/dev.mjs",
    "build": "vite build --config web/vite.config.ts",
    "start": "tsx server/src/main.ts",
    "test": "vitest run",
    "typecheck": "tsc -p tsconfig.json --noEmit && vue-tsc -p web/tsconfig.json --noEmit"
  }
}
```

依赖：`fastify @fastify/static @fastify/multipart yaml chokidar vue`；开发依赖：`typescript tsx vite @vitejs/plugin-vue vue-tsc vitest @types/node`。

- [x] **Step 2: 写配置**

`tsconfig.json`（覆盖 `shared` 与 `server`）：`"module": "NodeNext"`、`"moduleResolution": "NodeNext"`、`"target": "ES2022"`、`"strict": true`、`"noEmit": true`、`"allowImportingTsExtensions": true`、`"types": ["node"]`、`"include": ["shared", "server"]`。导入 shared 时统一用 `../../shared/xxx.ts` 相对路径。

`vitest.config.ts`：

```ts
import { defineConfig } from 'vitest/config';
export default defineConfig({ test: { include: ['shared/**/*.test.ts', 'server/**/*.test.ts'], environment: 'node' } });
```

`.gitattributes`：`* text=auto eol=lf`。

- [x] **Step 3: 写冒烟测试并运行**

```ts
import { expect, it } from 'vitest';
it('测试框架可用', () => { expect(1 + 1).toBe(2); });
```

Run: `npm test`　Expected: 1 passed

- [x] **Step 4: Commit**　`chore: 工程脚手架`

---

### Task 2: 共享类型与文件名清理

**Files:**
- Create: `shared/types.ts`, `shared/filename.ts`
- Test: `shared/filename.test.ts`

**Interfaces — Produces（`shared/types.ts`，后续所有任务依赖）:**

```ts
export interface TagNode { id: string; name: string; children: TagNode[] }
export interface TagInfo { id: string; name: string; parentId: string | null; path: string; depth: number; directCount: number; subtreeCount: number }
export interface TextRecord {
  key: string;            // 有 id 时等于 id，否则为 `path:<相对路径>`
  id: string | null; title: string; body: string;
  tags: string[]; invalidTags: string[];
  created: string | null; updated: string | null; source: string | null;
  file: string;           // texts/ 下的文件名
}
export interface LibraryMeta { id: string; name: string; path: string; createdAt: string }
export interface LibrarySummary extends LibraryMeta { textCount: number; tagCount: number }
export interface UndoInfo { label: string; createdAt: string }
export interface LibraryState { library: LibraryMeta; tags: TagNode[]; tagInfos: TagInfo[]; texts: TextRecord[]; undo: UndoInfo | null }
export type FilterMode = 'and' | 'or';
export type SpecialView = 'none' | 'untagged' | 'invalid';
export type SortKey = 'updated' | 'created' | 'title';
export interface FilterState { tagIds: string[]; mode: FilterMode; includeDescendants: boolean; query: string; special: SpecialView; sort: SortKey }
export const defaultFilter: FilterState = { tagIds: [], mode: 'or', includeDescendants: true, query: '', special: 'none', sort: 'updated' };
export interface TextInput { title: string; body: string; tags: string[]; source?: string | null }
export interface BatchOp { keys: string[]; addTags?: string[]; removeTags?: string[]; replace?: { from: string; to: string }[]; delete?: boolean }
```

**Produces（`shared/filename.ts`）:** `sanitizeFilename(title: string): string`、`uniqueFilename(name: string, taken: Iterable<string>): string`

- [x] **Step 1: 写失败测试**

```ts
import { describe, expect, it } from 'vitest';
import { sanitizeFilename, uniqueFilename } from './filename';

describe('sanitizeFilename', () => {
  it('把文件名里的非法字符替换为下划线', () => {
    expect(sanitizeFilename('a/b:c*d?e"f<g>h|i')).toBe('a_b_c_d_e_f_g_h_i');
  });
  it('去掉首尾空白和结尾的点与空格', () => {
    expect(sanitizeFilename('  生成 PRD . ')).toBe('生成 PRD');
  });
  it('空标题回退为“未命名”', () => {
    expect(sanitizeFilename('   ')).toBe('未命名');
  });
  it('避开 Windows 保留名', () => {
    expect(sanitizeFilename('CON')).toBe('_CON');
    expect(sanitizeFilename('aux.txt')).toBe('_aux.txt');
  });
  it('最长 80 个字符', () => {
    expect(Array.from(sanitizeFilename('字'.repeat(100))).length).toBe(80);
  });
});

describe('uniqueFilename', () => {
  it('不重名时原样返回', () => {
    expect(uniqueFilename('生成PRD.md', ['其他.md'])).toBe('生成PRD.md');
  });
  it('重名时追加序号，比较时忽略大小写', () => {
    expect(uniqueFilename('生成PRD.md', ['生成PRD.md', '生成PRD (2).md'])).toBe('生成PRD (3).md');
    expect(uniqueFilename('A.md', ['a.md'])).toBe('A (2).md');
  });
});
```

- [x] **Step 2: Run** `npx vitest run shared/filename.test.ts`　Expected: FAIL（模块不存在）
- [x] **Step 3: 实现 `shared/types.ts` 与 `shared/filename.ts`**

保留名正则：`/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i`；非法字符替换后再去掉控制字符、修剪空白、去掉结尾的点。

- [x] **Step 4: Run**　Expected: PASS
- [x] **Step 5: Commit**　`feat: 共享类型与文件名清理`

---

### Task 3: 标签树模型

**Files:**
- Create: `shared/tagTree.ts`
- Test: `shared/tagTree.test.ts`
- Modify: `shared/types.ts`（已含 `TagNode`）

**Interfaces — Produces:**

```ts
export type TagTreeErrorCode = 'INVALID_NAME' | 'DUPLICATE_SIBLING' | 'NOT_FOUND' | 'MOVE_INTO_DESCENDANT' | 'SAME_NODE' | 'HAS_CHILDREN';
export class TagTreeError extends Error { readonly code: TagTreeErrorCode }
export interface TagFlat { node: TagNode; path: string; parentId: string | null; depth: number }
export interface TreeChange { changes: Map<string, string | null> }   // 旧路径 → 新路径；null 表示移除
export function normalizeTagName(raw: string): string
export function flattenTags(tags: TagNode[]): TagFlat[]                 // 前序：父在子前
export function tagPathMap(tags: TagNode[]): Map<string, string>
export function isDescendant(tags: TagNode[], ancestorId: string, nodeId: string): boolean
export function createTag(tags: TagNode[], input: { parentId: string | null; name: string }, newId: () => string): TagNode[]
export function renameTag(tags: TagNode[], id: string, name: string): TagNode[]
export function moveTag(tags: TagNode[], id: string, newParentId: string | null): TagNode[]
export function mergeTag(tags: TagNode[], sourceId: string, targetId: string): { tags: TagNode[]; mergedInto: Map<string, string> }
export function deleteTag(tags: TagNode[], id: string, cascade?: boolean): TagNode[]
export function ensureTagPaths(tags: TagNode[], paths: string[], newId: () => string): TagNode[]
export function diffTrees(before: TagNode[], after: TagNode[], mergedInto?: Map<string, string>): TreeChange
export function remapTags(tags: string[], change: TreeChange): string[]
```

所有操作都返回新树，不修改入参。错误信息（中文）：`INVALID_NAME`「标签名不能为空、不能超过 50 个字符，也不能包含 /」、`DUPLICATE_SIBLING`「同级下已有同名标签」、`NOT_FOUND`「标签不存在」、`MOVE_INTO_DESCENDANT`「不能把标签移到它自己的下级里」、`SAME_NODE`「合并的源标签和目标标签相同」、`HAS_CHILDREN`「该标签下还有子标签」。

- [x] **Step 1: 写失败测试**

```ts
import { describe, expect, it } from 'vitest';
import {
  TagTreeError, createTag, deleteTag, diffTrees, ensureTagPaths, flattenTags, isDescendant,
  mergeTag, moveTag, remapTags, renameTag, tagPathMap,
} from './tagTree';
import type { TagNode } from './types';

const fixture = (): TagNode[] => [
  { id: 'soft', name: '软件', children: [
    { id: 'dev', name: '软件开发', children: [{ id: 'early', name: '初期', children: [] }] },
  ]},
  { id: 'web', name: '网络搜索', children: [] },
];
const codeOf = (fn: () => unknown) => {
  try { fn(); } catch (e) { if (e instanceof TagTreeError) return e.code; throw e; }
  throw new Error('应当抛出 TagTreeError');
};
const paths = (tags: TagNode[]) => flattenTags(tags).map((t) => t.path);
const ids = (tags: TagNode[]) => flattenTags(tags).map((t) => t.node.id);
let seq = 0;
const newId = () => `n${++seq}`;

describe('flattenTags / tagPathMap / isDescendant', () => {
  it('按前序列出节点，路径用 / 连接各级名称', () => {
    const flat = flattenTags(fixture());
    expect(flat.map((t) => t.path)).toEqual(['软件', '软件/软件开发', '软件/软件开发/初期', '网络搜索']);
    expect(flat.map((t) => t.depth)).toEqual([0, 1, 2, 0]);
    expect(flat[2].parentId).toBe('dev');
    expect(tagPathMap(fixture()).get('early')).toBe('软件/软件开发/初期');
  });
  it('判断祖先关系', () => {
    expect(isDescendant(fixture(), 'soft', 'early')).toBe(true);
    expect(isDescendant(fixture(), 'early', 'soft')).toBe(false);
    expect(isDescendant(fixture(), 'soft', 'soft')).toBe(false);
  });
});

describe('createTag', () => {
  it('可在顶层或指定上级下新建', () => {
    const t1 = createTag(fixture(), { parentId: null, name: '写作' }, newId);
    expect(flattenTags(t1).at(-1)).toMatchObject({ path: '写作', parentId: null });
    expect(paths(createTag(fixture(), { parentId: 'dev', name: '测试' }, newId))).toContain('软件/软件开发/测试');
  });
  it('同级重名（忽略大小写）时拒绝', () => {
    expect(codeOf(() => createTag(fixture(), { parentId: null, name: '软件' }, newId))).toBe('DUPLICATE_SIBLING');
    const latin: TagNode[] = [{ id: 'a', name: 'AI', children: [] }];
    expect(codeOf(() => createTag(latin, { parentId: null, name: ' ai ' }, newId))).toBe('DUPLICATE_SIBLING');
  });
  it('名称为空、超长或含 / 时拒绝', () => {
    expect(codeOf(() => createTag(fixture(), { parentId: null, name: '   ' }, newId))).toBe('INVALID_NAME');
    expect(codeOf(() => createTag(fixture(), { parentId: null, name: '字'.repeat(51) }, newId))).toBe('INVALID_NAME');
    expect(codeOf(() => createTag(fixture(), { parentId: null, name: 'a/b' }, newId))).toBe('INVALID_NAME');
  });
  it('上级不存在时拒绝', () => {
    expect(codeOf(() => createTag(fixture(), { parentId: 'nope', name: 'x' }, newId))).toBe('NOT_FOUND');
  });
});

describe('renameTag', () => {
  it('改名后整棵子树的路径随之变化', () => {
    const next = renameTag(fixture(), 'dev', '研发');
    expect(paths(next)).toEqual(['软件', '软件/研发', '软件/研发/初期', '网络搜索']);
  });
  it('改成自己的原名是允许的', () => {
    expect(paths(renameTag(fixture(), 'dev', '软件开发'))).toEqual(paths(fixture()));
  });
  it('同级重名、名称非法、节点不存在时拒绝', () => {
    expect(codeOf(() => renameTag(fixture(), 'web', '软件'))).toBe('DUPLICATE_SIBLING');
    expect(codeOf(() => renameTag(fixture(), 'web', ''))).toBe('INVALID_NAME');
    expect(codeOf(() => renameTag(fixture(), 'nope', 'x'))).toBe('NOT_FOUND');
  });
});

describe('moveTag', () => {
  it('换上级后子树跟着走，也可以移到顶层', () => {
    expect(tagPathMap(moveTag(fixture(), 'web', 'soft')).get('web')).toBe('软件/网络搜索');
    expect(tagPathMap(moveTag(fixture(), 'early', null)).get('early')).toBe('初期');
  });
  it('移到原来的位置是无操作', () => {
    expect(moveTag(fixture(), 'web', null)).toEqual(fixture());
  });
  it('不能移到自己或自己的后代下', () => {
    expect(codeOf(() => moveTag(fixture(), 'soft', 'early'))).toBe('MOVE_INTO_DESCENDANT');
    expect(codeOf(() => moveTag(fixture(), 'soft', 'soft'))).toBe('MOVE_INTO_DESCENDANT');
  });
  it('目标同级重名时拒绝', () => {
    const dup: TagNode[] = [
      { id: 'p', name: 'P', children: [{ id: 'c1', name: 'A', children: [] }] },
      { id: 'q', name: 'Q', children: [{ id: 'c2', name: 'A', children: [] }] },
    ];
    expect(codeOf(() => moveTag(dup, 'c2', 'p'))).toBe('DUPLICATE_SIBLING');
  });
});

describe('mergeTag', () => {
  it('源标签消失，子标签并入目标', () => {
    const { tags, mergedInto } = mergeTag(fixture(), 'dev', 'web');
    expect(ids(tags)).toEqual(['soft', 'web', 'early']);
    expect(tagPathMap(tags).get('early')).toBe('网络搜索/初期');
    expect(mergedInto.get('dev')).toBe('web');
  });
  it('目标下有同名子标签时递归合并', () => {
    const tree: TagNode[] = [
      { id: 'A', name: 'A', children: [{ id: 'X', name: 'x', children: [] }, { id: 'Y', name: 'y', children: [] }] },
      { id: 'B', name: 'B', children: [{ id: 'X2', name: 'x', children: [] }] },
    ];
    const { tags, mergedInto } = mergeTag(tree, 'A', 'B');
    expect(ids(tags)).toEqual(['B', 'X2', 'Y']);
    expect(mergedInto.get('X')).toBe('X2');
  });
  it('源与目标相同或不存在时拒绝', () => {
    expect(codeOf(() => mergeTag(fixture(), 'web', 'web'))).toBe('SAME_NODE');
    expect(codeOf(() => mergeTag(fixture(), 'nope', 'web'))).toBe('NOT_FOUND');
    expect(codeOf(() => mergeTag(fixture(), 'web', 'nope'))).toBe('NOT_FOUND');
  });
});

describe('deleteTag', () => {
  it('删除叶子节点', () => {
    expect(ids(deleteTag(fixture(), 'web'))).toEqual(['soft', 'dev', 'early']);
  });
  it('有子标签时必须显式级联', () => {
    expect(codeOf(() => deleteTag(fixture(), 'soft'))).toBe('HAS_CHILDREN');
    expect(ids(deleteTag(fixture(), 'soft', true))).toEqual(['web']);
  });
  it('节点不存在时拒绝', () => {
    expect(codeOf(() => deleteTag(fixture(), 'nope'))).toBe('NOT_FOUND');
  });
});

describe('ensureTagPaths', () => {
  it('按路径补建缺失的层级，已有的保持不动', () => {
    let n = 0;
    const next = ensureTagPaths(fixture(), ['软件/测试', '新顶级/子', '网络搜索'], () => `t${++n}`);
    expect(flattenTags(next).map((t) => `${t.node.id}:${t.path}`)).toEqual([
      'soft:软件', 'dev:软件/软件开发', 'early:软件/软件开发/初期', 't1:软件/测试', 'web:网络搜索', 't2:新顶级', 't3:新顶级/子',
    ]);
  });
  it('忽略空路径', () => {
    expect(ensureTagPaths(fixture(), ['', ' '], newId)).toEqual(fixture());
  });
});

describe('diffTrees / remapTags', () => {
  it('改名：旧路径映射到新路径，其余标签不受影响', () => {
    const before = fixture();
    const change = diffTrees(before, renameTag(before, 'dev', '研发'));
    expect([...change.changes]).toEqual([['软件/软件开发', '软件/研发'], ['软件/软件开发/初期', '软件/研发/初期']]);
    expect(remapTags(['软件/软件开发/初期', '网络搜索'], change)).toEqual(['软件/研发/初期', '网络搜索']);
  });
  it('合并：源标签的文本改挂目标，重复的去掉', () => {
    const before = fixture();
    const { tags, mergedInto } = mergeTag(before, 'early', 'web');
    const change = diffTrees(before, tags, mergedInto);
    expect(change.changes.get('软件/软件开发/初期')).toBe('网络搜索');
    expect(remapTags(['软件/软件开发/初期', '网络搜索'], change)).toEqual(['网络搜索']);
  });
  it('级联删除：被删路径从文本上移除', () => {
    const before = fixture();
    const change = diffTrees(before, deleteTag(before, 'soft', true));
    expect(change.changes.get('软件/软件开发/初期')).toBeNull();
    expect(remapTags(['软件/软件开发/初期', '网络搜索'], change)).toEqual(['网络搜索']);
    expect(remapTags(['软件'], change)).toEqual([]);
  });
});

describe('不可变性', () => {
  it('所有操作都返回新树，不修改入参', () => {
    const t = fixture();
    const snapshot = JSON.stringify(t);
    createTag(t, { parentId: null, name: 'x' }, newId);
    renameTag(t, 'dev', '研发');
    moveTag(t, 'web', 'soft');
    mergeTag(t, 'dev', 'web');
    deleteTag(t, 'soft', true);
    ensureTagPaths(t, ['a/b'], newId);
    expect(JSON.stringify(t)).toBe(snapshot);
  });
});
```

- [x] **Step 2: Run** `npx vitest run shared/tagTree.test.ts`　Expected: FAIL
- [x] **Step 3: 实现 `shared/tagTree.ts`**

要点：`mergeTag` 递归——源的每个子节点若在目标下有同名子节点则递归合并，否则整体移到目标下；记录 `mergedInto`（被并入的 id → 存活的 id）。`diffTrees`：两棵树都有的 id 路径变了才记一条；_before 有而 after 没有的 id，沿 `mergedInto` 链找到存活 id 取其新路径，找不到则记 `null`。

- [x] **Step 4: Run**　Expected: PASS
- [x] **Step 5: Commit**　`feat: 标签树模型`

---

### Task 4: 筛选、计数与排序

**Files:**
- Create: `shared/filter.ts`
- Test: `shared/filter.test.ts`

**Interfaces — Produces:**

```ts
export function buildTagInfos(tags: TagNode[], texts: TextRecord[]): TagInfo[]
export function subtreeIds(tagInfos: TagInfo[], id: string): Set<string>
export function filterTexts(texts: TextRecord[], tagInfos: TagInfo[], filter: FilterState): TextRecord[]
```

计数规则：只统计树里存在的标签；文本的每个有效标签给自身记一次“直接”，给每一级祖先记一次“子树”。

- [x] **Step 1: 写失败测试**

```ts
import { describe, expect, it } from 'vitest';
import { buildTagInfos, filterTexts } from './filter';
import { defaultFilter, type TextRecord, type TagNode } from './types';

const tree: TagNode[] = [
  { id: 'soft', name: '软件', children: [{ id: 'dev', name: '软件开发', children: [{ id: 'early', name: '初期', children: [] }] }] },
  { id: 'web', name: '网络搜索', children: [] },
];
const rec = (key: string, title: string, tags: string[], body = ''): TextRecord => ({
  key, id: key, title, body, tags, invalidTags: tags.filter((t) => !['软件', '软件/软件开发', '软件/软件开发/初期', '网络搜索'].includes(t)),
  created: '2026-01-01', updated: `2026-01-0${6 - Number(key.slice(1))}`, source: null, file: `${key}.md`,
});
const texts = [
  rec('t1', '需求文档', ['软件']),
  rec('t2', '写单元测试', ['软件/软件开发/初期', '网络搜索']),
  rec('t3', '搜索技巧', ['网络搜索'], 'Hello World'),
  rec('t4', '没标签的', []),
  rec('t5', '坏标签', ['不存在/标签']),
];
const withFilter = (patch: Partial<typeof defaultFilter>) => filterTexts(texts, buildTagInfos(tree, texts), { ...defaultFilter, ...patch });
const keys = (list: TextRecord[]) => list.map((t) => t.key);

describe('buildTagInfos', () => {
  it('给出路径、深度与两种计数', () => {
    const infos = buildTagInfos(tree, texts);
    const byId = Object.fromEntries(infos.map((i) => [i.id, i]));
    expect(byId.soft).toMatchObject({ path: '软件', depth: 0, directCount: 1, subtreeCount: 2 });
    expect(byId.dev).toMatchObject({ path: '软件/软件开发', depth: 1, directCount: 0, subtreeCount: 1 });
    expect(byId.early).toMatchObject({ directCount: 1, subtreeCount: 1 });
    expect(byId.web).toMatchObject({ directCount: 2, subtreeCount: 2 });
  });
});

describe('filterTexts', () => {
  it('点一个标签默认包含子标签', () => {
    expect(keys(withFilter({ tagIds: ['soft'] }))).toEqual(['t1', 't2']);
    expect(keys(withFilter({ tagIds: ['soft'], includeDescendants: false }))).toEqual(['t1']);
  });
  it('多标签支持“或”与“且”', () => {
    expect(keys(withFilter({ tagIds: ['soft', 'web'] }))).toEqual(['t1', 't2', 't3']);
    expect(keys(withFilter({ tagIds: ['soft', 'web'], mode: 'and' }))).toEqual(['t2']);
  });
  it('搜索：多个词都要命中，不区分大小写，可搜标题、正文、标签', () => {
    expect(keys(withFilter({ query: '单元 网络搜索' }))).toEqual(['t2']);
    expect(keys(withFilter({ query: 'hello' }))).toEqual(['t3']);
    expect(keys(withFilter({ query: '完全不存在' }))).toEqual([]);
  });
  it('未分类与待整理', () => {
    expect(keys(withFilter({ special: 'untagged' }))).toEqual(['t4']);
    expect(keys(withFilter({ special: 'invalid' }))).toEqual(['t5']);
  });
  it('排序：更新时间、创建时间、标题', () => {
    expect(keys(withFilter({}))).toEqual(['t1', 't2', 't3', 't4', 't5']);
    expect(keys(withFilter({ sort: 'title' }))).toEqual(['t5', 't4', 't3', 't2', 't1']);
  });
});
```

标题排序用 `localeCompare(other, 'zh-Hans-CN')`，按拼音：坏 huài → 没 méi → 搜 sōu → 写 xiě → 需 xū，所以期望是 `t5,t4,t3,t2,t1`，和默认的更新时间序不同，能区分两种排序。

- [x] **Step 2: Run**　Expected: FAIL
- [x] **Step 3: 实现 `shared/filter.ts`**

搜索词按空白拆分，每个词都必须是 `标题\n正文\n标签路径`（转小写）的子串。排序：`updated` / `created` 倒序（空值排最后），`title` 用 `localeCompare(other, 'zh-Hans-CN')`。

- [x] **Step 4: Run**　Expected: PASS
- [x] **Step 5: Commit**　`feat: 筛选、计数与排序`

---

### Task 5: Markdown 头部解析与序列化

**Files:**
- Create: `server/src/storage/frontmatter.ts`
- Test: `server/test/frontmatter.test.ts`

**Interfaces — Produces:**

```ts
export interface ParsedTextFile { meta: Record<string, unknown>; body: string; hasFrontmatter: boolean }
export function parseTextFile(content: string): ParsedTextFile
export function serializeTextFile(meta: Record<string, unknown>, body: string): string
```

- [x] **Step 1: 写失败测试**

```ts
import { describe, expect, it } from 'vitest';
import { parseTextFile, serializeTextFile } from '../src/storage/frontmatter';

describe('parseTextFile', () => {
  it('解析头部与正文', () => {
    expect(parseTextFile('---\nid: a\ntitle: 标题\n---\n正文')).toEqual({ meta: { id: 'a', title: '标题' }, body: '正文', hasFrontmatter: true });
  });
  it('没有头部时整篇都是正文', () => {
    expect(parseTextFile('没有头部\n第二行')).toEqual({ meta: {}, body: '没有头部\n第二行', hasFrontmatter: false });
  });
  it('正文逐字节保留：CRLF、末尾换行、空正文', () => {
    expect(parseTextFile('---\r\nid: a\r\n---\r\n正文1\r\n正文2').body).toBe('正文1\r\n正文2');
    expect(parseTextFile('---\nid: a\n---\nabc\n').body).toBe('abc\n');
    expect(parseTextFile('---\nid: a\n---\n').body).toBe('');
    expect(parseTextFile('---\nid: a\n---').body).toBe('');
  });
  it('正文里出现 --- 行不受影响', () => {
    expect(parseTextFile('---\nid: a\n---\n上\n---\n下').body).toBe('上\n---\n下');
  });
  it('头部不是合法 YAML 时按无头部处理', () => {
    expect(parseTextFile('---\nid: [未闭合\n---\n正文')).toMatchObject({ hasFrontmatter: false, body: '---\nid: [未闭合\n---\n正文' });
  });
  it('容忍 UTF-8 BOM', () => {
    expect(parseTextFile('\uFEFF---\nid: a\n---\n正文')).toMatchObject({ hasFrontmatter: true, body: '正文' });
  });
});

describe('serializeTextFile', () => {
  it('字段顺序固定，列表逐行缩进', () => {
    expect(serializeTextFile({ id: 'a', tags: ['x', 'y'] }, '正文')).toBe('---\nid: a\ntags:\n  - x\n  - y\n---\n正文');
  });
  it('往返后正文不变', () => {
    for (const body of ['', '\n', 'abc', 'a\r\nb\r\n', '---\n分隔\n---', '  缩进  ']) {
      expect(parseTextFile(serializeTextFile({ id: 'a' }, body)).body).toBe(body);
    }
  });
});
```

- [x] **Step 2: Run** `npx vitest run server/test/frontmatter.test.ts`　Expected: FAIL
- [x] **Step 3: 实现**

解析：去掉开头 BOM；首行（去掉行尾空白后）是 `---` 且后面存在一行独立的 `---` 才算有头部；头部 YAML 用 `yaml` 包解析，结果不是对象则按无头部处理。序列化：`'---\n' + YAML.stringify(meta, { lineWidth: 0 }) + '---\n' + body`。

- [x] **Step 4: Run**　Expected: PASS
- [x] **Step 5: Commit**　`feat: Markdown 头部解析与序列化`

---

### Task 6: 库的登记与文本的增删改

**Files:**
- Create: `server/src/errors.ts`, `server/src/ids.ts`, `server/src/storage/registry.ts`, `server/src/storage/libraryDir.ts`, `server/src/libraryService.ts`
- Test: `server/test/libraryService.test.ts`

**Interfaces — Produces:**

```ts
// errors.ts
export class AppError extends Error { constructor(public readonly code: string, message: string, public readonly status = 400) }
// libraryService.ts
export class LibraryService {
  constructor(dataRoot: string)
  close(): void
  on(event: 'change', listener: (libraryId: string) => void): void
  listLibraries(): LibrarySummary[]
  createLibrary(name: string): LibraryMeta
  openLibrary(dir: string): LibraryMeta
  renameLibrary(id: string, name: string): LibraryMeta
  removeLibrary(id: string): void
  getState(id: string): LibraryState
  createText(id: string, input: TextInput): TextRecord
  updateText(id: string, key: string, patch: Partial<TextInput>): TextRecord
  deleteText(id: string, key: string): void
}
```

错误码与中文信息：`TITLE_REQUIRED`「请填写标题」、`TAG_REQUIRED`「至少选择一个标签」、`TAG_NOT_FOUND`「有标签不存在：{名称}」、`LIBRARY_NOT_FOUND`「库不存在」、`TEXT_NOT_FOUND`「文本不存在」、`PATH_NOT_FOUND`「文件夹不存在」、`ALREADY_OPEN`「这个文件夹已经是已打开的库」。

`createLibrary` 返回 `{ id, name, path, createdAt }`；文件夹名取 `sanitizeFilename(name)`，重名追加序号。库文件夹里写入 `.gitattributes`（内容 `* -text`，防止日后用 Git 时换行符被改写）。

- [x] **Step 1: 写失败测试**

```ts
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AppError } from '../src/errors';
import { LibraryService } from '../src/libraryService';

let dataRoot: string;
let svc: LibraryService;
const read = (...p: string[]) => fs.readFileSync(path.join(...p), 'utf8');
const codeOf = (fn: () => unknown) => {
  try { fn(); } catch (e) { if (e instanceof AppError) return e.code; throw e; }
  return undefined;
};

beforeEach(() => {
  dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'taglib-'));
  svc = new LibraryService(dataRoot);
});
afterEach(() => {
  svc.close();
  fs.rmSync(dataRoot, { recursive: true, force: true });
});

describe('库', () => {
  it('新建库会建立文件夹结构', () => {
    const lib = svc.createLibrary('AI提示词库');
    expect(fs.readdirSync(lib.path).sort()).toEqual(['.gitattributes', 'library.yaml', 'tags.yaml', 'texts']);
    expect(svc.listLibraries()).toMatchObject([{ name: 'AI提示词库', textCount: 0, tagCount: 0 }]);
  });
  it('库名重名时文件夹名追加序号', () => {
    const a = svc.createLibrary('库');
    const b = svc.createLibrary('库');
    expect(a.id).not.toBe(b.id);
    expect(path.basename(b.path)).toBe('库 (2)');
  });
  it('可把已有文件夹打开成库，且不移动里面的文件', () => {
    const dir = path.join(dataRoot, '已有');
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, 'a.md'), '内容');
    const lib = svc.openLibrary(dir);
    expect(fs.readdirSync(dir).sort()).toEqual(['.gitattributes', 'a.md', 'library.yaml', 'tags.yaml', 'texts']);
    expect(svc.getState(lib.id).texts).toEqual([]);
    expect(codeOf(() => svc.openLibrary(dir))).toBe('ALREADY_OPEN');
  });
  it('重命名只改登记与 library.yaml；移除登记不删文件', () => {
    const lib = svc.createLibrary('旧名');
    svc.renameLibrary(lib.id, '新名');
    expect(svc.listLibraries()[0].name).toBe('新名');
    expect(read(lib.path, 'library.yaml')).toContain('name: 新名');
    svc.removeLibrary(lib.id);
    expect(svc.listLibraries()).toEqual([]);
    expect(fs.existsSync(lib.path)).toBe(true);
  });
  it('打开不存在的文件夹时拒绝', () => {
    expect(codeOf(() => svc.openLibrary(path.join(dataRoot, '没有')))).toBe('PATH_NOT_FOUND');
  });
});

describe('文本', () => {
  const setup = () => {
    const lib = svc.createLibrary('库');
    svc.createTag(lib.id, { parentId: null, name: '软件' });
    return lib;
  };
  it('新建文本：写入带头部的 Markdown 文件，正文原样保存', () => {
    const lib = setup();
    const rec = svc.createText(lib.id, { title: '生成 PRD', body: '第一行\n\n第三行', tags: ['软件'], source: 'https://x' });
    expect(read(lib.path, 'texts', '生成 PRD.md')).toBe(
      `---\nid: ${rec.id}\ntitle: 生成 PRD\ntags:\n  - 软件\ncreated: ${rec.created}\nupdated: ${rec.updated}\nsource: https://x\n---\n第一行\n\n第三行`,
    );
    expect(rec.key).toBe(rec.id);
  });
  it('标题为空、没有标签、标签不存在时拒绝保存', () => {
    const lib = setup();
    expect(codeOf(() => svc.createText(lib.id, { title: '  ', body: '', tags: ['软件'] }))).toBe('TITLE_REQUIRED');
    expect(codeOf(() => svc.createText(lib.id, { title: 'a', body: '', tags: [] }))).toBe('TAG_REQUIRED');
    expect(codeOf(() => svc.createText(lib.id, { title: 'a', body: '', tags: ['不存在'] }))).toBe('TAG_NOT_FOUND');
  });
  it('文件名重名时追加序号，非法字符被替换', () => {
    const lib = setup();
    svc.createText(lib.id, { title: 'a/b', body: '1', tags: ['软件'] });
    expect(svc.createText(lib.id, { title: 'a/b', body: '2', tags: ['软件'] }).file).toBe('a_b (2).md');
  });
  it('改标题会改文件名而 id 不变；正文和标签随之更新', () => {
    const lib = setup();
    svc.createTag(lib.id, { parentId: null, name: '写作' });
    const rec = svc.createText(lib.id, { title: '旧标题', body: '旧', tags: ['软件'] });
    const next = svc.updateText(lib.id, rec.key, { title: '新标题', body: '新正文', tags: ['写作'] });
    expect(next.id).toBe(rec.id);
    expect(next.file).toBe('新标题.md');
    expect(next.body).toBe('新正文');
    expect(next.tags).toEqual(['写作']);
    expect(fs.existsSync(path.join(lib.path, 'texts', '旧标题.md'))).toBe(false);
  });
  it('编辑时把标签清空会被拒绝', () => {
    const lib = setup();
    const rec = svc.createText(lib.id, { title: 'a', body: '', tags: ['软件'] });
    expect(codeOf(() => svc.updateText(lib.id, rec.key, { tags: [] }))).toBe('TAG_REQUIRED');
  });
  it('删除文本是移入 .trash', () => {
    const lib = setup();
    const rec = svc.createText(lib.id, { title: '标题', body: '', tags: ['软件'] });
    svc.deleteText(lib.id, rec.key);
    expect(fs.readdirSync(path.join(lib.path, 'texts'))).toEqual([]);
    expect(fs.readdirSync(path.join(lib.path, '.trash'))[0].endsWith('标题.md')).toBe(true);
  });
});
```

- [x] **Step 2: Run** `npx vitest run server/test/libraryService.test.ts`　Expected: FAIL
- [x] **Step 3: 实现存储与服务**

`registry.ts`：`readRegistry(dataRoot)` / `writeRegistry(dataRoot, libs)`，读写 `libraries.json`。`libraryDir.ts`：`initLibraryFolder(dir, meta)`（缺什么补什么）、`readTagTree(dir)` / `writeTagTree(dir, tags)`、`listTextFilenames(dir)`（只取 `texts/` 第一层的 `.md` 与 `.txt`，按名称排序）。

`getState` 每次都从磁盘读取（几百个小文件只需几毫秒，因此不需要缓存和失效逻辑）。扫描规则：标题取头部 `title`，否则取不含扩展名的文件名；`tags` 取字符串数组并去重；不在树里的进 `invalidTags`；有合法 `id` 用 id 作 `key`，否则 `path:<文件名>`；同一个 id 出现多次时后来者退回路径 `key`。

`createTag` 在本任务里先实现为「写入 tags.yaml 并返回 `{ id, path }`」，Task 7 再接入快照。

- [x] **Step 4: Run**　Expected: PASS
- [x] **Step 5: Commit**　`feat: 库的登记与文本的增删改`

---

### Task 7: 标签树操作落盘、快照与撤销

**Files:**
- Create: `server/src/storage/history.ts`
- Modify: `server/src/libraryService.ts`
- Test: `server/test/libraryService.test.ts`（追加）

**Interfaces — Produces:**

```ts
// libraryService.ts
createTag(id: string, input: { parentId: string | null; name: string }): { id: string; path: string }
ensureTags(id: string, paths: string[]): TagNode[]
renameTag(id: string, tagId: string, name: string): TagNode[]
moveTag(id: string, tagId: string, newParentId: string | null): TagNode[]
mergeTag(id: string, sourceId: string, targetId: string): TagNode[]
deleteTag(id: string, tagId: string, cascade?: boolean): TagNode[]
undo(id: string): boolean
```

- [x] **Step 1: 追加失败测试**

```ts
describe('标签树操作', () => {
  const setup = () => {
    const lib = svc.createLibrary('库');
    svc.createTag(lib.id, { parentId: null, name: '软件' });
    const dev = svc.createTag(lib.id, { parentId: svc.getState(lib.id).tagInfos[0].id, name: '软件开发' });
    const rec = svc.createText(lib.id, { title: '文本', body: '正文第一行\r\n第二行', tags: ['软件/软件开发'] });
    return { lib, dev, rec, file: path.join(lib.path, 'texts', rec.file) };
  };
  const idOf = (libId: string, tagPath: string) => svc.getState(libId).tagInfos.find((t) => t.path === tagPath)!.id;

  it('重命名：只改文件头部的标签行，正文逐字节不变', () => {
    const { lib, file } = setup();
    const before = read(file);
    svc.renameTag(lib.id, idOf(lib.id, '软件'), '技术');
    expect(read(file)).toBe(before.replace('  - 软件/软件开发', '  - 技术/软件开发'));
  });
  it('移动与合并后文本改挂新路径，重复的标签去掉', () => {
    const { lib, dev } = setup();
    const tech = svc.createTag(lib.id, { parentId: null, name: '技术' }).id;
    svc.moveTag(lib.id, dev.id, tech);
    expect(svc.getState(lib.id).texts[0].tags).toEqual(['技术/软件开发']);
    const rd = svc.createTag(lib.id, { parentId: tech, name: '研发' }).path;
    svc.createText(lib.id, { title: '两个标签', body: '', tags: [rd, '技术/软件开发'] });
    svc.mergeTag(lib.id, idOf(lib.id, rd), dev.id);
    const state = svc.getState(lib.id);
    expect(state.tagInfos.map((t) => t.path)).toEqual(['软件', '技术', '技术/软件开发']);
    expect(Object.fromEntries(state.texts.map((t) => [t.title, t.tags]))).toEqual({ 文本: ['技术/软件开发'], 两个标签: ['技术/软件开发'] });
  });
  it('删除标签后文本进入未分类；有子标签时必须显式级联', () => {
    const { lib } = setup();
    expect(codeOf(() => svc.deleteTag(lib.id, idOf(lib.id, '软件')))).toBe('HAS_CHILDREN');
    svc.deleteTag(lib.id, idOf(lib.id, '软件'), true);
    expect(svc.getState(lib.id).texts[0].tags).toEqual([]);
  });
  it('每次操作后可一步撤销，文件恢复为操作前的内容', () => {
    const { lib, file } = setup();
    const beforeFile = read(file);
    const beforeTags = read(lib.path, 'tags.yaml');
    svc.renameTag(lib.id, idOf(lib.id, '软件'), '技术');
    expect(svc.getState(lib.id).undo?.label).toContain('重命名');
    expect(svc.undo(lib.id)).toBe(true);
    expect(read(file)).toBe(beforeFile);
    expect(read(lib.path, 'tags.yaml')).toBe(beforeTags);
    expect(svc.getState(lib.id).undo).toBeNull();
    expect(svc.undo(lib.id)).toBe(false);
  });
});
```

- [x] **Step 2: Run**　Expected: FAIL（`renameTag` 等不存在）
- [x] **Step 3: 实现 `history.ts` 与服务方法**

`history.ts`：`SnapshotWriter(historyDir, label)`，`track(absFile)` 在文件首次被改动前把原内容复制进快照目录（不存在则记为 `create`），`commit()` 写 `manifest.json`，`rollback()` 恢复。`latestSnapshot(dir)` 读取最近一个未撤销的快照；`applySnapshot` 恢复后把清单标记为已撤销；`pruneHistory(dir, 20)` 只保留最近 20 个快照目录。

服务流程：读旧树 → 调 `shared/tagTree` 得到新树与 `mergedInto` → `diffTrees` 得到路径映射 → 开快照并 `track` 将被改动的 `tags.yaml` 和文本文件 → 写 `tags.yaml` → 对每个受影响的文本文件用 `parseTextFile` / `serializeTextFile` 重写头部 → `commit`。任何一步抛错都 `rollback`。

- [x] **Step 4: Run**　Expected: 全部 PASS
- [x] **Step 5: Commit**　`feat: 标签树操作落盘、快照与撤销`

---

### Task 8: 批量操作与导入

**Files:**
- Modify: `server/src/libraryService.ts`
- Test: `server/test/libraryService.test.ts`（追加）

**Interfaces — Produces:**

```ts
batchTexts(id: string, op: BatchOp): { affected: number }
importFiles(id: string, files: { name: string; data: Buffer }[]): { imported: number }
importPaste(id: string, items: { title: string; body: string }[]): { imported: number }
```

- [x] **Step 1: 追加失败测试**

```ts
describe('批量与导入', () => {
  const setup = () => {
    const lib = svc.createLibrary('库');
    svc.createTag(lib.id, { parentId: null, name: 'A' });
    svc.createTag(lib.id, { parentId: null, name: 'B' });
    const a = svc.createText(lib.id, { title: '甲', body: '1', tags: ['A'] });
    const b = svc.createText(lib.id, { title: '乙', body: '2', tags: ['A'] });
    return { lib, keys: [a.key, b.key] };
  };
  it('批量加、去、替换标签；去到没有标签时进入未分类', () => {
    const { lib, keys } = setup();
    svc.batchTexts(lib.id, { keys, addTags: ['B'], replace: [{ from: 'A', to: 'B' }] });
    expect(svc.getState(lib.id).texts.map((t) => t.tags)).toEqual([['B'], ['B']]);
    svc.batchTexts(lib.id, { keys: [keys[0]], removeTags: ['B'] });
    expect(svc.getState(lib.id).texts.map((t) => t.tags)).toEqual([[], ['B']]);
  });
  it('批量操作可撤销', () => {
    const { lib, keys } = setup();
    svc.batchTexts(lib.id, { keys, addTags: ['B'] });
    expect(svc.undo(lib.id)).toBe(true);
    expect(svc.getState(lib.id).texts.every((t) => t.tags.length === 1)).toBe(true);
  });
  it('批量删除移入 .trash，并且不在撤销范围内', () => {
    const { lib, keys } = setup();
    svc.batchTexts(lib.id, { keys, delete: true });
    expect(svc.getState(lib.id).texts).toEqual([]);
    expect(fs.readdirSync(path.join(lib.path, '.trash'))).toHaveLength(2);
    expect(svc.getState(lib.id).undo).toBeNull();
  });
  it('导入文件：原样复制进 texts/ 并进入未分类，重名追加序号', () => {
    const { lib } = setup();
    expect(svc.importFiles(lib.id, [{ name: '提示.txt', data: Buffer.from('内容一') }, { name: '提示.md', data: Buffer.from('内容二') }])).toEqual({ imported: 2 });
    const untagged = svc.getState(lib.id).texts.filter((t) => t.tags.length === 0);
    expect(untagged.map((t) => t.title).sort()).toEqual(['提示', '提示 (2)']);
    expect(read(lib.path, 'texts', '提示.md')).toBe('内容一');
  });
  it('粘贴导入：写入头部，标签为空，标题缺省取正文开头', () => {
    const { lib } = setup();
    svc.importPaste(lib.id, [{ title: '', body: '一段没有标题的正文' }, { title: '有标题', body: '正文' }]);
    const untagged = svc.getState(lib.id).texts.filter((t) => t.tags.length === 0);
    expect(untagged.map((t) => t.title).sort()).toEqual(['一段没有标题的正文', '有标题']);
    expect(untagged.every((t) => t.id !== null)).toBe(true);
  });
  it('外部放进 texts/ 的文件会被识别，补建标签后离开待整理', () => {
    const { lib } = setup();
    fs.writeFileSync(path.join(lib.path, 'texts', '外来的.md'), '---\nid: ext\ntitle: 外来\ntags:\n  - 软件/测试\n---\n正文');
    expect(svc.getState(lib.id).texts.find((t) => t.key === 'ext')!.invalidTags).toEqual(['软件/测试']);
    svc.ensureTags(lib.id, ['软件/测试']);
    const fixed = svc.getState(lib.id).texts.find((t) => t.key === 'ext')!;
    expect(fixed.invalidTags).toEqual([]);
    expect(fixed.tags).toEqual(['软件/测试']);
  });
});
```

- [x] **Step 2: Run**　Expected: FAIL
- [x] **Step 3: 实现**

批量操作开快照「批量操作」；`addTags` 与 `replace.to` 必须是树里存在的标签，否则 `TAG_NOT_FOUND`。`importFiles` 不给文件加头部（保持导入内容原样），文件名取 `sanitizeFilename(不含扩展名的原名) + '.md'`；`importPaste` 写入完整头部，`tags: []`。

- [x] **Step 4: Run**　Expected: PASS
- [x] **Step 5: Commit**　`feat: 批量操作与导入`

---

### Task 9: REST API、变更通知与启动入口

**Files:**
- Create: `server/src/app.ts`, `server/src/watcher.ts`, `server/src/settings.ts`, `server/src/storage/picker.ts`, `server/src/main.ts`, `scripts/dev.mjs`, `启动.cmd`
- Test: `server/test/api.test.ts`

**Interfaces — Produces:**

```ts
export function buildApp(options: { dataRoot?: string; openBrowser?: boolean }): Promise<FastifyInstance>
```

路由按规格第 8 节实现，前缀 `/api`。校验失败 400、找不到 404、冲突 409，响应体 `{ error: { code, message } }`。`GET /api/events` 是 SSE（`text/event-stream`），库内容变化时推送 `event: change`，数据为 `{"libraryId":"..."}`，每 25 秒发一次心跳注释。`GET/POST /api/settings` 读写数据根目录（保存在项目根的 `local-settings.json`）。`main.ts` 支持 `--port`、`--data <目录>`、`--open`、`--no-open`；有 `web/dist` 时托管静态资源。

- [x] **Step 1: 写失败测试**

```ts
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';

let dataRoot: string;
beforeEach(() => { dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'taglib-api-')); });
afterEach(() => { fs.rmSync(dataRoot, { recursive: true, force: true }); });

describe('接口', () => {
  it('完整流程：建库、建标签、建文本、改标签、撤销', async () => {
    const app = await buildApp({ dataRoot });
    const post = async (url: string, payload?: unknown) => {
      const res = await app.inject({ method: 'POST', url, payload: payload as object });
      return { status: res.statusCode, body: JSON.parse(res.body) };
    };
    const lib = (await post('/api/libraries', { name: '库' })).body;
    const tag = (await post(`/api/libraries/${lib.id}/tags`, { parentId: null, name: '软件' })).body;
    const bad = await post(`/api/libraries/${lib.id}/texts`, { title: 'a', body: '', tags: [] });
    expect(bad.status).toBe(400);
    expect(bad.body).toEqual({ error: { code: 'TAG_REQUIRED', message: '至少选择一个标签' } });
    const text = (await post(`/api/libraries/${lib.id}/texts`, { title: 'a', body: '正文', tags: ['软件'] })).body;
    expect(text.tags).toEqual(['软件']);
    const renamed = await post(`/api/libraries/${lib.id}/tags/${tag.id}/rename`, { name: '技术' });
    expect(renamed.body.tagInfos.map((t: { path: string }) => t.path)).toEqual(['技术']);
    const state = JSON.parse((await app.inject({ method: 'GET', url: `/api/libraries/${lib.id}` })).body);
    expect(state.texts[0].tags).toEqual(['技术']);
    expect(state.undo.label).toContain('重命名');
    expect((await post(`/api/libraries/${lib.id}/undo`)).status).toBe(200);
    await app.close();
  });
  it('事件流端点返回 text/event-stream', async () => {
    const app = await buildApp({ dataRoot });
    const res = await app.inject({ method: 'GET', url: '/api/events' });
    expect(res.headers['content-type']).toContain('text/event-stream');
    await app.close();
  });
});
```

- [x] **Step 2: Run**　Expected: FAIL
- [x] **Step 3: 实现 `app.ts`、`watcher.ts`、`settings.ts`、`picker.ts`、`main.ts`、`scripts/dev.mjs`、`启动.cmd`**

`picker.ts`：`pickFolder(): Promise<string | null>`，Windows 下执行 PowerShell 的 `FolderBrowserDialog`（`powershell -NoProfile -Sta -Command ...`），非 Windows 或失败时返回 `null`，由前端退回手填路径。

- [x] **Step 4: Run**　Expected: PASS
- [x] **Step 5: Commit**　`feat: 接口、变更通知与启动入口`

---

### Task 10: 前端基础与库页

**Files:**
- Create: `web/index.html`, `web/src/main.ts`, `web/src/App.vue`, `web/src/api.ts`, `web/src/store.ts`, `web/src/styles.css`, `web/src/views/LibraryListView.vue`, `web/src/components/ConfirmDialog.vue`, `web/src/components/ToastHost.vue`

**Interfaces — Produces（`store.ts`）:**

```ts
export const store = reactive<{
  view: 'libraries' | 'texts' | 'tags';
  libraries: LibrarySummary[];
  state: LibraryState | null;
  filter: FilterState;              // 每个库各存一份到 localStorage
  selection: string[];              // 选中的文本 key
  toasts: { id: number; kind: 'ok' | 'error'; text: string }[];
}>(...)
export async function loadLibraries(): Promise<void>
export async function openLibrary(id: string): Promise<void>   // 取整库状态、接上 SSE
export async function refreshState(): Promise<void>
export const visibleTexts: ComputedRef<TextRecord[]>
export const tagInfos: ComputedRef<TagInfo[]>
export function toast(kind: 'ok' | 'error', text: string): void
export function confirmDialog(options: { title: string; message?: string; danger?: boolean; okText?: string }): Promise<boolean>
```

`api.ts`：`api.get/post/patch/del(url, body?)`，非 2xx 时抛出带中文 `message` 的错误。

**验收（浏览器）：**
- [x] 首页显示库卡片（名称、文本数、标签数）；可新建库、重命名、移除登记（移除前确认，说明不会删除文件）
- [x] 「打开文件夹」弹出系统文件夹选择框；取消时可手填路径
- [x] 点库卡片进入文本页；接口报错时界面出现中文提示

- [x] Commit　`feat: 前端基础与库页`

---

### Task 11: 文本页

**Files:**
- Create: `web/src/views/TextView.vue`, `web/src/components/TagTree.vue`, `web/src/components/TextListItem.vue`

**验收（浏览器）：**
- [x] 左栏标签树显示「名称（子树内文本数）」；点一个标签筛选，再点取消
- [x] 勾选多个标签时可在「且 / 或」间切换；「含子标签」开关生效
- [x] 搜索框输入多个词即时过滤
- [x] 「未分类」「待整理」入口分别列出对应文本
- [x] 每行有复制按钮，点击后只把正文写入剪贴板，按钮短暂变为「已复制」
- [x] 排序可在更新时间 / 创建时间 / 标题间切换

- [x] Commit　`feat: 文本页`

---

### Task 12: 编辑抽屉与标签选择器

**Files:**
- Create: `web/src/components/TextEditorDrawer.vue`, `web/src/components/TagPicker.vue`

**验收（浏览器）：**
- [x] 新建：标题、正文、来源（可选）；没有标签时保存按钮不可用并提示「至少选择一个标签」
- [x] 标签选择器：勾选「软件」后展开它的子标签供勾选；取消勾选父级时子级保持已选（标签彼此独立）
- [x] 编辑已有文本：改标题后文件名跟着变；磁盘上的文件头部正确
- [x] 删除文本需确认

- [x] Commit　`feat: 编辑抽屉与标签选择器`

---

### Task 13: 标签管理页

**Files:**
- Create: `web/src/views/TagManagerView.vue`

**验收（浏览器）：**
- [x] 树形展示；新建标签必须选上级或「顶层」
- [x] 重命名、移动、合并、删除均有确认；合并与删除显示受影响文本数；有子标签的删除需勾选「连同子标签」
- [x] 每个操作后顶部出现「撤销上一步：<操作名>」，点击后文件恢复
- [x] 「待整理」里的失效标签可一键补建或移除

- [x] Commit　`feat: 标签管理页`

---

### Task 14: 批量操作与导入

**Files:**
- Create: `web/src/components/BatchBar.vue`, `web/src/components/ImportDialog.vue`

**验收（浏览器）：**
- [x] 列表多选后出现批量栏：加标签、去标签、替换、删除
- [x] 导入对话框：可选多个文件或整个文件夹（`webkitdirectory`），导入后出现在「未分类」
- [x] 连续粘贴多段文本导入
- [x] 用外部编辑器修改 `texts/` 里的文件后，界面自动刷新

- [x] Commit　`feat: 批量操作与导入`

---

### Task 15: README 与端到端验证

**Files:**
- Create: `README.md`
- Test: 手工走查（浏览器自动化）

- [x] **Step 1: 写 README**：用途、启动方式（`启动.cmd` / `npm start` / `npm run dev`）、数据存放位置、文件格式、如何用 Git 给库做版本管理（库文件夹里已自带 `.gitattributes`）。
- [x] **Step 2: 全量验证**

Run: `npm test && npm run typecheck && npm run build`　Expected: 全部通过

- [x] **Step 3: 浏览器走查**：按规格第 11 节的端到端顺序走一遍；每个标签树操作后用 `git diff --no-index` 或读文件比对，确认正文逐字节不变；外部编辑文件后界面自动刷新。
- [x] **Step 4: Commit**　`docs: README`

---

## 实际完成情况（2026-12-13）

15 个任务全部完成，提交在分支 `feat/mvp`。`npm test` 15 个文件 140 个测试通过，`npm run typecheck`、`npm run build` 通过。除了各任务列出的验收，还用构建产物经「启动.cmd」在空数据目录上按规格第 11 节的顺序完整走了一遍。

### 与计划的差异

- 计划里的 `TagTree.vue` 实际拆成 `TagTreeNode.vue`（递归的树节点）和 `TagChip.vue`（标签芯片）；另加了通用的 `ModalDialog.vue`。
- 界面背后的纯逻辑抽成可单测的模块 `web/src/lib/editor.ts`、`tagAdmin.ts`、`batch.ts`、`keys.ts`，组件本身不做单测，靠浏览器验收。
- `启动.cmd` 只保留纯 ASCII 的外壳，实际逻辑在 `scripts/start.mjs`，并且每次启动都重新构建。原因见下。

### 验收过程中发现并修复的问题

| 提交 | 问题 |
|---|---|
| `ef5db75` | 项目根目录算高了一层，正式运行时首页找不到构建产物 |
| `f979b01` | 「待整理」里的文本在编辑器里改正文时必然保存失败（失效标签随 `tags` 一起提交被拒）；新建/编辑接口返回的 `invalidTags` 恒为全部标签 |
| `70aa3d3` | 把标签合并到它自己的下级，会让整棵子树（含目标）一起消失 |
| `da6ff40` | 一条文本同时挂了上级和下级标签时，上级的「子树内文本数」被重复累加，与点进去的条数对不上 |
| `193e08b` | 删除文本后再撤销更早的操作，会把已删除的文本恢复回来 |
| `97b6022`、`346e4e8` | 编辑抽屉的快捷键监听没判断抽屉是否打开：会截走别处对话框的 Esc，Ctrl+Enter 甚至会把已放弃的草稿存进文件；回车提交与 Esc 没避开输入法组字，中文选词时会误提交；浮层层级原先靠挂载顺序 |
| `14a75ad` | 把一个直接放着文本文件的普通文件夹打开成库，看到的是空库（只到 `texts/` 子目录里找文本），与“已有文件不会被移动”的承诺不符。现在文本目录是库的属性 `textsDir`，这种文件夹本身就是文本目录 |

### 开发时踩到的环境问题

- 本机的 Vite 开发服务器会漏掉“同一文件一秒内的第二次写入”，浏览器跑的是半新半旧的模块。自动化验收前要对改过的文件 `touch` 一下。
- `cmd.exe` 在代码页 65001 下读取含中文的批处理文件会错行，所以 `启动.cmd` 不能放中文。
- 根目录的 `vitest.config.ts` 原先没有 `@shared` 别名，前端纯逻辑模块一旦在运行时（而不只是类型）引用共享代码，测试就解析失败；已补上。
- 「打开文件夹」会先弹出系统的文件夹选择框，浏览器自动化操作不了它，也只能在取消后手填路径。自动化验收时改为直接调用手填路径提交的接口（`POST /api/libraries/open`），再到界面上检查结果。
