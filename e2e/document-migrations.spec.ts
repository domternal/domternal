import { expect, test } from '@playwright/test';
import type { migrateDocument } from '@domternal/core';

declare global {
  interface Window {
    __migrateDocument: typeof migrateDocument;
  }
}

for (const scenario of ['editing', 'veto']) {
  test(`opening an older schema respects plugin acceptance (${scenario})`, async ({ page }) => {
    await page.goto(`http://127.0.0.1:5793/content-integrity/?scenario=${scenario}`);
    await page.waitForFunction(() => !!window.__contentIntegrity);
    const result = await page.evaluate(() => {
      const { editor } = window.__contentIntegrity;
      const saved = { version: 1, doc: { type: 'doc', content: [
        { type: 'title', content: [{ type: 'text', text: 'Archived title' }] },
      ] } };
      const targetVersion = 2;
      const next = window.__migrateDocument(saved, editor.schema, {
        targetVersion,
        steps: { 1: doc => {
          const title = doc.content![0]!;
          title.type = 'heading';
          title.attrs = { level: 2 };
          return doc;
        } },
      });
      const accepted = editor.setContent(next.doc, false);
      const current = editor.getJSON();
      const issues: string[] = [];
      for (const input of [
        { ...next, version: 3 },
        { ...next, doc: { ...next.doc, marks: [{ type: 'bold' }] } },
        { version: 2, doc: { type: 'doc', content: [{ type: 'paragraph', attrs: { future: true } }] } },
        saved,
      ]) {
        try {
          window.__migrateDocument(input, editor.schema, { targetVersion });
        } catch (error) {
          issues.push((error as { code: string }).code);
        }
      }
      return { accepted, original: saved.doc.content[0]?.type, issues, current, live: editor.getJSON() };
    });
    expect(result.accepted).toBe(scenario === 'editing');
    expect(result.original).toBe('title');
    expect(result.issues).toEqual(['future-version', 'incompatible-document', 'incompatible-document', 'missing-step']);
    expect(result.live).toEqual(result.current);
    if (scenario === 'editing') await expect(page.locator('.ProseMirror h2')).toHaveText('Archived title');
    else await expect(page.locator('.ProseMirror')).toHaveText('Review');
  });
}
