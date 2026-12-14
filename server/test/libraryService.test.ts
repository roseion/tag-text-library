import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AppError } from '../src/errors.ts';
import { LibraryService } from '../src/libraryService.ts';

let dataRoot: string;
let svc: LibraryService;

const read = (...parts: string[]) => fs.readFileSync(path.join(...parts), 'utf8');

/** 运行 fn，返回它抛出的 AppError 的 code；没抛出时返回 undefined。 */
const codeOf = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    if (e instanceof AppError) return e.code;
    throw e;
  }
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
    // 文件夹里直接放着文本文件：它本身就是文本目录，不另建 texts/
    expect(lib.textsDir).toBe('.');
    expect(fs.readdirSync(dir).sort()).toEqual(['.gitattributes', 'a.md', 'library.yaml', 'tags.yaml']);
    expect(svc.getState(lib.id).texts.map((t) => [t.title, t.body])).toEqual([['a', '内容']]);
    expect(codeOf(() => svc.openLibrary(dir))).toBe('ALREADY_OPEN');
  });

  it('把装着文本文件的普通文件夹打开成库后，新建、改标签、删除都落在文件夹本身', () => {
    const dir = path.join(dataRoot, '我的提示词');
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, '甲.md'), '---\nid: ext_a\ntitle: 甲\ntags:\n  - 分类\n---\n正文甲');
    fs.writeFileSync(path.join(dir, '乙.txt'), '纯文本');
    fs.writeFileSync(path.join(dir, '说明.pdf'), 'pdf');
    const lib = svc.openLibrary(dir);
    expect(fs.readdirSync(dir).sort()).toEqual(['.gitattributes', 'library.yaml', 'tags.yaml', '乙.txt', '甲.md', '说明.pdf'].sort());
    expect(svc.getState(lib.id).texts.map((t) => t.title).sort()).toEqual(['乙', '甲']);

    svc.createTag(lib.id, { parentId: null, name: '分类' });
    svc.createText(lib.id, { title: '丙', body: '正文丙', tags: ['分类'] });
    expect(read(dir, '丙.md')).toContain('正文丙');
    svc.renameTag(lib.id, svc.getState(lib.id).tagInfos[0].id, '类别');
    expect(read(dir, '甲.md')).toContain('  - 类别');
    expect(read(dir, '甲.md')).toContain('正文甲');
    const yi = svc.getState(lib.id).texts.find((t) => t.title === '乙')!;
    svc.deleteText(lib.id, yi.key);
    expect(fs.existsSync(path.join(dir, '乙.txt'))).toBe(false);
    expect(fs.readdirSync(path.join(dir, '.trash'))[0].endsWith('乙.txt')).toBe(true);

    // 这个设置记在库里，重命名与登记表都带着
    expect(svc.renameLibrary(lib.id, '新名').textsDir).toBe('.');
    expect(svc.listLibraries()[0].textsDir).toBe('.');
    expect(read(dir, 'library.yaml')).toContain('textsDir: .');
  });

  it('文件夹里已经有 texts 子文件夹时照旧用它，根目录的文件不当作文本', () => {
    const dir = path.join(dataRoot, '规范的库');
    fs.mkdirSync(path.join(dir, 'texts'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'texts', '丁.md'), '---\nid: ext_d\ntitle: 丁\n---\n正文丁');
    fs.writeFileSync(path.join(dir, 'README.md'), '说明');
    const lib = svc.openLibrary(dir);
    expect(lib.textsDir).toBe('texts');
    expect(svc.getState(lib.id).texts.map((t) => t.title)).toEqual(['丁']);
    expect(fs.existsSync(path.join(dir, 'README.md'))).toBe(true);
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

  it('编辑时原有的失效标签原样保留，但不能新加失效标签', () => {
    const lib = setup();
    const rec = svc.createText(lib.id, { title: 'a', body: '旧', tags: ['软件'] });
    // 外部改动让文本引用了一个树里没有的标签
    fs.writeFileSync(path.join(lib.path, 'texts', 'a.md'), `---\nid: ${rec.id}\ntitle: a\ntags:\n  - 软件\n  - 旧标签\n---\n旧`);
    const next = svc.updateText(lib.id, rec.key, { body: '新' });
    expect(next.body).toBe('新');
    expect(next.tags).toEqual(['软件', '旧标签']);
    expect(next.invalidTags).toEqual(['旧标签']);
    expect(codeOf(() => svc.updateText(lib.id, rec.key, { tags: ['软件', '另一个不存在'] }))).toBe('TAG_NOT_FOUND');
    // 在编辑器里去掉失效标签后，文本离开待整理
    const fixed = svc.updateText(lib.id, rec.key, { tags: ['软件'] });
    expect(fixed.tags).toEqual(['软件']);
    expect(fixed.invalidTags).toEqual([]);
  });

  it('删除文本是移入 .trash', () => {
    const lib = setup();
    const rec = svc.createText(lib.id, { title: '标题', body: '', tags: ['软件'] });
    svc.deleteText(lib.id, rec.key);
    expect(fs.readdirSync(path.join(lib.path, 'texts'))).toEqual([]);
    expect(fs.readdirSync(path.join(lib.path, '.trash'))[0].endsWith('标题.md')).toBe(true);
  });
});

describe('标签树操作', () => {
  const setup = () => {
    const lib = svc.createLibrary('库');
    svc.createTag(lib.id, { parentId: null, name: '软件' });
    const dev = svc.createTag(lib.id, { parentId: svc.getState(lib.id).tagInfos[0].id, name: '软件开发' });
    const rec = svc.createText(lib.id, { title: '文本', body: '正文第一行\r\n第二行', tags: ['软件/软件开发'] });
    return { lib, dev, rec, file: path.join(lib.path, 'texts', rec.file) };
  };
  const idOf = (libId: string, tagPath: string) =>
    svc.getState(libId).tagInfos.find((t) => t.path === tagPath)!.id;

  it('重命名：只改文件头部的标签行，正文逐字节不变', () => {
    const { lib, file } = setup();
    const before = read(file);
    svc.renameTag(lib.id, idOf(lib.id, '软件'), '技术');
    expect(read(file)).toBe(before.replace('  - 软件/软件开发', '  - 技术/软件开发'));
  });

  it('同级重名时拒绝重命名', () => {
    const { lib } = setup();
    svc.createTag(lib.id, { parentId: null, name: '技术' });
    expect(codeOf(() => svc.renameTag(lib.id, idOf(lib.id, '软件'), '技术'))).toBe('DUPLICATE_SIBLING');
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
    expect(Object.fromEntries(state.texts.map((t) => [t.title, t.tags]))).toEqual({
      文本: ['技术/软件开发'],
      两个标签: ['技术/软件开发'],
    });
  });

  it('不能把标签移到自己的下级里', () => {
    const { lib } = setup();
    expect(codeOf(() => svc.moveTag(lib.id, idOf(lib.id, '软件'), idOf(lib.id, '软件/软件开发')))).toBe('MOVE_INTO_DESCENDANT');
  });

  it('删除标签后文本进入未分类；有子标签时必须显式级联', () => {
    const { lib, file } = setup();
    expect(codeOf(() => svc.deleteTag(lib.id, idOf(lib.id, '软件')))).toBe('HAS_CHILDREN');
    const before = read(file);
    svc.deleteTag(lib.id, idOf(lib.id, '软件'), true);
    expect(svc.getState(lib.id).texts[0].tags).toEqual([]);
    expect(read(file)).toBe(before.replace('tags:\n  - 软件/软件开发', 'tags: []'));
  });

  it('删掉某条文本后撤销更早的操作，不会把删掉的文本复活', () => {
    const { lib, rec } = setup();
    svc.createText(lib.id, { title: '另一条', body: '', tags: ['软件'] });
    svc.renameTag(lib.id, idOf(lib.id, '软件'), '技术');
    svc.deleteText(lib.id, rec.key);
    expect(svc.undo(lib.id)).toBe(true);
    expect(svc.getState(lib.id).texts.map((t) => t.title)).toEqual(['另一条']);
    expect(read(lib.path, 'tags.yaml')).toContain('name: 软件');
    expect(fs.readdirSync(path.join(lib.path, 'texts'))).toEqual(['另一条.md']);
  });

  it('快照里只有被删掉的文本时，这份快照作废，不再提供撤销', () => {
    const { lib, rec } = setup();
    svc.batchTexts(lib.id, { keys: [rec.key], addTags: ['软件'] });
    svc.deleteText(lib.id, rec.key);
    expect(svc.getState(lib.id).undo).toBeNull();
    expect(svc.undo(lib.id)).toBe(false);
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

  it('撤销批量改动能把被改动的多个文件一起恢复', () => {
    const { lib, file } = setup();
    svc.createText(lib.id, { title: '另一条', body: '', tags: ['软件'] });
    const other = path.join(lib.path, 'texts', '另一条.md');
    const before = [read(file), read(other)];
    svc.renameTag(lib.id, idOf(lib.id, '软件'), '技术');
    svc.undo(lib.id);
    expect([read(file), read(other)]).toEqual(before);
  });
});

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

  it('批量加的标签必须存在', () => {
    const { lib, keys } = setup();
    expect(codeOf(() => svc.batchTexts(lib.id, { keys, addTags: ['不存在'] }))).toBe('TAG_NOT_FOUND');
    expect(svc.getState(lib.id).texts.every((t) => t.tags.length === 1)).toBe(true);
  });

  it('批量修改/合并/清空来源：正文逐字节不变且支持一步撤销', () => {
    const lib = svc.createLibrary('库');
    svc.createTag(lib.id, { parentId: null, name: 'A' });
    const crlfBody = '第一行\r\n  第二行\r\n';
    const a = svc.createText(lib.id, { title: '甲', body: crlfBody, tags: ['A'], source: '旧来源1' });
    const b = svc.createText(lib.id, { title: '乙', body: '普通正文\n', tags: ['A'], source: '旧来源2' });
    const fileA = path.join(lib.path, 'texts', a.file);
    const fileB = path.join(lib.path, 'texts', b.file);
    const beforeA = read(fileA);
    const beforeB = read(fileB);

    expect(svc.batchUpdateSource(lib.id, { keys: [a.key, b.key], source: '统一来源' })).toEqual({ affected: 2 });
    const afterMerge = svc.getState(lib.id);
    expect(afterMerge.texts.map((t) => t.source)).toEqual(['统一来源', '统一来源']);
    expect(afterMerge.texts.find((t) => t.key === a.key)?.body).toBe(crlfBody);
    expect(afterMerge.undo?.label).toBe('修改来源');

    // 一步撤销恢复原文件逐字节一致
    expect(svc.undo(lib.id)).toBe(true);
    expect(read(fileA)).toBe(beforeA);
    expect(read(fileB)).toBe(beforeB);

    // 清空来源移除 YAML 头部 source 行且正文不变
    expect(svc.batchUpdateSource(lib.id, { keys: [a.key], source: null })).toEqual({ affected: 1 });
    expect(svc.getState(lib.id).texts.find((t) => t.key === a.key)?.source).toBeNull();
    expect(read(fileA)).not.toContain('source:');
    expect(svc.getState(lib.id).texts.find((t) => t.key === a.key)?.body).toBe(crlfBody);
  });

  it('备注读写与清空：只改备注、改标签、改来源时正文逐字节不变且备注不丢失', () => {
    const lib = svc.createLibrary('库');
    const tag = svc.createTag(lib.id, { parentId: null, name: 'A' });
    const crlfBody = '提示词正文\r\n第二行\r\n';
    const rec = svc.createText(lib.id, {
      title: '带备注文本',
      body: crlfBody,
      tags: ['A'],
      source: '小红书',
      note: '第一行说明\r\n第二行注意',
    });
    expect(rec.note).toBe('第一行说明\n第二行注意');
    expect(rec.body).toBe(crlfBody);

    // 只改备注，不动正文
    const updated = svc.updateText(lib.id, rec.key, { note: '更新后的使用说明' });
    expect(updated.note).toBe('更新后的使用说明');
    expect(updated.body).toBe(crlfBody);

    // 改标签名、改来源后备注依然完整保留
    svc.renameTag(lib.id, tag.id, 'A新');
    svc.batchUpdateSource(lib.id, { keys: [rec.key], source: '知乎' });
    const afterOps = svc.getState(lib.id).texts.find((t) => t.key === rec.key)!;
    expect(afterOps.note).toBe('更新后的使用说明');
    expect(afterOps.body).toBe(crlfBody);

    // 清空备注时移除 YAML 里的 note 字段且正文逐字节不变
    const cleared = svc.updateText(lib.id, rec.key, { note: '   ' });
    expect(cleared.note).toBeNull();
    expect(cleared.body).toBe(crlfBody);
    expect(read(lib.path, 'texts', cleared.file)).not.toContain('note:');
  });

  it('批量删除移入 .trash，并且不占用撤销', () => {
    const { lib, keys } = setup();
    const undoBefore = svc.getState(lib.id).undo;
    svc.batchTexts(lib.id, { keys, delete: true });
    expect(svc.getState(lib.id).texts).toEqual([]);
    expect(fs.readdirSync(path.join(lib.path, '.trash'))).toHaveLength(2);
    expect(svc.getState(lib.id).undo).toEqual(undoBefore);
  });

  it('导入文件：原样复制进 texts/ 并进入未分类，重名追加序号', () => {
    const { lib } = setup();
    const result = svc.importFiles(lib.id, [
      { name: '提示.txt', data: Buffer.from('内容一') },
      { name: '提示.md', data: Buffer.from('内容二') },
    ]);
    expect(result).toEqual({ imported: 2 });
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
    fs.writeFileSync(
      path.join(lib.path, 'texts', '外来的.md'),
      '---\nid: ext\ntitle: 外来\ntags:\n  - 软件/测试\n---\n正文',
    );
    expect(svc.getState(lib.id).texts.find((t) => t.key === 'ext')!.invalidTags).toEqual(['软件/测试']);
    svc.ensureTags(lib.id, ['软件/测试']);
    const fixed = svc.getState(lib.id).texts.find((t) => t.key === 'ext')!;
    expect(fixed.invalidTags).toEqual([]);
    expect(fixed.tags).toEqual(['软件/测试']);
  });
});

describe('备份与恢复', () => {
  it('全库与单库导出；存为新库后标签树、来源、备注与 CRLF 正文逐字节一致', () => {
    const lib1 = svc.createLibrary('AI提示词库');
    const lib2 = svc.createLibrary('日常模板');
    const soft = svc.createTag(lib1.id, { parentId: null, name: '软件' });
    svc.createTag(lib1.id, { parentId: soft.id, name: '设计' });
    const crlfBody = '第一行\r\n  第二行\r\n';
    const rec = svc.createText(lib1.id, {
      title: '架构评审',
      body: crlfBody,
      tags: ['软件/设计'],
      source: '小红书',
      note: '发版前使用\n注意核对接口',
    });
    const rawOriginal = read(lib1.path, 'texts', rec.file);

    const fullBundle = svc.exportBackup();
    expect(fullBundle.libraries).toHaveLength(2);
    const singleBundle = svc.exportBackup(lib1.id);
    expect(singleBundle.libraries).toHaveLength(1);

    // 存为新库：不覆盖原库，自动加 (备份) 后缀
    const res = svc.importBackup(singleBundle, [{ index: 0, mode: 'create' }]);
    expect(res.imported).toBe(1);
    expect(res.overwritten).toBe(0);
    const created = res.libraries[0];
    expect(created.name).toBe('AI提示词库 (备份)');
    expect(created.id).not.toBe(lib1.id);

    const restoredState = svc.getState(created.id);
    expect(restoredState.tagInfos.map((t) => t.path)).toEqual(['软件', '软件/设计']);
    expect(restoredState.texts).toHaveLength(1);
    expect(restoredState.texts[0].body).toBe(crlfBody);
    expect(restoredState.texts[0].source).toBe('小红书');
    expect(restoredState.texts[0].note).toBe('发版前使用\n注意核对接口');
    expect(read(created.path, 'texts', restoredState.texts[0].file)).toBe(rawOriginal);
    expect(svc.listLibraries()).toHaveLength(3);
    expect(lib2.id).toBeTruthy();
  });

  it('覆盖原库：覆盖前自动把旧数据归档到 .trash，新内容逐字节还原', () => {
    const lib = svc.createLibrary('我的库');
    svc.createTag(lib.id, { parentId: null, name: '旧标签' });
    const oldRec = svc.createText(lib.id, { title: '备份时的文本', body: '旧正文\r\n', tags: ['旧标签'] });
    const bundle = svc.exportBackup(lib.id);

    // 模拟备份之后用户改坏了库内容
    svc.createText(lib.id, { title: '后来新增的', body: '后来内容', tags: ['旧标签'] });
    svc.updateText(lib.id, oldRec.key, { body: '被改坏的正文' });

    const res = svc.importBackup(bundle, [{ index: 0, mode: 'overwrite', targetLibraryId: lib.id }]);
    expect(res.imported).toBe(0);
    expect(res.overwritten).toBe(1);

    const restored = svc.getState(lib.id);
    expect(restored.texts.map((t) => [t.title, t.body])).toEqual([['备份时的文本', '旧正文\r\n']]);

    // 确认覆盖前的旧文件已留底在 .trash/before-restore-*
    const trashEntries = fs.readdirSync(path.join(lib.path, '.trash')).filter((name) => name.startsWith('before-restore-'));
    expect(trashEntries).toHaveLength(1);
    const archivedFiles = fs.readdirSync(path.join(lib.path, '.trash', trashEntries[0]));
    expect(archivedFiles).toContain('tags.yaml');
    expect(archivedFiles).toContain('后来新增的.md');
  });

  it('拒绝非法备份包与路径穿越文件名', () => {
    expect(codeOf(() => svc.importBackup({ format: 'bad', version: 1, libraries: [] }))).toBe('INVALID_BACKUP');
    expect(
      codeOf(() =>
        svc.importBackup({
          format: 'tag-text-library-backup',
          version: 1,
          exportedAt: '',
          libraries: [{ id: 'x', name: '恶意库', createdAt: '', tags: [], texts: [{ file: '../evil.md', content: 'x' }] }],
        }),
      ),
    ).toBe('INVALID_BACKUP');
  });
});
