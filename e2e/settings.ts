import type { Page } from '@playwright/test';

/** 設定頁不常改的選項收在「Advanced」裡：打開設定頁、展開進階（components/PlanSettings.tsx） */
export async function openAdvancedSettings(page: Page): Promise<void> {
  await page.goto('/#/settings');
  await page.getByRole('button', { name: 'Advanced', exact: true }).click();
}
