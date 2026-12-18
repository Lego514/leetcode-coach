import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { describe, expect, it } from 'vitest';

// 伺服器直接打包網頁那邊的 src/lib/dailyPlan.ts（今天的計畫），兩邊才會用同一份算法。
// 那個檔案和它 import 的東西不能碰 React、Dexie 或 IndexedDB 的存取：不然伺服器一啟動就會出錯，或悄悄帶進一大包。

const ROOT = path.resolve(fileURLToPath(new URL('.', import.meta.url)), '..', '..');

describe('the shared daily plan', () => {
  it('only pulls in plain logic and data, nothing from the browser', async () => {
    const result = await build({
      entryPoints: [path.join(ROOT, 'src/lib/dailyPlan.ts'), path.join(ROOT, 'src/lib/activity.ts')],
      bundle: true,
      write: false,
      metafile: true,
      platform: 'node',
      format: 'esm',
      outdir: 'out',
      logLevel: 'silent',
    });
    const inputs = Object.keys(result.metafile.inputs).map((file) => file.replaceAll('\\', '/'));
    expect(inputs.filter((file) => file.includes('node_modules'))).toEqual([]);
    expect(inputs.filter((file) => /src\/(store\/(db|queries|actions|tracking|cloud|sync)|components|pages)\b/.test(file))).toEqual([]);
    expect(inputs.some((file) => file.endsWith('src/lib/dailyPlan.ts'))).toBe(true);
  });
});
