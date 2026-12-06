import { expect, test } from '@playwright/test';

// 刷題計畫：清單、每天新題數、目標日期在上面；其他的收在「Advanced」，旁邊一行寫目前的設定
test('keeps the list, daily goal and target date on top, with the rest under Advanced', async ({ page }) => {
  await page.goto('/#/settings');
  const plan = page.getByRole('region', { name: 'Study plan' });
  await expect(plan.getByRole('radio', { name: /^NeetCode 150/ })).toBeChecked();
  await expect(plan.getByLabel('New problems per day')).toHaveValue('3');
  await expect(plan.getByLabel('Target date')).toBeVisible();
  await expect(plan.getByRole('radio', { name: /^In order/ })).toBeHidden();
  const summary = plan.getByRole('list', { name: 'Current advanced settings' }).getByRole('listitem');
  await expect(summary).toHaveText(['By pattern', 'Mixed', 'No review limit', '90% retention']);

  // 說明先放第一句，其他的收在 ⓘ
  const dailyHint = plan.locator('label.field', { hasText: 'New problems per day' }).locator('.field-hint');
  await expect(dailyHint).toHaveText('Reviews don’t count toward this.');
  await dailyHint.getByRole('button', { name: 'More about this' }).click();
  await expect(dailyHint).toContainText('Set it to 0 while you catch up on reviews.');
  await expect(dailyHint.getByRole('button', { name: 'More about this' })).toHaveAttribute('aria-expanded', 'true');

  // 改了進階的設定，摘要跟著變；按選項卡片裡的 ⓘ 不會選到那個選項
  const advanced = plan.getByRole('button', { name: 'Advanced', exact: true });
  await advanced.click();
  await expect(advanced).toHaveAttribute('aria-expanded', 'true');
  const inOrder = plan.getByRole('radio', { name: /^In order/ });
  // has 要用從 page 開始的定位
  const grind = page.getByRole('radio', { name: /^Grind’s suggested order/ });
  const grindOption = plan.locator('label', { has: grind });
  await grindOption.getByRole('button', { name: 'More about this' }).click();
  await expect(grind).not.toBeChecked();
  await expect(grindOption).toContainText('Problems outside Grind 169 come last.');
  await inOrder.click();
  await expect(inOrder).toBeChecked();
  await plan.getByLabel('Most reviews per day').selectOption('10');
  await expect(summary).toHaveText(['By pattern', 'In order', 'Up to 10 reviews a day', '90% retention']);
});

// 從別頁連過來：捲到那個欄位、游標放在上面，直接就能改
test('focuses the field a link points to', async ({ page }) => {
  await page.goto('/#/settings#target-date');
  await expect(page.getByLabel('Target date')).toBeFocused();

  // 第一次打開時歡迎卡的「改」：連到刷題計畫，游標在目前的清單上
  await page.goto('/');
  await page.getByRole('link', { name: 'Change list and daily goal' }).click();
  await expect(page).toHaveURL(/#\/settings#plan$/);
  await expect(page.getByRole('radio', { name: /^NeetCode 150/ })).toBeFocused();
});
