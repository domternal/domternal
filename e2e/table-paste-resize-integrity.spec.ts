import { expect, type Page } from '@playwright/test';
import type { Editor } from '@domternal/core';
import type {} from '@domternal/extension-table';
import { test } from './fixtures.js';
import { demoTargets } from './targets.js';

const root = '.dm-editor .ProseMirror';
const table = '<table><tr><td data-colwidth="200"><p>A</p></td><td data-colwidth="200"><p>B</p></td></tr>' +
  '<tr><td data-colwidth="200"><p>C</p></td><td data-colwidth="200"><p>D</p></td></tr></table><p>After</p>';

async function beginResize(page: Page): Promise<void> {
  const cell = page.locator(`${root} td`).first();
  await cell.click();
  const box = await cell.boundingBox();
  if (!box) throw new Error('Missing resize cell');
  const x = box.x + box.width - 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await expect(page.locator(`${root}.resize-cursor`)).toBeVisible();
  await page.mouse.down();
  await page.mouse.move(x + 25, y);
}

for (const target of demoTargets) {
  test.describe(`${target.name} table edits`, () => {
    test.beforeEach(async ({ page }) => {
      await page.goto(target.baseURL + '/');
      await page.waitForFunction(() => Boolean((window as unknown as Record<string, unknown>)['__DEMO_EDITOR__']));
      await page.evaluate(content => {
        const editor = (window as unknown as Record<string, unknown>)['__DEMO_EDITOR__'] as Editor;
        editor.setContent(content, false);
        editor.commands.focus();
      }, table);
      await expect(page.locator(`${root} td`)).toHaveText(['A', 'B', 'C', 'D']);
    });

    test('an unsupported file does not wipe the selected cells', async ({ page }) => {
      const selected = await page.evaluate(() => {
        const editor = (window as unknown as Record<string, unknown>)['__DEMO_EDITOR__'] as Editor;
        const cells: number[] = [];
        editor.state.doc.descendants((node, pos) => { if (node.type.name === 'tableCell') cells.push(pos); });
        return editor.commands.setCellSelection({ anchorCell: cells[0]!, headCell: cells[1]! });
      });
      expect(selected).toBe(true);
      await expect(page.locator(`${root} .selectedCell`)).toHaveCount(2);
      await page.locator(root).evaluate(element => {
        const data = new DataTransfer();
        data.items.add(new File(['file'], 'report.pdf', { type: 'application/pdf' }));
        const event = new Event('paste', { bubbles: true, cancelable: true });
        Object.defineProperty(event, 'clipboardData', { value: data });
        element.dispatchEvent(event);
      });
      await expect(page.locator(`${root} td`)).toHaveText(['A', 'B', 'C', 'D']);
      await expect(page.locator(`${root} .selectedCell`)).toHaveCount(2);
    });

    test('a resize survives plugin view reconfiguration', async ({ page }) => {
      await beginResize(page);
      await page.evaluate(() => {
        const editor = (window as unknown as Record<string, unknown>)['__DEMO_EDITOR__'] as Editor;
        editor.view.updateState(editor.state.reconfigure({ plugins: [...editor.state.plugins] }));
      });
      await page.mouse.up();
      await expect(page.locator(root)).not.toHaveClass(/resize-cursor/);
      const widths = await page.evaluate(() => {
        const editor = (window as unknown as Record<string, unknown>)['__DEMO_EDITOR__'] as Editor;
        const row = editor.state.doc.firstChild!.firstChild!;
        return [row.child(0).attrs['colwidth'], row.child(1).attrs['colwidth']];
      });
      expect(widths).toEqual([[225], [175]]);
    });

    test('a removed table cancels a pointer resize and leaves the next table usable', async ({ page }) => {
      const errors: string[] = [];
      page.on('pageerror', error => errors.push(error.message));
      await beginResize(page);
      expect(await page.evaluate(() => {
        const editor = (window as unknown as Record<string, unknown>)['__DEMO_EDITOR__'] as Editor;
        return editor.commands.deleteTable();
      })).toBe(true);
      await page.mouse.up();
      await expect(page.locator(root)).toHaveText('After');
      await page.keyboard.press('ControlOrMeta+z');
      await expect(page.locator(`${root} td`)).toHaveText(['A', 'B', 'C', 'D']);
      expect(errors).toEqual([]);
    });
  });
}
