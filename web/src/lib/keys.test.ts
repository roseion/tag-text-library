import { describe, expect, it } from 'vitest';
import { isComposing } from './keys.ts';

// 测试环境里没有 KeyboardEvent，用普通对象代替：只用到这两个字段
const key = (isComposing: boolean, keyCode: number): KeyboardEvent => ({ isComposing, keyCode } as KeyboardEvent);

describe('isComposing', () => {
  it('输入法组字时按下回车是“上屏”，不算提交', () => {
    expect(isComposing(key(true, 13))).toBe(true);
  });

  it('Safari 在组字结束时 isComposing 已是 false，但 keyCode 仍是 229', () => {
    expect(isComposing(key(false, 229))).toBe(true);
  });

  it('普通的回车、Esc 不受影响', () => {
    expect(isComposing(key(false, 13))).toBe(false);
    expect(isComposing(key(false, 27))).toBe(false);
  });
});
