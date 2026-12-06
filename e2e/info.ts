import type { Locator, Page } from '@playwright/test';

// 說明收在卡片或頁面標題旁的 ⓘ、圖例收在「Legend」裡（components/ui.tsx）、題目頁不常用的動作收在「⋯」裡（components/MoreMenu.tsx）：要看先打開

/** 打開這張卡片（或頁面標題）旁的 ⓘ */
export async function openInfo(scope: Locator): Promise<void> {
  await scope.getByRole('button', { name: 'More about this' }).first().click();
}

/** 打開圖例 */
export async function openLegend(scope: Locator): Promise<void> {
  await scope.getByRole('button', { name: 'Legend', exact: true }).click();
}

/** 打開題目頁的「⋯」：不計時記錄、模擬面試、講解、白板 */
export async function openMoreActions(scope: Page | Locator): Promise<void> {
  await scope.getByRole('main').getByRole('button', { name: 'More actions' }).click();
}
