import { expect, test } from '@playwright/test';

const fixture = 'http://127.0.0.1:5793/wrapper-lifecycle-v2/';

for (const framework of ['react', 'angular', 'vue', 'vanilla']) {
  test(`${framework}: owner replacement detaches the old view and rejects delayed writes`, async ({ page }) => {
    await page.goto(`${fixture}?framework=${framework}`);
    const editors = page.locator('.ProseMirror');
    await expect(editors).toHaveText(['Draft', 'Sibling']);
    for (let generation = 1; generation <= 3; generation++) {
      await page.locator('#edit').click();
      await expect(editors).toHaveText(['New Draft', 'Sibling']);
      await page.locator('#remount').click();
      await expect(page.locator('#released')).toHaveText(String(generation));
      await expect(page.locator('#created')).toHaveText(String(generation + 1));
      await page.locator('#probe').click();
      await expect(page.locator('#retired')).toHaveText('released');
      await expect(editors).toHaveText(['Draft', 'Sibling']);
      await expect(page.locator('.dm-link-popover')).toHaveCount(2);
      await expect(page.locator('#undo')).toHaveText('false');
    }
  });

  test(`${framework}: direct disposal releases listeners and UI exactly once across repeated mounts`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`${fixture}?framework=${framework}`);
    const editors = page.locator('.ProseMirror');
    const menus = page.locator('.dm-link-popover');
    for (let generation = 1; generation <= 4; generation++) {
      await expect(editors).toHaveText(['Draft', 'Sibling']);
      await expect(menus).toHaveCount(2);
      await expect(page.locator('#created')).toHaveText(String(generation));
      await page.locator('#dispose').click();
      await expect(editors).toHaveCount(1);
      await expect(menus).toHaveCount(1);
      await expect(page.locator('#listeners')).toHaveText('0');
      await expect(page.locator('#released')).toHaveText(String(generation));
      await editors.focus();
      await page.keyboard.type('X');
      await expect(editors).toContainText('X');
      await page.locator('#remount').click();
    }
    await expect(editors).toHaveText(['Draft', 'Sibling']);
    await expect(menus).toHaveCount(2);
    await expect(page.locator('#released')).toHaveText('4');
    expect(errors).toEqual([]);
  });

  test(`${framework}: a local file switch resets undo without recreating either editor`, async ({ page }) => {
    await page.goto(`${fixture}?framework=${framework}`);
    const editors = page.locator('.ProseMirror');
    await expect(editors).toHaveText(['Draft', 'Sibling']);
    await page.locator('#edit').click();
    await expect(editors).toHaveText(['New Draft', 'Sibling']);
    await expect(page.locator('#undo')).toHaveText('true');
    await page.locator('#switch').click();
    await expect(page.locator('#undo')).toHaveText('false');
    await editors.first().focus();
    await page.keyboard.press('ControlOrMeta+z');
    await expect(editors).toHaveText(['New Draft', 'Sibling']);
    await expect(page.locator('#created')).toHaveText('1');
    await expect(page.locator('#released')).toHaveText('0');
  });
}
