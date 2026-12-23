import { expect, test } from '@playwright/test';

for (const framework of ['angular', 'react', 'vue', 'vanilla']) {
  test(framework + ': repeated remounts release older editor instances', async ({ page }) => {
    await page.goto('http://127.0.0.1:5793/wrapper-lifecycle-v2/?framework=' + framework);
    const created = page.locator('#created');
    await expect(created).toHaveText('1');
    const cycles = 16;
    for (let i = 1; i <= cycles; i++) {
      await page.locator('#edit').click();
      await page.locator('#remount').click();
      await expect(created).toHaveText(String(i + 1));
    }
    await expect(page.locator('#released')).toHaveText(String(cycles));
    await expect(page.locator('.ProseMirror')).toHaveText(['Draft', 'Sibling']);
    await expect(page.locator('.dm-link-popover')).toHaveCount(2);
    // A framework can retain the previous render until its scheduled work
    // settles. Allow several separate tasks and collections to complete.
    await expect.poll(async () => {
      await page.requestGC();
      return page.evaluate(() => (window as unknown as {
        retiredEditors(): { observed: number; alive: number };
      }).retiredEditors());
    }, { timeout: 10000 }).toEqual({ observed: cycles - 1, alive: 0 });
  });
}
