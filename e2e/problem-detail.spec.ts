import { expect, test } from '@playwright/test';
import { openMoreActions } from './info';

// 題目頁少放字：一個主要的按鈕，其他動作收在「⋯」；複習排程放樹上的樣子和三行，其他收在「詳細」

test('keeps one main button and tucks the other actions into “⋯”', async ({ page }) => {
  await page.goto('/#/problems/1');
  const main = page.getByRole('main');
  await expect(main.getByRole('link', { name: 'Start practice' })).toBeVisible();
  await expect(main.getByRole('link', { name: 'Whiteboard', exact: true })).toBeHidden();

  const more = main.getByRole('button', { name: 'More actions' });
  await openMoreActions(page);
  await expect(more).toHaveAttribute('aria-expanded', 'true');
  for (const name of ['Mock interview', 'Explanation drill', 'Whiteboard']) {
    await expect(main.getByRole('link', { name, exact: true })).toBeVisible();
  }
  await expect(main.getByRole('link', { name: 'Explanation drill', exact: true })).toHaveAttribute('href', '#/mock?problem=1&kind=explain');

  // Esc 收起來，焦點回到「⋯」
  await page.keyboard.press('Escape');
  await expect(main.getByRole('link', { name: 'Whiteboard', exact: true })).toBeHidden();
  await expect(more).toBeFocused();

  // 點外面也收起來
  await more.click();
  await page.getByRole('heading', { level: 1 }).click();
  await expect(more).toHaveAttribute('aria-expanded', 'false');

  // 不計時記錄：對話框關掉後焦點回到「⋯」
  await more.click();
  await main.getByRole('button', { name: 'Record without timer' }).click();
  const dialog = page.getByRole('dialog', { name: 'Record this attempt' });
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(more).toBeFocused();
});

test('shows the tree and three schedule rows, and keeps the rest under Details', async ({ page }) => {
  await page.goto('/#/problems/1');
  await openMoreActions(page);
  await page.getByRole('main').getByRole('button', { name: 'Record without timer' }).click();
  const dialog = page.getByRole('dialog', { name: 'Record this attempt' });
  await dialog.getByRole('button', { name: /Solved alone/ }).click();
  await dialog.getByRole('button', { name: 'Save', exact: true }).last().click();
  await expect(dialog).toBeHidden();

  const schedule = page.getByRole('region', { name: 'Review schedule' });
  await expect(schedule.locator('dl').first().locator('dt')).toHaveText(['Next review', 'Remember it now', 'Last result']);
  await expect(schedule.getByText('On your tree')).toBeVisible();
  await expect(schedule.getByText('Attempts', { exact: true })).toBeHidden();
  await schedule.getByText('Details', { exact: true }).click();
  await expect(schedule.getByText('Attempts', { exact: true })).toBeVisible();
});
