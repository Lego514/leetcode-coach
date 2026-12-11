import { expect, test } from '@playwright/test';
import { openLegend } from './info';

// 空白和做完的時候的小插畫，和題目頁、題型頁上跟演算法樹同一套的小圖

test('shows a picture where a page is still empty', async ({ page }) => {
  // 還沒有要複習的題目：澆水壺放在一旁
  await page.goto('/#/review');
  await expect(page.getByRole('heading', { name: 'Nothing to review right now' })).toBeVisible();
  await expect(page.locator('.sheet-empty-art [data-spot="watering"]')).toBeVisible();

  // 還沒有故事、還沒有題目白板
  await page.goto('/#/stories');
  await expect(page.locator('[data-spot="notebook"]')).toBeVisible();
  await page.goto('/#/board');
  await expect(page.locator('[data-spot="easel"]')).toBeVisible();

  // 找不到頁面：還沒長出來的樹和問號路標
  await page.goto('/#/no-such-page');
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
  await expect(page.locator('[data-spot="lost"]')).toBeVisible();

  // 登入前：電腦和手機上同一棵樹
  await page.goto('/#/account');
  await expect(page.locator('.account-intro [data-spot="sync"]')).toBeVisible();
});

// 還沒做的題目，方格跟樹上還沒做到的部分一樣是藍色虛線，不會被當成可以勾的核取方塊；
// 題目列裡乾脆不畫，只留空位（新手還是會去點列表裡的虛線方格）
test('draws problems not started yet as a dashed blueprint, not a checkbox', async ({ page }) => {
  await page.goto('/#/problems');
  const row = page.locator('.problem-row').first();
  await expect(row.locator('.cell')).toHaveCount(0);
  await expect(row.locator('.row-slot')).toHaveCount(1);
  await openLegend(page.locator('main'));
  await expect(page.getByLabel('Legend').locator('.cell[data-level="0"]')).toHaveCSS('border-top-style', 'dashed');
  // 行為面試還沒有故事的主題也是藍圖、灰字，不是紅字
  await page.goto('/#/stories');
  const theme = page.locator('.theme-cell[data-empty]').first();
  await expect(theme).toHaveCSS('border-top-style', 'dashed');
  const grey = await page.evaluate(() => {
    const probe = document.body.appendChild(document.createElement('span'));
    probe.style.color = 'var(--ink-3)';
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  });
  await expect(theme.locator('.theme-count')).toHaveCSS('color', grey);
  // 熱度圖的空格是沒練習的日子，不是藍圖
  await page.goto('/#/progress');
  await page.getByRole('button', { name: /in the past year$/ }).click();
  await expect(page.locator('.heatmap .cell[data-level="0"]').first()).toHaveCSS('border-top-style', 'none');
});

test('shows where a problem is on the tree, and each pattern’s level as the tree draws it', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Try it with demo data' }).click();
  await expect(page.getByText('You’re looking at demo data')).toBeVisible();

  // 自己解出的題目是一片葉子；上次看了提示的是小芽
  await page.goto('/#/problems/1');
  const schedule = page.locator('.sheet').filter({ has: page.locator('#schedule') });
  await expect(schedule).toContainText('On your tree');
  await expect(schedule.locator('.node-icon .algo-leaf')).toBeVisible();
  await page.goto('/#/problems/153');
  await expect(schedule.locator('.node-icon .algo-sprout')).toBeVisible();

  // 題型頁：做過的題型有小圖，還沒開始的是藍圖的一個點
  await page.goto('/#/patterns');
  await expect(page.getByRole('link', { name: /^Arrays & Hashing/ }).locator('.pattern-art')).toBeVisible();
  await expect(page.getByRole('link', { name: /^Bit Manipulation/ }).locator('.pattern-art .algo-bud')).toBeVisible();
});
