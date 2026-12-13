/** 输入法正在组字时（比如中文选词）按下的键不算数：那时按回车是“上屏”，不是“提交”。 */
export function isComposing(event: KeyboardEvent): boolean {
  return event.isComposing || event.keyCode === 229;
}
