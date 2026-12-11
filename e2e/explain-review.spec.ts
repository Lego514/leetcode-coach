import { expect, test } from '@playwright/test';

// 講完之後的檢討：講到的重點計時時勾的先勾好，這裡還能改；評分和儲存跟重點放在一起，不用滑過整頁。
// 桌機在右邊一直看得到，手機放在最前面
test('lets me fix the points I covered after explaining, with the rating and save right next to them', async ({ page, isMobile }) => {
  await page.goto('/#/mock?problem=1&kind=explain');
  await page.getByRole('button', { name: 'Start timer' }).click();
  await page.getByLabel('The key insight, i.e. why the approach works').check();
  await page.getByRole('button', { name: 'Finish and review' }).click();

  const points = page.getByRole('region', { name: /^Points covered/ });
  await expect(points.getByRole('checkbox', { name: 'The key insight, i.e. why the approach works' })).toBeChecked();
  await expect(points).toContainText('1 of 5');
  await expect(page.locator('.page-head')).toContainText('Covered 1 of 5 points.');
  // 講完才想起來其實有講到複雜度：在這裡補勾，上面的摘要跟著變
  await points.getByRole('checkbox', { name: 'Time and space complexity' }).check();
  await expect(points).toContainText('2 of 5');
  await expect(page.locator('.page-head')).toContainText('Covered 2 of 5 points.');

  // 還沒有講解稿：不放「對照我的講解稿」那張空卡片
  await expect(page.locator('#compare')).toHaveCount(0);

  const rating = page.getByRole('region', { name: 'How did the explanation go?' });
  const reference = page.getByRole('region', { name: /^Reference explanation/ });
  if (isMobile) {
    // 手機一欄：重點、評分在參考講法前面
    const [ratingBox, referenceBox] = await Promise.all([rating.boundingBox(), reference.boundingBox()]);
    expect(ratingBox!.y).toBeLessThan(referenceBox!.y);
  } else {
    // 桌機：右邊那欄往下捲時停在畫面上
    await expect(page.locator('.mock-review-side')).toHaveCSS('position', 'sticky');
  }

  await rating.getByRole('button', { name: /^Smooth/ }).click();
  await rating.getByRole('button', { name: 'Save', exact: true }).last().click();
  await expect(page.locator('.toast')).toContainText('Session saved.');
  // 存的是改過之後的重點
  await expect(page.getByRole('region', { name: /^Past sessions/ })).toContainText('Points 2/5');
});

// 同一個動作接連出來的提示合成一張；換頁時收掉上一頁留下的；手機上放在上面、點得穿，不會擋住按鈕
test('shows one message at a time and clears it when you move on', async ({ page, isMobile }) => {
  await page.clock.install();
  await page.goto('/');
  await page.getByRole('button', { name: 'Try it with demo data' }).click();
  const toast = page.locator('.toast');
  await expect(toast).toHaveCount(1);
  await expect(toast).toContainText('Demo data loaded');
  await expect(toast).toHaveCSS('pointer-events', 'none');
  if (isMobile) expect((await toast.boundingBox())!.y).toBeLessThan(120);

  await page.clock.fastForward(1500);
  await page.goto('/#/progress');
  await expect(page.getByRole('heading', { level: 1, name: 'Progress' })).toBeVisible();
  await expect(toast).toHaveCount(0);
});
