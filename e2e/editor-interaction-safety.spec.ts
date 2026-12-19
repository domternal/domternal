import { expect, test, type Page } from '@playwright/test';
import type { Editor } from '@domternal/core';

declare global {
  interface Window {
    interactionSafety: {
      editor: Editor;
      uploads: { started: number; errors: number };
      setImage(alt: string): void;
      editAlt(): void;
      selectText(text: string): void;
      pasteImage(atStart?: boolean): void;
      finishUpload(): void;
    };
  }
}

async function open(page: Page, query = ''): Promise<void> {
  await page.goto(`http://127.0.0.1:5793/interaction-safety/?${query}`);
  await page.waitForFunction(() => !!window.interactionSafety);
  await expect(page.locator('.ProseMirror')).toHaveText('Hello');
}

test('replacing a document cancels the upload at its leading edge', async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    window.interactionSafety.setImage('Old');
    window.interactionSafety.pasteImage(true);
  });
  const placeholder = page.locator('.domternal-image-uploading');
  await expect(placeholder).toHaveCount(1);
  await page.evaluate(() => {
    window.interactionSafety.editor.setContent('<p>Next</p>', false);
    window.interactionSafety.finishUpload();
  });
  await expect(placeholder).toHaveCount(0);
  await expect(page.locator('.ProseMirror')).toHaveText('Next');
  await expect(page.locator('.ProseMirror img')).toHaveCount(0);
});

test('rejecting the placeholder never starts the upload', async ({ page }) => {
  await open(page, 'reject');
  const uploads = await page.evaluate(() => {
    const fixture = window.interactionSafety;
    fixture.selectText('ell');
    fixture.pasteImage();
    return fixture.uploads;
  });
  expect(uploads.started).toBe(0);
  await expect(page.locator('.ProseMirror')).toHaveText('Hello');
  await expect(page.locator('.domternal-image-uploading')).toHaveCount(0);
});

test('rejecting the final image at the size limit clears the spinner and leaves Undo usable', async ({ page }) => {
  await open(page, 'limit');
  await page.evaluate(() => {
    const fixture = window.interactionSafety;
    fixture.selectText('l');
    fixture.pasteImage();
  });
  const placeholder = page.locator('.domternal-image-uploading');
  await expect(placeholder).toHaveCount(1);
  await page.evaluate(() => { window.interactionSafety.finishUpload(); });
  await expect(placeholder).toHaveCount(0);
  expect(await page.evaluate(() => window.interactionSafety.uploads)).toEqual({ started: 1, errors: 1 });
  expect(await page.evaluate(() => window.interactionSafety.editor.commands.undo())).toBe(true);
  await expect(page.locator('.ProseMirror')).toHaveText('Hello');
});

test('pasting a list over cell text inside a list item stays in the cell', async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    const fixture = window.interactionSafety;
    const table = '<table><tr><td><p>Cell</p></td><td><p>Other</p></td></tr></table>';
    fixture.editor.setContent(`<ul><li><p>Parent</p>${table}</li></ul>`, false);
    fixture.selectText('Cell');
    fixture.editor.view.pasteHTML('<ul><li><p>Nested</p></li></ul>');
  });
  await expect(page.locator('.ProseMirror > ul > li')).toHaveCount(1);
  await expect(page.locator('td ul li')).toHaveText('Nested');
  await expect(page.locator('td')).toHaveText(['Nested', 'Other']);
});

test('composition keys leave the slash menu active until a normal Escape', async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    const { editor } = window.interactionSafety;
    editor.setContent('<p></p>', false);
    editor.view.focus();
  });
  await page.keyboard.type('/');
  const query = page.locator('.dm-slash-command-query');
  await expect(query).toHaveText('/');
  await page.locator('.ProseMirror').evaluate(element => {
    element.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Escape', isComposing: true }));
  });
  await expect(query).toHaveText('/');
  await page.keyboard.press('Escape');
  await expect(query).toHaveCount(0);
  await expect(page.locator('.ProseMirror')).toHaveText('/');
});

test('locking the editor discards stale block and alt actions', async ({ page }) => {
  await open(page);
  await page.locator('#editor').evaluate(host => {
    const anchorElement = host.querySelector('.ProseMirror');
    host.dispatchEvent(new CustomEvent('dm:block-context-menu-open', { detail: { blockPos: 0, anchorElement } }));
  });
  const remove = page.locator('.dm-block-context-menu [aria-label="Delete"]');
  await remove.evaluate((button: HTMLButtonElement) => {
    window.interactionSafety.editor.setEditable(false);
    button.click();
  });
  await expect(page.locator('.ProseMirror')).toHaveText('Hello');
  await expect(page.locator('.dm-block-context-menu[data-show]')).toHaveCount(0);
  await page.evaluate(() => {
    const fixture = window.interactionSafety;
    fixture.editor.setEditable(true);
    fixture.setImage('Original');
    fixture.editAlt();
  });
  await page.locator('.dm-image-popover-alt-input').fill('Edited');
  await page.locator('.dm-image-popover-apply').evaluate((button: HTMLButtonElement) => {
    window.interactionSafety.editor.setEditable(false);
    button.click();
  });
  await expect(page.locator('.dm-image-popover[data-show]')).toHaveCount(0);
  await expect(page.locator('.ProseMirror img')).toHaveAttribute('alt', 'Original');
});

for (const action of ['lock', 'replace']) {
  test(`image resize restores the preview and host styles on ${action}`, async ({ page }) => {
    await open(page);
    await page.evaluate(() => { window.interactionSafety.setImage('Original'); });
    const grip = page.locator('.dm-image-handle-se');
    await grip.hover();
    const box = await grip.boundingBox();
    if (!box) throw new Error('Missing resize grip');
    await page.mouse.down();
    await page.mouse.move(box.x + 55, box.y + 5);
    const image = page.locator('.ProseMirror img');
    await expect(image).toHaveCSS('width', '150px');
    const pageStyles = (): Promise<string[]> => page.evaluate(() => {
      const style = document.body.style;
      return [style.cursor, style.getPropertyValue('user-select') || style.getPropertyValue('-webkit-user-select')];
    });
    expect(await pageStyles()).toEqual(['se-resize', 'none']);
    await page.evaluate(action => {
      const fixture = window.interactionSafety;
      if (action === 'lock') fixture.editor.setEditable(false);
      else fixture.setImage('Replacement');
    }, action);
    await page.mouse.up();
    await expect(image).toHaveCSS('width', '100px');
    await expect(image).toHaveAttribute('alt', action === 'lock' ? 'Original' : 'Replacement');
    expect(await pageStyles()).toEqual(['pointer', 'text']);
  });
}

for (const [mode, column] of [['neighbor', 1], ['independent', 0], ['redistribute', 0]] as const) {
  test(`${mode} column resize survives a lock and removal of the table`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await open(page, `resize=${mode}`);
    await page.evaluate(() => {
      const row = '<tr><td data-colwidth="200"><p>A</p></td><td data-colwidth="200"><p>B</p></td></tr>';
      window.interactionSafety.editor.setContent(`<table>${row}</table><p>After</p>`, false);
    });
    const cell = page.locator('td').nth(column);
    for (const action of ['lock', 'remove']) {
      await cell.click();
      const box = await cell.boundingBox();
      if (!box) throw new Error('Missing resize cell');
      const x = box.x + box.width - 2;
      const y = box.y + box.height / 2;
      await page.mouse.move(x, y);
      await expect(page.locator('.ProseMirror')).toHaveClass(/resize-cursor/);
      await page.mouse.down();
      await page.mouse.move(x + 25, y);
      // WebKit can report a zero computed width for a col even while its cells resize.
      const width = (): Promise<string> => page.locator('col').nth(column).evaluate(col => (col as HTMLElement).style.width);
      await expect.poll(width).toBe('225px');
      await expect.poll(async () => (await cell.boundingBox())?.width).toBeCloseTo(box.width + 25, 0);
      await page.evaluate(action => {
        const { editor } = window.interactionSafety;
        if (action === 'lock') {
          editor.setEditable(false);
          editor.setEditable(true);
        } else {
          const table = editor.state.doc.firstChild!;
          editor.view.dispatch(editor.state.tr.delete(0, table.nodeSize));
        }
      }, action);
      await page.mouse.up();
      await expect(page.locator('.ProseMirror')).not.toHaveClass(/resize-cursor/);
      if (action === 'lock') {
        await expect.poll(width).toBe('200px');
        await expect.poll(async () => (await cell.boundingBox())?.width).toBeCloseTo(box.width, 0);
      }
    }
    await expect(page.locator('.ProseMirror')).toHaveText('After');
    expect(errors).toEqual([]);
  });
}
