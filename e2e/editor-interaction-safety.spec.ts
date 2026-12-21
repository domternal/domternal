import { expect, test, type Page } from '@playwright/test';
import type { Editor } from '@domternal/core';

declare global {
  interface Window {
    interactionSafety: {
      editor: Editor;
      uploads: { started: number; errors: number };
      setImage(alt: string): void;
      insertImage(): void;
      rejectEdits(): void;
      isResizing(): boolean;
      selectFirstCell(): void;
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

test('audit: replacing the document invalidates image addresses and late file choices', async ({ page }) => {
  await open(page);
  await page.evaluate(() => { window.interactionSafety.insertImage(); });
  const panel = page.locator('.dm-image-popover[data-show]');
  await panel.locator('.dm-image-popover-input').fill('/old.png');
  await page.evaluate(() => { window.interactionSafety.editor.setContent('<p>Second</p>', false); });
  await expect(panel).toHaveCount(0);
  await page.evaluate(() => { window.interactionSafety.insertImage(); });
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    panel.locator('.dm-image-popover-browse').click(),
  ]);
  await page.evaluate(() => { window.interactionSafety.editor.setContent('<p>Third</p>', false); });
  await chooser.setFiles({ name: 'late.png', mimeType: 'image/png', buffer: Buffer.from('late file') });
  expect(await page.evaluate(() => window.interactionSafety.uploads.started)).toBe(0);
  await expect(page.locator('.ProseMirror')).toHaveText('Third');
  await expect(page.locator('.domternal-image-uploading')).toHaveCount(0);
});

test('audit: composing Enter leaves image URL and alt fields open', async ({ page }) => {
  await open(page);
  for (const edit of [false, true]) {
    await page.evaluate(edit => {
      const fixture = window.interactionSafety;
      if (edit) { fixture.setImage('Original'); fixture.editAlt(); }
      else fixture.insertImage();
    }, edit);
    const field = page.locator('.dm-image-popover[data-show] input:not([hidden])');
    await field.fill(edit ? 'Edited' : '/new.png');
    await field.dispatchEvent('keydown', { key: 'Enter', isComposing: true });
    await expect(field).toBeFocused();
    if (edit) await expect(page.locator('.ProseMirror img')).toHaveAttribute('alt', 'Original');
    else await expect(page.locator('.ProseMirror img')).toHaveCount(0);
    await field.press('Escape');
    await expect(field).toHaveCount(0);
  }
});

test('audit: a selected image has one keyboard width control and Undo restores the image', async ({ page }) => {
  await open(page, 'theme');
  await page.evaluate(() => { window.interactionSafety.setImage('Keyboard'); });
  const image = page.locator('.ProseMirror img');
  await image.click();
  const slider = page.getByRole('slider', { name: 'Image width' });
  await expect(slider).toHaveAttribute('tabindex', '0');
  await slider.focus();
  await page.keyboard.press('ArrowRight');
  await expect(image).toHaveCSS('width', '110px');
  await expect(slider).toBeFocused();
  await expect(slider).toHaveAttribute('aria-valuenow', '110');
  await page.keyboard.press('Escape');
  await expect(page.locator('.ProseMirror')).toBeFocused();
  expect(await page.evaluate(() => window.interactionSafety.editor.commands.undo())).toBe(true);
  await expect(image).toHaveCSS('width', '100px');
});

test.describe('touch interaction', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test('audit: a touch resize supports cancellation, commit and a change of orientation', async ({ page }) => {
    await open(page, 'theme');
    await page.evaluate(() => { window.interactionSafety.setImage('Touch'); });
    const image = page.locator('.ProseMirror img');
    await image.tap();
    const grip = page.locator('.dm-image-handle-se');
    await expect(grip).toBeVisible();
    await expect(grip).toHaveCSS('touch-action', 'none');
    for (const finish of ['pointercancel', 'pointerup']) {
      const pointer = { pointerId: 31, isPrimary: true, pointerType: 'touch', bubbles: true };
      await grip.dispatchEvent('pointerdown', { ...pointer, clientX: 100, button: 0 });
      await grip.dispatchEvent('pointermove', { ...pointer, clientX: 140 });
      await expect(image).toHaveCSS('width', '140px');
      await grip.dispatchEvent(finish, { ...pointer, clientX: 140 });
      await expect(image).toHaveCSS('width', finish === 'pointercancel' ? '100px' : '140px');
      expect(await page.evaluate(() => document.body.style.cursor)).toBe('pointer');
    }
    await page.setViewportSize({ width: 844, height: 390 });
    await expect(image).toHaveCSS('width', '140px');
    await expect(grip).toBeVisible();
  });

  test('audit: a wide mobile table scrolls within the editor in both orientations', async ({ page }) => {
    await open(page, 'theme');
    await page.evaluate(() => {
      const cells = Array.from({ length: 12 }, (_, i) => '<td><p>Cell ' + String(i) + '</p></td>').join('');
      window.interactionSafety.editor.setContent('<table><tr>' + cells + '</tr></table>', false);
    });
    const wrapper = page.locator('.tableWrapper');
    const before = await page.evaluate(() => window.interactionSafety.editor.getHTML());
    for (const viewport of [{ width: 390, height: 844 }, { width: 844, height: 390 }]) {
      await page.setViewportSize(viewport);
      await expect(wrapper).toHaveCSS('overflow-x', 'auto');
      expect(await wrapper.evaluate(el => {
        el.scrollLeft = el.scrollWidth;
        return el.scrollLeft > 0 && el.clientWidth <= window.innerWidth;
      })).toBe(true);
      await page.getByText('Cell 11', { exact: true }).tap();
      expect(await page.evaluate(() => window.interactionSafety.editor.state.selection.$from.parent.textContent)).toBe('Cell 11');
      expect(await page.evaluate(() => window.interactionSafety.editor.getHTML())).toBe(before);
    }
  });
});

test('audit: switching to another table row disables the first table toolbar', async ({ page }) => {
  await open(page, 'theme');
  await page.evaluate(() => {
    const table = (name: string): string => '<table><tr><td>' + name + '1</td><td>' + name + '2</td></tr></table>';
    const fixture = window.interactionSafety;
    fixture.editor.setContent(table('A') + '<p></p>' + table('B'), false);
    fixture.selectFirstCell();
  });
  const first = page.locator('.dm-table-container').first();
  const second = page.locator('.dm-table-container').last();
  const toolbar = first.locator('.dm-table-cell-toolbar');
  await expect(toolbar).toHaveCSS('display', 'flex');
  await second.locator('td').first().dispatchEvent('mousemove');
  await second.locator('.dm-table-row-handle').dispatchEvent('click');
  await expect(second.locator('.selectedCell')).toHaveCount(2);
  await expect(toolbar).toBeHidden();
  const before = await page.evaluate(() => window.interactionSafety.editor.getHTML());
  await toolbar.locator('[aria-label="Toggle header cell"]').dispatchEvent('click');
  expect(await page.evaluate(() => window.interactionSafety.editor.getHTML())).toBe(before);
});

for (const outcome of ['commit', 'veto', 'blur']) {
  test(`audit: flexible column widths remain a preview until mouseup (${outcome})`, async ({ page }) => {
    await open(page, 'resize=independent');
    const before = await page.evaluate(outcome => {
      const fixture = window.interactionSafety;
      fixture.editor.setContent('<table><tr><td><p>First</p></td><td><p>Last</p></td></tr></table>', false);
      if (outcome === 'veto') fixture.rejectEdits();
      return fixture.editor.getHTML();
    }, outcome);
    const cell = page.locator('td').first();
    await cell.click();
    const box = await cell.boundingBox();
    if (!box) throw new Error('Missing resize cell');
    const x = box.x + box.width - 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await expect(page.locator('.ProseMirror')).toHaveClass(/resize-cursor/);
    await page.mouse.down();
    await page.mouse.move(x + 25, y);
    expect(await page.evaluate(() => window.interactionSafety.isResizing())).toBe(true);
    expect(await page.evaluate(() => window.interactionSafety.editor.getHTML())).toBe(before);
    const width = (): Promise<string> => page.locator('col').first().evaluate(col => (col as HTMLElement).style.width);
    expect(await width()).toMatch(/px$/);
    if (outcome === 'blur') await page.evaluate(() => { window.dispatchEvent(new Event('blur')); });
    await page.mouse.up();
    expect(await page.evaluate(() => window.interactionSafety.isResizing())).toBe(false);
    if (outcome === 'commit') {
      expect(await page.evaluate(() => window.interactionSafety.editor.getHTML())).toContain('data-colwidth');
      expect(await page.evaluate(() => window.interactionSafety.editor.commands.undo())).toBe(true);
    }
    await expect.poll(width).toBe('');
    expect(await page.evaluate(() => window.interactionSafety.editor.getHTML())).toBe(before);
  });
}

test('audit: losing window focus releases a text drag without a mouseup', async ({ page }) => {
  await open(page);
  const surface = page.locator('.ProseMirror');
  await surface.locator('p').hover();
  await page.mouse.down();
  await expect(surface).toHaveClass(/dm-mouse-drag/);
  await page.evaluate(() => { window.dispatchEvent(new Event('blur')); });
  await expect(surface).not.toHaveClass(/dm-mouse-drag/);
  await page.mouse.up();
});

test('audit: editing a large table preserves unrelated rows and column elements across Undo', async ({ page }) => {
  await open(page, 'theme');
  const result = await page.evaluate(() => {
    const { editor } = window.interactionSafety;
    const rows = Array.from({ length: 100 }, (_, row) => {
      const cells = Array.from({ length: 12 }, (_, col) =>
        '<td><p>' + String(row) + '/' + String(col) + '</p></td>').join('');
      return '<tr>' + cells + '</tr>';
    });
    editor.setContent('<table>' + rows.join('') + '</table>', false);
    const original = editor.state.doc;
    const table = original.firstChild!;
    const columns = [...editor.view.dom.querySelectorAll('col')];
    const lastRow = editor.view.dom.querySelector('tbody tr:last-child');
    window.interactionSafety.selectText('50/7');
    editor.view.dispatch(editor.state.tr.insertText('Updated'));
    editor.state.doc.check();
    const updated = editor.state.doc.firstChild!;
    const edited = updated.child(50).child(7).textContent;
    const reused = updated.child(99) === table.child(99) && lastRow === editor.view.dom.querySelector('tbody tr:last-child');
    const undone = editor.commands.undo();
    editor.state.doc.check();
    return {
      rows: updated.childCount, columns: columns.length, edited, reused, undone,
      restored: editor.state.doc.eq(original),
      stableColumns: columns.every((col, i) => editor.view.dom.querySelectorAll('col')[i] === col),
    };
  });
  expect(result).toEqual({ rows: 100, columns: 12, edited: 'Updated', reused: true, undone: true, restored: true, stableColumns: true });
});
