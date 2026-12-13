import { describe, expect, it } from 'vitest';
import { sanitizeFilename, uniqueFilename } from './filename.ts';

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
