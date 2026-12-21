/**
 * Nearest ancestor of `el` that actually scrolls vertically. Returns `null`
 * when none exists, so the caller skips its RAF scroll loop and lets the
 * browser's native drag-edge autoscroll handle the page (running both
 * double-scrolls and janks).
 */
function findScrollableAncestor(el: HTMLElement): HTMLElement | null {
  let cur: HTMLElement | null = el;
  while (cur) {
    const style = getComputedStyle(cur);
    const overflowY = style.overflowY;
    if ((overflowY === 'auto' || overflowY === 'scroll') && cur.scrollHeight > cur.clientHeight) {
      return cur;
    }
    cur = cur.parentElement;
  }
  return null;
}

const DRAGOVER_SILENCE_MS = 1500;

/** Scroll the nearest bounded container, releasing the drag if dragend is lost. */
export function createDragAutoScroll(threshold: number, maxSpeed: number, onTimeout: () => void): {
  start(element: HTMLElement): void;
  move(clientY: number): void;
  stop(): void;
} {
  let target: HTMLElement | null = null;
  let frame: number | null = null;
  let lastAt = 0;
  let y: number | null = null;

  function stop(): void {
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
    target = null;
    y = null;
  }

  const speed = (distance: number): number => Math.round(maxSpeed * (1 - distance / threshold));

  function tick(): void {
    if (!target) return;
    if (performance.now() - lastAt > DRAGOVER_SILENCE_MS) {
      stop();
      onTimeout();
      return;
    }
    if (y !== null) {
      const rect = target.getBoundingClientRect();
      const top = y - rect.top;
      const bottom = rect.bottom - y;
      const delta = top >= 0 && top < threshold ? -speed(top)
        : bottom >= 0 && bottom < threshold ? speed(bottom) : 0;
      if (delta !== 0) target.scrollBy(0, delta);
    }
    frame = requestAnimationFrame(tick);
  }

  return {
    start(element: HTMLElement): void {
      stop();
      target = findScrollableAncestor(element);
      if (!target) return;
      lastAt = performance.now();
      frame = requestAnimationFrame(tick);
    },
    move(clientY: number): void {
      y = clientY;
      lastAt = performance.now();
    },
    stop,
  };
}
