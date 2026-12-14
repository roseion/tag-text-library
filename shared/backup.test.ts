import { describe, expect, it } from 'vitest';
import {
  countTagNodes,
  findLibraryConflict,
  isSafeBackupFilename,
  parseBackupBundle,
  uniqueLibraryName,
} from './backup.ts';
import { BACKUP_FORMAT, BACKUP_VERSION, type LibraryMeta } from './types.ts';

const sampleBundle = {
  format: BACKUP_FORMAT,
  version: BACKUP_VERSION,
  exportedAt: '2026-12-14T12:00:00.000Z',
  libraries: [
    {
      id: 'lb_1',
      name: 'AI提示词库',
      createdAt: '2026-12-13T10:00:00.000Z',
      tags: [{ id: 'tg_1', name: '软件', children: [{ id: 'tg_2', name: '设计', children: [] }] }],
      texts: [{ file: '示例.md', content: '---\nid: tx_1\n---\n正文\r\n' }],
    },
  ],
};

describe('isSafeBackupFilename', () => {
  it('只接受单层 .md/.txt 文件名，拒绝路径穿越和其他后缀', () => {
    expect(isSafeBackupFilename('示例.md')).toBe(true);
    expect(isSafeBackupFilename('note.TXT')).toBe(true);
    expect(isSafeBackupFilename('../evil.md')).toBe(false);
    expect(isSafeBackupFilename('sub/a.md')).toBe(false);
    expect(isSafeBackupFilename('sub\\a.md')).toBe(false);
    expect(isSafeBackupFilename('C:a.md')).toBe(false);
    expect(isSafeBackupFilename('script.exe')).toBe(false);
    expect(isSafeBackupFilename('')).toBe(false);
  });
});

describe('parseBackupBundle', () => {
  it('解析合法的 JSON 字符串与对象', () => {
    const parsed = parseBackupBundle(JSON.stringify(sampleBundle));
    expect(parsed.libraries).toHaveLength(1);
    expect(parsed.libraries[0].texts[0].content).toBe('---\nid: tx_1\n---\n正文\r\n');
    expect(countTagNodes(parsed.libraries[0].tags)).toBe(2);
  });

  it('拒绝非法 JSON、错误格式、未知版本与不安全文件名', () => {
    expect(() => parseBackupBundle('{bad json')).toThrow('不是合法的 JSON');
    expect(() => parseBackupBundle({ ...sampleBundle, format: 'other' })).toThrow('不是标签文本库的备份文件');
    expect(() => parseBackupBundle({ ...sampleBundle, version: 99 })).toThrow('不支持的备份版本');
    const evil = {
      ...sampleBundle,
      libraries: [{ ...sampleBundle.libraries[0], texts: [{ file: '../a.md', content: 'x' }] }],
    };
    expect(() => parseBackupBundle(evil)).toThrow('不安全的文件名');
  });
});

describe('findLibraryConflict & uniqueLibraryName', () => {
  const existing: LibraryMeta[] = [
    { id: 'lb_1', name: 'AI提示词库', path: 'D:/a', createdAt: '2026-12-13', textsDir: 'texts' },
    { id: 'lb_2', name: 'Notes', path: 'D:/b', createdAt: '2026-12-13', textsDir: 'texts' },
  ];

  it('优先匹配 ID，其次忽略大小写匹配库名', () => {
    expect(findLibraryConflict({ id: 'lb_1', name: '改名了' }, existing)?.id).toBe('lb_1');
    expect(findLibraryConflict({ id: 'lb_new', name: 'notes' }, existing)?.id).toBe('lb_2');
    expect(findLibraryConflict({ id: 'lb_new', name: '全新库' }, existing)).toBeNull();
  });

  it('重名时依次追加 (备份) 编号', () => {
    expect(uniqueLibraryName('新库', ['AI'])).toBe('新库');
    expect(uniqueLibraryName('AI', ['ai'])).toBe('AI (备份)');
    expect(uniqueLibraryName('AI', ['AI', 'AI (备份)'])).toBe('AI (备份 2)');
    expect(uniqueLibraryName('AI', ['AI', 'AI (备份)', 'AI (备份 2)'])).toBe('AI (备份 3)');
  });
});
