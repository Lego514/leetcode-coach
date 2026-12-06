/** 全形的句號、驚嘆號、問號；用字碼寫，原始碼裡才不會有中文字（i18n.test.tsx 會檢查） */
const FULL_WIDTH_STOPS = String.fromCharCode(0x3002, 0xff01, 0xff1f);
/** 第一句（中文到第一個全形句號，英文到第一個後面接空白的 . ! ?）和剩下的 */
const FIRST_SENTENCE = new RegExp(`^(.+?[${FULL_WIDTH_STOPS}]|.+?[.!?](?=\\s))\\s*(\\S[\\s\\S]*)$`, 'u');

/**
 * 把一段說明拆成第一句和其他的：畫面上先放第一句，其他的收進 ⓘ（components/Hint.tsx）。
 * 只有一句就整段當第一句
 */
export function splitHint(text: string): { lead: string; more: string } {
  const match = FIRST_SENTENCE.exec(text.trim());
  if (!match) return { lead: text.trim(), more: '' };
  return { lead: match[1], more: match[2] };
}
