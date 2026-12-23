import { DOMSerializer } from '@domternal/pm/model';
import type { Node as DocumentNode } from '@domternal/pm/model';

export interface VirtualPreviewOptions {
  /** Accessible name of the scrollable preview. */
  label: string;
  /** Visible action to render all blocks for searching, copying or reading. */
  showAllLabel: string;
  /** Initial block height in CSS pixels. Measured values replace this estimate. */
  estimatedBlockHeight?: number;
}

export interface VirtualPreview {
  scrollToBlock(index: number): void;
  showAll(): void;
  destroy(): void;
}

/**
 * Display a read-only snapshot of a trusted document. Window only whole
 * top-level blocks: list numbering, merged cells and inline nodes stay together.
 * The live EditorView and its DOM selection are never touched.
 */
export function mountVirtualPreview(
  host: HTMLElement, doc: DocumentNode, options: VirtualPreviewOptions,
): VirtualPreview {
  const estimate = options.estimatedBlockHeight ?? 64;
  if (!Number.isFinite(estimate) || estimate < 1) throw new RangeError('Expected a positive block height');
  const owner = host.ownerDocument;
  const win = owner.defaultView;
  if (!win) throw new Error('A browser document is required');
  const serializer = DOMSerializer.fromSchema(doc.type.schema);
  const container = owner.createElement('div');
  container.contentEditable = 'false';
  const expand = owner.createElement('button');
  expand.type = 'button';
  expand.textContent = options.showAllLabel;
  const viewport = owner.createElement('div');
  viewport.className = 'dm-editor dm-virtual-preview';
  viewport.setAttribute('role', 'region');
  viewport.setAttribute('aria-label', options.label);
  viewport.tabIndex = 0;
  viewport.style.overflow = 'auto';
  viewport.style.overflowAnchor = 'none';
  viewport.style.height = 'var(--dm-preview-height, 60vh)';
  const surface = owner.createElement('div');
  surface.className = 'ProseMirror';
  // Keep the content outside the editor's clipped view wrapper.
  surface.style.paddingBlock = '0';
  viewport.append(surface);
  container.append(expand, viewport);
  const count = doc.childCount;
  const offsets = new Float64Array(count + 1);
  const heights = new Float64Array(count).fill(estimate);
  const rows = new Map<number, HTMLElement>();
  let destroyed = false;
  let full = false;
  let printPosition: number | undefined;
  let frame: number | undefined;
  let observer: ResizeObserver | undefined;

  function recalculate(start: number): void {
    for (let i = start; i < count; i++) offsets[i + 1] = (offsets[i] ?? 0) + (heights[i] ?? estimate);
  }
  recalculate(0);

  function indexAt(top: number): number {
    let lo = 0, hi = count;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if ((offsets[mid + 1] ?? 0) <= top) lo = mid + 1;
      else hi = mid;
    }
    return Math.max(0, Math.min(lo, count - 1));
  }

  function paint(): void {
    if (destroyed) return;
    try {
      renderWindow();
    } catch (error) {
      // A custom serializer may first run long after the initial mount.
      destroy();
      throw error;
    }
  }

  function renderWindow(): void {
    const top = viewport.scrollTop;
    const page = Math.max(1, viewport.clientHeight);
    const start = full ? 0 : indexAt(top - page);
    const end = full ? count : Math.min(count, indexAt(top + page * 2) + 1);
    for (const [index, row] of rows) {
      if (index >= start && index < end) continue;
      if (row.matches(':focus-within')) viewport.focus({ preventScroll: true });
      observer?.unobserve(row);
      row.remove();
      rows.delete(index);
    }
    let next: HTMLElement | null = null;
    for (let i = end - 1; i >= start; i--) {
      let row = rows.get(i);
      if (!row) {
        row = owner.createElement('div');
        row.style.display = 'flow-root';
        row.dataset['dmBlockIndex'] = String(i);
        row.append(serializer.serializeNode(doc.child(i), { document: owner }));
        // A snapshot has no NodeViews to keep form controls in sync with the document.
        row.querySelectorAll('input, textarea, select, button').forEach(control => {
          control.setAttribute('disabled', '');
        });
        surface.insertBefore(row, next);
        rows.set(i, row);
        if (!full) observer?.observe(row);
      }
      next = row;
    }
    surface.style.paddingBlockStart = String(offsets[start] ?? 0) + 'px';
    surface.style.paddingBlockEnd = String((offsets[count] ?? 0) - (offsets[end] ?? 0)) + 'px';
  }

  function schedule(): void {
    if (destroyed || full || frame !== undefined) return;
    frame = win?.requestAnimationFrame(() => { frame = undefined; paint(); });
  }

  function showAll(): void {
    if (destroyed || full) return;
    const anchor = indexAt(viewport.scrollTop);
    const delta = viewport.scrollTop - (offsets[anchor] ?? 0);
    full = true;
    observer?.disconnect();
    paint();
    const row = rows.get(anchor);
    if (row) viewport.scrollTop += row.getBoundingClientRect().top - viewport.getBoundingClientRect().top
      - viewport.clientTop + delta;
    if (expand.matches(':focus')) viewport.focus({ preventScroll: true });
    expand.hidden = true;
  }

  function expandFromButton(): void {
    showAll();
    viewport.focus({ preventScroll: true });
  }

  // Never send a partial document to the printer. Keep the full view afterwards.
  function beforePrint(): void {
    showAll();
    printPosition ??= viewport.scrollTop;
    viewport.style.height = 'auto';
    viewport.style.overflow = 'visible';
  }
  function afterPrint(): void {
    if (printPosition === undefined) return;
    viewport.style.height = 'var(--dm-preview-height, 60vh)';
    viewport.style.overflow = 'auto';
    viewport.scrollTop = printPosition;
    printPosition = undefined;
  }
  function destroy(): void {
    if (destroyed) return;
    destroyed = true;
    if (frame !== undefined) win?.cancelAnimationFrame(frame);
    observer?.disconnect();
    viewport.removeEventListener('scroll', schedule);
    expand.removeEventListener('click', expandFromButton);
    win?.removeEventListener('beforeprint', beforePrint);
    win?.removeEventListener('afterprint', afterPrint);
    rows.clear();
    container.remove();
    surface.replaceChildren();
  }

  host.append(container);
  try {
    if (typeof win.ResizeObserver === 'function') {
      observer = new win.ResizeObserver(entries => {
        if (destroyed || full) return;
        const top = viewport.scrollTop;
        const anchor = indexAt(top);
        const previous = offsets[anchor] ?? 0;
        let first = count;
        for (const entry of entries) {
          if (entry.target === viewport) continue;
          const i = Number(entry.target.getAttribute('data-dm-block-index'));
          if (rows.get(i) !== entry.target) continue;
          const height = Math.max(1, entry.contentRect.height);
          if (heights[i] === height) continue;
          heights[i] = height;
          first = Math.min(first, i);
        }
        if (first < count) {
          recalculate(first);
          viewport.scrollTop = top + (offsets[anchor] ?? 0) - previous;
        }
        schedule();
      });
      observer.observe(viewport);
      viewport.addEventListener('scroll', schedule, { passive: true });
      expand.addEventListener('click', expandFromButton);
      paint();
    } else showAll();
    win.addEventListener('beforeprint', beforePrint);
    win.addEventListener('afterprint', afterPrint);
  } catch (error) {
    destroy();
    throw error;
  }

  return {
    scrollToBlock(index) {
      if (destroyed) return;
      if (!Number.isInteger(index) || index < 0 || index >= count) throw new RangeError('Invalid block index');
      if (full) {
        const row = rows.get(index);
        if (row) viewport.scrollTop += row.getBoundingClientRect().top - viewport.getBoundingClientRect().top - viewport.clientTop;
      } else {
        viewport.scrollTop = offsets[index] ?? 0;
        paint();
        // A jump can land near the end where scrollTop was clamped against
        // estimated sizes. Measure just this window before the observer runs.
        let first = index;
        for (const [i, row] of rows) {
          heights[i] = Math.max(1, row.getBoundingClientRect().height);
          first = Math.min(first, i);
        }
        recalculate(first);
        viewport.scrollTop = offsets[index] ?? 0;
        paint();
      }
    },
    showAll,
    destroy,
  };
}
