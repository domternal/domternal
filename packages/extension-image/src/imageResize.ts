import type { Editor } from '@domternal/core';
import type { Node as PMNode } from '@domternal/pm/model';
import { NodeSelection } from '@domternal/pm/state';
import type { EditorView } from '@domternal/pm/view';
import { imageMessages } from './messages.js';
import { composing } from './imageKeyboard.js';

const activeResize = new WeakMap<EditorView, () => void>();
const minimum = 50;

export function cancelImageResize(view: EditorView): void {
  activeResize.get(view)?.();
}

interface ImageHandles {
  cancel: () => void;
  select: () => void;
  deselect: () => void;
  update: () => void;
  destroy: () => void;
}

/** Tie each resize to the image node, even when the editor reuses its DOM for a replacement. */
export function addImageHandles(
  editor: Editor,
  view: EditorView,
  wrapper: HTMLElement,
  getTarget: () => HTMLElement,
  getPos: () => number | undefined,
): ImageHandles {
  const owner = wrapper.ownerDocument;
  let cancel: (() => void) | undefined;
  let unsubscribe: (() => void) | undefined;

  function writeWidth(image: PMNode, width: number): void {
    if (view.isDestroyed || !view.editable) return;
    const at = getPos();
    if (at === undefined || view.state.doc.nodeAt(at) !== image) return;
    const { selection, tr } = view.state;
    tr.setNodeMarkup(at, undefined, { ...image.attrs, width });
    if (selection instanceof NodeSelection && selection.from === at) {
      tr.setSelection(NodeSelection.create(tr.doc, at));
    }
    view.dispatch(tr);
  }

  function begin(event: MouseEvent, corner: string, pointerId?: number): void {
    if (event.button !== 0 || view.isDestroyed || !view.editable) return;
    const pos = getPos();
    if (pos === undefined) return;
    const image = view.state.doc.nodeAt(pos);
    if (!image) return;
    event.preventDefault();
    event.stopPropagation();
    cancelImageResize(view);

    const handle = event.currentTarget as HTMLElement;
    const target = getTarget();
    const previousWidth = target.style.width;
    const style = owner.body.style;
    const { cursor } = style;
    const property = 'userSelect' in style ? 'user-select' : '-webkit-user-select';
    const userSelect = style.getPropertyValue(property);
    const priority = style.getPropertyPriority(property);
    const startX = event.clientX;
    const startWidth = target.offsetWidth;
    const direction = corner.includes('w') ? -1 : 1;
    const moveEvent = pointerId === undefined ? 'mousemove' : 'pointermove';
    const upEvent = pointerId === undefined ? 'mouseup' : 'pointerup';
    const matches = (e: MouseEvent): boolean => pointerId === undefined || (e as PointerEvent).pointerId === pointerId;

    function move(e: MouseEvent): void {
      if (!matches(e)) return;
      if (!view.editable) { stop(); return; }
      const width = Math.max(minimum, startWidth + direction * (e.clientX - startX));
      target.style.width = String(width) + 'px';
    }

    function interrupted(e: PointerEvent): void {
      if (matches(e)) stop();
    }

    function stop(): void {
      owner.removeEventListener(moveEvent, move, true);
      owner.removeEventListener(upEvent, commit, true);
      owner.removeEventListener('pointercancel', interrupted, true);
      handle.removeEventListener('lostpointercapture', interrupted);
      if (pointerId !== undefined && typeof handle.hasPointerCapture === 'function' && handle.hasPointerCapture(pointerId)) handle.releasePointerCapture(pointerId);
      owner.defaultView?.removeEventListener('blur', stop);
      owner.body.style.cursor = cursor;
      style.setProperty(property, userSelect, priority);
      target.style.width = previousWidth;
      activeResize.delete(view);
      cancel = undefined;
    }

    function commit(e: MouseEvent): void {
      if (!matches(e)) return;
      const width = target.offsetWidth;
      stop();
      if (image && width > 0 && width !== startWidth) writeWidth(image, width);
    }

    activeResize.set(view, stop);
    cancel = stop;
    owner.addEventListener(moveEvent, move, true);
    owner.addEventListener(upEvent, commit, true);
    if (pointerId !== undefined) {
      owner.addEventListener('pointercancel', interrupted, true);
      handle.addEventListener('lostpointercapture', interrupted);
      if (event.isTrusted && typeof handle.setPointerCapture === 'function') handle.setPointerCapture(pointerId);
    }
    owner.defaultView?.addEventListener('blur', stop);
    owner.body.style.cursor = corner + '-resize';
    style.setProperty(property, 'none');
  }

  // All four corners operate on the same width, so expose only one tab stop.
  const slider = owner.createElement('div');
  slider.tabIndex = -1;
  slider.setAttribute('role', 'slider');
  slider.setAttribute('aria-orientation', 'horizontal');

  function updateLabel(): void {
    const label = editor.i18n.resolve(imageMessages.resizeWidth);
    slider.setAttribute('aria-label', label.text);
    slider.lang = label.language;
  }

  function dimensions(): { width: number; max: number } {
    const target = getTarget();
    const width = target.offsetWidth || Number.parseFloat(target.style.width) || minimum;
    const available = wrapper.parentElement?.clientWidth ?? 0;
    return { width, max: Math.max(minimum, width, available || 1_000_000) };
  }

  function update(): void {
    if (slider.tabIndex < 0) return;
    const { width, max } = dimensions();
    slider.setAttribute('aria-valuemin', String(Math.min(minimum, width)));
    slider.setAttribute('aria-valuemax', String(max));
    slider.setAttribute('aria-valuenow', String(width));
  }

  function onKeydown(event: KeyboardEvent): void {
    if (view.isDestroyed || !view.editable || composing(editor, event)) return;
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const { selection } = view.state;
    if (!(selection instanceof NodeSelection) || selection.from !== getPos()) return;
    const { width, max } = dimensions();
    const step = event.shiftKey ? 1 : 10;
    let next: number;
    switch (event.key) {
      case 'ArrowLeft':
      case 'ArrowDown': next = width - step; break;
      case 'ArrowRight':
      case 'ArrowUp': next = width + step; break;
      case 'Home': next = minimum; break;
      case 'End': next = max; break;
      case 'Escape': view.focus(); next = width; break;
      default: return;
    }
    event.preventDefault();
    event.stopPropagation();
    const bounded = Math.min(max, Math.max(minimum, next));
    if (event.key !== 'Escape' && bounded !== width) writeWidth(selection.node, bounded);
  }

  slider.addEventListener('keydown', onKeydown);
  slider.addEventListener('focus', update);
  wrapper.querySelector('img')?.addEventListener('load', update);

  for (const corner of ['nw', 'ne', 'sw', 'se']) {
    const handle = corner === 'se' ? slider : owner.createElement('div');
    handle.className = 'dm-image-handle dm-image-handle-' + corner;
    handle.addEventListener('pointerdown', event => {
      // Mouse input uses mousedown so older browsers and mouse-only hosts still work.
      if (event.pointerType !== 'mouse' && event.isPrimary) begin(event, corner, event.pointerId);
    });
    handle.addEventListener('mousedown', event => { if (!cancel) begin(event, corner); });
    wrapper.appendChild(handle);
  }

  function deselect(): void {
    slider.tabIndex = -1;
    unsubscribe?.();
    unsubscribe = undefined;
  }

  return {
    cancel: () => { cancel?.(); },
    select() {
      slider.tabIndex = 0;
      updateLabel();
      unsubscribe ??= editor.i18n.subscribe(updateLabel);
      update();
    },
    deselect,
    update,
    destroy() {
      cancel?.();
      deselect();
    },
  };
}
