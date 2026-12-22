/**
 * Markdown extension across all four demos: plain-text and highlighted-source
 * pastes convert to rich content, rich HTML stays untouched, and the
 * insertMarkdown / setMarkdownContent commands build rich structures.
 */
import { test } from './fixtures.js';
import { test as clipboardTest } from './native-clipboard.js';
import { expect, type Page } from '@playwright/test';
import type { Editor } from '@domternal/core';
import type { MarkdownStorage } from '@domternal/extension-markdown';
import { demoTargets, type DemoTarget } from './targets.js';

const README_MARKDOWN = [
  '# Clipboard README',
  '',
  'Install **Domternal** and follow the [guide](https://example.com/guide).',
  '',
  '## Features',
  '',
  '- Rich text editing',
  '- Markdown source paste',
  '',
  '| Package | Status |',
  '| --- | --- |',
  '| core | ready |',
  '',
  '```ts',
  'const ready = true;',
  'if (ready) {',
  '\tconsole.log("ready");',
  '}',
  '```',
  '',
].join('\n');

function escapeHTML(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

/** VS Code expands tabs and alternates regular/nonbreaking spaces in copied HTML. */
function sourceEditorLine(line: string): string {
  let column = 0;
  let nonbreaking = true;
  return Array.from(line, (character) => {
    const width = character === '\t' ? 4 - column % 4 : 1;
    column += width;
    if (character !== ' ' && character !== '\t') {
      nonbreaking = false;
      return character;
    }
    let spaces = '';
    for (let index = 0; index < width; index++) {
      spaces += nonbreaking ? '\u00a0' : ' ';
      nonbreaking = !nonbreaking;
    }
    return spaces;
  }).join('');
}

/** Model source-editor clipboard markup without adding semantic rich-text tags. */
function sourceHTML(text: string, lines: 'newlines' | 'divs' | 'br' = 'newlines'): string {
  const highlighted = text.split('\n').map((line) =>
    (lines === 'divs' ? sourceEditorLine(line) : line).split(/(\s+)/).filter(Boolean).map((token, index) =>
      `<span style="color: ${index % 2 === 0 ? '#569cd6' : '#d4d4d4'};">${escapeHTML(token)}</span>`,
    ).join(''),
  );
  const content = lines === 'divs'
    ? highlighted.map((line) => line ? `<div>${line}</div>` : '<br>').join('')
    : highlighted.join(lines === 'br' ? '<br>' : '\n');
  return '<meta charset="utf-8"><div style="color: #d4d4d4; background-color: #1e1e1e; '
    + `font-family: Consolas, monospace; white-space: pre;">${content}</div>`;
}

async function expectREADME(page: Page, target: DemoTarget): Promise<void> {
  const editor = page.locator(target.editorSelector);
  await expect(editor.locator('h1')).toHaveText('Clipboard README');
  await expect(editor.locator('h2')).toHaveText('Features');
  await expect(editor.locator('strong')).toHaveText('Domternal');
  await expect(editor.locator('a[href="https://example.com/guide"]')).toHaveText('guide');
  await expect(editor.locator('ul li')).toHaveText(['Rich text editing', 'Markdown source paste']);
  await expect(editor.locator('table th, table td')).toHaveText(['Package', 'Status', 'core', 'ready']);
  await expect.poll(() => editor.locator('pre code.language-ts').textContent()).toBe(
    'const ready = true;\nif (ready) {\n\tconsole.log("ready");\n}',
  );
}

async function goNotion(page: Page, target: DemoTarget): Promise<void> {
  await page.goto(target.baseURL + '/');
  await page.waitForSelector(target.notionToggle);
  await page.click(target.notionToggle);
  await page.waitForSelector(target.editorSelector);
  await page.waitForFunction(
    () => Boolean((window as unknown as Record<string, unknown>)['__DEMO_EDITOR__']),
    { timeout: 3000 },
  );
}

async function setContent(page: Page, html: string): Promise<void> {
  await page.evaluate((h) => {
    const ed = (window as unknown as Record<string, unknown>)['__DEMO_EDITOR__'] as
      | { setContent: (h: string, emit: boolean) => void; commands: { focus: () => void } }
      | undefined;
    ed?.setContent(h, false);
    ed?.commands.focus();
  }, html);
}

async function paste(
  page: Page,
  target: DemoTarget,
  flavors: { text: string; html?: string },
  options: { click?: boolean } = {},
): Promise<void> {
  if (options.click !== false) await page.click(target.editorSelector);
  await page.evaluate(
    ({ selector, text, html }) => {
      const el = document.querySelector(selector);
      if (!el) throw new Error('editor not found');
      const data = new DataTransfer();
      data.setData('text/plain', text);
      if (html !== undefined) data.setData('text/html', html);
      const event = new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true });
      // Firefox replaces constructor-supplied data with an empty clipboard object.
      if (event.clipboardData !== data) Object.defineProperty(event, 'clipboardData', { value: data });
      el.dispatchEvent(event);
    },
    { selector: target.editorSelector, text: flavors.text, html: flavors.html },
  );
  await page.waitForTimeout(150);
}

async function pastePlainText(page: Page, target: DemoTarget, text: string): Promise<void> {
  await paste(page, target, { text });
}

async function writeClipboard(page: Page, flavors: { text: string; html: string }): Promise<void> {
  await page.evaluate(async ({ text, html }) => {
    await navigator.clipboard.write([
      new ClipboardItem({
        'text/plain': new Blob([text], { type: 'text/plain' }),
        'text/html': new Blob([html], { type: 'text/html' }),
      }),
    ]);
  }, flavors);
}

/** Focus a known document position, the document end, or the entire document. */
async function focusEditor(page: Page, position: string | number = 'end'): Promise<void> {
  await page.evaluate((position) => {
    const ed = (window as unknown as Record<string, unknown>)['__DEMO_EDITOR__'] as
      | { commands: { focus: (position: string | number) => void } }
      | undefined;
    ed?.commands.focus(position);
  }, position);
}

function runCommand(page: Page, name: string, markdown: string): Promise<boolean> {
  return page.evaluate(
    ({ command, value }) => {
      const ed = (window as unknown as Record<string, unknown>)['__DEMO_EDITOR__'] as
        | { commands: Record<string, (md: string) => boolean> }
        | undefined;
      return ed ? ed.commands[command]?.(value) === true : false;
    },
    { command: name, value: markdown },
  );
}

function exportMarkdown(page: Page): Promise<string> {
  return page.evaluate(() => {
    const ed = (window as unknown as Record<string, unknown>)['__DEMO_EDITOR__'] as {
      state: { doc: unknown };
      storage: { markdown: { serializer: { serialize: (doc: unknown) => { markdown: string } } } };
    };
    return ed.storage.markdown.serializer.serialize(ed.state.doc).markdown;
  });
}

for (const target of demoTargets) {
  test.describe(`${target.name} - markdown extension`, () => {
    test.beforeEach(async ({ page }) => {
      await goNotion(page, target);
      await setContent(page, '<p></p>');
    });

    test('audit: exporting one table preserves its header and explicit left alignment', async ({ page }) => {
      const source = '| A | B |\n| :--- | --- |\n| x | y |';
      expect(await runCommand(page, 'setMarkdownContent', source + '\n\nOutside')).toBe(true);
      const result = await page.evaluate(() => {
        const ed = (window as unknown as { __DEMO_EDITOR__: Editor }).__DEMO_EDITOR__;
        const storage = ed.storage['markdown'] as MarkdownStorage;
        return storage.serializer!.serialize(ed.state.doc.child(0));
      });
      expect(result.markdown).toBe(source);
      expect(await runCommand(page, 'setMarkdownContent', result.markdown)).toBe(true);
      const editor = page.locator(target.editorSelector);
      await expect(editor.locator('table th')).toHaveText(['A', 'B']);
      await expect(editor.locator('table td')).toHaveText(['x', 'y']);
      await expect(editor).not.toContainText('Outside');
    });

    test('audit: a quote stays in the first list item across an export and import', async ({ page }) => {
      expect(await runCommand(page, 'setMarkdownContent', '- > Quote\n- Next')).toBe(true);
      expect(await runCommand(page, 'setMarkdownContent', await exportMarkdown(page))).toBe(true);
      const items = page.locator(target.editorSelector).locator('ul li');
      await expect(items).toHaveCount(2);
      await expect(items.first().locator('blockquote')).toHaveText('Quote');
      await expect(items.last()).toHaveText('Next');
    });

    test('audit: a multiline heading stays together and warns about its break', async ({ page }) => {
      await setContent(page, '<h2>First<br>Second</h2>');
      const result = await page.evaluate(() => {
        const ed = (window as unknown as { __DEMO_EDITOR__: Editor }).__DEMO_EDITOR__;
        const storage = ed.storage['markdown'] as MarkdownStorage;
        return storage.serializer!.serialize(ed.state.doc);
      });
      expect(result.warnings).toContainEqual(expect.objectContaining({ code: 'lossy-structure', nodeType: 'heading' }));
      expect(await runCommand(page, 'setMarkdownContent', result.markdown)).toBe(true);
      await expect(page.locator(target.editorSelector).locator('h2')).toHaveText('First Second');
    });

    test('audit: the configured parser keeps every heading in a long document', async ({ page }) => {
      const result = await page.evaluate(() => {
        const ed = (window as unknown as { __DEMO_EDITOR__: Editor }).__DEMO_EDITOR__;
        const storage = ed.storage['markdown'] as MarkdownStorage;
        const doc = storage.parser!.parse('# Title\n\n'.repeat(5000) + '## End');
        doc.check();
        return { count: doc.childCount, last: doc.lastChild?.type.name, text: doc.lastChild?.textContent };
      });
      expect(result).toEqual({ count: 5001, last: 'heading', text: 'End' });
    });

    test('integrity: code inside emphasis preserves later marks and literal code spaces', async ({ page }) => {
      const markdown = '**before `  npm  ` after** outside\n\n```ts\nconst x = 1;\n\n```';
      const editor = page.locator(target.editorSelector);
      const verify = async (): Promise<void> => {
        await expect(editor.locator('strong')).toHaveText(['before', 'after']);
        expect(await editor.locator('p code').textContent()).toBe(' npm ');
        expect(await editor.locator('pre code').textContent()).toBe('const x = 1;\n');
      };
      expect(await runCommand(page, 'setMarkdownContent', markdown)).toBe(true);
      await verify();
      const exported = await exportMarkdown(page);
      expect(await runCommand(page, 'setMarkdownContent', exported)).toBe(true);
      await verify();
    });

    test('integrity: heading hashes and a zero-based list survive export and import', async ({ page }) => {
      await setContent(page, '<h2>Topic ##</h2><ol start="0"><li>Zero</li><li>One</li></ol>');
      expect(await runCommand(page, 'setMarkdownContent', await exportMarkdown(page))).toBe(true);
      const editor = page.locator(target.editorSelector);
      await expect(editor.locator('h2')).toHaveText('Topic ##');
      await expect(editor.locator('ol')).toHaveAttribute('start', '0');
      await expect(editor.locator('ol li')).toHaveText(['Zero', 'One']);
    });

    test('integrity: image alternatives keep inline code and omit formatting delimiters', async ({ page }) => {
      const md = '![Install `npm` **here**](/image.png)';
      await page.route('**/image.png', route => route.fulfill({
        contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>',
      }));
      expect(await runCommand(page, 'setMarkdownContent', md)).toBe(true);
      const image = page.locator(target.editorSelector).locator('img[alt]');
      await expect(image).toHaveAttribute('alt', 'Install npm here');
      expect(await runCommand(page, 'setMarkdownContent', await exportMarkdown(page))).toBe(true);
      await expect(image).toHaveAttribute('alt', 'Install npm here');
    });

    test('integrity: pipe table export reports the forced header and keeps all cells', async ({ page }) => {
      await setContent(page, '<table><tr><td>A</td><td>B</td></tr><tr><td>C</td><td>D</td></tr></table>');
      const editor = page.locator(target.editorSelector);
      await expect(editor.locator('table td')).toHaveCount(4);
      const result = await page.evaluate(() => {
        const ed = (window as unknown as { __DEMO_EDITOR__: Editor }).__DEMO_EDITOR__;
        const storage = ed.storage['markdown'] as MarkdownStorage;
        return storage.serializer!.serialize(ed.state.doc);
      });
      const warnings = result.warnings.filter(item => item.code === 'lossy-structure' && item.nodeType === 'table');
      expect(warnings).toHaveLength(1);
      expect(await runCommand(page, 'setMarkdownContent', result.markdown)).toBe(true);
      await expect(editor.locator('table th')).toHaveText(['A', 'B']);
      await expect(editor.locator('table td')).toHaveText(['C', 'D']);
    });

    test('pasting markdown converts it to rich content', async ({ page }) => {
      await pastePlainText(page, target, '# Pasted title\n\n- alpha\n- beta\n\n> quoted');
      const editor = page.locator(target.editorSelector);
      await expect(editor.locator('h1')).toHaveText('Pasted title');
      await expect(editor.locator('ul li')).toHaveCount(2);
      await expect(editor.locator('blockquote')).toContainText('quoted');
    });

    for (const lines of ['divs', 'br'] as const) {
      test(`pasting highlighted Markdown source with ${lines} converts the README`, async ({ page }) => {
        await paste(page, target, { text: README_MARKDOWN, html: sourceHTML(README_MARKDOWN, lines) });
        await expectREADME(page, target);
      });
    }

    test('pasting plain prose stays plain', async ({ page }) => {
      await pastePlainText(page, target, 'just a plain sentence.');
      const editor = page.locator(target.editorSelector);
      await expect(editor.locator('p').first()).toContainText('just a plain sentence.');
      await expect(editor.locator('h1, ul, blockquote')).toHaveCount(0);
    });

    test('insertMarkdown builds rich structures including tables and task lists', async ({ page }) => {
      const ok = await runCommand(
        page,
        'insertMarkdown',
        '## From command\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\n- [x] done',
      );
      expect(ok).toBe(true);
      const editor = page.locator(target.editorSelector);
      await expect(editor.locator('h2')).toHaveText('From command');
      await expect(editor.locator('table th, table td')).toHaveCount(4);
      await expect(editor.locator('ul[data-type="taskList"] li')).toHaveCount(1);
    });

    test('insertMarkdown keeps a summary intact when blocks cannot fit', async ({ page }) => {
      await setContent(page, '<details><summary>Terms</summary><p>Keep this body</p></details>');
      await focusEditor(page, 4);
      const attempts = await page.evaluate(() => {
        const editor = (window as unknown as { __DEMO_EDITOR__: Editor }).__DEMO_EDITOR__;
        const before = editor.state.doc;
        const can = editor.can().insertMarkdown('# Head');
        const heading = editor.commands.insertMarkdown('# Head');
        const blocks = editor.commands.insertMarkdown('First\n\nSecond');
        return { can, heading, blocks, same: before.eq(editor.state.doc) };
      });
      expect(attempts).toEqual({ can: false, heading: false, blocks: false, same: true });
      expect(await runCommand(page, 'insertMarkdown', '**X**')).toBe(true);
      const editor = page.locator(target.editorSelector);
      await expect(editor.locator('summary')).toHaveText('TeXrms');
      await expect(editor.locator('summary strong')).toHaveText('X');
      await expect(editor.locator('[data-details-content] p')).toHaveText('Keep this body');
    });

    test('setMarkdownContent replaces the document', async ({ page }) => {
      const ok = await runCommand(page, 'setMarkdownContent', '1. first\n2. second');
      expect(ok).toBe(true);
      await expect(page.locator(target.editorSelector).locator('ol li')).toHaveCount(2);
    });

    test('pasting a code fence keeps the language', async ({ page }) => {
      await pastePlainText(page, target, '```ts\nconst a = 1;\n```');
      const editor = page.locator(target.editorSelector);
      await expect(editor.locator('pre code')).toContainText('const a = 1;');
      await expect(editor.locator('pre code.language-ts')).toHaveCount(1);
    });

    test('pasting inside a code block stays literal', async ({ page }) => {
      await setContent(page, '<pre><code>start</code></pre>');
      await page.click(`${target.editorSelector} pre code`);
      await paste(page, target, { text: '# not converted' }, { click: false });
      const editor = page.locator(target.editorSelector);
      await expect(editor.locator('pre code')).toContainText('# not converted');
      await expect(editor.locator('h1')).toHaveCount(0);
    });

    test('pasting highlighted Markdown source inside a code block stays literal', async ({ page }) => {
      await setContent(page, '<pre><code>start\n</code></pre>');
      await focusEditor(page, 7);
      await paste(page, target, { text: README_MARKDOWN, html: sourceHTML(README_MARKDOWN, 'divs') }, { click: false });
      const editor = page.locator(target.editorSelector);
      await expect.poll(() => editor.locator('pre code').textContent()).toBe('start\n' + README_MARKDOWN);
      await expect(editor.locator('h1, h2, ul, table')).toHaveCount(0);
    });

    test('pasting a bare URL still becomes a link, not markdown', async ({ page }) => {
      await pastePlainText(page, target, 'https://example.com/x');
      const editor = page.locator(target.editorSelector);
      await expect(editor.locator('a[href="https://example.com/x"]')).toHaveCount(1);
    });

    test('pastes with a rich HTML flavor are left to the default handling', async ({ page }) => {
      await paste(page, target, {
        text: '# md text',
        html: '<p><em>html wins</em></p>',
      });
      const editor = page.locator(target.editorSelector);
      await expect(editor.locator('em')).toContainText('html wins');
      await expect(editor.locator('h1')).toHaveCount(0);
    });

    test('rich HTML matching Markdown-looking plain text keeps its formatting', async ({ page }) => {
      await paste(page, target, {
        text: '# Keep this literal',
        html: '<p><strong># Keep</strong> <em>this literal</em></p>',
      });
      const editor = page.locator(target.editorSelector);
      await expect(editor.locator('p')).toHaveText('# Keep this literal');
      await expect(editor.locator('strong')).toHaveText('# Keep');
      await expect(editor.locator('em')).toHaveText('this literal');
      await expect(editor.locator('h1')).toHaveCount(0);
    });

    test('single-paragraph markdown pastes merge inline into existing text', async ({ page }) => {
      await setContent(page, '<p>keep:</p>');
      await focusEditor(page);
      await paste(page, target, { text: 'has **bold** inline' }, { click: false });
      const editor = page.locator(target.editorSelector);
      await expect(editor.locator('p')).toHaveCount(1);
      await expect(editor.locator('p strong')).toHaveText('bold');
      await expect(editor.locator('p')).toContainText('keep:has bold inline');
    });

    test('undo after a markdown paste restores the document in one step', async ({ page }) => {
      await pastePlainText(page, target, '# Undo me\n\n- a\n- b');
      const editor = page.locator(target.editorSelector);
      await expect(editor.locator('h1')).toHaveCount(1);
      await page.keyboard.press('ControlOrMeta+z');
      await expect(editor.locator('h1')).toHaveCount(0);
      await expect(editor.locator('ul li')).toHaveCount(0);
    });

    test('task items inserted from markdown are interactive', async ({ page }) => {
      const ok = await runCommand(page, 'insertMarkdown', '- [ ] todo item');
      expect(ok).toBe(true);
      const editor = page.locator(target.editorSelector);
      const item = editor.locator('li[data-type="taskItem"]');
      await expect(item).toHaveAttribute('data-checked', 'false');
      await item.locator('input[type="checkbox"]').click();
      await expect(item).toHaveAttribute('data-checked', 'true');
    });

    test('pasting math renders math nodes', async ({ page }) => {
      await pastePlainText(page, target, '$$\nx = 1\n$$\n\nInline $a^2$ too');
      const editor = page.locator(target.editorSelector);
      await expect(editor.locator('.dm-math-block')).toHaveCount(1);
      await expect(editor.locator('.dm-math-inline')).toHaveCount(1);
    });

    test('pasting a markdown list into an existing list keeps every item', async ({ page }) => {
      await setContent(page, '<ul><li><p>one</p></li></ul>');
      await focusEditor(page);
      await paste(page, target, { text: '- two\n- three' }, { click: false });
      const editor = page.locator(target.editorSelector);
      await expect(editor.locator('li')).toHaveCount(3);
      await expect(editor).toContainText('one');
      await expect(editor).toContainText('two');
      await expect(editor).toContainText('three');
    });

    test('the shared storage serializer round-trips the document', async ({ page }) => {
      const ok = await runCommand(page, 'setMarkdownContent', '## Title\n\n- [x] done\n- [ ] open');
      expect(ok).toBe(true);
      expect(await exportMarkdown(page)).toBe('## Title\n\n- [x] done\n- [ ] open');
    });

    test('export and reimport keep adjacent lists, checked tasks and numbering separate', async ({ page }) => {
      const source = '- [x] Done\n- [ ] Later\n\n* Note\n\n+ [ ] Review\n\n1. First\n\n5) Fifth';
      expect(await runCommand(page, 'setMarkdownContent', source)).toBe(true);
      const markdown = await exportMarkdown(page);
      await setContent(page, '<p></p>');
      expect(await runCommand(page, 'setMarkdownContent', markdown)).toBe(true);
      const editor = page.locator(target.editorSelector);
      await expect(editor.locator('ul[data-type="taskList"]')).toHaveCount(2);
      const tasks = editor.locator('li[data-type="taskItem"]');
      await expect(tasks).toHaveText(['Done', 'Later', 'Review']);
      await expect(tasks.first()).toHaveAttribute('data-checked', 'true');
      await expect(tasks.last()).toHaveAttribute('data-checked', 'false');
      await expect(editor.locator('ul:not([data-type="taskList"]) li')).toHaveText('Note');
      await expect(editor.locator('ol')).toHaveCount(2);
      await expect(editor.locator('ol').last()).toHaveAttribute('start', '5');
    });

    test('a pipe table preserves literal backslashes in code, text and LaTeX', async ({ page }) => {
      const norm = '\\|x\\|';
      await setContent(page,
        '<table><tr><th>Text</th><th>Code</th><th>Math</th><th>Last</th></tr>' +
        `<tr><td>${norm}</td><td><code>${norm}</code></td>` +
        `<td><span data-type="math-inline" data-latex="${norm}"></span></td><td>end</td></tr></table>`,
      );
      const markdown = await exportMarkdown(page);
      await setContent(page, '<p></p>');
      expect(await runCommand(page, 'setMarkdownContent', markdown)).toBe(true);
      const cells = page.locator(target.editorSelector).locator('table td');
      await expect(cells).toHaveCount(4);
      await expect(cells.first()).toHaveText(norm);
      await expect(cells.nth(1).locator('code')).toHaveText(norm);
      await expect(cells.nth(2).locator('.dm-math-inline')).toHaveCount(1);
      await expect(cells.last()).toHaveText('end');
      const latex = await page.evaluate(() => {
        const editor = (window as unknown as { __DEMO_EDITOR__: Editor }).__DEMO_EDITOR__;
        const sources: string[] = [];
        editor.state.doc.descendants(node => {
          if (node.type.name === 'mathInline') sources.push(String(node.attrs['latex']));
        });
        return sources;
      });
      expect(latex).toEqual([norm]);
    });

    test('export and reimport keep URL punctuation, signs and line breaks literal', async ({ page }) => {
      const href = 'https://example.org/~me/_ping?x=$no';
      await setContent(page,
        `<p><a href="${href}">${href}</a></p>` +
        '<p>1) Balance<br>- 250 €</p><p>Notes<br>===</p><p>Age<br>&gt; 18</p>',
      );
      const markdown = await exportMarkdown(page);
      await setContent(page, '<p></p>');
      expect(await runCommand(page, 'setMarkdownContent', markdown)).toBe(true);
      const editor = page.locator(target.editorSelector);
      await expect(editor.locator('a')).toHaveAttribute('href', href);
      await expect(editor.locator('a')).toHaveText(href);
      await expect(editor.locator('ol, ul, h1, h2, blockquote')).toHaveCount(0);
      await expect(editor.locator('p br:not(.ProseMirror-trailingBreak)')).toHaveCount(3);
      await expect(editor.locator('p')).toHaveText([href, '1) Balance- 250 €', 'Notes===', 'Age> 18']);
    });
  });
}

clipboardTest.describe('native Markdown clipboard', () => {

  for (const target of demoTargets) {
    clipboardTest.describe(`${target.name} - markdown clipboard`, () => {
      clipboardTest.beforeEach(async ({ page, context, browserName }) => {
        clipboardTest.skip(browserName !== 'chromium', 'Native ClipboardItem permissions are Chromium-only.');
        await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: target.baseURL });
        await goNotion(page, target);
        await setContent(page, '<p></p>');
      });

      clipboardTest('pasting a source-editor README through the browser clipboard converts and undoes in one step', async ({ page }) => {
        await writeClipboard(page, { text: README_MARKDOWN, html: sourceHTML(README_MARKDOWN, 'divs') });
        await focusEditor(page);
        await page.keyboard.press('ControlOrMeta+v');
        await expectREADME(page, target);

        await page.keyboard.press('ControlOrMeta+z');
        const editor = page.locator(target.editorSelector);
        await expect(editor.locator('h1, h2, ul, table, pre')).toHaveCount(0);
        await expect(editor).toHaveText('');
      });

      clipboardTest('a code block copied from the editor is not reparsed as Markdown', async ({ page }) => {
        const code = '# Keep as code\n\n- literal list';
        await setContent(page, `<pre><code class="language-markdown">${escapeHTML(code)}</code></pre>`);
        await focusEditor(page, 'all');
        await page.keyboard.press('ControlOrMeta+c');
        const copiedHTML = await page.evaluate(async () => {
          for (const item of await navigator.clipboard.read()) {
            if (item.types.includes('text/html')) return (await item.getType('text/html')).text();
          }
          throw new Error('The editor copy did not put HTML on the clipboard');
        });
        expect(copiedHTML).toContain('data-pm-slice');
        expect(copiedHTML).toContain('<pre');

        await setContent(page, '<p></p>');
        await focusEditor(page);
        await page.keyboard.press('ControlOrMeta+v');
        const editor = page.locator(target.editorSelector);
        await expect(editor.locator('pre code.language-markdown')).toHaveText(code);
        await expect(editor.locator('h1, ul')).toHaveCount(0);
      });
    });
  }
});
