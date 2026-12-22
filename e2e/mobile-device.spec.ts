import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';

test.use({ hasTouch: true, viewport: { width: 375, height: 812 } });

test('offline mobile editor keeps touch, counters and history across keyboard and orientation changes', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => errors.push(request.url()));
  const html = execFileSync(process.execPath, [join(__dirname, 'mobile-device/build.mjs'), '--stdout'], {
    encoding: 'utf8', maxBuffer: 4 * 1024 * 1024,
  });
  await page.setContent(html);
  await expect(page.locator('#status')).toHaveText('Ready');
  const surface = page.locator('#editor .ProseMirror');
  await expect(surface).toHaveText('Hello');
  await surface.tap();
  await expect(surface).toBeFocused();
  await expect(page.locator('#input')).toHaveText('touch');
  await page.keyboard.press('End');
  await page.keyboard.insertText(' čovjek👋');
  await expect(surface).toHaveText('Hello čovjek👋');
  await expect(page.locator('#count')).toHaveText('2');
  for (const [width, height] of [[320, 420], [812, 375], [375, 812]] as const) {
    await page.setViewportSize({ width, height });
    await expect(page.locator('#size')).toHaveText(String(width) + ' × ' + String(height));
    for (const id of ['undo', 'redo', 'bold']) await expect(page.locator('#' + id)).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await expect(surface).toBeFocused();
  }
  await page.locator('#undo').tap();
  await expect(surface).toHaveText('Hello');
  await expect(page.locator('#count')).toHaveText('1');
  await page.locator('#redo').tap();
  await expect(surface).toHaveText('Hello čovjek👋');
  await page.locator('#bold').tap();
  await page.keyboard.insertText('!');
  await expect(surface.locator('strong')).toHaveText('!');
  expect(errors).toEqual([]);
});
