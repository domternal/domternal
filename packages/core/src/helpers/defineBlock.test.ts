import { describe, expect, it, vi } from 'vitest';
import { NodeSelection, Plugin } from '@domternal/pm/state';
import { Editor } from '../Editor.js';
import { Extension } from '../Extension.js';
import { StarterKit } from '../extensions/StarterKit.js';
import { defineBlock, type BlockViewProps } from './defineBlock.js';
import { generateHTML, generateJSON } from './ssr.js';

const defaults = { label: 'Note', highPriority: false, order: 0 };
type Props = BlockViewProps<typeof defaults>;
const sample = '<div data-dm-block="notice">Hello</div><p>After</p>';

describe('defineBlock', () => {
  it('round-trips marked text and primitive attributes without putting UI or arbitrary attributes in HTML', () => {
    const mount = vi.fn(() => ({ update: vi.fn(), destroy: vi.fn() }));
    const notice = defineBlock({ name: 'notice', attributes: defaults, view: mount });
    const input = {
      type: 'doc', content: [{
        type: 'notice', attrs: { label: '"><button onclick="x">', highPriority: true, order: 12 },
        content: [{ type: 'text', marks: [{ type: 'bold' }], text: 'Hello' }],
      }],
    };
    const extensions = [StarterKit, notice];
    const html = generateHTML(input, extensions);
    expect(html).toContain('<strong>Hello</strong>');
    expect(html).not.toContain('data-dm-block-controls');
    const template = document.createElement('template');
    template.innerHTML = html;
    expect(template.content.querySelector('button,[onclick]')).toBeNull();
    expect(generateJSON(html, extensions)).toEqual(input);
    expect(mount).not.toHaveBeenCalled();
  });

  it('retains nested content and falls back on malformed attributes', () => {
    const notice = defineBlock({ name: 'notice', content: 'block+', attributes: defaults });
    const json = generateJSON(
      '<div data-dm-block="notice" data-dm-attr-order="NaN" data-dm-attr-high-priority="n/a" onclick="bad"><p>A</p><p>B</p></div>',
      [StarterKit, notice],
    );
    expect(json.content?.[0]?.attrs).toEqual(defaults);
    expect(json.content?.[0]?.content).toHaveLength(2);
    expect(() => defineBlock({ name: 'notice', attributes: { bad: Infinity } })).toThrow();
    expect(() => defineBlock({ name: 'notice', attributes: { 'bad key': true } })).toThrow();
  });

  it('keeps the content slot stable and rejects stale, locked and invalid actions', () => {
    const views: Props[] = [];
    const release = vi.fn();
    const notice = defineBlock({
      name: 'notice', attributes: defaults,
      view(host, initial) {
        views.push(initial);
        host.textContent = 'Controls';
        return { update(next) { views.push(next); }, destroy: release };
      },
    });
    const editor = new Editor({ extensions: [StarterKit, notice], content: sample });
    try {
      const first = views[0]!;
      const body = editor.view.dom.querySelector('[data-node-view-content]');
      expect(body?.textContent).toBe('Hello');
      expect(first.getPos()).toBe(0);
      expect(first.updateAttributes({ label: 'New' })).toBe(true);
      expect(views.at(-1)?.attrs.label).toBe('New');
      expect(editor.view.dom.querySelector('[data-node-view-content]')).toBe(body);
      expect(editor.getHTML()).not.toContain('Controls');
      expect(first.updateAttributes({ order: NaN })).toBe(false);
      // @ts-expect-error undeclared keys are also rejected at runtime
      expect(first.updateAttributes({ onclick: 'invalid' })).toBe(false);
      editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, 0)));
      expect(views.at(-1)?.selected).toBe(true);
      editor.setEditable(false);
      expect(views.at(-1)?.editable).toBe(false);
      expect(first.updateAttributes({ label: 'late' })).toBe(false);
      expect(first.deleteNode()).toBe(false);
      editor.setEditable(true);
      expect(views.at(-1)?.editable).toBe(true);
      expect(first.deleteNode()).toBe(true);
      expect(release).toHaveBeenCalledOnce();
      expect(editor.getHTML()).toBe('<p>After</p>');
      expect(first.getPos()).toBeUndefined();
      expect(first.deleteNode()).toBe(false);
      editor.commands.undo();
      expect(editor.state.doc.firstChild?.type.name).toBe('notice');
      expect(first.updateAttributes({ label: 'stale' })).toBe(false);
    } finally { editor.destroy(); }
    expect(release).toHaveBeenCalledTimes(2);
    expect(views.at(-1)?.deleteNode()).toBe(false);
  });

  it('infers a mutable boolean from a literal default in an inline renderer', () => {
    const notice = defineBlock({
      name: 'notice', attributes: { pinned: false },
      view(host, initial) {
        const toggle = host.appendChild(document.createElement('button'));
        toggle.onclick = () => initial.updateAttributes({ pinned: true });
        return { update: vi.fn(), destroy() { toggle.onclick = null; } };
      },
    });
    const editor = new Editor({ extensions: [StarterKit, notice], content: sample });
    try {
      editor.view.dom.querySelector('button')!.click();
      expect(editor.state.doc.firstChild?.attrs['pinned']).toBe(true);
    } finally { editor.destroy(); }
  });

  it('keeps retained controls usable when a replacement document contains an equal block', () => {
    const views: Props[] = [];
    const notice = defineBlock({
      name: 'notice', attributes: defaults,
      view(_host, view) {
        views.push(view);
        return { update: vi.fn(), destroy: vi.fn() };
      },
    });
    const editor = new Editor({ extensions: [StarterKit, notice], content: sample });
    try {
      const first = views[0]!;
      editor.setContent(sample, false);
      expect(first.getPos()).toBe(0);
      expect(first.updateAttributes({ label: 'New' })).toBe(true);
      expect(editor.state.doc.firstChild?.attrs['label']).toBe('New');
      editor.setContent(editor.getHTML().replace('After', 'Changed'), false);
      expect(views).toHaveLength(1);
      expect(first.deleteNode()).toBe(true);
      expect(editor.getHTML()).toBe('<p>Changed</p>');
      editor.setContent(sample, false);
      expect(first.deleteNode()).toBe(false);
    } finally { editor.destroy(); }
  });

  it('respects transaction filters and isolates concurrent instances', () => {
    const guards = Extension.create({
      name: 'veto',
      addProseMirrorPlugins: () => [new Plugin({ filterTransaction: () => false })],
    });
    const views: Props[] = [];
    const notice = defineBlock({
      name: 'notice', attributes: defaults,
      view(_host, view) {
        views.push(view);
        return { update: vi.fn(), destroy: vi.fn() };
      },
    });
    const first = new Editor({ extensions: [StarterKit, notice, guards], content: sample });
    const second = new Editor({ extensions: [StarterKit, notice], content: sample });
    try {
      expect(views[0]?.updateAttributes({ order: 1 })).toBe(false);
      expect(views[0]?.deleteNode()).toBe(false);
      expect(views[1]?.updateAttributes({ order: 2 })).toBe(true);
      expect(first.state.doc.firstChild?.attrs['order']).toBe(0);
      expect(second.state.doc.firstChild?.attrs['order']).toBe(2);
      expect(views.map(view => view.editor)).toEqual([first, second]);
    } finally {
      first.destroy();
      second.destroy();
    }
  });
});
