// 微複習的 e2e 共用：答卡片、答完一回合（cards.spec.ts、motivation.spec.ts）
import { expect, type Page } from '@playwright/test';

export const cardsSheet = (page: Page) => page.getByRole('region', { name: /^Flashcards/ });
export const verdict = (page: Page) => page.getByRole('status').filter({ hasText: /^(Correct|Not quite|No worries, here’s the answer)$/ });

/**
 * 答一張卡，記下看過的正確答案：重考時選對的那個，其他時候選第一個或按「我不知道」。
 * 翻面卡翻開後選「I could」。
 */
export async function answerCard(page: Page, known: Map<string, string>, { unknown = false } = {}) {
  const reveal = page.getByRole('button', { name: 'Show the reference' });
  if (await reveal.isVisible()) {
    await reveal.click();
    await page.getByRole('button', { name: /I could/ }).click();
    return;
  }
  const key = await page.locator('.flash-card').innerText();
  const answer = known.get(key);
  // 無障礙名稱會把換行壓成空白（多行的輸出選項）
  if (answer) await page.getByRole('list').getByRole('button', { name: answer.split(String.fromCharCode(10)).join(' '), exact: true }).click();
  else if (unknown) await page.getByRole('button', { name: 'I don’t know' }).click();
  else await page.getByRole('list').getByRole('button').first().click();

  await expect(verdict(page)).toHaveCount(1);
  if ((await verdict(page).textContent()) !== 'Correct') {
    // 答錯或不知道時，底部面板會寫出正確答案
    const solution = page.locator('.flash-solution .flash-option-text');
    await expect(solution).toBeVisible();
    known.set(key, await solution.innerText());
  }
  await page.getByRole('button', { name: /^(Next|See results)$/ }).click();
}

/** 一直答到結果頁；答錯的卡會在最後重考 */
export async function finishRound(page: Page, known: Map<string, string>) {
  const done = page.getByRole('heading', { name: 'Round complete' });
  for (let i = 0; i < 20 && !(await done.isVisible()); i += 1) await answerCard(page, known);
  await expect(done).toBeVisible();
}
