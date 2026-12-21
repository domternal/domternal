import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Document, Editor, Paragraph, Text } from '@domternal/core';
import { NodeSelection } from '@domternal/pm/state';
import { Image } from './Image.js';

let editor: Editor;
beforeEach(() => {
  editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: [Document, Paragraph, Text, Image],
    content: '<img src="/original.png" alt="Original" width="100"><p>Text</p>',
  });
  document.body.style.cursor = 'pointer';
  document.body.style.userSelect = 'text';
});

afterEach(() => {
  if (!editor.isDestroyed) editor.destroy();
  document.body.replaceChildren();
  document.body.style.cssText = '';
});

function startResize(): HTMLImageElement {
  const img = editor.view.dom.querySelector('img')!;
  Object.defineProperty(img, 'offsetWidth', { get: () => Number.parseInt(img.style.width) });
  const handle = editor.view.dom.querySelector('.dm-image-handle-se')!;
  handle.dispatchEvent(new MouseEvent('mousedown', { clientX: 10, bubbles: true }));
  document.dispatchEvent(new MouseEvent('mousemove', { clientX: 130 }));
  expect(img.style.width).toBe('220px');
  expect(document.body.style.userSelect).toBe('none');
  return img;
}

function expectPageRestored(): void {
  expect(document.body.style.cursor).toBe('pointer');
  expect(document.body.style.userSelect).toBe('text');
}

describe('image resize lifetime', () => {
  function selectImage(): HTMLElement {
    const img = editor.view.dom.querySelector('img')!;
    Object.defineProperty(img, 'offsetWidth', { get: () => Number.parseInt(img.style.width) });
    editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, 0)));
    editor.view.focus();
    return editor.view.dom.querySelector<HTMLElement>('.dm-image-handle-se')!;
  }

  it.each(['touch', 'pen'])('commits only the initiating %s pointer and preserves the node selection', pointerType => {
    const grip = selectImage();
    const pointer = { pointerType, pointerId: 7, isPrimary: true, bubbles: true, cancelable: true };
    const start = new PointerEvent('pointerdown', { ...pointer, clientX: 10 });
    grip.dispatchEvent(start);
    expect(start.defaultPrevented).toBe(true);
    document.dispatchEvent(new PointerEvent('pointermove', { ...pointer, clientX: 40 }));
    document.dispatchEvent(new PointerEvent('pointerup', { ...pointer, pointerId: 9 }));
    expect(editor.state.doc.firstChild?.attrs['width']).toBe('100');
    expect(editor.view.dom.querySelector('img')?.style.width).toBe('130px');
    document.dispatchEvent(new PointerEvent('pointerup', pointer));
    expect(editor.state.doc.firstChild?.attrs['width']).toBe(130);
    expect(editor.state.selection).toBeInstanceOf(NodeSelection);
    expectPageRestored();
  });

  it.each(['pointercancel', 'lostpointercapture'])('cancels a touch preview on %s', type => {
    const grip = selectImage();
    const pointer = { pointerType: 'touch', pointerId: 7, isPrimary: true, bubbles: true };
    grip.dispatchEvent(new PointerEvent('pointerdown', { ...pointer, clientX: 10 }));
    document.dispatchEvent(new PointerEvent('pointermove', { ...pointer, clientX: 40 }));
    expect(editor.view.dom.querySelector('img')?.style.width).toBe('130px');
    grip.dispatchEvent(new PointerEvent(type, pointer));
    document.dispatchEvent(new PointerEvent('pointerup', pointer));
    expect(editor.state.doc.firstChild?.attrs['width']).toBe('100');
    expect(editor.view.dom.querySelector('img')?.style.width).toBe('100px');
    expectPageRestored();
  });

  it('exposes a single localized keyboard control on selection and honors lock and composition', () => {
    const grip = selectImage();
    expect(grip.tabIndex).toBe(0);
    expect(grip.getAttribute('role')).toBe('slider');
    expect(grip.getAttribute('aria-valuenow')).toBe('100');
    expect(grip.getAttribute('aria-label')).toBe('Image width');
    editor.i18n.set({ locale: 'de', messages: { 'image.resize.width': 'Bildbreite' } });
    expect(grip.getAttribute('aria-label')).toBe('Bildbreite');
    const key = (key: string, extra?: KeyboardEventInit): void => {
      grip.dispatchEvent(new KeyboardEvent('keydown', { key, cancelable: true, ...extra }));
    };
    key('ArrowRight', { isComposing: true });
    expect(editor.state.doc.firstChild?.attrs['width']).toBe('100');
    key('ArrowRight');
    expect(editor.state.doc.firstChild?.attrs['width']).toBe(110);
    key('ArrowLeft', { shiftKey: true });
    expect(grip.getAttribute('aria-valuenow')).toBe('109');
    key('Home');
    expect(editor.state.doc.firstChild?.attrs['width']).toBe(50);
    editor.setEditable(false);
    key('ArrowRight');
    expect(editor.state.doc.firstChild?.attrs['width']).toBe(50);
    expect(editor.state.selection).toBeInstanceOf(NodeSelection);
  });

  it.each(['lock', 'blur', 'destroy'])('cancels the preview on %s and ignores later mouse events', action => {
    const img = startResize();
    if (action === 'lock') editor.setEditable(false);
    if (action === 'blur') window.dispatchEvent(new Event('blur'));
    if (action === 'destroy') editor.destroy();
    expectPageRestored();
    expect(img.style.width).toBe('100px');
    if (action === 'lock') editor.setEditable(true);
    document.dispatchEvent(new MouseEvent('mousemove', { clientX: 175 }));
    document.dispatchEvent(new MouseEvent('mouseup'));
    expect(img.style.width).toBe('100px');
    if (!editor.isDestroyed) expect(editor.state.doc.firstChild?.attrs['width']).toBe('100');
  });

  it('does not transfer a pending width to the replacement image even when it reuses the same width', () => {
    startResize();
    editor.setContent('<img src="/new.png" width="100"><p>New</p>', false);
    expectPageRestored();
    document.dispatchEvent(new MouseEvent('mouseup'));
    expect(editor.state.doc.firstChild?.attrs['width']).toBe('100');
    expect(editor.view.dom.querySelector('img')?.style.width).toBe('100px');
  });

  it('restores host styles on a successful resize', () => {
    startResize();
    document.dispatchEvent(new MouseEvent('mouseup'));
    expectPageRestored();
    expect(editor.state.doc.firstChild?.attrs['width']).toBe(220);
  });
});

describe('image popovers', () => {
  it.each(['insertImage', 'editImage'])('keeps %s open during composition', name => {
    editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, 0)));
    const source = editor as unknown as { emit: (name: string, value: object) => void };
    source.emit(name, { anchorElement: editor.view.dom });
    const panel = document.querySelector<HTMLElement>('.dm-image-popover[data-show]')!;
    const input = panel.querySelector<HTMLInputElement>('input:not([hidden])')!;
    input.value = '/updated.png';
    const original = editor.state.doc;
    for (const flags of [{ isComposing: true }, { keyCode: 229 }]) {
      const enter = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Enter', ...flags });
      input.dispatchEvent(enter);
      expect(enter.defaultPrevented).toBe(false);
      expect(editor.state.doc).toBe(original);
      expect(panel.hasAttribute('data-show')).toBe(true);
    }
    input.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Enter' }));
    expect(editor.state.doc).not.toBe(original);
    expect(panel.hasAttribute('data-show')).toBe(false);
  });

  it('closes an alt edit when locked and ignores stale actions and subsequent open events', () => {
    editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, 0)));
    const source = editor as unknown as { emit: (name: string, value: object) => void };
    source.emit('editImage', {});
    const panel = document.querySelector<HTMLElement>('.dm-image-popover[data-show]')!;
    const input = panel.querySelector<HTMLInputElement>('.dm-image-popover-alt-input')!;
    input.value = 'Changed';
    editor.setEditable(false);
    expect(panel.hasAttribute('data-show')).toBe(false);
    panel.querySelector<HTMLButtonElement>('.dm-image-popover-apply')!.click();
    expect(editor.state.doc.firstChild?.attrs['alt']).toBe('Original');
    source.emit('editImage', {});
    expect(panel.hasAttribute('data-show')).toBe(false);
    source.emit('insertImage', {});
    expect(panel.hasAttribute('data-show')).toBe(false);
  });
});
