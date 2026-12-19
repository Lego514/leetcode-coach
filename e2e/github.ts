// 用假 GitHub（e2e/fake-github.mjs）登入的 e2e 共用（github-login.spec.ts、api-keys.spec.ts）。
// 只是需要一個帳號的測試也用這個：密碼註冊同一個 IP 每小時只能 10 次（server/src/auth/routes.ts），
// 整套 e2e 用同一台伺服器，再多一個用密碼註冊的測試就會撞到上限；GitHub 登入不算在註冊的次數裡。
import { expect, type Page } from '@playwright/test';

export interface GithubAccount {
  id: number;
  login: string;
  email: string;
}

/** 每個測試用自己的 GitHub 帳號，同一台伺服器上不會撞到 */
export function githubAccount(): GithubAccount {
  const n = Date.now() + Math.floor(Math.random() * 1000);
  return { id: n, login: `octo${n}`, email: `octo${n}@e2e.test` };
}

/** 在假 GitHub 上選好要用的帳號：之後到授權頁就會直接「按授權」轉回網站 */
export async function approveOnGithub(page: Page, account: GithubAccount) {
  const encoded = Buffer.from(JSON.stringify(account)).toString('base64url');
  await page.goto(`http://localhost:4320/as?account=${encoded}`);
}

/** 用新的 GitHub 帳號登入（第一次就建立帳號），停在帳號頁 */
export async function signUpWithGithub(page: Page): Promise<GithubAccount> {
  const account = githubAccount();
  await approveOnGithub(page, account);
  await page.goto('/#/account');
  await page.getByRole('link', { name: 'Continue with GitHub' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Account created with your GitHub email.' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Account & sync' })).toContainText(account.email);
  return account;
}
