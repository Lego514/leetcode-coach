import { expect, test } from '@playwright/test';

// 側邊欄依用途分組：每天都會用的、面試練習、查資料和工具、其他
test('groups the sidebar by how often each page is used @desktop', async ({ page }) => {
  await page.goto('/');
  const nav = page.getByRole('navigation', { name: 'Main navigation' });
  const groups = nav.locator('.nav-list');
  await expect(groups).toHaveCount(4);
  const names = async (i: number) => (await groups.nth(i).getByRole('link').allTextContents()).map((s) => s.replace(/\d+$/, '').trim());
  expect(await names(0)).toEqual(['Today', 'Review', 'Flashcards', 'Progress']);
  expect(await names(1)).toEqual(['Mock & explain', 'Behavioral', 'Interview sprint']);
  expect(await names(2)).toEqual(['Problems', 'Patterns', 'Phrases', 'Whiteboard']);
  expect(await names(3)).toEqual(['Settings', 'Report a problem']);
  // 每一項都有小圖示
  await expect(nav.locator('.nav-list .nav-link .nav-icon')).toHaveCount(13);
});

// 1280×720 的筆電：選單和底部的登入都不用捲側邊欄就看得到
test('fits the whole sidebar and sign-in on a short laptop screen @desktop', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');
  const nav = page.getByRole('navigation', { name: 'Main navigation' });
  await expect(nav.getByRole('link', { name: 'Report a problem' })).toBeInViewport({ ratio: 1 });
  await expect(nav.getByRole('link', { name: 'Sign in / Register' })).toBeInViewport({ ratio: 1 });
});

// 英文的名字比中文長：側邊欄最上面還是一行，不會換成兩行
test('keeps the English app name on one line in the sidebar @desktop', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  const wordmark = page.getByRole('link', { name: 'LeetCode Coach, back to Today' });
  const size = await wordmark.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const lines = new Set([...range.getClientRects()].filter((r) => r.width > 20).map((r) => Math.round(r.top)));
    return { lines: lines.size, overflow: el.scrollWidth - el.clientWidth };
  });
  expect(size.lines).toBe(1);
  expect(size.overflow).toBeLessThanOrEqual(0);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  // 分頁列：今天、複習、進度、題庫、更多；其他的都在「更多」裡
  test('shows Today, Review, Progress, Problems, and More in the tab bar', async ({ page }) => {
    await page.goto('/');
    const tabs = page.locator('.tabbar .tab');
    await expect(tabs).toHaveText(['Today', /^Review/, 'Progress', 'Problems', 'More']);
    await tabs.nth(2).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Progress' })).toBeVisible();

    await tabs.nth(4).click();
    const more = page.getByRole('navigation', { name: 'More pages' });
    await expect(more.getByRole('link')).toHaveCount(9);
    await expect(more.locator('.nav-icon')).toHaveCount(9);
    await expect(more.getByRole('link').first()).toContainText('Flashcards');
    // 每一項只有圖示和名稱，不再寫兩行說明
    await expect(more.getByRole('link')).toHaveText(['Flashcards', 'Mock & explain', 'Behavioral', 'Interview sprint', 'Patterns', 'Phrases', 'Whiteboard', 'Settings', 'Report a problem']);
    await expect(more.getByRole('link', { name: /^Progress/ })).toHaveCount(0);
  });
});
