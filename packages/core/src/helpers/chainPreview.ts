import type { EditorState, Transaction } from '@domternal/pm/state';

// State identity alone cannot identify the accepted root when another
// transaction is dispatched synchronously by a plugin or event listener.
export const chainReceipts = new WeakMap<Transaction, EditorState | null | undefined>();

// A chain check owns its transaction. Only commands without external effects
// may advance it. Extensions still receive undefined dispatch for dry runs.
const previews = new WeakSet<Transaction>();

export function markPreview(tr: Transaction): void {
  previews.add(tr);
}

export function isPreview(tr: Transaction): boolean {
  return previews.has(tr);
}

// A history event contains steps mapped against the committed document.
// Subsequent selection changes are safe, but extra steps invalidate the
// event's inverse and would also inherit its history metadata.
const historySteps = new WeakMap<Transaction, number>();

export function recordHistorySteps(tr: Transaction): void {
  historySteps.set(tr, tr.steps.length);
}

export function mixesHistoryWithEdits(tr: Transaction): boolean {
  const count = historySteps.get(tr);
  return count !== undefined && (tr.steps.length !== count || tr.storedMarksSet);
}
