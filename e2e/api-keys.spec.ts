import { expect, test, type Page } from '@playwright/test';
import { openMoreActions } from './info';

// 個人 API 金鑰：在帳號頁產生、只顯示一次；只帶金鑰（沒有 cookie）就讀得到今天的進度；作廢後馬上讀不到。
// 測試專用的假帳號，只存在這次測試的資料庫裡
const password = 'e2e-password-123';

async function register(page: Page, email: string) {
  await page.goto('/#/account');
  const account = page.getByRole('region', { name: 'Account & sync' });
  await account.getByRole('group', { name: 'Sign in or register' }).getByRole('button', { name: 'Register' }).click();
  await account.getByLabel('Email', { exact: true }).fill(email);
  await account.getByLabel('Password').fill(password);
  await account.getByRole('button', { name: 'Create account' }).last().click();
  await expect(account.getByText(email)).toBeVisible();
  return account;
}

test('creates a key, reads today with it alone, and revokes it', { tag: '@desktop' }, async ({ page, playwright }) => {
  const email = `e2e-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  // 沒登入時帳號頁沒有金鑰這一塊
  await page.goto('/#/account');
  await expect(page.getByRole('region', { name: 'Account & sync' })).toBeVisible();
  await expect(page.getByRole('region', { name: /Personal API keys/ })).toHaveCount(0);

  const account = await register(page, email);
  await page.goto('/#/problems/1');
  await openMoreActions(page);
  await page.getByRole('button', { name: 'Record without timer' }).click();
  const dialog = page.getByRole('dialog', { name: 'Record this attempt' });
  await dialog.getByRole('button', { name: /Solved alone/ }).click();
  await dialog.getByRole('button', { name: 'Save', exact: true }).last().click();
  await page.goto('/#/account');
  await expect(account.getByText('Nothing')).toBeVisible();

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
  const today = await desktop.get(`/api/v1/today?tz=${encodeURIComponent(timeZone)}`, { headers: { authorization: `Bearer ${key}` } });
  expect(today.status()).toBe(200);
  expect(today.headers()['access-control-allow-origin']).toBeUndefined();
  const body = await today.json();
  expect(body).toMatchObject({ apiVersion: 1, timezone: timeZone, activity: { practiced: true, codingPracticed: true, coding: { problems: 1, solo: 1 } } });
  expect(JSON.stringify(body)).not.toContain(email);
  const attempts = await (await desktop.get('/api/v1/attempts', { headers: { authorization: `Bearer ${key}` } })).json();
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

  const after = await desktop.get('/api/v1/today', { headers: { authorization: `Bearer ${key}` } });
  expect(after.status()).toBe(401);
  expect((await after.json()).error.code).toBe('invalid_token');
  await desktop.dispose();
});
