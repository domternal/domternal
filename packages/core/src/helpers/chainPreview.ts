import type { Transaction } from '@domternal/pm/state';

// A chain check owns its transaction. Only commands without external effects
// may advance it. Extensions still receive undefined dispatch for dry runs.
const previews = new WeakSet<Transaction>();

export function markPreview(tr: Transaction): void {
  previews.add(tr);
}

export function isPreview(tr: Transaction): boolean {
  return previews.has(tr);
}
