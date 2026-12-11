import { expect, test, type Page } from '@playwright/test';
import { logFirstNewProblem } from './record';
import { openAdvancedSettings } from './settings';
import { openInfo } from './info';

const newList = (page: Page) => page.getByRole('region', { name: /^New problems for today/ });
const doneList = (page: Page) => page.getByRole('region', { name: /^Done today/ });

test('adds one more new problem after the daily goal', async ({ page }) => {
  await page.goto('/');
  await expect(newList(page).getByRole('listitem')).toHaveCount(3);
  await newList(page).getByRole('button', { name: 'One more problem' }).click();
  await expect(newList(page).getByRole('listitem')).toHaveCount(4);
});

// 打開今天頁就知道現在做什麼：今天的目標最上面有「下一步」，先複習到期的，沒有的話做第一題新題
test('puts the next step at the top of Today: reviews first, then the first new problem', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-10-19T12:00:00'));
  await page.goto('/');
  const goal = page.getByRole('region', { name: 'Today’s goal' });
  const next = goal.getByRole('link', { name: /^Next: / });
  // 第一次打開：歡迎卡已經寫了第一題，目標卡只留新題的小框、樹和卡皮巴拉，沒有下一步、連續天數和這週七天
  await expect(page.getByRole('region', { name: 'Before you start' })).toBeVisible();
  await expect(next).toHaveCount(0);
  await expect(goal.getByRole('list', { name: 'This week' })).toHaveCount(0);
  await expect(goal).not.toContainText(/streak/i);
  // 進度的小框可以點：新題捲到下面的清單
  await goal.getByRole('link', { name: 'New 0/3' }).click();
  await expect(newList(page)).toBeInViewport();

  // 記了第一題：沒有要複習的，下一步就是新題清單的下一題
  await logFirstNewProblem(page);
  await expect(goal.getByRole('list', { name: 'This week' })).toBeVisible();
  await expect(next).toHaveText(/^Next: \d+\. \S/);
  const title = (await next.textContent())!.replace(/^Next: \d+\. /, '');
  await expect(newList(page).getByRole('listitem').first()).toContainText(title);
  await next.click();
  await expect(page).toHaveURL(/#\/practice\/\d+$/);
});

// 示範資料有到期的題目：下一步先複習，複習的小框也連到複習頁
test('puts due reviews first in the next step', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-10-19T12:00:00'));
  await page.goto('/');
  const goal = page.getByRole('region', { name: 'Today’s goal' });
  const next = goal.getByRole('link', { name: /^Next: / });
  await page.getByRole('button', { name: 'Try it with demo data' }).click();
  await expect(page.getByText('You’re looking at demo data')).toBeVisible();
  await expect(next).toHaveText(/^Next: review \d+ problems$/);
  await expect(goal.getByRole('link', { name: /^Review 1\/\d+$/ })).toHaveAttribute('href', '#/review');
  await next.click();
  await expect(page.getByRole('heading', { level: 1, name: 'Review' })).toBeVisible();
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  // 手機上今天頁只列前 3 題到期的複習，其他的在複習頁；新題才不會被推到兩屏以下
  test('lists only the first three reviews', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Try it with demo data' }).click();
    const due = page.getByRole('region', { name: /^Due for review/ });
    // 藏起來的列不在無障礙樹裡，getByRole 數不到：直接數 li
    const rows = due.locator('.due-rows > li');
    await expect.poll(() => rows.count()).toBeGreaterThan(3);
    const total = await rows.count();
    await expect(due.getByRole('listitem')).toHaveCount(3);
    await expect(rows.nth(3)).toBeHidden();
    const more = due.getByRole('link', { name: `${total - 3} more problem${total - 3 === 1 ? '' : 's'}: review one by one` });
    await expect(more).toHaveAttribute('href', '#/review');
  });

  // 手機上提示最多的時候（示範資料、登入或提醒的提示都在，英文又比較長）下一步也在第一屏
  test('shows the next step without scrolling', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-10-19T12:00:00'));
    await page.goto('/');
    await page.getByRole('button', { name: 'Try it with demo data' }).click();
    await expect(page.getByText('You’re looking at demo data')).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 0));
    const goal = page.getByRole('region', { name: 'Today’s goal' });
    const next = goal.getByRole('link', { name: /^Next: / });
    await expect(next).toBeInViewport({ ratio: 1 });
    // 也沒被底部的分頁列擋住
    const button = (await next.boundingBox())!;
    const tabbar = (await page.locator('.tabbar').boundingBox())!;
    expect(button.y + button.height).toBeLessThanOrEqual(tabbar.y);
    // 提示在今天的目標下面：Chromium 是登入提示，iPhone 的 Safari 是「加到主畫面」的提醒，兩個是同一種框
    const banner = page.getByRole('complementary').and(page.locator('.signin-banner'));
    await expect(banner).toBeVisible();
    const goalBox = (await goal.boundingBox())!;
    expect((await banner.boundingBox())!.y).toBeGreaterThanOrEqual(goalBox.y + goalBox.height);
  });

  // 示範橫幅只有一行；計時做題是專注的時候，收起分頁列，工具列移到最下面
  test('keeps the demo banner to one line and hides the tab bar while practicing, with a Leave button instead', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Try it with demo data' }).click();
    const banner = page.locator('.demo-banner');
    await expect(banner).toContainText('You’re looking at demo data');
    expect((await banner.boundingBox())!.height).toBeLessThan(60);
    await expect(page.locator('.tabbar')).toBeVisible();

    await page.goto('/#/practice/1');
    const dock = page.getByRole('group', { name: 'While solving' });
    await expect(dock).toBeVisible();
    await expect(page.locator('.tabbar')).toBeHidden();
    const box = (await dock.boundingBox())!;
    expect(page.viewportSize()!.height - (box.y + box.height)).toBeLessThan(40);

    // 分頁列收起來了：計時器旁邊的「離開」照樣先問，離開後回到今天頁，分頁列回來
    await page.getByRole('button', { name: 'Leave', exact: true }).click();
    await page.getByRole('dialog', { name: 'Leave this practice session?' }).getByRole('button', { name: 'Leave without recording' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
    await expect(page.locator('.tabbar')).toBeVisible();
  });

  // 模擬面試和行為面試計時的時候也收起分頁列，用「離開」出去（照樣先問）
  test('hides the tab bar while a mock or a behavioral answer is timing', async ({ page }) => {
    await page.goto('/#/mock?problem=1&kind=explain');
    await expect(page.locator('.tabbar')).toBeVisible();
    await page.getByRole('button', { name: 'Start timer' }).click();
    await expect(page.locator('.tabbar')).toBeHidden();
    await page.getByRole('button', { name: 'Leave', exact: true }).click();
    await page.getByRole('dialog', { name: 'Leave this mock interview?' }).getByRole('button', { name: 'Leave without saving' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
    await expect(page.locator('.tabbar')).toBeVisible();

    await page.goto('/#/stories/practice');
    await page.getByRole('button', { name: 'Start answering' }).click();
    await expect(page.locator('.tabbar')).toBeHidden();
    await page.getByRole('button', { name: 'Leave', exact: true }).click();
    await page.getByRole('dialog', { name: 'Leave this practice?' }).getByRole('button', { name: 'Leave without saving' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Behavioral interviews' })).toBeVisible();
  });
});

test('records problems outside the daily list, adding missing ones first', async ({ page }) => {
  await page.goto('/');

  // 清單裡有的題目：貼網址就找得到
  await doneList(page).getByRole('button', { name: 'Record another problem' }).click();
  let dialog = page.getByRole('dialog', { name: 'Record another problem' });
  await dialog.getByLabel('Problem number, title, or LeetCode URL').fill('https://leetcode.com/problems/median-of-two-sorted-arrays/');
  await dialog.getByRole('button', { name: 'Find problem' }).click();
  await expect(dialog).toContainText('Median of Two Sorted Arrays');
  await dialog.getByRole('button', { name: /Solved alone/ }).click();
  await dialog.getByRole('button', { name: 'Save', exact: true }).last().click();
  await expect(dialog).toBeHidden();
  await expect(doneList(page)).toContainText('Median of Two Sorted Arrays');
  // 自己加練的新題也算進每天的目標
  await expect(newList(page).getByRole('listitem')).toHaveCount(2);

  // 題庫沒有的題目：先補資料再記錄
  await doneList(page).getByRole('button', { name: 'Record another problem' }).click();
  dialog = page.getByRole('dialog', { name: 'Record another problem' });
  await dialog.getByLabel('Problem number, title, or LeetCode URL').fill('3999');
  await dialog.getByRole('button', { name: 'Find problem' }).click();
  await expect(dialog).toContainText('This problem isn’t in your list yet');
  await expect(dialog.getByLabel('Number', { exact: true })).toHaveValue('3999');
  await dialog.getByLabel('Title', { exact: true }).fill('Practice Problem');
  await dialog.getByLabel('LeetCode URL').fill('https://leetcode.com/problems/practice-problem/');
  await dialog.getByRole('button', { name: 'Add problem' }).click();
  await dialog.getByRole('button', { name: /Needed a hint/ }).click();
  await dialog.getByRole('button', { name: 'Save', exact: true }).last().click();
  await expect(dialog).toBeHidden();
  await expect(doneList(page)).toContainText('Practice Problem');
  await expect(newList(page).getByRole('listitem')).toHaveCount(1);

  // 找不到時說明原因
  await doneList(page).getByRole('button', { name: 'Record another problem' }).click();
  dialog = page.getByRole('dialog', { name: 'Record another problem' });
  await dialog.getByLabel('Problem number, title, or LeetCode URL').fill('no such problem');
  await dialog.getByRole('button', { name: 'Find problem' }).click();
  await expect(dialog.getByRole('alert')).toContainText('No matching problem');
});

test('marks problems solved before without counting them as practice', async ({ page }) => {
  await page.goto('/#/problems?list=neetcode150');
  await page.getByRole('button', { name: 'Mark problems I solved before' }).click();

  const group = page.getByRole('region', { name: /^Arrays & Hashing/ });
  const bar = page.getByRole('region', { name: 'Mark problems you solved before' }).last();
  // 還沒做的題不畫方格（虛線方格像可以勾的框），勾選框放在那個位置；還沒勾題時標記列只有一行
  await expect(group.locator('.cell')).toHaveCount(0);
  await expect(bar).toContainText('Check the problems you solved before');
  await expect(bar.getByRole('button', { name: /^Mark / })).toHaveCount(0);
  await group.getByRole('button', { name: 'Select all in this group' }).click();
  const total = await group.getByRole('checkbox').count();
  expect(total).toBeGreaterThan(2);
  await expect(bar).toContainText(`${total} problems selected`);
  await group.getByRole('checkbox', { name: 'Select Two Sum' }).uncheck();
  const marked = total - 1;
  await expect(bar).toContainText(`${marked} problems selected`);

  await bar.getByRole('button', { name: 'Roughly remember' }).click();
  await expect(bar).toContainText('First review in 1 day');
  await bar.getByRole('button', { name: `Mark ${marked} problems` }).click();
  // 題目多的時候分散到之後幾天
  await expect(page.getByRole('status')).toContainText(new RegExp(`Scheduled ${marked} problems for review (on|between) `));
  await expect(bar).toContainText('Check the problems you solved before');
  // 標記過的題目不能再選
  await expect(group.getByRole('checkbox')).toHaveCount(1);
  await bar.getByRole('button', { name: 'Done' }).click();
  await expect(group).toContainText('Next review');
  // 標記過的題才有方格
  await expect(group.locator('.cell')).toHaveCount(marked);
  // 「大概記得」排程照看了提示算，可是上次的結果不寫「看了提示」：沒在這裡看過提示
  await expect(group.getByRole('img', { name: /Last time: solved before using the app$/ })).toHaveCount(marked);
  await expect(group.getByRole('img', { name: /Last time: Needed a hint$/ })).toHaveCount(0);

  // 不算今天的練習，也不佔新題額度：清單從還沒標記的 Two Sum 開始
  await page.goto('/');
  await expect(doneList(page).getByRole('listitem')).toHaveCount(0);
  await expect(newList(page).getByRole('listitem')).toHaveCount(3);
  await expect(newList(page).getByRole('listitem').first()).toContainText('Two Sum');

  await page.goto('/#/progress');
  // 標記的題算做過，但不算練習：連續天數和一年的練習次數都還是 0
  const overview = page.getByRole('region', { name: 'Overview' });
  await expect(overview).toContainText(`Attempted${marked}/ 150`);
  await expect(overview).toContainText('Streak0');
  await expect(page.getByRole('region', { name: /^0 practice sessions in the past year/ })).toBeVisible();
});

test('shows the plan as numbers and what a target date needs', async ({ page }) => {
  await page.goto('/');
  const stat = (label: string) => page.locator('.plan-stat').filter({ hasText: label });
  const progress = page.getByRole('progressbar', { name: 'NeetCode 150 progress' });
  await expect(progress).toHaveAttribute('aria-valuetext', '0 of 150 problems attempted');
  await expect(stat('problems left').getByRole('definition')).toHaveText('150');
  await expect(stat('new a day').getByRole('definition')).toHaveText('3');
  await expect(stat('first pass done').getByRole('definition')).toHaveText(/^[A-Z][a-z]{2}, [A-Z][a-z]{2} \d{1,2}$/);

  // 目標日期太近，每天 3 題來不及：標出來並提供調高的按鈕
  await page.getByRole('link', { name: 'Set a target date' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
  const target = new Date(Date.now() + 20 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  await page.getByLabel('Target date').fill(target);
  // 只換網址的 # 後面，不重新載入頁面，剛存的設定才不會被打斷
  await page.goto('/#/');
  await expect(stat('until')).toContainText(/\d+ days/);
  await expect(stat('needed a day')).toHaveAttribute('data-warn', '');
  await expect(page.getByText('At your goal of 3 a day, you won’t make it.')).toBeVisible();
  await page.getByRole('link', { name: 'Raise the daily goal' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
});

test('edits or deletes a record from today', async ({ page }) => {
  await page.goto('/');
  await doneList(page).getByRole('button', { name: 'Record another problem' }).click();
  const record = page.getByRole('dialog', { name: 'Record another problem' });
  await record.getByLabel('Problem number, title, or LeetCode URL').fill('1');
  await record.getByRole('button', { name: 'Find problem' }).click();
  await record.getByRole('button', { name: /Solved alone/ }).click();
  await record.getByRole('button', { name: 'Save', exact: true }).last().click();
  await expect(record).toBeHidden();
  // 上次的結果寫在方格的說明裡
  await expect(doneList(page).getByRole('img', { name: /Last time: Solved alone$/ })).toBeVisible();

  // 選錯了：改成看了解答，複習排程跟著重算
  await doneList(page).getByRole('button', { name: 'Edit today’s record for Two Sum' }).click();
  const edit = page.getByRole('dialog', { name: 'Edit this record' });
  await expect(edit.getByRole('button', { name: /Solved alone/ })).toHaveAttribute('aria-pressed', 'true');
  await edit.getByRole('button', { name: /Read the solution/ }).click();
  await edit.getByLabel('Minutes spent (optional)').fill('25');
  await edit.getByRole('button', { name: 'Save', exact: true }).last().click();
  await expect(edit).toBeHidden();
  await expect(page.getByText(/^Updated\. Next review/)).toBeVisible();
  await expect(doneList(page).getByRole('img', { name: /Last time: Read the solution$/ })).toBeVisible();

  // 記錯題目：刪掉，這題回到還沒做過
  await doneList(page).getByRole('button', { name: 'Edit today’s record for Two Sum' }).click();
  await expect(edit.getByLabel('Minutes spent (optional)')).toHaveValue('25');
  await edit.getByRole('button', { name: 'Delete this record' }).click();
  await edit.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(edit).toBeHidden();
  await expect(doneList(page).getByRole('listitem')).toHaveCount(0);
  // 沒有紀錄時怎麼記錄收在 ⓘ
  await openInfo(doneList(page));
  await expect(doneList(page)).toContainText('Nothing recorded yet');
});

test('mixes another pattern into new problems, hides the pattern, and lets me choose how they are picked', async ({ page }) => {
  await page.goto('/');
  const items = newList(page).getByRole('listitem');
  // 預設穿插：兩題陣列加一題別的模式，看不到模式名稱
  await expect(items).toHaveCount(3);
  await openInfo(newList(page));
  await expect(newList(page)).toContainText('mostly in pattern order, with one from another pattern');
  await expect(items.nth(2)).toContainText('Mixed in from another pattern');
  await expect(newList(page)).not.toContainText('Arrays & Hashing');

  await openAdvancedSettings(page);
  // 設定存好之後勾選才會變，所以點一下再等它變
  const show = page.getByLabel('Show the pattern on new problems');
  await show.click();
  await expect(show).toBeChecked();
  const focus = page.getByRole('radio', { name: /^Focus on one pattern/ });
  await focus.click();
  await expect(focus).toBeChecked();
  await page.getByLabel('Pattern to focus on').selectOption({ label: 'Graphs' });
  await expect(page.getByLabel('Pattern to focus on')).toHaveValue('graphs');

  await page.goto('/');
  await openInfo(newList(page));
  await expect(newList(page)).toContainText('Focusing on Graphs');
  await expect(items).toHaveCount(3);
  for (let i = 0; i < 3; i += 1) await expect(items.nth(i)).toContainText('Graphs');

  await openAdvancedSettings(page);
  const roadmap = page.getByRole('radio', { name: /^In order/ });
  await roadmap.click();
  await expect(roadmap).toBeChecked();
  await page.goto('/');
  await openInfo(newList(page));
  await expect(newList(page)).toContainText('In NeetCode 150 pattern order');
  for (let i = 0; i < 3; i += 1) await expect(items.nth(i)).toContainText('Arrays & Hashing');

  // Grind 建議的順序：簡單、基礎的在前，模式輪著出
  await openAdvancedSettings(page);
  const grindOrder = page.getByRole('radio', { name: /^Grind’s suggested order/ });
  await grindOrder.click();
  await expect(grindOrder).toBeChecked();
  await page.goto('/');
  await openInfo(newList(page));
  await expect(newList(page)).toContainText('NeetCode 150, in Grind’s suggested order');
  await expect(items.nth(0)).toContainText('Two Sum');
  await expect(items.nth(1)).toContainText('Valid Parentheses');
  await expect(items.nth(2)).toContainText('Merge Two Sorted Lists');

  // 換回照模式
  await openAdvancedSettings(page);
  const byPattern = page.getByRole('radio', { name: /^By pattern/ });
  await byPattern.click();
  await expect(byPattern).toBeChecked();
  await page.goto('/');
  await openInfo(newList(page));
  await expect(newList(page)).toContainText('In NeetCode 150 pattern order');
});

test('loads demo data to look around, then clears it', async ({ page }) => {
  await page.goto('/');
  const welcome = page.getByRole('region', { name: 'Before you start' });
  await welcome.getByRole('button', { name: 'Try it with demo data' }).click();
  // 每一頁上面都提醒是示範資料
  const banner = page.getByRole('status').filter({ hasText: 'You’re looking at demo data' });
  await expect(banner).toBeVisible();
  await expect(page.getByRole('region', { name: /^Due for review/ }).getByRole('listitem').first()).toBeVisible();
  await page.goto('/#/progress');
  await expect(banner).toBeVisible();
  await expect(page.getByRole('region', { name: /practice sessions in the past year/ })).toBeVisible();
  // 行為面試的故事和兩題的白板也有，這兩個功能才看得到
  await page.goto('/#/stories');
  await expect(page.locator('.story-title', { hasText: 'Disagreeing on the database for the capstone' })).toBeVisible();
  // 練習講一題的紀錄：最近的在前面，有 AI 回饋的那次寫出分數
  const practices = page.locator('.rehearsal-row');
  await expect(practices).toHaveCount(2);
  await expect(practices.first()).toContainText('Describe a mistake you made');
  await expect(practices.nth(1)).toContainText('Disagreeing on the database for the capstone');
  // 一行的中間不要有句號
  await expect(practices.nth(1)).toContainText('8 / 10');
  await expect(practices.nth(1)).not.toContainText('8 / 10.');
  await page.goto('/#/board');
  await expect(page.getByRole('main')).toContainText('Container With Most Water');
  await page.goto('/#/board/1');
  await expect(page.getByText('Two Sum: one pass with a hash map')).toBeVisible();

  await page.goto('/');
  await banner.getByRole('button', { name: 'Clear demo data' }).click();
  await expect(banner).toHaveCount(0);
  await page.goto('/');
  await expect(page.getByRole('region', { name: 'Before you start' })).toBeVisible();
  await page.goto('/#/stories');
  await expect(page.locator('.story-title', { hasText: 'Disagreeing on the database for the capstone' })).toHaveCount(0);
});

test('does not offer demo data once you have anything of your own, since clearing it would wipe that too', async ({ page }) => {
  // 只寫過行為面試的故事、還沒刷題
  await page.goto('/#/stories');
  await page.getByRole('button', { name: 'New story' }).first().click();
  await page.getByLabel('Title').fill('Pipeline fix');
  await expect(page.getByText('Saving…')).toHaveCount(0, { timeout: 5000 });
  await page.goto('/');
  const welcome = page.getByRole('region', { name: 'Before you start' });
  await expect(welcome).toBeVisible();
  await expect(welcome.getByRole('button', { name: 'Try it with demo data' })).toHaveCount(0);
});

test('never carries demo data into an account', { tag: '@desktop' }, async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Try it with demo data' }).click();
  await expect(page.getByText('You’re looking at demo data')).toBeVisible();

  await page.goto('/#/account');
  const account = page.getByRole('region', { name: 'Account & sync' });
  // 說明寫的跟實際一樣：示範資料不會合併進帳號
  await expect(account).toContainText('Signing in clears the demo data first, so it won’t go into your account.');
  await expect(account).not.toContainText('will be merged into your account');
  await account.getByRole('group', { name: 'Sign in or register' }).getByRole('button', { name: 'Register' }).click();
  await account.getByLabel('Email', { exact: true }).fill(`demo-${Date.now()}@example.com`);
  await account.getByLabel('Password').fill('e2e-password-123');
  await account.getByRole('button', { name: 'Create account' }).click();
  await expect(account.getByText('Waiting to upload')).toBeVisible();

  // 登入前先清掉示範資料：帳號裡什麼都沒有
  await expect(page.getByText('You’re looking at demo data')).toHaveCount(0);
  await page.goto('/');
  await expect(page.getByRole('region', { name: 'Before you start' })).toBeVisible();
  await expect(page.getByRole('region', { name: /^Due for review/ }).getByRole('listitem')).toHaveCount(0);
});

test('caps how many Medium and Hard problems come each day', async ({ page }) => {
  await openAdvancedSettings(page);
  // 專練圖：前幾題都是 Medium
  const focus = page.getByRole('radio', { name: /^Focus on one pattern/ });
  await focus.click();
  await expect(focus).toBeChecked();
  await page.getByLabel('Pattern to focus on').selectOption({ label: 'Graphs' });
  await expect(page.getByLabel('Pattern to focus on')).toHaveValue('graphs');
  await page.getByLabel('Most Medium problems per day').selectOption('1');
  await expect(page.getByLabel('Most Medium problems per day')).toHaveValue('1');
  await page.getByLabel('Most Hard problems per day').selectOption('0');
  await expect(page.getByLabel('Most Hard problems per day')).toHaveValue('0');

  await page.goto('/');
  const items = newList(page).getByRole('listitem');
  await expect(items).toHaveCount(3);
  await expect(items.filter({ hasText: 'Medium' })).toHaveCount(1);
  await expect(items.filter({ hasText: 'Hard' })).toHaveCount(0);
  await expect(items.filter({ hasText: 'Easy' })).toHaveCount(2);

  // 改回不限：三題都是圖的 Medium
  await openAdvancedSettings(page);
  await page.getByLabel('Most Medium problems per day').selectOption({ label: 'No limit' });
  await expect(page.getByLabel('Most Medium problems per day')).toHaveValue('');
  await page.goto('/');
  await expect(items.filter({ hasText: 'Medium' })).toHaveCount(3);
});

test('turns into the next day at midnight with the app left open', async ({ page }) => {
  // 測試的瀏覽器在太平洋時間；以前每個畫面各自每分鐘才檢查一次，過了午夜最多要等一分鐘
  await page.clock.install({ time: new Date('2026-11-05T23:59:20-08:00') });
  await page.goto('/');
  await expect(page.locator('.page-head')).toContainText('Thursday, November 5, 2026');
  await newList(page).getByRole('listitem').first().getByRole('button', { name: 'Log it' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: /Solved alone/ }).click();
  await dialog.getByRole('button', { name: 'Save', exact: true }).last().click();
  await expect(doneList(page).getByRole('listitem')).toHaveCount(1);
  await expect(newList(page).getByRole('listitem')).toHaveCount(2);

  // 跨過午夜幾秒：標題、今天做完的和新題目都換成新的一天
  await page.clock.runFor(42_000);
  await expect(page.locator('.page-head')).toContainText('Friday, November 6, 2026', { timeout: 3000 });
  await expect(doneList(page).getByRole('listitem')).toHaveCount(0);
  await expect(newList(page).getByRole('listitem')).toHaveCount(3);
});

// 第一次打開：歡迎卡的三個步驟在最上面，新題緊接在下面；還沒有紀錄時不放「該複習的題目」，記了第一題才出現
test('opens with three welcome steps and the new problems right under them', async ({ page }) => {
  await page.goto('/');
  const welcome = page.getByRole('region', { name: 'Before you start' });
  const steps = welcome.getByRole('list', { name: 'Three steps' }).getByRole('listitem');
  await expect(steps).toHaveCount(3);
  await expect(steps.nth(0)).toContainText('NeetCode 150, 3 new problems a day');
  await expect(steps.nth(0).getByRole('link', { name: 'Change list and daily goal' })).toHaveAttribute('href', '#/settings#plan');
  const first = newList(page).getByRole('listitem').first();
  const title = (await first.locator('.problem-title a').textContent())!.trim();
  const id = (await first.locator('.problem-num').textContent())!.trim();
  await expect(steps.nth(2)).toContainText(`First problem: ${id}. ${title}`);
  await expect(steps.nth(2).getByRole('link', { name: 'Start timer' })).toHaveAttribute('href', `#/practice/${id}`);
  const titles = await page.locator('.page .sheet-title').allTextContents();
  expect(titles.slice(0, 3).map((t) => t.replace(/\d+$/, ''))).toEqual(['Before you start', 'New problems for today', 'Today’s goal']);
  await expect(page.getByRole('region', { name: /^Due for review/ })).toHaveCount(0);

  // 「標記」直接打開題庫的勾選模式；標完按「回今天」
  await steps.nth(1).getByRole('link', { name: 'Mark them' }).click();
  await expect(page).toHaveURL(/#\/problems\?mark=1&from=today$/);
  await expect(page.getByRole('region', { name: 'Mark problems you solved before' }).first()).toBeVisible();
  await page.getByRole('region', { name: /^Arrays & Hashing/ }).getByRole('checkbox', { name: 'Select Two Sum' }).check();
  await page.getByRole('region', { name: 'Mark problems you solved before' }).last().getByRole('button', { name: 'Mark 1 problem' }).click();
  await expect(page.getByRole('status')).toContainText('Scheduled 1 problem for review');
  await page.getByRole('button', { name: 'Back to Today' }).click();
  await expect(page).toHaveURL(/#\/$/);

  // 只標記了以前刷過的題，還沒真的練過：歡迎卡和第一題還在，標記那一步打勾
  await expect(steps).toHaveCount(3);
  await expect(steps.nth(1)).toContainText('Marked 1 problem you solved before');
  await expect(steps.nth(1)).toHaveAttribute('data-done', 'true');
  await expect(steps.nth(2)).toContainText('First problem:');

  await logFirstNewProblem(page);
  await expect(welcome).toHaveCount(0);
  // 還沒有到期的題：不放空的「該複習的題目」
  await expect(page.getByRole('region', { name: /^Due for review/ })).toHaveCount(0);
});

// 記得住、還差講清楚一次的題：從今天頁講一次，講清楚就升到「已熟練」，回到今天頁就不再列
test('lists remembered problems one clear explanation from Mastered, and drops one once explained', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Try it with demo data' }).click();
  await expect(page.getByText('You’re looking at demo data')).toBeVisible();
  const almost = page.getByRole('region', { name: 'One explanation from Mastered' });
  const rows = almost.getByRole('listitem');
  await expect(rows.first()).toBeVisible();
  expect(await rows.count()).toBeLessThanOrEqual(3);
  const title = (await rows.first().locator('.problem-title a').textContent())!.trim();
  await rows.first().getByRole('link', { name: `Explain ${title}` }).click();
  await expect(page).toHaveURL(/#\/mock\?problem=\d+&kind=explain&from=today$/);
  await expect(page.locator('.mock-summary-problem')).toContainText(title);

  await page.getByRole('button', { name: 'Adjust', exact: true }).click();
  await page.getByLabel('Record my explanation').uncheck();
  await page.getByRole('button', { name: 'Start timer' }).click();
  for (const label of [
    'The key insight, i.e. why the approach works',
    'Which data structure you used, and why',
    'A walk through a small example',
    'Time and space complexity',
    'At least one edge case',
  ]) {
    await page.getByLabel(label).check();
  }
  await page.getByRole('button', { name: 'Finish and review' }).click();
  await page.getByRole('button', { name: /^Smooth/ }).click();
  await page.getByRole('button', { name: 'Save', exact: true }).last().click();

  // 存好回到今天頁：這題已熟練，不再列
  await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
  await expect(almost).toBeVisible();
  await expect(almost).not.toContainText(title);
});

// 今天的新題排到 Premium 題、又還沒選要不要跳過：問一次，按了就換成別的題
test('asks once whether to skip Premium when a new problem needs it', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Try it with demo data' }).click();
  const fresh = page.getByRole('region', { name: /^New problems/ });
  await expect(fresh.getByRole('link', { name: 'Encode and Decode Strings' })).toBeVisible();
  await expect(fresh).toContainText('Some of these need LeetCode Premium.');
  await fresh.getByRole('button', { name: 'Skip Premium problems' }).click();
  await expect(page.locator('.toast')).toContainText('Premium problems won’t be picked anymore.');
  await expect(fresh.getByRole('link', { name: 'Encode and Decode Strings' })).toHaveCount(0);
  await expect(fresh.getByRole('button', { name: 'Skip Premium problems' })).toHaveCount(0);
  await expect(fresh.locator('.problem-row')).not.toHaveCount(0);

  // 設定頁是同一個設定，已經勾好了
  await page.goto('/#/settings');
  await openAdvancedSettings(page);
  await expect(page.getByLabel('Skip LeetCode Premium problems')).toBeChecked();
});
