import { expect, test } from '@playwright/test';
import type { CharacterCountStorage } from '@domternal/core';

test('large document counters agree through edits, veto, undo and redo', async ({ page }) => {
  await page.goto('http://127.0.0.1:5793/content-integrity/?scenario=large-counts');
  await page.waitForFunction(() => !!window.__contentIntegrity);
  const measurements = await page.evaluate(() => {
    const { editor } = window.__contentIntegrity;
    const counts = editor.storage['characterCount'] as CharacterCountStorage;
    const read = (): { chars: number; words: number; left: number } => ({
      chars: counts.characters(), words: counts.words(), left: counts.wordRemaining(),
    });
    const initial = read();
    const middle = editor.state.doc.child(2500);
    // Split a word at the boundary between two marks.
    editor.view.dispatch(editor.state.tr.insertText(' ', 3));
    const accepted = editor.state.doc;
    const split = read();
    editor.view.dispatch(editor.state.tr.insertText('other ', 1));
    const blocked = editor.state.doc === accepted;
    editor.commands.undo();
    const undone = read();
    editor.commands.redo();
    return { initial, split, blocked, undone, redone: read(), reused: editor.state.doc.child(2500) === middle };
  });
  const initial = { chars: 44997, words: 10000, left: 1 };
  const split = { chars: 44998, words: 10001, left: 0 };
  expect(measurements).toEqual({ initial, split, undone: initial, redone: split, reused: true, blocked: true });
  await expect(page.locator('#first .ProseMirror p').first()).toHaveText('co de x');
});
