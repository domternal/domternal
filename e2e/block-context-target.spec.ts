import { expect } from '@playwright/test';
import type { Editor } from '@domternal/core';
import { test } from './fixtures.js';
import { demoTargets } from './targets.js';

for (const target of demoTargets) {
  for (const removed of ['earlier block', 'target'] as const) {
    test(`${target.name} keeps block menu actions safe after removing the ${removed}`, async ({ page }) => {
      await page.goto(target.baseURL + '/');
      await page.click(target.notionToggle);
      await page.waitForSelector(target.editorSelector);
      await page.evaluate(() => {
        const editor = (window as unknown as Record<string, unknown>)['__DEMO_EDITOR__'] as Editor;
        editor.setContent('<p>A</p><p>B</p><p>C</p>', false);
      });
      const paragraphs = page.locator(`${target.editorSelector} > p`);
      await paragraphs.nth(1).hover();
      await page.locator('.dm-block-handle[data-show] .dm-block-handle-drag').click();
      const menu = page.locator('.dm-block-context-menu[data-show]');
      await expect(menu).toBeVisible();
      await expect(page.locator('.dm-block-context-active')).toHaveText('B');

      await page.evaluate(index => {
        const editor = (window as unknown as Record<string, unknown>)['__DEMO_EDITOR__'] as Editor;
        const { doc, tr } = editor.state;
        const start = doc.resolve(0).posAtIndex(index, 0);
        editor.view.dispatch(tr.delete(start, start + doc.child(index).nodeSize));
      }, removed === 'target' ? 1 : 0);
      if (removed === 'earlier block') {
        await expect(page.locator('.dm-block-context-active')).toHaveText('B');
        await menu.getByRole('menuitem', { name: 'Delete', exact: true }).click();
      }
      await expect(menu).toHaveCount(0);
      await expect(paragraphs).toHaveText(removed === 'target' ? ['A', 'C'] : ['C']);
    });
  }
}
