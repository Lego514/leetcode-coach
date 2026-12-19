import { expect, test } from '@playwright/test';
import { signUpWithGithub } from './github';
import { openMoreActions } from './info';

// 個人 API 金鑰：在帳號頁產生、只顯示一次；只帶金鑰（沒有 cookie）就讀得到今天的進度；作廢後馬上讀不到。
// 帳號用假 GitHub 建立，不用密碼註冊（同一個 IP 每小時只能註冊 10 次，見 e2e/github.ts）。

test('creates a key, reads today with it alone, and revokes it', { tag: '@desktop' }, async ({ page, playwright }) => {
  // 沒登入時帳號頁沒有金鑰這一塊
  await page.goto('/#/account');
  await expect(page.getByRole('region', { name: 'Account & sync' })).toBeVisible();
  await expect(page.getByRole('region', { name: /Personal API keys/ })).toHaveCount(0);

  const { email } = await signUpWithGithub(page);
  await page.goto('/#/problems/1');
  await openMoreActions(page);
  await page.getByRole('button', { name: 'Record without timer' }).click();
  const dialog = page.getByRole('dialog', { name: 'Record this attempt' });
  await dialog.getByRole('button', { name: /Solved alone/ }).click();
  await dialog.getByRole('button', { name: 'Save', exact: true }).last().click();
  await page.goto('/#/account');

  const keys = page.getByRole('region', { name: /Personal API keys/ });
  await expect(keys.getByText('No keys yet.')).toBeVisible();
  await keys.getByRole('button', { name: 'Create key' }).click();
  await keys.getByLabel('Name').fill('Desktop To-Do');
  await expect(keys.getByRole('checkbox', { name: 'Today’s plan' })).toBeChecked();
  await expect(keys.getByRole('checkbox', { name: 'Attempts' })).toBeChecked();
  await keys.getByRole('button', { name: 'Create', exact: true }).click();
  const field = keys.getByLabel('Your new key');
  await expect(field).toHaveValue(/^lcc_/);
  const key = await field.inputValue();
  await expect(keys.getByText('This is the only time the key is shown.', { exact: false })).toBeVisible();
  await keys.getByRole('button', { name: 'Done' }).click();
  await expect(field).toBeHidden();
  // 列表只看得到開頭
  await expect(keys.getByText(`${key.slice(0, 8)}…`)).toBeVisible();
  await expect(keys.getByText('Not used yet')).toBeVisible();

  // 桌面的程式：全新的請求，沒有這個瀏覽器的 cookie，只帶金鑰；時區跟瀏覽器一樣，今天才對得上
  const timeZone = await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone);
  const desktop = await playwright.request.newContext({ baseURL: new URL(page.url()).origin });
  const auth = { authorization: `Bearer ${key}` };
  // 網頁存檔後 1.5 秒才上傳（src/store/cloud.ts 的 PUSH_DELAY_MS），等這一題到了伺服器再看今天的進度
  await expect
    .poll(async () => (await (await desktop.get('/api/v1/attempts', { headers: auth })).json()).items?.length, { timeout: 15_000 })
    .toBe(1);
  const today = await desktop.get(`/api/v1/today?tz=${encodeURIComponent(timeZone)}`, { headers: auth });
  expect(today.status()).toBe(200);
  expect(today.headers()['access-control-allow-origin']).toBeUndefined();
  const body = await today.json();
  expect(body).toMatchObject({ apiVersion: 1, timezone: timeZone, activity: { practiced: true, codingPracticed: true, coding: { problems: 1, solo: 1 } } });
  expect(JSON.stringify(body)).not.toContain(email);
  const attempts = await (await desktop.get('/api/v1/attempts', { headers: auth })).json();
  expect(attempts.items).toEqual([expect.objectContaining({ problemId: 1, title: 'Two Sum', rating: 'solo', deleted: false })]);
  // 只有 cookie、沒有金鑰：讀不到
  expect((await page.request.get('/api/v1/today')).status()).toBe(401);

  await page.reload();
  await expect(keys.getByText(/Last used/)).toBeVisible();
  await keys.getByRole('button', { name: 'Revoke Desktop To-Do' }).click();
  const confirm = page.getByRole('dialog', { name: 'Revoke this key?' });
  await confirm.getByRole('button', { name: 'Revoke' }).click();
  await expect(page.locator('.toast')).toContainText('Key revoked');
  await expect(keys.getByText('No keys yet.')).toBeVisible();

  const after = await desktop.get('/api/v1/today', { headers: auth });
  expect(after.status()).toBe(401);
  expect((await after.json()).error.code).toBe('invalid_token');
  await desktop.dispose();
});
