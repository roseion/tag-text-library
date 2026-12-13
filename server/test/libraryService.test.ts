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
