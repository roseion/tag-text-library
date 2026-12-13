import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { defaultDataRoot, defaultSettingsFile, projectRoot } from '../src/settings.ts';

describe('项目路径', () => {
  it('项目根目录指向 package.json 所在的位置', () => {
    expect(fs.existsSync(path.join(projectRoot, 'package.json'))).toBe(true);
  });

  it('默认的数据目录和设置文件都在项目根目录下', () => {
    expect(defaultDataRoot()).toBe(path.join(projectRoot, 'data'));
    expect(defaultSettingsFile()).toBe(path.join(projectRoot, 'local-settings.json'));
  });
});
