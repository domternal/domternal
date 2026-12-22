import { describe, expect, it, vi } from 'vitest';
import { Plugin } from '@domternal/pm/state';
import { Editor } from './Editor.js';
import { Extension } from './Extension.js';
import { StarterKit } from './extensions/StarterKit.js';

describe('Editor setup and teardown', () => {
  it('skips later setup hooks when an extension destroys the editor before mount', () => {
    const setup = vi.fn();
    const editor = new Editor({
      extensions: [
        StarterKit,
        Extension.create({
          name: 'earlyStop',
          priority: 1000,
          onBeforeCreate() { if (this.editor instanceof Editor) this.editor.destroy(); },
        }),
        Extension.create({ name: 'lateSetup', onBeforeCreate: setup }),
      ],
      onMount: setup,
      onCreate: setup,
    });
    expect(editor.isDestroyed).toBe(true);
    expect(setup).not.toHaveBeenCalled();
  });

  it('exposes commands during mount and skips creation after an early destroy', () => {
    const created = vi.fn();
    const editor = new Editor({
      extensions: [StarterKit, Extension.create({ name: 'observe', onCreate: created })],
      onMount: ({ editor }) => {
        if (!(editor instanceof Editor)) throw new Error('Expected the mounted editor');
        editor.commands.insertText('mounted');
        editor.destroy();
      },
      onCreate: created,
    });
    expect(editor.getText()).toBe('mounted');
    expect(editor.isDestroyed).toBe(true);
    expect(created).not.toHaveBeenCalled();
  });

  it.each(['onMount', 'onCreate'] as const)('cleans a failed %s mount and preserves the original error', hook => {
    const element = document.createElement('div');
    element.className = 'dm-editor';
    const original = new Error(hook);
    const cleanup = vi.fn();
    const plugin = Extension.create({
      name: 'observer',
      onDestroy: cleanup,
      addProseMirrorPlugins: () => [new Plugin({ view: () => ({
        destroy: () => { throw new Error('plugin cleanup'); },
      }) })],
    });
    expect(() => new Editor({
      element, extensions: [StarterKit, plugin], preset: 'notion', autofocus: true,
      [hook]: () => { throw original; },
    })).toThrow(original);
    expect(element.childNodes).toHaveLength(0);
    expect(element.classList.contains('dm-notion-mode')).toBe(false);
    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it('finishes destroying managers and view when listeners and options reenter and throw', () => {
    const element = document.createElement('div');
    const onDestroy = vi.fn(() => { throw new Error('option'); });
    const cleanup = vi.fn();
    const editor = new Editor({
      element, extensions: [StarterKit, Extension.create({ name: 'cleanup', onDestroy: cleanup })],
      onDestroy,
    });
    const listener = vi.fn(() => {
      editor.destroy();
      throw new Error('listener');
    });
    editor.on('destroy', listener);
    expect(() => { editor.destroy(); }).toThrow('listener');
    expect(editor.isDestroyed).toBe(true);
    expect(editor.view.isDestroyed).toBe(true);
    expect(editor.listenerCount('destroy')).toBe(0);
    expect(element.childNodes).toHaveLength(0);
    expect(() => { editor.destroy(); }).not.toThrow();
    for (const fn of [listener, onDestroy, cleanup]) expect(fn).toHaveBeenCalledTimes(1);
  });
});
