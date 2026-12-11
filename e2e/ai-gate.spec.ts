import { expect, test } from '@playwright/test';

// 沒登入時 AI 回饋那一行照伺服器開放給誰寫（GET /api/ai/open-to）：
// 只開放給名單上的帳號時，不叫人「登入後就能用」，改成指到自己的金鑰和提示詞
const CASES = [
  { openTo: 'everyone', text: 'Sign in to use AI feedback, or add your own AI key in Settings.' },
  {
    openTo: 'invited',
    text: 'AI feedback is open to invited accounts only for now. Add your own AI key in Settings, or paste the prompt below into ChatGPT or Claude.',
  },
  { openTo: 'nobody', text: 'AI feedback isn’t turned on for this server. You can add your own AI key in Settings.' },
] as const;

for (const { openTo, text } of CASES) {
  test(`signed out, AI open to ${openTo}: says what to do instead`, async ({ page }) => {
    await page.route('**/api/ai/open-to', (route) => route.fulfill({ json: { openTo } }));
    await page.goto('/#/mock?problem=1&kind=explain');
    await page.getByRole('button', { name: 'Adjust', exact: true }).click();
    await page.getByRole('group', { name: 'How' }).getByRole('button', { name: 'Typed' }).click();
    await page.getByRole('button', { name: 'Start timer' }).click();
    await page.getByRole('textbox', { name: 'Your explanation, in English' }).fill('I keep a hash map from each value to its index.');
    await page.getByRole('button', { name: 'Finish and review' }).click();

    const review = page.getByRole('region', { name: 'Your typed explanation' });
    await expect(review.getByText(text)).toHaveCount(1);
    if (openTo === 'invited') {
      await review.getByRole('link', { name: 'Settings' }).click();
      // 還沒存的檢討離開前會先問
      await page.getByRole('dialog', { name: 'Leave this mock interview?' }).getByRole('button', { name: 'Leave without saving' }).click();
      await expect(page).toHaveURL(/#\/settings#own-ai$/);
      await expect(page.getByRole('region', { name: 'Your own AI key' }).getByLabel('AI service')).toBeVisible();
    }
  });
}
