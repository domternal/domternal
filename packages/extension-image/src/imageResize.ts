import type { EditorView } from '@domternal/pm/view';

const activeResize = new WeakMap<EditorView, () => void>();

export function cancelImageResize(view: EditorView): void {
  activeResize.get(view)?.();
}

/** Tie the drag to the image node, even when the editor reuses its DOM for a replacement. */
export function addImageHandles(
  view: EditorView,
  wrapper: HTMLElement,
  getTarget: () => HTMLElement,
  getPos: () => number | undefined,
): () => void {
  const owner = wrapper.ownerDocument;
  let cancel: (() => void) | undefined;

  function begin(event: MouseEvent, corner: string): void {
    if (event.button !== 0 || view.isDestroyed || !view.editable) return;
    const pos = getPos();
    if (pos === undefined) return;
    const image = view.state.doc.nodeAt(pos);
    if (!image) return;
    const attributes = image.attrs;
    event.preventDefault();
    event.stopPropagation();
    cancelImageResize(view);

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

    function move(e: MouseEvent): void {
      if (!view.editable) { stop(); return; }
      const width = Math.max(50, startWidth + direction * (e.clientX - startX));
      target.style.width = `${String(width)}px`;
    }

    function stop(): void {
      owner.removeEventListener('mousemove', move);
      owner.removeEventListener('mouseup', commit);
      owner.defaultView?.removeEventListener('blur', stop);
      owner.body.style.cursor = cursor;
      style.setProperty(property, userSelect, priority);
      target.style.width = previousWidth;
      activeResize.delete(view);
      cancel = undefined;
    }

    function commit(): void {
      const width = target.offsetWidth;
      stop();
      if (view.isDestroyed || !view.editable || width === startWidth) return;
      const at = getPos();
      if (at === undefined || view.state.doc.nodeAt(at) !== image) return;
      view.dispatch(view.state.tr.setNodeMarkup(at, undefined, { ...attributes, width }));
    }

    activeResize.set(view, stop);
    cancel = stop;
    owner.addEventListener('mousemove', move);
    owner.addEventListener('mouseup', commit);
    owner.defaultView?.addEventListener('blur', stop);
    owner.body.style.cursor = `${corner}-resize`;
    style.setProperty(property, 'none');
  }

  for (const corner of ['nw', 'ne', 'sw', 'se']) {
    const handle = owner.createElement('div');
    handle.className = `dm-image-handle dm-image-handle-${corner}`;
    handle.addEventListener('mousedown', event => { begin(event, corner); });
    wrapper.appendChild(handle);
  }

  return () => { cancel?.(); };
}
