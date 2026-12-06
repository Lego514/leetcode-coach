import { expect, test } from '@playwright/test';

test('writes STAR stories, tags their themes, and shows which questions still need one', async ({ page }) => {
  await page.goto('/#/stories');
  await expect(page.getByRole('heading', { level: 1, name: 'Behavioral interviews' })).toBeVisible();
  const coverage = page.getByRole('region', { name: 'Coverage' });
  await expect(coverage).toContainText('0 of 10 themes have a story');

  // 新增一個故事：標題、主題、STAR 四段；點開頭句會接在那一段後面
  await page.getByRole('button', { name: 'New story' }).click();
  await page.getByLabel('Title').fill('Fixing the flaky data pipeline');
  await page.getByRole('button', { name: 'Failure', exact: true }).click();
  await page.getByRole('button', { name: 'Deadlines', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Failure', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByLabel('Situation', { exact: true }).fill('Our nightly jobs failed twice a week during my internship.');
  await page.getByLabel('Action', { exact: true }).fill('I traced the failures to a race and added retries with alerts.');
  await page.getByRole('button', { name: 'As a result, …' }).click();
  await expect(page.getByLabel('Result', { exact: true })).toHaveValue('As a result, ');
  await expect(page.getByText(/words, about [\d.]+ min to say/)).toBeVisible();
  await expect(page.getByText('Saved', { exact: false })).toBeVisible();

  // 回到列表：兩個主題有故事了
  await page.getByRole('link', { name: '← All stories' }).click();
  await expect(coverage).toContainText('2 of 10 themes have a story');
  await expect(page.getByRole('region', { name: 'My stories' })).toContainText('Fixing the flaky data pipeline');
  await expect(coverage.getByRole('button', { name: /^Failure/ })).toContainText('1 story');

  // 還沒有故事的主題：看它的題目，直接幫它寫一個
  await coverage.getByRole('button', { name: /^Conflict/ }).click();
  const questions = page.getByRole('region', { name: 'Questions: Conflict' });
  await expect(questions.getByRole('listitem')).toHaveCount(3);
  await questions.getByRole('button', { name: 'Write a story for this' }).first().click();
  await expect(page.getByRole('button', { name: 'Conflict', exact: true })).toHaveAttribute('aria-pressed', 'true');

  // 刪掉這個空白的故事
  await page.getByRole('button', { name: 'Delete story' }).click();
  await page.getByRole('dialog', { name: 'Delete this story?' }).getByRole('button', { name: 'Delete story' }).click();
  await expect(page.getByRole('status')).toContainText('Story deleted');
  await expect(page.getByRole('region', { name: 'My stories' }).getByRole('listitem')).toHaveCount(1);
});

test('drops a new story you left without writing anything', async ({ page }) => {
  await page.goto('/#/stories');
  await page.getByRole('button', { name: 'New story' }).first().click();
  await expect(page.getByLabel('Title')).toBeVisible();
  // 什麼都沒寫就回到列表，不留一則「未命名」
  await page.getByRole('link', { name: '← All stories' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Behavioral interviews' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Untitled story' })).toHaveCount(0);
});

// 在哪裡想到要練就在哪裡開始：常見題目的「練這題」、故事頁的「用這個故事練」
test('starts practicing from a question or from a story', async ({ page }) => {
  await page.goto('/#/stories');
  await page.getByRole('button', { name: 'New story' }).click();
  await page.getByLabel('Title').fill('Pipeline fix');
  await page.getByRole('button', { name: 'Failure', exact: true }).click();
  await expect(page.getByText(/Saved at/)).toBeVisible();

  // 故事頁：抽這個故事主題的題目，用這個故事回答；換一題也還是這個故事
  await page.getByRole('link', { name: 'Practice with this story' }).click();
  await expect(page).toHaveURL(/#\/stories\/practice\?story=[^&]+&theme=failure$/);
  await expect(page.getByLabel('Theme')).toHaveValue('failure');
  const answerWith = page.getByLabel('Answer with').locator('option:checked');
  await expect(answerWith).toHaveText('Pipeline fix');
  await page.getByRole('button', { name: 'Draw another' }).click();
  await expect(answerWith).toHaveText('Pipeline fix');

  // 常見題目照主題收起來；打開一個主題，按其中一題的「練這題」
  await page.goto('/#/stories');
  const questions = page.getByRole('region', { name: 'Common questions' });
  await expect(questions.getByRole('link', { name: 'Practice this' })).toHaveCount(0);
  await questions.locator('summary', { hasText: 'Conflict' }).click();
  const first = questions.getByRole('listitem').first();
  const question = (await first.locator('.question-en').textContent())!;
  await first.getByRole('link', { name: 'Practice this' }).click();
  await expect(page).toHaveURL(/#\/stories\/practice\?question=/);
  await expect(page.locator('.rehearse-question .question-en')).toHaveText(question);
  await expect(page.getByLabel('Theme')).toHaveValue('conflict');
  // 這個主題還沒有故事，預設不用故事（其他主題的故事還是選得到）
  await expect(page.getByLabel('Answer with')).toHaveValue('');
});
