import { Schema } from '@domternal/pm/model';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Editor } from './Editor.js';
import { StarterKit } from './extensions/StarterKit.js';
import { mountEditorInspector, mountVirtualPreview } from './tools.js';

const host = document.createElement('div');
const labels = {
  label: 'Editor inspector', pause: 'Pause', clear: 'Clear history', history: 'Transactions · latest first',
};
const options = { label: 'Preview', showAllLabel: 'Show everything' };
let editor: Editor | undefined;

function create(): Editor {
  editor = new Editor({
    element: document.createElement('div'), extensions: [StarterKit],
    content: '<p>Draft</p><p><strong>Details</strong></p>',
  });
  return editor;
}

afterEach(() => {
  editor?.destroy();
  vi.unstubAllGlobals();
  host.replaceChildren();
});

describe('standalone editor tools', () => {
  it('falls back to a complete snapshot without ResizeObserver and never mutates the source', () => {
    vi.stubGlobal('ResizeObserver', undefined);
    const instance = create();
    const before = instance.state;
    const mount = host.appendChild(document.createElement('em'));
    const snapshot = mountVirtualPreview(host, instance.state.doc, options);
    expect(host.querySelector('strong')?.textContent).toBe('Details');
    expect(host.querySelector('button')?.hidden).toBe(true);
    expect(() => { snapshot.scrollToBlock(2); }).toThrow(RangeError);
    expect(() => { snapshot.scrollToBlock(0.5); }).toThrow(RangeError);
    expect(instance.state).toBe(before);
    instance.commands.setContent('<p>Replacement</p>');
    expect(host.textContent).not.toContain('Replacement');
    snapshot.destroy();
    snapshot.destroy();
    window.dispatchEvent(new Event('beforeprint'));
    expect(host.childNodes).toHaveLength(1);
    expect(host.firstChild).toBe(mount);
  });

  it('keeps task state read-only and links navigable in the full snapshot', () => {
    vi.stubGlobal('ResizeObserver', undefined);
    const instance = create();
    instance.commands.setContent('<ul data-type="taskList">'
      + '<li data-type="taskItem" data-checked="true"><p>Completed</p></li>'
      + '<li data-type="taskItem" data-checked="false"><p><a href="https://example.com/">To do</a></p></li></ul>');
    const snapshot = mountVirtualPreview(host, instance.state.doc, options);
    const inputs = host.querySelectorAll<HTMLInputElement>('input[type=checkbox]');
    expect(inputs).toHaveLength(2);
    inputs.forEach(input => {
      expect(input.disabled).toBe(true);
      input.click();
    });
    expect(Array.from(inputs, input => input.checked)).toEqual([true, false]);
    expect(host.querySelector('a')?.href).toBe('https://example.com/');
    snapshot.destroy();
  });

  it.each([NaN, 0, -10, Infinity])('does not attach a preview with invalid estimate %s', height => {
    expect(() => mountVirtualPreview(host, create().state.doc, {
      ...options, estimatedBlockHeight: height,
    })).toThrow(RangeError);
    expect(host.childNodes).toHaveLength(0);
  });

  it('cleans up on a failed renderer before any future print or resize', () => {
    const schema = new Schema({
      nodes: {
        doc: { content: 'paragraph+' },
        paragraph: { content: 'text*', toDOM: () => { throw new Error('Render failed'); } },
        text: {},
      },
    });
    const doc = schema.node('doc', null, [schema.node('paragraph')]);
    expect(() => mountVirtualPreview(host, doc, options)).toThrow('Render failed');
    expect(host.childNodes).toHaveLength(0);
  });

  it('detaches a partial snapshot if an offscreen serializer fails during expansion', () => {
    const disconnect = vi.fn();
    vi.stubGlobal('ResizeObserver', class {
      observe = vi.fn();
      unobserve = vi.fn();
      disconnect = disconnect;
    });
    const schema = new Schema({
      nodes: {
        doc: { content: 'paragraph+ broken' },
        paragraph: { toDOM: () => ['p'] },
        broken: { toDOM: () => { throw new Error('Bad block'); } },
        text: {},
      },
    });
    const doc = schema.node('doc', null, [schema.node('paragraph'), schema.node('broken')]);
    const snapshot = mountVirtualPreview(host, doc, options);
    expect(host.querySelector('p')).not.toBeNull();
    expect(() => { snapshot.showAll(); }).toThrow('Bad block');
    expect(host.childNodes).toHaveLength(0);
    expect(disconnect).toHaveBeenCalled();
    expect(() => { snapshot.destroy(); }).not.toThrow();
  });

  it('keeps host labels when updating and clearing the transaction list', async () => {
    const instance = create();
    const panel = mountEditorInspector(instance, host, {
      label: 'Debug panel', pause: 'Hold', clear: 'Reset', history: 'Recent changes',
    });
    expect(host.querySelector('section')?.getAttribute('aria-label')).toBe('Debug panel');
    const buttons = host.querySelectorAll('button');
    expect(Array.from(buttons, button => button.textContent)).toEqual(['Hold', 'Reset']);
    instance.view.dispatch(instance.state.tr.insertText('x'));
    await Promise.resolve();
    const log = host.querySelector('pre:last-child');
    expect(log?.textContent).toContain('Recent changes\n#1');
    buttons[1]?.click();
    expect(log?.textContent).toBe('Recent changes');
    panel.destroy();
    instance.destroy();
  });

  it('does not retain previous content or resurrect a panel from a queued transaction', async () => {
    const instance = create();
    const first = mountEditorInspector(instance, host, labels);
    const second = mountEditorInspector(instance, host, labels);
    expect(host.textContent).not.toContain('Draft');
    instance.view.dispatch(instance.state.tr.insertText('confidential'));
    first.destroy();
    await Promise.resolve();
    expect(host.querySelectorAll('section')).toHaveLength(1);
    expect(host.textContent).toContain('#1  content');
    expect(host.textContent).not.toContain('confidential');
    second.clear();
    expect(host.textContent).not.toContain('#1');
    instance.destroy();
    expect(host.childNodes).toHaveLength(0);
    expect(() => mountEditorInspector(instance, host, labels)).toThrow('destroyed');
  });
});
