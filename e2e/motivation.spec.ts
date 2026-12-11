import { expect, test, type Page } from '@playwright/test';
import { logFirstNewProblem } from './record';
import { openInfo, openLegend } from './info';

/** 用今天頁的「記錄其他題目」記一題自己解出的題 */
async function recordProblem(page: Page, url: string, title: string) {
  await page.getByRole('region', { name: /^Done today/ }).getByRole('button', { name: 'Record another problem' }).click();
  const dialog = page.getByRole('dialog', { name: 'Record another problem' });
  await dialog.getByLabel('Problem number, title, or LeetCode URL').fill(url);
  await dialog.getByRole('button', { name: 'Find problem' }).click();
  await expect(dialog).toContainText(title);
  await dialog.getByRole('button', { name: /Solved alone/ }).click();
  await dialog.getByRole('button', { name: 'Save', exact: true }).last().click();
  await expect(dialog).toBeHidden();
}

// 讓人想繼續刷：今天的目標和連續天數保護、上週回顧、征服一題的慶祝、準備度、題型地圖、每週回顧。
// 固定在星期一，上週回顧才會出現；示範資料照這一天編
test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-10-19T12:00:00'));
});

test('shows today’s goal, the streak with shields, and last week’s recap', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Try it with demo data' }).click();

  // 示範資料今天已經複習了一題：打卡了，但新題和其他複習還沒做；最近一週每天都有練
  const goal = page.getByRole('region', { name: 'Today’s goal' });
  await expect(goal.locator('.sheet-note')).toHaveCount(0);
  await expect(goal.getByRole('list', { name: 'Today’s progress' }).getByRole('listitem')).toHaveText([
    'Checked in today',
    'New 0/3',
    /^Review 1\/\d+$/,
  ]);
  await expect(goal).toContainText(/\d+-day streak/);
  await expect(goal.getByRole('listitem', { name: 'M: practiced' })).toBeVisible();
  await expect(goal.getByRole('listitem', { name: /: not yet$/ })).toHaveCount(6);

  const lastWeek = page.getByRole('region', { name: 'Last week' });
  await expect(lastWeek).toContainText(/Last week you practiced on \d+ days/);
  await lastWeek.getByRole('button', { name: 'Got it' }).click();
  await expect(lastWeek).toHaveCount(0);
  // 這週關掉就不再出現
  await page.reload();
  await expect(goal).toBeVisible();
  await expect(page.getByRole('region', { name: 'Last week' })).toHaveCount(0);
});

// 保護和補簽的規則平常收起來，按盾牌旁邊的「?」才打開：一排圖示加一句話。
// 第一次打開還沒有連續天數可講，先記一題
test('keeps the shield rules behind a ? next to the shields', async ({ page }) => {
  await logFirstNewProblem(page);
  const goal = page.getByRole('region', { name: 'Today’s goal' });
  const help = goal.getByRole('button', { name: 'How shields and make-ups work' });
  await expect(help).toHaveAttribute('aria-expanded', 'false');
  await expect(goal).not.toContainText('Practice a day, save a shield');
  await help.click();
  await expect(help).toHaveAttribute('aria-expanded', 'true');
  const rules = goal.locator('#shield-rules');
  await expect(rules.getByRole('listitem')).toHaveText([
    'Practice a day, save a shield (up to 2)',
    'Miss a day and one is used, so your streak doesn’t break',
    'Out of shields? Do one extra portion within 3 days to make the day up',
  ]);
  await expect(rules).toContainText('Up to 3 make-ups in any 30 days.');
  await help.click();
  await expect(rules).toHaveCount(0);
});

test('celebrates conquering a problem, and shows readiness, the pattern map, and the weekly recap', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Try it with demo data' }).click();
  await expect(page.getByText('You’re looking at demo data')).toBeVisible();

  // 153 上次看了提示。在複習頁只回想、想得起來：沒寫程式，不算征服
  await page.goto('/#/review');
  await page.getByRole('region', { name: /^Up next/ }).getByRole('button', { name: /Find Minimum in Rotated Sorted Array/ }).click();
  await page.getByRole('button', { name: 'Just recall it' }).click();
  await page.getByRole('button', { name: 'Show my notes' }).click();
  await page.getByRole('button', { name: /^Remembered it/ }).click();
  await expect(page.locator('.toast')).toContainText('Find Minimum in Rotated Sorted Array');
  await expect(page.locator('.toast-win').filter({ hasText: 'Conquered' })).toHaveCount(0);
  // 歷史紀錄寫「只回想」
  await page.goto('/#/problems/153');
  await expect(page.getByRole('region', { name: /^History/ }).getByRole('listitem').filter({ hasText: 'recall only' })).toContainText('Remembered it');

  // 計時重寫、自己寫出來才是征服：跟第一次比花的時間
  await page.goto('/#/practice/153');
  await page.getByRole('group', { name: 'While solving' }).getByRole('button', { name: 'I’m done' }).click();
  await page.getByRole('region', { name: 'Record this attempt' }).getByRole('button', { name: 'Save', exact: true }).last().click();
  await expect(page.locator('.toast-win')).toContainText(/^Conquered! Find Minimum in Rotated Sorted Array: \d+ min with help the first time, 1 min on your own now\./);
  // 一起出來的「已儲存」在同一張裡
  await expect(page.locator('.toast-win')).toContainText('Saved. Next review');
  // 征服的慶祝訊息旁邊是一顆果實，跟樹上的一樣
  await expect(page.locator('.toast-win .win-icon .algo-fruit')).toBeVisible();

  await page.goto('/#/progress');
  // 熟練度方格的圖例每一格寫名字（深色模式裡最熟的是最亮的，不能寫「越深越熟」）；最深一格要講得清楚
  await openLegend(page.locator('.sheet:has(#pattern-map)'));
  const legend = page.locator('.sheet:has(#pattern-map)').getByLabel('Legend');
  await expect(legend).toContainText('Learning');
  await expect(legend).toContainText('Remembered');
  await expect(legend).toContainText('Mastered (explained clearly too)');
  await expect(legend).not.toContainText('Darker');
  // 記得住很久但還沒講清楚：題目頁提示只差講解；示範資料裡講清楚過的那一題是已熟練
  await page.goto('/#/problems/49');
  const status = page.getByRole('region', { name: 'Review schedule' });
  await expect(status).toContainText('Remembered');
  await expect(status).toContainText('Only the explanation is left');
  await expect(status.getByRole('link', { name: 'Explanation drill' })).toHaveAttribute('href', '#/mock?problem=49&kind=explain');
  await page.goto('/#/problems/238');
  await expect(status).toContainText('Mastered');
  await expect(status).not.toContainText('Only the explanation is left');
  await page.goto('/#/progress');
  const readiness = page.getByRole('region', { name: 'Interview readiness' });
  await expect(readiness).toContainText(/\d+%/);
  await expect(readiness.getByRole('meter', { name: 'Easy problems you can solve now' })).toBeVisible();
  await expect(readiness).toContainText('Tag companies on a problem’s details page');

  // 整頁只用三個詞：做過、會了、已熟練。總覽的 ⓘ 寫出意思，準備度的長條同時有會了和做過，數字對得起來
  const overview = page.getByRole('region', { name: 'Overview' });
  // 等紀錄讀進來再讀數字（剛打開時是 0）
  const gotValue = overview.locator('.stat').filter({ hasText: 'Got it' }).locator('.stat-value');
  await expect(gotValue).not.toHaveText('0');
  const got = Number((await gotValue.textContent())!.trim());
  await openInfo(overview);
  await expect(overview).toContainText('Got it: solved alone last time, and you still remember it (70% or more).');
  await expect(readiness).toContainText(`${got} of 150 problems you can solve now`);
  await expect(readiness.getByRole('meter', { name: 'Easy problems you can solve now' })).toHaveAttribute('aria-valuetext', /^Got \d+ of 28, attempted \d+$/);
  await expect(page.getByRole('region', { name: 'Algorithm tree' })).toContainText(`${got}got it (of 150)`);
  await expect(page.getByRole('region', { name: 'Algorithm tree' })).toContainText('patterns in bloom (80% got it)');
  // 已經沒有另一張只算做過的「難度分布」
  await expect(page.locator('#difficulty')).toHaveCount(0);

  // 題型地圖和熟練度方格是同一張卡：每一列左邊是等級，右邊是每一題的方格
  const map = page.getByRole('region', { name: 'By pattern' });
  await expect(map.getByRole('link', { name: /^Arrays & Hashing: / })).toBeVisible();
  await expect(map.getByRole('link', { name: /^Arrays & Hashing: / })).toContainText(/got \d+\/9/);
  await expect(map.getByRole('link', { name: /^Bit Manipulation: / })).toHaveAccessibleName('Bit Manipulation: Not started, got 0 of 7');
  // 每一格有等級的小圖：做過的題型至少是小芽，還沒開始的是藍圖的一個點
  await expect(map.getByRole('link', { name: /^Arrays & Hashing: / }).locator('.mastery-art')).toBeVisible();
  await expect(map.getByRole('link', { name: /^Bit Manipulation: / }).locator('.mastery-art .algo-bud')).toBeVisible();
  await map.getByRole('link', { name: /^Binary Search: / }).click();
  await expect(page).toHaveURL(/#\/patterns\/binary-search/);

  // 最弱的題型下面直接是按鈕：講解一題那個題型裡最不熟的，設定已經選好
  await page.goto('/#/progress');
  const explainWeakest = map.getByRole('link', { name: /^Explain your weakest / });
  const weakestName = (await explainWeakest.textContent())!.replace('Explain your weakest ', '').replace(/ problem$/, '');
  await explainWeakest.click();
  await expect(page).toHaveURL(/#\/mock\?kind=explain&source=weak&pattern=[a-z-]+$/);
  await expect(page.locator('.mock-summary-problem')).toHaveText('One of your weakest problems');
  await expect(page.locator('.mock-summary').getByRole('listitem').filter({ hasText: weakestName })).toBeVisible();

  await page.goto('/#/progress');
  const recap = page.getByRole('region', { name: 'Weekly recap' });
  // 收起來時還看得到準備度的變化，打開才看得到表格
  await expect(recap).toContainText(/Readiness: \d+% last Monday → \d+% now/);
  await recap.getByRole('button', { name: 'Weekly recap' }).click();
  // 本週（星期一）：示範資料的一次複習，加上剛剛只回想的一次和征服的那一次
  await expect(recap.getByRole('row', { name: /^Conquered/ })).toContainText('1');
  await expect(recap.getByRole('row', { name: /^Problems practiced/ })).toContainText('3');
});

// 保護畫成盾牌：每練習一天存一個，最多兩個；漏掉一天用掉一個，那天在這週的圓點上是盾牌
test('shows shields, and uses one on a missed day', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Try it with demo data' }).click();
  const goal = page.getByRole('region', { name: 'Today’s goal' });
  await expect(goal).toContainText('2 of 2 shields saved');
  await expect(goal.locator('.shield-row .shield-icon[data-filled]')).toHaveCount(2);

  // 兩天後再打開（示範資料最後一天是 10/19）：10/20 沒練，用掉一個
  await page.clock.setFixedTime(new Date('2026-10-21T12:00:00'));
  await page.reload();
  await expect(goal).toContainText('You missed yesterday, so a shield kept your streak alive.');
  await expect(goal).toContainText('1 of 2 shields saved');
  await expect(goal.locator('.shield-row .shield-icon[data-filled]')).toHaveCount(1);
  await expect(goal.getByRole('listitem', { name: 'T: shield used' })).toBeVisible();
  await expect(goal).toContainText('Practice today to earn a shield');
  await page.screenshot({ path: 'test-results/shield-used.png' });
});

// 補簽：保護用完之後漏掉的一天，在之後三天內多做一份就補上，不算進天數
test('offers a make-up when the shields are gone, and makes up the day with extra practice', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Try it with demo data' }).click();
  const goal = page.getByRole('region', { name: 'Today’s goal' });
  await expect(goal).toContainText('41-day streak');

  // 示範資料最後一天是 10/19（一）：10/20、10/21 用掉兩個保護，10/22（四）沒有保護了，10/25 以前還能補
  await page.clock.setFixedTime(new Date('2026-10-23T12:00:00'));
  await page.reload();
  await expect(goal).toContainText('You missed Thu and your shields are used up. Do 2 more today to make it up and keep your streak.');
  await expect(goal).toContainText('Make it up by Sun, Oct 25.');
  // 還在等補簽，連續天數先不算斷
  await expect(goal).toContainText('41-day streak');
  await expect(goal.getByRole('listitem', { name: 'T: missed, can still make up' })).toBeVisible();
  await page.screenshot({ path: 'test-results/make-up-offer.png' });

  await expect(goal.getByRole('link', { name: 'Do a round of flashcards' })).toBeVisible();

  // 一題是今天自己的一份，再一題補 10/22。
  // 不用卡片：答錯的卡會在最後重考，每次作答都算，第一次不知道答案時一回合可能就算成兩份
  await recordProblem(page, 'https://leetcode.com/problems/median-of-two-sorted-arrays/', 'Median of Two Sorted Arrays');
  await expect(goal).toContainText('Do 1 more today');
  await recordProblem(page, 'https://leetcode.com/problems/valid-anagram/', 'Valid Anagram');

  await expect(goal).toContainText('You missed yesterday, and today’s extra portion made it up, so your streak is safe.');
  await expect(goal.getByRole('listitem', { name: 'T: made up' })).toBeVisible();
  await expect(goal.locator('.streak-make-up')).toHaveCount(0);
  // 補簽的那天不算進天數：41 天加上今天
  await expect(goal).toContainText('42-day streak');
  await page.screenshot({ path: 'test-results/made-up.png' });
});
