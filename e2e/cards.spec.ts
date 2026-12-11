import { expect, test } from '@playwright/test';
import { answerCard, cardsSheet, finishRound, verdict } from './cards';

test('does a round, retries the missed card, and counts it toward the streak', async ({ page }) => {
  await page.goto('/');
  await cardsSheet(page).getByRole('link', { name: 'Start' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Flashcards' })).toBeVisible();
  await expect(page.getByText('Card 1 of 5')).toBeVisible();

  const known = new Map<string, string>();
  // 第一張按「我不知道」，五張答完之後會重考它
  await answerCard(page, known, { unknown: true });
  for (let i = 2; i <= 5; i += 1) {
    await expect(page.getByText(`Card ${i} of 5`)).toBeVisible();
    await answerCard(page, known);
  }
  await expect(page.getByText(/^Retry: \d+ left$/)).toBeVisible();
  await finishRound(page, known);
  // 做完一回合：三張卡片，最上面那張打勾
  await expect(page.locator('.flash-done [data-spot="cards"]')).toBeVisible();

  const missed = page.getByRole('region', { name: 'Cards you missed this round' });
  await expect(missed).toContainText('Correct answer:');
  await expect(missed.getByRole('listitem')).toHaveCount(known.size);
  await expect(page.getByText('1-day streak')).toBeVisible();

  // 再來一回合會重新發牌；中途離開，已經答的卡也算數
  await page.getByRole('button', { name: 'Another round' }).click();
  await expect(page.getByText('Card 1 of 5')).toBeVisible();
  await answerCard(page, known);
  await page.getByRole('link', { name: 'End' }).click();
  await expect(cardsSheet(page)).toContainText(/\d+ cards reviewed today/);
  const goal = page.getByRole('region', { name: 'Today’s goal' });
  await expect(goal).toContainText('1-day streak');
  // 只做了卡片：打卡了，但新題還沒做，不能說今天都完成了
  const tasks = goal.getByRole('list', { name: 'Today’s progress' });
  await expect(tasks.getByRole('listitem')).toHaveText(['Checked in today', 'New 0/3']);
  // 打卡了、還沒做完：上面的進度已經說了，標題旁不再多寫一句
  await expect(goal.locator('.sheet-note')).toHaveCount(0);
  await expect(goal).not.toContainText('all done');
});

test('practices one topic and remembers the choice', async ({ page }) => {
  await page.goto('/#/cards');
  await page.getByLabel('Topic').selectOption({ label: 'Python tips' });
  await expect(page.getByText('Card 1 of 5')).toBeVisible();
  await expect(page.locator('.flash-kind')).toHaveText('Python tip');

  // 還沒做過這個模式的題目時，說明為什麼沒有卡片
  await page.getByLabel('Topic').selectOption({ label: 'Bit Manipulation' });
  await expect(page.getByRole('heading', { name: 'No cards here yet' })).toBeVisible();

  await page.getByLabel('Topic').selectOption({ label: 'Python tips' });
  await page.reload();
  await expect(page.getByLabel('Topic')).toHaveValue('tips');
  await expect(page.locator('.flash-kind')).toHaveText('Python tip');
});

test('answers with the keyboard', async ({ page }) => {
  await page.goto('/#/cards');
  await expect(page.getByText('Card 1 of 5')).toBeVisible();
  const reveal = page.getByRole('button', { name: 'Show the reference' });
  if (await reveal.isVisible()) {
    await page.keyboard.press('Enter');
    await page.keyboard.press('1');
  } else {
    await page.keyboard.press('1');
    await expect(verdict(page)).toHaveCount(1);
    await page.keyboard.press('Enter');
  }
  await expect(page.getByText('Card 2 of 5')).toBeVisible();
});

test('counts down a rest between sets', async ({ page }) => {
  await page.clock.install();
  await page.goto('/#/cards');
  await page.getByRole('combobox', { name: 'Rest' }).selectOption({ label: '60 seconds' });
  // 按鈕上寫「Rest」，看得出是休息計時
  await expect(page.getByRole('button', { name: 'Start a 60-second rest timer' })).toHaveText('Rest 1:00');
  await page.getByRole('button', { name: 'Start a 60-second rest timer' }).click();
  await expect(page.getByRole('button', { name: 'Stop the rest timer' })).toContainText('1:00');

  await page.clock.fastForward('00:30');
  await expect(page.getByRole('button', { name: 'Stop the rest timer' })).toContainText('0:30');
  // 計時中照樣答題
  await page.getByRole('button', { name: 'I don’t know' }).click();

  await page.clock.fastForward('00:31');
  await expect(page.getByRole('alert')).toContainText('Rest is over');
  await expect(page.getByRole('button', { name: 'Start a 60-second rest timer' })).toBeVisible();
  await page.getByRole('alert').getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('alert')).toBeHidden();
});

test('does not repeat cards answered today, and offers everything when a topic runs out', async ({ page }) => {
  // 做過一題堆疊的題目：這個模式只有三張卡
  await page.goto('/');
  await page.getByRole('region', { name: /^Done today/ }).getByRole('button', { name: 'Record another problem' }).click();
  const dialog = page.getByRole('dialog', { name: 'Record another problem' });
  await dialog.getByLabel('Problem number, title, or LeetCode URL').fill('20');
  await dialog.getByRole('button', { name: 'Find problem' }).click();
  await dialog.getByRole('button', { name: /Solved alone/ }).click();
  await dialog.getByRole('button', { name: 'Save', exact: true }).last().click();
  await expect(dialog).toBeHidden();

  await page.goto('/#/cards');
  await page.getByLabel('Topic').selectOption({ label: 'Stack' });
  await expect(page.getByText('Card 1 of 3')).toBeVisible();
  await expect(page.getByText('Only 3 cards in this topic are left for today.')).toBeVisible();

  // 答錯的卡今天還會再出；全部答對之後，這個範圍今天就沒有卡了
  const known = new Map<string, string>();
  const allDone = page.getByRole('heading', { name: 'You’ve done every card in this topic today' });
  for (let round = 0; round < 4 && !(await allDone.isVisible()); round += 1) {
    await finishRound(page, known);
    await page.getByRole('button', { name: 'Another round' }).click();
    await expect(page.getByText(/^Card 1 of \d$/).or(allDone)).toBeVisible();
  }
  await expect(allDone).toBeVisible();
  await page.getByRole('button', { name: 'Switch to Everything' }).click();
  await expect(page.getByLabel('Topic')).toHaveValue('all');
  await expect(page.getByText('Card 1 of 5')).toBeVisible();
});

// 題目卡片只有名稱容易忘記題目在問什麼：附一句摘要（只說要做什麼）和 LeetCode 連結
test('reminds me what each problem asks on problem cards', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Try it with demo data' }).click();
  await expect(page.getByText('You’re looking at demo data')).toBeVisible();
  await page.goto('/#/cards');
  await page.getByLabel('Topic').selectOption({ label: 'Problems I’ve done' });
  await expect(page.getByText('Card 1 of 5')).toBeVisible();
  const card = page.locator('.flash-card');
  await expect(card.locator('.flash-summary')).toHaveText(/\w.{15,}/);
  await expect(card.getByRole('link', { name: /LeetCode/ })).toHaveAttribute('href', /leetcode\.com\/problems\//);
});
