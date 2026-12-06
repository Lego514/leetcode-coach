import { expect, test } from '@playwright/test';
import { openInfo, openMoreActions } from './info';

test('shows a year of practice as a heatmap', async ({ page, isMobile }) => {
  await page.goto('/#/problems/1');
  await openMoreActions(page);
  await page.getByRole('button', { name: 'Record without timer' }).click();
  const dialog = page.getByRole('dialog', { name: 'Record this attempt' });
  await dialog.getByRole('button', { name: /Solved alone/ }).click();
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();

  await page.goto('/#/progress');
  // 熱度圖預設收起來，收起來時看得到標題和一行摘要
  const heatmap = page.getByRole('region', { name: '1 practice session in the past year' });
  await expect(heatmap).toContainText('Active 1 day · Longest streak 1 day');
  await heatmap.getByRole('button', { name: '1 practice session in the past year' }).click();
  await expect(heatmap).toContainText('Active 1 day · Longest streak 1 day');
  // 今天那格亮起來，其他格是空的
  await expect(heatmap.locator('.heatmap-grid .cell[data-level="1"]')).toHaveCount(1);
  await expect(heatmap.locator('.heatmap-grid .heatmap-month span')).not.toHaveCount(0);

  if (isMobile) {
    // 手機放不下一整年，一打開就捲到最近的幾週
    const scroll = heatmap.locator('.heatmap-scroll');
    const atEnd = await scroll.evaluate((el) => el.scrollWidth > el.clientWidth && el.scrollLeft + el.clientWidth >= el.scrollWidth - 1);
    expect(atEnd).toBe(true);
  }
});

test('records where I got stuck and shows what I get stuck on most', async ({ page }) => {
  await page.goto('/#/progress');
  await expect(page.getByRole('region', { name: 'Where you get stuck' })).toContainText('Mark where you got stuck');

  // 兩題都卡在優化，其中一題也漏了邊界情況
  for (const [id, reasons] of [
    [70, ['Can’t optimize', 'Logic / edge cases']],
    [746, ['Can’t optimize']],
  ] as const) {
    await page.goto(`/#/problems/${id}`);
    await openMoreActions(page);
    await page.getByRole('button', { name: 'Record without timer' }).click();
    const dialog = page.getByRole('dialog', { name: 'Record this attempt' });
    await dialog.getByRole('button', { name: /Needed a hint/ }).click();
    for (const reason of reasons) await dialog.getByRole('button', { name: reason, exact: true }).click();
    await expect(dialog.getByRole('button', { name: reasons[0], exact: true })).toHaveAttribute('aria-pressed', 'true');
    await dialog.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(dialog).toBeHidden();
  }
  await expect(page.getByRole('region', { name: /^History/ })).toContainText('Can’t optimize');

  await page.goto('/#/progress');
  const stuck = page.getByRole('region', { name: 'Where you get stuck' });
  await expect(stuck).toContainText('Last 90 days, 2 sessions with a reason marked');
  const rows = stuck.getByRole('listitem');
  await expect(rows.nth(0)).toContainText('Can’t optimize');
  await expect(rows.nth(0)).toContainText('2 times');
  await expect(rows.nth(0)).toContainText('Most often in: 1-D Dynamic Programming');
  await expect(rows.nth(1)).toContainText('Logic / edge cases');
  await rows.nth(0).getByRole('link', { name: 'Open Patterns' }).click();
  await expect(page).toHaveURL(/#\/patterns$/);
});

// 進度頁：最在意的在前面（樹、講解、準備度），標題下的小籤直接跳過去；每週的三張預設收起來
test('puts the main measures first, with jump links and the weekly cards folded', async ({ page }) => {
  await page.goto('/#/progress');
  const titles = page.locator('.page > .stack > section h2.sheet-title');
  await expect(titles).toHaveText([
    'Algorithm tree',
    'Explaining',
    'Interview readiness',
    'Where you get stuck',
    'Pattern map',
    'Mastery by pattern',
    'Weekly recap',
    'Sessions per week',
    '0 practice sessions in the past year',
    'Capybara',
  ]);
  const jumps = page.getByRole('navigation', { name: 'Jump to' }).getByRole('link');
  await expect(jumps).toHaveText(['Tree', 'Explaining', 'Readiness', 'Stuck', 'Patterns', 'Weekly']);

  // 方格的說明收在方格那張卡標題旁的 ⓘ，一開始看不到
  const mastery = page.getByRole('region', { name: 'Mastery by pattern' });
  await expect(mastery).not.toContainText('Each square is a problem.');
  await openInfo(mastery);
  await expect(mastery).toContainText('Each square is a problem.');

  // 跳到收起來的每週回顧：網址記下來，那張自己打開
  const recap = page.getByRole('region', { name: 'Weekly recap' });
  await expect(recap.getByRole('table')).toHaveCount(0);
  await jumps.filter({ hasText: 'Weekly' }).click();
  await expect(page).toHaveURL(/#\/progress#weekly-recap$/);
  await expect(recap.getByRole('button', { name: 'Weekly recap' })).toHaveAttribute('aria-expanded', 'true');
  await expect(recap.getByRole('table')).toBeVisible();
  await expect(recap.getByRole('heading', { name: 'Weekly recap' })).toBeInViewport();

  // 從別頁打開指到收起來那張的網址，也是打開的
  await page.goto('/#/');
  await page.goto('/#/progress#weekly');
  await expect(page.getByRole('region', { name: 'Sessions per week' }).getByRole('button', { name: 'Sessions per week' })).toHaveAttribute('aria-expanded', 'true');
});
