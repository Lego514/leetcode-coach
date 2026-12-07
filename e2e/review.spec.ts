import { expect, test } from '@playwright/test';
import { openAdvancedSettings } from './settings';
import { openInfo } from './info';

// 複習：每天最多複習幾題，和複習頁的「接下來的題目」清單。用示範資料（有好幾題到期）
test('caps reviews per day, lists what is next, and lets me pick one or do more', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Try it with demo data' }).click();
  await expect(page.getByText('You’re looking at demo data')).toBeVisible();
  const dueList = page.getByRole('region', { name: /^Due for review/ });
  // 手機上今天頁只列前 3 題（其他的藏起來，getByRole 數不到）：直接數 li
  const dueRows = dueList.locator('.due-rows > li');
  // 示範資料寫進去之後清單才排出來，等清單有題目再數（count() 不會等）
  await expect.poll(() => dueRows.count()).toBeGreaterThan(5);

  // 上限 5 題：今天頁只列 5 題，其他的留到之後
  await openAdvancedSettings(page);
  await page.getByLabel('Most reviews per day').selectOption('5');
  await expect(page.getByLabel('Most reviews per day')).toHaveValue('5');
  await page.goto('/');
  // 示範資料今天已經複習過幾題，會先扣掉
  await expect(dueList).toContainText(/can wait/);
  const left = await dueRows.count();
  expect(left).toBeGreaterThan(2);
  expect(left).toBeLessThanOrEqual(5);

  // 複習頁：清單列出今天剩下的題目，點第三題就先做它
  await page.goto('/#/review');
  const queue = page.getByRole('region', { name: /^Up next/ });
  await expect(queue.getByRole('listitem').getByRole('button')).toHaveCount(left);
  // 接下來 7 天：今天做到上限，超過的寫「延後」，往後排
  const forecast = page.getByRole('region', { name: 'Next 7 days' });
  await expect(forecast.getByRole('listitem')).toHaveCount(7);
  await expect(forecast).toContainText('At most 5 a day');
  await expect(forecast.getByRole('listitem').first()).toContainText(new RegExp(`^Today: ${left} reviews?, \\d+ waiting`));
  const third = queue.getByRole('button').nth(2);
  const title = (await third.locator('.review-queue-title').textContent())!.trim();
  await third.click();
  await expect(page.locator('#review-title')).toHaveText(title);

  // 做完今天的上限就停，可以再多做 5 題
  const recallOnly = page.getByRole('button', { name: 'Just recall it' });
  const notes = page.getByRole('button', { name: 'Show my notes' });
  for (let i = 0; i < left; i += 1) {
    // 要重寫的題目先換回一般的回想
    await expect(recallOnly.or(notes)).toBeVisible();
    if (await recallOnly.isVisible()) await recallOnly.click();
    await notes.click();
    await page.getByRole('button', { name: /^Remembered it/ }).click();
  }
  await expect(page.getByRole('heading', { name: 'Done with today’s 5 reviews' })).toBeVisible();
  // 做完今天的份：澆水壺在幫小芽澆水
  await expect(page.locator('[data-spot="watered"]')).toBeVisible();
  await page.getByRole('button', { name: 'Review 5 more' }).click();
  await expect(page.locator('#review-title')).toBeVisible();
});

// 上次靠提示或解答的題目：今天頁和清單標「重寫」，複習卡請你計時重寫，也可以只回想
test('asks me to rewrite problems I needed help with last time', async ({ page, isMobile }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Try it with demo data' }).click();
  // 示範資料最近幾天有看了提示、看了解答、還不懂的題目
  const dueList = page.getByRole('region', { name: /^Due for review/ });
  await openInfo(dueList);
  await expect(dueList).toContainText(/marked “Rewrite” needed a hint or the solution/);
  // 手機上今天頁只列前 3 題，要重寫的那題可能在後面（看得到的在複習頁的清單）
  const rewriteRow = dueList.locator('.due-rows > li').filter({ has: page.locator('.chip-rewrite') }).first();
  await expect(rewriteRow).toBeAttached();
  const rowTitle = (await rewriteRow.locator('.problem-title a').textContent())!.trim();

  await page.goto('/#/review');
  const queue = page.getByRole('region', { name: /^Up next/ });
  await queue.getByRole('button').filter({ hasText: rowTitle }).click();
  await expect(page.locator('#review-title')).toContainText(rowTitle);
  await expect(page.getByRole('heading', { name: 'Rewrite this one' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Show my notes' })).toHaveCount(0);
  // 怎麼重寫：三格小圖，不寫一段說明
  await expect(page.locator('.rewrite-steps li')).toHaveText(['Without your notes', 'Write it until it passes', 'Hints used set the rating']);

  // 計時重寫：練習頁標成「重寫」
  await page.getByRole('link', { name: 'Rewrite with a timer' }).click();
  await expect(page.locator('.page-head .chip-rewrite')).toHaveText('Rewrite');
  // 回複習頁（手機上做題時收起分頁列，用計時器旁邊的「離開」，重寫的題回複習頁）
  if (isMobile) await page.getByRole('button', { name: 'Leave', exact: true }).click();
  else await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /^Review/ }).click();
  await page.getByRole('dialog', { name: 'Leave this practice session?' }).getByRole('button', { name: 'Leave without recording' }).click();

  // 只回想就好：換回一般的回想和筆記
  await queue.getByRole('button').filter({ hasText: rowTitle }).click();
  await page.getByRole('button', { name: 'Just recall it' }).click();
  await expect(page.getByRole('heading', { name: 'Recall first' })).toBeVisible();
  await page.getByRole('button', { name: 'Show my notes' }).click();
  await expect(page.getByRole('heading', { name: 'How well did you recall it?' })).toBeVisible();
});

// 今天頁到期題目的「複習」：打開複習頁，先做這一題
test('opens the review page on the due problem picked on Today', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Try it with demo data' }).click();
  const row = page.getByRole('region', { name: /^Due for review/ }).getByRole('listitem').nth(2);
  await expect(row).toBeVisible();
  const id = (await row.locator('.problem-num').textContent())!.trim();
  const title = (await row.locator('.problem-title a').textContent())!.trim();
  await row.getByRole('link', { name: 'Review', exact: true }).click();
  await expect(page.locator('#review-title')).toHaveText(`${id}. ${title}`);
  expect(new URL(page.url()).hash).toBe(`#/review?problem=${id}`);
});

// 還沒有核心思路的題：打開筆記時直接寫一句（自動存進筆記），不用換頁；記得幾 % 跟今天頁同一種說法
test('writes the key idea right on the review card when the problem has none', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Try it with demo data' }).click();
  await expect(page.getByText('You’re looking at demo data')).toBeVisible();
  await page.goto('/#/review?problem=704');
  await expect(page.locator('#review-title')).toHaveText('704. Binary Search');
  await expect(page.locator('.review-card .detail-meta')).toContainText(/\d+% recall/);
  await expect(page.getByRole('region', { name: /^Up next/ })).toContainText(/\d+% recall/);
  await page.getByRole('button', { name: 'Just recall it' }).click();
  await page.getByRole('button', { name: 'Show my notes' }).click();
  const idea = page.getByLabel('Key idea in one line');
  await idea.fill('Halve the range each step; stop when l > r');
  await expect(page.getByText(/^Saved/)).toBeVisible();
  // 寫好了欄位也不會跳掉
  await expect(idea).toHaveValue('Halve the range each step; stop when l > r');
  await page.getByRole('button', { name: /^Remembered it/ }).click();

  await page.goto('/#/problems/704');
  await expect(page.getByLabel('Key idea in one line')).toHaveValue('Halve the range each step; stop when l > r');
});

// 本來就沒有要複習的：下一步是今天的第一題新題
test('offers the first new problem when nothing is due', async ({ page }) => {
  await page.goto('/#/review');
  await expect(page.getByRole('heading', { name: 'Nothing to review right now' })).toBeVisible();
  await expect(page.getByRole('link', { name: /^Next: \d+\. / })).toHaveAttribute('href', /^#\/practice\/\d+$/);
});
