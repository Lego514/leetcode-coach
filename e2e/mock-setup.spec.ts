import { expect, test } from '@playwright/test';

// 模擬面試・講解的設定：上面一行摘要，按「開始計時」就照這樣練；其他欄位收在「調整」裡
test('shows a one-line summary to start from, with the other settings under Adjust', async ({ page }) => {
  await page.goto('/#/mock?problem=15&kind=explain');
  const summary = page.locator('.mock-summary');
  const facts = summary.getByRole('list', { name: 'This session' }).getByRole('listitem');
  await expect(summary.locator('.mock-summary-problem')).toHaveText('15. 3Sum');
  // 沒有逐字稿就沒有 AI 回饋：摘要上直接寫
  await expect(facts).toHaveText(['2 minutes', 'Out loud', 'Recording', /^No transcript/]);
  await expect(facts.nth(3).locator('.summary-aside')).toHaveText('No AI feedback');
  const adjust = page.getByRole('button', { name: 'Adjust', exact: true });
  await expect(adjust).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByLabel('Time (minutes)')).toBeHidden();

  // 改了設定，摘要跟著變
  await adjust.click();
  await expect(adjust).toHaveAttribute('aria-expanded', 'true');
  await page.getByLabel('Time (minutes)').fill('3');
  await page.getByLabel('Record my explanation').uncheck();
  await expect(facts).toHaveText(['3 minutes', 'Out loud', 'No recording', /^No transcript/]);
  await page.getByRole('group', { name: 'How' }).getByRole('button', { name: 'Typed' }).click();
  await expect(facts).toHaveText(['3 minutes', 'Typed']);
  await adjust.click();
  await expect(page.getByLabel('Time (minutes)')).toBeHidden();

  await page.getByRole('button', { name: 'Start timer' }).click();
  await expect(page.getByRole('textbox', { name: 'Your explanation, in English' })).toBeVisible();
});

// 沒指定題目的講解練習：預設隨機一題做過的；一題都還沒做過就打開「調整」說明要改哪裡
test('opens Adjust with the reason when the summary cannot start', async ({ page }) => {
  await page.goto('/#/mock?kind=explain');
  await expect(page.locator('.mock-summary-problem')).toHaveText('A random problem you’ve done');
  await page.getByRole('button', { name: 'Start timer' }).click();
  await expect(page.getByRole('alert')).toContainText('No problems match');
  await expect(page.getByRole('button', { name: 'Adjust', exact: true })).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByLabel('Pick from')).toBeVisible();
});
