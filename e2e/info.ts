import type { Locator } from '@playwright/test';

// 說明收在卡片或頁面標題旁的 ⓘ、圖例收在「Legend」裡（components/ui.tsx）：要看先打開

/** 打開這張卡片（或頁面標題）旁的 ⓘ */
export async function openInfo(scope: Locator): Promise<void> {
  await scope.getByRole('button', { name: 'More about this' }).first().click();
}

/** 打開圖例 */
export async function openLegend(scope: Locator): Promise<void> {
  await scope.getByRole('button', { name: 'Legend', exact: true }).click();
}
