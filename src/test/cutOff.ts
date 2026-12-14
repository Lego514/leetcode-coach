import { boardToSvg, type BoardDoc } from 'dsa-whiteboard';

/** 跟畫面上一樣的字寬：等寬字一個字是字級的 0.6 倍 */
const measure = (text: string, font: string) => text.length * Number(/(\d+)px/.exec(font)![1]) * 0.6;

/** 放不進格子、被截成 … 的字；白板上本來就寫 … 的不算 */
export function cutOff(elements: BoardDoc['elements']): string[] {
  const svg = boardToSvg({ elements }, undefined, { measure, front: 'f', back: 'b' })!.svg;
  const written = JSON.stringify(elements);
  return [...svg.matchAll(/>([^<>]*…)</g)].map((match) => match[1]).filter((shown) => !written.includes(shown.split(' = ').at(-1)!));
}
