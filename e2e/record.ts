// 在今天頁記一題的 e2e 共用：第一次打開時只有歡迎卡和新題，
// 有了第一筆紀錄，登入和每日提醒的提示才會出現（reminder.spec.ts、feedback.spec.ts）
import { expect, type Page } from '@playwright/test';

/** 把今天的第一題新題記成自己解出（「已寫完」），之後回到今天頁 */
export async function logFirstNewProblem(page: Page) {
  await page.goto('/');
  const first = page.getByRole('region', { name: /^New problems for today/ }).getByRole('listitem').first();
  await first.getByRole('button', { name: 'Log it' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: /Solved alone/ }).click();
  await dialog.getByRole('button', { name: 'Save', exact: true }).last().click();
  await expect(dialog).toBeHidden();
}
