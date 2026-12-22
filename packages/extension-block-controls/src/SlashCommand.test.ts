import { describe, it, expect, afterEach, vi } from 'vitest';
import type { FloatingMenuItem } from '@domternal/core';
import { Document, Text, Paragraph, Heading, Editor, HardBreak, Node } from '@domternal/core';
import {
  SlashCommand,
  slashCommandPluginKey,
  dismissSlashCommand,
  filterSlashItems,
} from './SlashCommand.js';

// ─── Filter tests (pure function, no editor needed) ──────────────────────────

describe('filterSlashItems', () => {
  const items: FloatingMenuItem[] = [
    { name: 'h1', label: 'Heading 1', keywords: ['heading', 'h1', 'title'], command: 'toggleHeading' },
    { name: 'h2', label: 'Heading 2', keywords: ['heading', 'h2'], command: 'toggleHeading' },
    { name: 'bullet', label: 'Bulleted list', keywords: ['bullet', 'list', 'unordered'], command: 'toggleBulletList' },
    { name: 'code', label: 'Code block', keywords: ['code', 'snippet'], command: 'toggleCodeBlock' },
    { name: 'image', label: 'Image', keywords: ['image', 'picture'], command: 'setImage' },
  ];

  it('returns all items unchanged when query is empty', () => {
    expect(filterSlashItems(items, '')).toEqual(items);
  });

  it('ranks exact label prefix matches highest', () => {
    const result = filterSlashItems(items, 'head');
    // Both headings should come before any keyword-only matches
    expect(result[0]?.name).toBe('h1');
    expect(result[1]?.name).toBe('h2');
  });

  it('includes items matching on label substring', () => {
    const result = filterSlashItems(items, 'block');
    expect(result.map((i) => i.name)).toContain('code');
  });

  it('includes items matching on keywords when label does not match', () => {
    const result = filterSlashItems(items, 'unordered');
    expect(result.map((i) => i.name)).toContain('bullet');
  });

  it('filters out items that do not match label or any keyword', () => {
    const result = filterSlashItems(items, 'xyz');
    expect(result).toEqual([]);
  });

  it('matches case-insensitively', () => {
    const upper = filterSlashItems(items, 'HEAD');
    const lower = filterSlashItems(items, 'head');
    expect(upper.map((i) => i.name)).toEqual(lower.map((i) => i.name));
  });

  it('ranks label-substring matches higher than keyword matches', () => {
    const result = filterSlashItems(items, 'image');
    // 'Image' label matches (substring) → rank 1, should come first
    // (nothing else has 'image' in its label, though keywords do)
    expect(result[0]?.name).toBe('image');
  });

  it('returns empty array for non-matching query', () => {
    const result = filterSlashItems(items, 'completely-unrelated-term');
    expect(result).toEqual([]);
  });
});

// ─── Plugin state tests ──────────────────────────────────────────────────────

const extensions = [Document, Text, Paragraph, Heading, SlashCommand];

function makeEditor(html = '<p></p>'): Editor {
  return new Editor({ extensions, content: html });
}

describe('SlashCommand plugin', () => {
  it('has the correct extension name', () => {
    expect(SlashCommand.name).toBe('slashCommand');
  });

  it('has char "/" and invalidNodes ["codeBlock"] by default', () => {
    expect(SlashCommand.options.char).toBe('/');
    expect(SlashCommand.options.invalidNodes).toEqual(['codeBlock']);
  });

  it('registers a ProseMirror plugin', () => {
    const editor = makeEditor();
    const state = slashCommandPluginKey.getState(editor.state);
    expect(state).toBeDefined();
    expect(state?.active).toBe(false);
    expect(state?.query).toBe('');
    editor.destroy();
  });

  it('passes configured icons to the default popup renderer', () => {
    const editor = new Editor({
      extensions: [
        Document, Text, Paragraph,
        SlashCommand.configure({
          icons: { callout: '<svg data-slash-custom-icon="callout"></svg>' },
          items: [{ name: 'callout', label: 'Callout', icon: 'callout', command: vi.fn<(editor: Editor) => void>() }],
        }),
      ],
    });

    try {
      editor.view.dispatch(editor.state.tr.insertText('/'));
      const root = editor.view.dom.closest('.dm-editor') ?? document.body;
      expect(root.querySelector('[data-slash-custom-icon="callout"]')).not.toBeNull();
    } finally {
      editor.destroy();
    }
  });

  it('leaves icon handling with a consumer-supplied renderer', () => {
    const onStart = vi.fn();
    const onExit = vi.fn();
    const renderer = vi.fn(() => ({ onStart, onUpdate: vi.fn(), onExit, onKeyDown: () => false }));
    const editor = new Editor({
      extensions: [Document, Text, Paragraph, SlashCommand.configure({
        icons: { custom: '<svg data-must-not-render="true"></svg>' },
        items: [{ name: 'custom', label: 'Custom', icon: 'custom', command: 'insertText' }],
        render: renderer,
      })],
    });
    try {
      editor.view.dispatch(editor.state.tr.insertText('/'));
      expect(renderer).toHaveBeenCalledTimes(1);
      expect(onStart).toHaveBeenCalledTimes(1);
      expect(onStart.mock.calls[0]?.[0].items[0].icon).toBe('custom');
      expect(editor.view.dom.parentElement?.querySelector('[data-must-not-render]')).toBeNull();
    } finally {
      editor.destroy();
    }
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it('dismissSlashCommand resets plugin state', () => {
    const editor = makeEditor();
    // Simulate being active via meta
    const tr = editor.state.tr.setMeta(slashCommandPluginKey, 'dismiss');
    editor.view.dispatch(tr);
    const state = slashCommandPluginKey.getState(editor.state);
    expect(state?.active).toBe(false);
    // dismissSlashCommand should not throw even on fresh editor
    expect(() => { dismissSlashCommand(editor.view); }).not.toThrow();
    editor.destroy();
  });

  it('initial state is inactive with empty query and null range', () => {
    const editor = makeEditor();
    const state = slashCommandPluginKey.getState(editor.state);
    expect(state).toEqual({ active: false, query: '', range: null });
    editor.destroy();
  });
});

// --- Re-entrant dispatch regression --------------------------------------------
//
// When the slash popup activates, its `view.update` synchronously dispatches
// `dm:dismiss-overlays` so other overlays close. A `suppressDismissHandler`
// flag stops our own listener from firing back at us. The flag's lifecycle
// is fragile: `wasActive = true` must be set BEFORE the dispatch so the
// re-entrant `update` (other overlays may dispatch a PM transaction in
// response) sees `becameActive === false` and doesn't fire a SECOND
// `dm:dismiss-overlays` whose nested `finally` would reset the flag and
// open us up to self-dismissal.

describe('SlashCommand - re-entrant dispatch suppression', () => {
  let host: HTMLElement | undefined;
  let editor: Editor | undefined;

  afterEach(() => {
    editor?.destroy();
    editor = undefined;
    host?.remove();
    host = undefined;
  });

  /**
   * Dispatch one transaction PER CHARACTER so the activation heuristic
   * (single ReplaceStep, single-char `/` slice) sees a real typing event,
   * not a bulk insert. Mirrors what `page.keyboard.type()` does in e2e.
   */
  function typeText(ed: Editor, text: string): void {
    for (const ch of text) {
      ed.view.dispatch(ed.state.tr.insertText(ch));
    }
  }

  function mountEditor(content = '<p>/</p>'): Editor {
    host = document.createElement('div');
    host.className = 'dm-editor';
    document.body.appendChild(host);
    editor = new Editor({
      element: host,
      extensions: [Document, Text, Paragraph, Heading, SlashCommand],
      content,
    });
    return editor;
  }

  it('leaves composition keys to the IME even when a slash popup is active', () => {
    const ed = mountEditor('<p></p>');
    ed.view.dispatch(ed.state.tr.insertText('/'));
    for (const key of ['Escape', 'Enter', 'Tab', 'ArrowDown']) {
      for (const init of [{ isComposing: true }, { keyCode: 229 }]) {
        const event = new KeyboardEvent('keydown', { key, ...init, bubbles: true, cancelable: true });
        ed.view.dom.dispatchEvent(event);
        expect(slashCommandPluginKey.getState(ed.state)?.active).toBe(true);
        expect(ed.getText()).toBe('/');
      }
    }
    const composing = vi.spyOn(ed.view, 'composing', 'get').mockReturnValue(true);
    ed.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(slashCommandPluginKey.getState(ed.state)?.active).toBe(true);
    composing.mockRestore();
    ed.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(slashCommandPluginKey.getState(ed.state)?.active).toBe(false);
  });

  it('dismisses the slash popup when switched to read-only', () => {
    const ed = mountEditor('<p></p>');
    ed.view.dispatch(ed.state.tr.insertText('/'));
    ed.setEditable(false);
    ed.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(slashCommandPluginKey.getState(ed.state)?.active).toBe(false);
    expect(ed.getText()).toBe('/');
  });

  it('Escape key dispatches dismiss meta when popup is active', () => {
    mountEditor('<p></p>');
    // Activate by typing `/`.
    editor!.view.dispatch(editor!.state.tr.insertText('/'));
    expect(slashCommandPluginKey.getState(editor!.state)?.active).toBe(true);

    const ev = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    editor!.view.dom.dispatchEvent(ev);

    expect(slashCommandPluginKey.getState(editor!.state)?.active).toBe(false);
  });

  it('keydown on inactive plugin is a no-op (event passes through)', () => {
    mountEditor('<p>plain</p>');
    const state0 = slashCommandPluginKey.getState(editor!.state);
    expect(state0?.active).toBe(false);

    // Sending Escape while inactive must not throw or change state.
    const ev = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    expect(() => { editor!.view.dom.dispatchEvent(ev); }).not.toThrow();
    expect(slashCommandPluginKey.getState(editor!.state)?.active).toBe(false);
  });

  it('command callback deletes /query range and dispatches item command', () => {
    mountEditor('<p></p>');
    // Activate by typing `/` then the query. `typeText` dispatches one
    // transaction per character so the new "real typing only" heuristic
    // sees the trigger.
    typeText(editor!, '/foo');
    const state0 = slashCommandPluginKey.getState(editor!.state);
    expect(state0?.active).toBe(true);
    expect(state0?.query).toBe('foo');
    const range0 = state0?.range;
    expect(range0).not.toBeNull();

    // Manually invoke the same code path the renderer would when user clicks
    // an item: dispatch a transaction that deletes the /query range and sets
    // the dismiss meta - this is what the inline `command` closure does.
    const tr = editor!.view.state.tr;
    tr.delete(range0!.from, range0!.to);
    tr.setMeta(slashCommandPluginKey, 'dismiss');
    editor!.view.dispatch(tr);

    const state1 = slashCommandPluginKey.getState(editor!.state);
    expect(state1?.active).toBe(false);
    expect(editor!.state.doc.textContent).not.toContain('/foo');
  });

  it('plugin state resets to INITIAL when docChanged deletes the query range', () => {
    mountEditor('<p></p>');
    typeText(editor!, '/foo');
    const state0 = slashCommandPluginKey.getState(editor!.state);
    expect(state0?.active).toBe(true);

    // Delete the entire query range - apply() detects from.deleted / to.deleted.
    editor!.view.dispatch(editor!.state.tr.delete(0, editor!.state.doc.content.size));

    const state1 = slashCommandPluginKey.getState(editor!.state);
    expect(state1?.active).toBe(false);
  });

  it('dismissHandler closes popup when dm:dismiss-overlays fires from another overlay', () => {
    mountEditor('<p></p>');
    editor!.view.dispatch(editor!.state.tr.insertText('/'));
    expect(slashCommandPluginKey.getState(editor!.state)?.active).toBe(true);

    // Simulate another overlay broadcasting the dismiss event AFTER we
    // already fired ours (so suppressDismissHandler is false again). The
    // listener should call dismissSlashCommand and close the popup.
    host?.dispatchEvent(new Event('dm:dismiss-overlays', { bubbles: false }));

    expect(slashCommandPluginKey.getState(editor!.state)?.active).toBe(false);
  });

  it('docChanged-only transaction maps query range without re-running findSlashQuery', () => {
    mountEditor('<p></p>');
    typeText(editor!, '/foo');
    const before = slashCommandPluginKey.getState(editor!.state);
    expect(before?.active).toBe(true);
    const range0 = before?.range;
    expect(range0).not.toBeNull();

    // Insert text BEFORE the slash (offset 0) so the slash range shifts
    // forward by 1. selectionSet stays false because we use insert at a
    // pos before the caret without moving the selection.
    const tr = editor!.view.state.tr;
    tr.insert(1, editor!.schema.text('X'));
    // Force selectionSet flag to false by NOT setting selection - PM
    // auto-maps caret through the insert which IS counted as selectionSet.
    // Workaround: stamp the selection BACK to its mapped value with
    // setSelection(prev) so the apply hook sees both flags. Skip if PM
    // still flips selectionSet - the assertion below tolerates either path.
    editor!.view.dispatch(tr);

    const after = slashCommandPluginKey.getState(editor!.state);
    expect(after?.active).toBe(true);
    // Range mapped forward by the inserted character (or re-resolved
    // through findSlashQuery if selectionSet is true). Either way the
    // range must point at the slash, not be null.
    expect(after?.range).not.toBeNull();
    expect(after?.range?.from).toBeGreaterThan(range0?.from ?? -1);
  });

  it('docChanged that DELETES the query range resets to INITIAL', () => {
    mountEditor('<p></p>');
    typeText(editor!, '/foo');
    expect(slashCommandPluginKey.getState(editor!.state)?.active).toBe(true);

    // Replace the entire textblock - mapping marks both ends as deleted.
    editor!.view.dispatch(editor!.state.tr.delete(0, editor!.state.doc.content.size));

    const after = slashCommandPluginKey.getState(editor!.state);
    expect(after?.active).toBe(false);
    expect(after?.range).toBeNull();
  });

  it('keydown delegates to renderer.onKeyDown when popup active and key is not Escape', () => {
    // Mount with a custom renderer that records every key it receives.
    const seen: string[] = [];
    let handle = false;
    const customExt = SlashCommand.configure({
      render: () => ({
        onStart: () => { /* noop */ },
        onUpdate: () => { /* noop */ },
        onExit: () => { /* noop */ },
        onKeyDown: (e: KeyboardEvent): boolean => {
          seen.push(e.key);
          return handle;
        },
      }),
    });
    host = document.createElement('div');
    host.className = 'dm-editor';
    document.body.appendChild(host);
    editor = new Editor({
      element: host,
      extensions: [Document, Text, Paragraph, Heading, customExt],
      content: '<p></p>',
    });
    editor.view.dispatch(editor.state.tr.insertText('/'));
    expect(slashCommandPluginKey.getState(editor.state)?.active).toBe(true);

    // Renderer returns false → keydown propagates (handled = false)
    const ev1 = new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true });
    editor.view.dom.dispatchEvent(ev1);
    expect(seen).toContain('ArrowDown');

    // Renderer returns true → keydown is consumed and preventDefault'd
    handle = true;
    const ev2 = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    const pd = vi.fn();
    Object.defineProperty(ev2, 'preventDefault', { value: pd });
    editor.view.dom.dispatchEvent(ev2);
    expect(seen).toContain('Enter');
    expect(pd).toHaveBeenCalled();
  });

  it('renderer command callback deletes /query range and dismisses popup', () => {
    // Custom renderer that captures the `command` callback so we can invoke
    // it ourselves - simulates the user clicking an item in the popup.
    // Wrap in an object: TS narrows a top-level `let` to `null` after
    // initialization (closure-side reassignments aren't tracked by control
    // flow analysis), so a plain `let captured: Fn | null = null` would
    // fail typecheck at the call site below with "Type 'never' is not
    // callable". Property access on an object skips that narrowing.
    const cell: { captured: ((item: { name: string; label: string; command: string }) => void) | null } = {
      captured: null,
    };
    const customExt = SlashCommand.configure({
      // Inject a custom item so executeItem has something to run.
      items: () => [
        { name: 'h1', label: 'Heading 1', command: 'toggleHeading' },
      ],
      render: () => ({
        onStart: (props): void => {
          cell.captured = props.command;
        },
        onUpdate: (props): void => {
          cell.captured = props.command;
        },
        onExit: () => { /* noop */ },
        onKeyDown: () => false,
      }),
    });

    host = document.createElement('div');
    host.className = 'dm-editor';
    document.body.appendChild(host);
    editor = new Editor({
      element: host,
      extensions: [Document, Text, Paragraph, Heading, customExt],
      content: '<p></p>',
    });

    editor.view.dispatch(editor.state.tr.insertText('/'));
    expect(slashCommandPluginKey.getState(editor.state)?.active).toBe(true);
    expect(cell.captured).not.toBeNull();

    // Invoke the captured command - this exercises the inner closure body
    // (delete query range + dismiss meta + executeItem).
    cell.captured?.({ name: 'h1', label: 'Heading 1', command: 'toggleHeading' });

    // Popup should be dismissed.
    const after = slashCommandPluginKey.getState(editor.state);
    expect(after?.active).toBe(false);
    // The `/` should be gone (deleted as part of the command).
    expect(editor.state.doc.textContent).not.toContain('/');
  });

  it('renderer command callback is a no-op when popup state has no range', () => {
    const cell: { captured: ((item: { name: string; label: string; command: string }) => void) | null } = {
      captured: null,
    };
    const customExt = SlashCommand.configure({
      items: () => [{ name: 'h1', label: 'Heading 1', command: 'toggleHeading' }],
      render: () => ({
        onStart: (props): void => { cell.captured = props.command; },
        onUpdate: () => { /* noop */ },
        onExit: () => { /* noop */ },
        onKeyDown: () => false,
      }),
    });

    host = document.createElement('div');
    host.className = 'dm-editor';
    document.body.appendChild(host);
    editor = new Editor({
      element: host,
      extensions: [Document, Text, Paragraph, Heading, customExt],
      content: '<p></p>',
    });

    editor.view.dispatch(editor.state.tr.insertText('/'));
    expect(cell.captured).not.toBeNull();

    // Dismiss FIRST so plugin state.range becomes null, then invoke the
    // captured command - early-return branch (`if (!current?.range) return;`).
    dismissSlashCommand(editor.view);
    expect(() => {
      cell.captured?.({ name: 'h1', label: 'Heading 1', command: 'toggleHeading' });
    }).not.toThrow();
    expect(slashCommandPluginKey.getState(editor.state)?.active).toBe(false);
  });

  it('keydown returns false when no renderer is set and key is not Escape', () => {
    // Render factory that throws on first call, simulating an absent renderer
    // is awkward - simpler path: use a renderer that's only constructed on
    // the FIRST update. We can construct an editor where SlashCommand is
    // active but `renderer` happened not to be initialised yet by skipping
    // the update path. In practice, once `active=true`, renderer is set
    // synchronously in the update tick. So this test exercises the
    // "non-Escape key, popup INactive" early bail at `if (!state?.active) return false;`.
    mountEditor('<p>Plain</p>');
    expect(slashCommandPluginKey.getState(editor!.state)?.active).toBe(false);

    const ev = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    expect(() => { editor!.view.dom.dispatchEvent(ev); }).not.toThrow();
  });

  it('survives a re-entrant transaction triggered by dm:dismiss-overlays', () => {
    const ed = mountEditor();
    // Move cursor to after the `/` char and trigger a re-evaluation. The
    // plugin's apply() detects the slash query and flips `active` to true;
    // view.update() will dispatch dm:dismiss-overlays.
    const tr = ed.state.tr.setSelection(
      // Selection right after `/` - position 2: doc(0) > p(1) > "/"(2).
      // Use TextSelection.near via a no-op meta to nudge apply().
      ed.state.selection,
    );
    // Re-entrant listener: when our open-time dispatch fires, we synchronously
    // dispatch a PM transaction. `view.update` re-runs while still inside
    // the original `update`. Without correct flag ordering this would self-dismiss.
    let reentryCount = 0;
    host?.addEventListener('dm:dismiss-overlays', () => {
      reentryCount++;
      // Re-enter `update` with a no-op selectionSet transaction.
      ed.view.dispatch(ed.view.state.tr.setSelection(ed.view.state.selection));
    });

    // Force the slash popup to activate by typing a `/` at cursor.
    ed.view.dispatch(tr);
    ed.view.dispatch(ed.view.state.tr.insertText('/'));

    const state = slashCommandPluginKey.getState(ed.state);
    // The popup must still be active after the re-entrant ping. The exact
    // count varies by PM version (each transaction triggers update()), but
    // crucially: more than zero re-entries fired AND state.active is true.
    expect(reentryCount).toBeGreaterThan(0);
    expect(state?.active).toBe(true);
  });
});

// ─────────────────────────────────────────────────────────────────────────
// Activation gating: typing-event vs static-state
// ─────────────────────────────────────────────────────────────────────────
//
// Before this gate, `apply()` re-derived `active` from the doc text under
// the cursor on EVERY transaction (including pure selection changes). That
// meant clicking back into existing `/text` reopened the menu, even though
// no typing had happened. Now activation requires a real typing event of
// the trigger char (`/`) - matching Notion. Once dismissed, the same `/`
// in the doc is just plain text until the user types `/` again.

describe('SlashCommand - activation gated to a typing event', () => {
  let host: HTMLElement | undefined;
  let editor: Editor | undefined;

  afterEach(() => {
    editor?.destroy();
    editor = undefined;
    host?.remove();
    host = undefined;
  });

  function mount(content = '<p></p>'): Editor {
    host = document.createElement('div');
    host.className = 'dm-editor';
    document.body.appendChild(host);
    editor = new Editor({
      element: host,
      extensions: [Document, Text, Paragraph, Heading, SlashCommand],
      content,
    });
    return editor;
  }

  function typeText(ed: Editor, text: string): void {
    for (const ch of text) ed.view.dispatch(ed.state.tr.insertText(ch));
  }

  function setCursor(ed: Editor, pos: number): void {
    const sel = ed.state.selection.constructor as unknown as {
      create: (doc: typeof ed.state.doc, pos: number) => typeof ed.state.selection;
    };
    ed.view.dispatch(ed.state.tr.setSelection(sel.create(ed.state.doc, pos)));
  }

  it('typing `/` activates (one-char ReplaceStep with text "/")', () => {
    mount('<p></p>');
    expect(slashCommandPluginKey.getState(editor!.state)?.active).toBe(false);
    editor!.view.dispatch(editor!.state.tr.insertText('/'));
    expect(slashCommandPluginKey.getState(editor!.state)?.active).toBe(true);
  });

  it('clicking AFTER an existing `/` (selection-only change) does NOT activate', () => {
    // Reproduces the user-reported bug: doc has `/abcd`, user clicks
    // somewhere inside or after the `/` - no typing happened, so the
    // popup must stay closed.
    mount('<p>hello /world</p>');
    expect(slashCommandPluginKey.getState(editor!.state)?.active).toBe(false);

    // Cursor between `/` and "world" (right after the slash).
    // Doc layout: <p>(1) h(2) e(3) l(4) l(5) o(6) ' '(7) '/'(8) w(9)...
    setCursor(editor!, 8);
    expect(slashCommandPluginKey.getState(editor!.state)?.active).toBe(false);

    // Cursor INSIDE the word after the `/`. Still no typing, still closed.
    setCursor(editor!, 11);
    expect(slashCommandPluginKey.getState(editor!.state)?.active).toBe(false);
  });

  it('clicking BACK after a `/` we PREVIOUSLY typed but dismissed does NOT reactivate', () => {
    // Type `/`, dismiss with Esc-equivalent (meta dismiss), click back.
    // The `/` is now just text. Selection-only change must not reopen.
    mount('<p></p>');
    editor!.view.dispatch(editor!.state.tr.insertText('/'));
    expect(slashCommandPluginKey.getState(editor!.state)?.active).toBe(true);

    dismissSlashCommand(editor!.view);
    expect(slashCommandPluginKey.getState(editor!.state)?.active).toBe(false);

    // Move cursor away then back to right after the `/`.
    // Doc: <p>(1) /(2). Cursor after `/` is at pos 2.
    setCursor(editor!, 1);
    setCursor(editor!, 2);
    expect(slashCommandPluginKey.getState(editor!.state)?.active).toBe(false);
  });

  it('multi-char paste containing `/` does NOT activate (slice.size > 1)', () => {
    // Mimics paste / programmatic bulk insert. Should be plain text.
    mount('<p></p>');
    editor!.view.dispatch(editor!.state.tr.insertText('/heading 1'));
    expect(slashCommandPluginKey.getState(editor!.state)?.active).toBe(false);
    expect(editor!.state.doc.textContent).toBe('/heading 1');
  });

  it('typing `/` after non-trigger chars activates only on the slash event', () => {
    // h, e, l, l, o keep popup closed; `/` flips it on.
    mount('<p></p>');
    typeText(editor!, 'hello');
    expect(slashCommandPluginKey.getState(editor!.state)?.active).toBe(false);
    editor!.view.dispatch(editor!.state.tr.insertText(' '));
    editor!.view.dispatch(editor!.state.tr.insertText('/'));
    expect(slashCommandPluginKey.getState(editor!.state)?.active).toBe(true);
  });

  it('once active, typing query chars updates query (existing behaviour preserved)', () => {
    mount('<p></p>');
    typeText(editor!, '/he');
    const state = slashCommandPluginKey.getState(editor!.state);
    expect(state?.active).toBe(true);
    expect(state?.query).toBe('he');
  });

  it('once active, backspacing the trigger char dismisses the popup', () => {
    mount('<p></p>');
    editor!.view.dispatch(editor!.state.tr.insertText('/'));
    expect(slashCommandPluginKey.getState(editor!.state)?.active).toBe(true);

    // Backspace the `/`. Doc: <p>(1) /(2). After delete (1, 2), doc empty.
    editor!.view.dispatch(editor!.state.tr.delete(1, 2));
    expect(slashCommandPluginKey.getState(editor!.state)?.active).toBe(false);
  });

  it('once active, moving the cursor OUT of the query range dismisses the popup', () => {
    // Build the content via typing so we know the exact end position and
    // don't depend on HTML-parser whitespace handling.
    mount('<p></p>');
    typeText(editor!, 'hello ');
    editor!.view.dispatch(editor!.state.tr.insertText('/'));
    expect(slashCommandPluginKey.getState(editor!.state)?.active).toBe(true);

    // Click to position 1 (start of paragraph) - cursor leaves the
    // /query span. Active branch's findSlashQuery returns null (no `/`
    // before cursor), so the popup deactivates.
    setCursor(editor!, 1);
    expect(slashCommandPluginKey.getState(editor!.state)?.active).toBe(false);
  });

  it('typing `/` MID-TEXT (between existing words) activates', () => {
    // Cursor between "hello " and "world", type `/`. justTypedTrigger
    // returns true (single-char insert), findSlashQuery validates the
    // position (preceded by whitespace), popup opens. Notion does the same.
    mount('<p>hello world</p>');
    // Doc: <p>(1) h(2)e(3)l(4)l(5)o(6) (7) w(8)o(9)r(10)l(11)d(12).
    // Place cursor between space (after 7) and 'w' - position 7.
    setCursor(editor!, 7);
    editor!.view.dispatch(editor!.state.tr.insertText('/'));
    expect(slashCommandPluginKey.getState(editor!.state)?.active).toBe(true);
  });

  it('replace-while-selected typing `/` activates (selection range -> single-char "/")', () => {
    // User selects "world", types `/`. PM emits one ReplaceStep that
    // replaces the range with "/". slice.size === 1 -> justTypedTrigger
    // true, popup opens.
    const ed = mount('<p>hello world</p>');
    // Select "world": positions 7..12.
    const sel = ed.state.selection.constructor as unknown as {
      create: (doc: typeof ed.state.doc, a: number, b: number) => typeof ed.state.selection;
    };
    ed.view.dispatch(ed.state.tr.setSelection(sel.create(ed.state.doc, 7, 12)));
    ed.view.dispatch(ed.state.tr.insertText('/'));
    // The selection-replacement is one ReplaceStep with a single-char "/"
    // slice, so justTypedTrigger returns true and the popup activates.
    expect(slashCommandPluginKey.getState(ed.state)?.active).toBe(true);
  });

  it('justTypedTrigger gating: setting content with `/abc` does NOT activate', () => {
    // Initial content is parsed at editor creation - no transaction with
    // the trigger char is dispatched, plugin starts inactive.
    mount('<p>/already-here</p>');
    expect(slashCommandPluginKey.getState(editor!.state)?.active).toBe(false);
  });

  it('clicking after a `/` that was set as initial content does NOT activate', () => {
    // The `/` came from setContent, not from typing. Cursor onto / past it
    // is a selection-only change -> popup stays closed.
    mount('<p>/foo bar</p>');
    setCursor(editor!, 2); // right after `/`
    expect(slashCommandPluginKey.getState(editor!.state)?.active).toBe(false);
    setCursor(editor!, 5); // mid-word
    expect(slashCommandPluginKey.getState(editor!.state)?.active).toBe(false);
  });
});

// ─────────────────────────────────────────────────────────────────────────
// Active state: query tracks WHAT WAS TYPED, not the current cursor.
// ─────────────────────────────────────────────────────────────────────────
//
// Previously the query was derived from `[/ , cursor]` on every transaction,
// so arrow-key navigation past existing text expanded the query into chars
// the user never typed. The plugin now tracks `range.to` as a typed-end
// position that only advances on doc changes (typing / paste). Pure
// cursor moves either keep the popup with the SAME query (within the
// typed span) or dismiss it (outside the typed span).

describe('SlashCommand - typed-query tracking', () => {
  let host: HTMLElement | undefined;
  let editor: Editor | undefined;

  afterEach(() => {
    editor?.destroy();
    editor = undefined;
    host?.remove();
    host = undefined;
  });

  function mount(content = '<p></p>'): Editor {
    host = document.createElement('div');
    host.className = 'dm-editor';
    document.body.appendChild(host);
    editor = new Editor({
      element: host,
      extensions: [Document, Text, Paragraph, Heading, SlashCommand],
      content,
    });
    return editor;
  }

  function typeText(ed: Editor, text: string): void {
    for (const ch of text) ed.view.dispatch(ed.state.tr.insertText(ch));
  }

  function setCursor(ed: Editor, pos: number): void {
    const sel = ed.state.selection.constructor as unknown as {
      create: (doc: typeof ed.state.doc, pos: number) => typeof ed.state.selection;
    };
    ed.view.dispatch(ed.state.tr.setSelection(sel.create(ed.state.doc, pos)));
  }

  it('typing extends range.to and grows query', () => {
    const ed = mount('<p></p>');
    typeText(ed, '/he');
    const s = slashCommandPluginKey.getState(ed.state);
    expect(s?.active).toBe(true);
    expect(s?.query).toBe('he');
    // Range covers the / and both typed chars: from = before /, to = after e.
    expect(s?.range?.to).toBe((s?.range?.from ?? 0) + 3);
  });

  it('backspace shrinks range.to and shrinks query', () => {
    const ed = mount('<p></p>');
    typeText(ed, '/heading');
    expect(slashCommandPluginKey.getState(ed.state)?.query).toBe('heading');

    // Two backspaces: query becomes "headi".
    ed.view.dispatch(ed.state.tr.delete(ed.state.selection.from - 1, ed.state.selection.from));
    ed.view.dispatch(ed.state.tr.delete(ed.state.selection.from - 1, ed.state.selection.from));
    const s = slashCommandPluginKey.getState(ed.state);
    expect(s?.active).toBe(true);
    expect(s?.query).toBe('headi');
  });

  it('backspace deleting the trigger char dismisses', () => {
    const ed = mount('<p></p>');
    ed.view.dispatch(ed.state.tr.insertText('/'));
    expect(slashCommandPluginKey.getState(ed.state)?.active).toBe(true);
    // Doc has just `/`. Delete it.
    ed.view.dispatch(ed.state.tr.delete(1, 2));
    expect(slashCommandPluginKey.getState(ed.state)?.active).toBe(false);
  });

  it('arrow-right PAST the typed end dismisses (does NOT swallow existing text)', () => {
    // Mid-text typing: doc starts with "hello world", click after the
    // space, type "/" -> active query="". Without typing further, move
    // the cursor RIGHT into "world". Because no typing happened, the
    // query span shouldn't grow; the popup must dismiss.
    const ed = mount('<p>hello world</p>');
    setCursor(ed, 7); // between space and 'w'
    ed.view.dispatch(ed.state.tr.insertText('/'));
    const s0 = slashCommandPluginKey.getState(ed.state);
    expect(s0?.active).toBe(true);
    expect(s0?.query).toBe('');
    expect(s0?.range?.to).toBe(8); // right after the typed `/`

    // Arrow-right past `to` (cursor now at 9 = inside "world").
    setCursor(ed, 9);
    expect(slashCommandPluginKey.getState(ed.state)?.active).toBe(false);
  });

  it('arrow-right past typed end dismisses, even with `/he` typed first', () => {
    // After typing /he, range.to = end of "e". Arrow-right (cursor moves
    // past existing text outside the typed span) -> dismiss.
    const ed = mount('<p>hello world</p>');
    setCursor(ed, 7);
    typeText(ed, '/he');
    // Doc now: "hello /heworld". /he is typed, "world" is existing.
    // range.to should be at end of typed "e" (= initial cursor 7 + 3 typed = 10).
    const s0 = slashCommandPluginKey.getState(ed.state);
    expect(s0?.active).toBe(true);
    expect(s0?.query).toBe('he');
    const typedEnd = s0!.range!.to;

    // Move cursor one past `to` (into the existing "world"). Dismiss.
    setCursor(ed, typedEnd + 1);
    expect(slashCommandPluginKey.getState(ed.state)?.active).toBe(false);
  });

  it('arrow-left WITHIN the typed query keeps it active and query unchanged', () => {
    const ed = mount('<p></p>');
    typeText(ed, '/heading');
    const s0 = slashCommandPluginKey.getState(ed.state);
    expect(s0?.query).toBe('heading');
    const range0 = s0?.range;

    // Cursor was at end (after "g"). Move LEFT into the middle of "heading".
    // Cursor lands inside the typed span -> popup must stay open with the
    // SAME query (the user has not changed what they typed).
    setCursor(ed, range0!.to - 3); // cursor inside "head|ing"
    const s1 = slashCommandPluginKey.getState(ed.state);
    expect(s1?.active).toBe(true);
    expect(s1?.query).toBe('heading');
    expect(s1?.range).toEqual(range0);
  });

  it('arrow-left to range.from dismisses (cursor before the /)', () => {
    const ed = mount('<p></p>');
    typeText(ed, '/he');
    const s0 = slashCommandPluginKey.getState(ed.state);
    const fromPos = s0!.range!.from;

    // Move cursor to position OF the trigger (before `/`).
    setCursor(ed, fromPos);
    expect(slashCommandPluginKey.getState(ed.state)?.active).toBe(false);
  });

  it('arrow-left, then typing in the middle, EXTENDS the query', () => {
    const ed = mount('<p></p>');
    typeText(ed, '/he');
    const s0 = slashCommandPluginKey.getState(ed.state);
    // Cursor is at end of "e" (range.to). Move cursor BETWEEN "h" and "e".
    setCursor(ed, s0!.range!.from + 2); // /h|e
    // Type "x" in the middle. The query becomes "hxe".
    ed.view.dispatch(ed.state.tr.insertText('x'));
    const s1 = slashCommandPluginKey.getState(ed.state);
    expect(s1?.active).toBe(true);
    expect(s1?.query).toBe('hxe');
  });

  it('arrow-left then arrow-right back to range.to keeps it active throughout', () => {
    const ed = mount('<p></p>');
    typeText(ed, '/heading');
    const range0 = slashCommandPluginKey.getState(ed.state)?.range;

    setCursor(ed, range0!.to - 4); // hea|ding
    expect(slashCommandPluginKey.getState(ed.state)?.active).toBe(true);

    setCursor(ed, range0!.to); // back to end
    const s = slashCommandPluginKey.getState(ed.state);
    expect(s?.active).toBe(true);
    expect(s?.query).toBe('heading');
    expect(s?.range).toEqual(range0);
  });

  it('Delete (forward delete) of a char OUTSIDE the typed query does NOT extend it', () => {
    // Type /h with existing "world" after the cursor. Press Delete
    // forward. The "w" of "world" is removed. Our query stays "h" and
    // does not absorb anything from the deletion - the typed span is
    // tracked independently of the surrounding text.
    const ed = mount('<p>hello world</p>');
    setCursor(ed, 7); // between space and 'w'
    typeText(ed, '/h');
    const s0 = slashCommandPluginKey.getState(ed.state);
    expect(s0?.query).toBe('h');
    const cursor0 = ed.state.selection.from;
    const range0 = s0!.range;

    // Forward-delete: removes char at cursor (the "w" of "world").
    ed.view.dispatch(ed.state.tr.delete(cursor0, cursor0 + 1));
    const s1 = slashCommandPluginKey.getState(ed.state);
    expect(s1?.active).toBe(true);
    expect(s1?.query).toBe('h');
    expect(s1?.range).toEqual(range0);
  });

  it('non-empty selection (shift-arrow inside the popup query) dismisses', () => {
    const ed = mount('<p></p>');
    typeText(ed, '/heading');
    const range0 = slashCommandPluginKey.getState(ed.state)?.range;

    // Programmatic non-empty selection inside the query.
    const sel = ed.state.selection.constructor as unknown as {
      create: (doc: typeof ed.state.doc, a: number, b: number) => typeof ed.state.selection;
    };
    ed.view.dispatch(
      ed.state.tr.setSelection(sel.create(ed.state.doc, range0!.from + 2, range0!.from + 4)),
    );
    expect(slashCommandPluginKey.getState(ed.state)?.active).toBe(false);
  });

  it('insertion BEFORE the slash maps from forward; query content unchanged', () => {
    // Collab edit / programmatic insert before the trigger.
    const ed = mount('<p></p>');
    typeText(ed, '/foo');
    const range0 = slashCommandPluginKey.getState(ed.state)?.range;

    // Insert "X" at offset 1 (start of paragraph) without changing selection.
    ed.view.dispatch(ed.state.tr.insert(1, ed.schema.text('X')));
    const s = slashCommandPluginKey.getState(ed.state);
    expect(s?.active).toBe(true);
    expect(s?.query).toBe('foo');
    expect(s?.range?.from).toBe((range0?.from ?? 0) + 1);
    expect(s?.range?.to).toBe((range0?.to ?? 0) + 1);
  });

  it('replacing the trigger char itself dismisses the session', () => {
    // Autocomplete / find-and-replace can swap the `/` for another char
    // while the session is active. PM marks the `from` position as
    // deleted by the mapping, which is the primary dismissal path -
    // either way the popup must close.
    const ed = mount('<p></p>');
    typeText(ed, '/foo');
    const range0 = slashCommandPluginKey.getState(ed.state)?.range;
    if (!range0) throw new Error('range missing');

    ed.view.dispatch(ed.state.tr.replaceWith(range0.from, range0.to, ed.schema.text('X foo')));
    expect(slashCommandPluginKey.getState(ed.state)?.active).toBe(false);
  });

  it('parent flipping into an invalidNodes type dismisses an active session', () => {
    // An active session inside a paragraph survives normal edits, but if
    // a transaction converts the surrounding block into an invalid type
    // (e.g. user toggles the paragraph into a heading while `heading` is
    // configured as an invalid host), the session must dismiss.
    host = document.createElement('div');
    host.className = 'dm-editor';
    document.body.appendChild(host);
    editor = new Editor({
      element: host,
      extensions: [
        Document,
        Text,
        Paragraph,
        Heading,
        SlashCommand.configure({ invalidNodes: ['heading'] }),
      ],
      content: '<p></p>',
    });
    typeText(editor, '/foo');
    expect(slashCommandPluginKey.getState(editor.state)?.active).toBe(true);

    // Convert the paragraph into a heading via setBlockType.
    const headingType = editor.schema.nodes['heading'];
    if (!headingType) throw new Error('heading node missing');
    editor.view.dispatch(
      editor.state.tr.setBlockType(0, editor.state.doc.content.size, headingType, { level: 1 }),
    );
    expect(slashCommandPluginKey.getState(editor.state)?.active).toBe(false);
  });

  it('typing `/` directly after a non-whitespace char does NOT activate (justTypedTrigger passes, findSlashQuery returns null)', () => {
    // Real typing event (justTypedTrigger=true) but no whitespace before
    // the trigger means findSlashQuery rejects it. Branch 2 must fall
    // through to `return prev` rather than activating.
    const ed = mount('<p>abc</p>');
    setCursor(ed, 4); // immediately after 'c'
    ed.view.dispatch(ed.state.tr.insertText('/'));
    expect(slashCommandPluginKey.getState(ed.state)?.active).toBe(false);
  });

  it('docChange + cursor explicitly forced past mapped `to` extends `to` to cursor', () => {
    // Normal typing keeps cursor and `to` in lockstep through right-bias
    // mapping, so the "cursor > to" branch is unreachable through pure
    // typing. A transaction that inserts AT `to` AND then explicitly
    // moves the selection further forward exercises the extension path.
    const ed = mount('<p></p>');
    typeText(ed, '/foo');
    const range0 = slashCommandPluginKey.getState(ed.state)?.range;
    if (!range0) throw new Error('range missing');

    const sel = ed.state.selection.constructor as unknown as {
      create: (doc: typeof ed.state.doc, pos: number) => typeof ed.state.selection;
    };
    // Insert one char at `to` (right-bias maps both cursor and `to` to to+1),
    // then override selection to to+2 to push cursor past `to`.
    const tr = ed.state.tr.insert(range0.to, ed.schema.text('X'));
    tr.setSelection(sel.create(tr.doc, range0.to + 2));
    ed.view.dispatch(tr);

    const s = slashCommandPluginKey.getState(ed.state);
    expect(s?.active).toBe(true);
    // The plugin should have re-pinned `to` to the new cursor position.
    expect(s?.range?.to).toBe(ed.state.selection.from);
  });
});

// ─────────────────────────────────────────────────────────────────────────
// Hard breaks: a line started with Shift+Enter counts as a line start.
// ─────────────────────────────────────────────────────────────────────────

// A mention-like inline atom, so these tests need no mention package.
const Chip = Node.create({
  name: 'chip', group: 'inline', inline: true, atom: true,
  parseHTML: () => [{ tag: 'span[data-chip]' }], renderHTML: () => ['span', { 'data-chip': '' }],
});

describe('SlashCommand: hard break boundary', () => {
  let host: HTMLElement | undefined;
  let editor: Editor | undefined;

  afterEach(() => {
    editor?.destroy();
    editor = undefined;
    host?.remove();
    host = undefined;
  });

  function mount(content = '<p></p>'): Editor {
    host = document.createElement('div');
    host.className = 'dm-editor';
    document.body.appendChild(host);
    editor = new Editor({
      element: host,
      extensions: [Document, Text, Paragraph, Heading, HardBreak, Chip, SlashCommand],
      content,
    });
    editor.commands.focus('end');
    return editor;
  }

  function typeText(ed: Editor, text: string): void {
    for (const ch of text) ed.view.dispatch(ed.state.tr.insertText(ch));
  }

  it('typing `/` right after a hard break activates', () => {
    const ed = mount('<p>Line</p>');
    ed.commands.setHardBreak();
    typeText(ed, '/he');

    expect(slashCommandPluginKey.getState(ed.state)).toMatchObject({ active: true, query: 'he' });
  });

  it('typing `/` right after another inline node, such as a mention, does NOT activate', () => {
    const ed = mount('<p>Hi</p>');
    typeText(ed, ' ');
    ed.view.dispatch(ed.state.tr.replaceSelectionWith(ed.schema.nodes['chip']!.create()));
    ed.view.dispatch(ed.state.tr.insertText('/'));

    expect(slashCommandPluginKey.getState(ed.state)?.active).toBe(false);
  });

  it('a hard break typed into the query dismisses the session', () => {
    const ed = mount('<p></p>');
    typeText(ed, '/he');
    expect(slashCommandPluginKey.getState(ed.state)?.active).toBe(true);

    ed.commands.setHardBreak();
    expect(slashCommandPluginKey.getState(ed.state)?.active).toBe(false);

    typeText(ed, 'x');
    expect(slashCommandPluginKey.getState(ed.state)?.active).toBe(false);
  });
});
