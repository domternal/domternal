import type { EditorState, Transaction } from '@domternal/pm/state';
import type { Node as DocumentNode } from '@domternal/pm/model';

type Observer = (event: { transaction: Transaction; appendedTransactions?: readonly Transaction[] }) => void;

/** Structural to keep the optional tool independent of the editor runtime. */
export interface InspectableEditor {
  readonly state: EditorState;
  readonly isDestroyed: boolean;
  on(event: 'transaction', callback: Observer): unknown;
  on(event: 'destroy', callback: () => void): unknown;
  off(event: 'transaction', callback: Observer): unknown;
  off(event: 'destroy', callback: () => void): unknown;
}

export interface EditorInspector {
  /** Stop collecting transactions and remove only this inspector. */
  destroy(): void;
  clear(): void;
}

/** Host-provided UI strings. The diagnostic output keeps its technical names. */
export interface EditorInspectorLabels {
  label: string;
  pause: string;
  clear: string;
  history: string;
}

function structure(state: EditorState): string {
  const { doc, selection } = state;
  const { $from, from, to } = selection;
  const lines = [
    'Selection  ' + String(from) + ' → ' + String(to) + (selection.empty ? ' (caret)' : ''),
    'Path  ' + Array.from({ length: $from.depth + 1 }, (_, level) => $from.node(level).type.name).join(' / '),
    'Marks  ' + ((state.storedMarks ?? $from.marks()).map(mark => mark.type.name).join(', ') || 'none'),
    '',
    'Document  ' + String(doc.childCount) + ' top-level blocks · size ' + String(doc.content.size),
  ];
  // Start at the selection rather than traversing a long prefix on every key.
  let remaining = 80;
  function describe(node: DocumentNode, position: number, depth: number): void {
    if (remaining <= 0) return;
    remaining--;
    const size = node.nodeSize;
    const label = node.isText ? 'text (' + String(size) + ')' : node.type.name;
    lines.push('  '.repeat(depth) + String(position) + '…' + String(position + size) + '  ' + label);
    if (depth >= 12 && node.childCount) { lines.push('  '.repeat(depth + 1) + '…'); return; }
    let next = position + 1;
    for (let i = 0; i < node.childCount && remaining; i++) {
      const child = node.child(i);
      describe(child, next, depth + 1);
      next += child.nodeSize;
    }
  }
  let index = $from.index(0);
  let position = $from.depth ? $from.before(1) : from;
  if (index > 0) lines.push('… ' + String(index) + ' earlier blocks');
  for (; index < doc.childCount && remaining; index++) {
    const child = doc.child(index);
    describe(child, position, 0);
    position += child.nodeSize;
  }
  if (!remaining) lines.push('… preview limit');
  return lines.join('\n');
}

/**
 * Development-only, local inspector. Records summaries of accepted dispatches,
 * never transactions, document text, attributes, metadata or previous states.
 */
export function mountEditorInspector(
  editor: InspectableEditor, host: HTMLElement, labels: EditorInspectorLabels,
): EditorInspector {
  if (editor.isDestroyed) throw new Error('Cannot inspect a destroyed editor');
  const owner = host.ownerDocument;
  const root = owner.createElement('section');
  root.setAttribute('aria-label', labels.label);
  root.contentEditable = 'false';
  root.className = 'dm-inspector';
  const button = (text: string): HTMLButtonElement => {
    const control = owner.createElement('button');
    control.type = 'button';
    control.textContent = text;
    root.append(control);
    return control;
  };
  const pause = button(labels.pause);
  pause.setAttribute('aria-pressed', 'false');
  const clearButton = button(labels.clear);
  const tree = owner.createElement('pre');
  const history = owner.createElement('pre');
  root.append(tree, history);
  const records: string[] = [];
  let paused = false;
  let disposed = false;
  let pending = false;
  let sequence = 0;

  function redraw(): void {
    pending = false;
    if (disposed || paused || editor.isDestroyed) return;
    tree.textContent = structure(editor.state);
    history.textContent = [labels.history, ...records].join('\n');
  }
  const receive: Observer = ({ transaction, appendedTransactions = [] }) => {
    if (disposed || paused) return;
    const transactions = [transaction, ...appendedTransactions];
    const steps = transactions.reduce((sum, item) => sum + item.steps.length, 0);
    const kind = transactions.some(tr => tr.docChanged) ? 'content'
      : transactions.some(tr => tr.selectionSet) ? 'selection' : 'state';
    records.unshift('#' + String(++sequence) + '  ' + kind + ' · steps ' + String(steps)
      + ' · appended ' + String(appendedTransactions.length));
    if (records.length > 50) records.pop();
    if (!pending) {
      pending = true;
      queueMicrotask(redraw);
    }
  };
  function toggle(): void {
    paused = !paused;
    pause.setAttribute('aria-pressed', String(paused));
    if (!paused) redraw();
  }
  function clear(): void {
    records.length = 0;
    history.textContent = labels.history;
  }
  function destroy(): void {
    if (disposed) return;
    disposed = true;
    editor.off('transaction', receive);
    editor.off('destroy', destroy);
    pause.removeEventListener('click', toggle);
    clearButton.removeEventListener('click', clear);
    records.length = 0;
    root.remove();
  }
  redraw();
  pause.addEventListener('click', toggle);
  clearButton.addEventListener('click', clear);
  host.append(root);
  editor.on('transaction', receive);
  editor.on('destroy', destroy);
  return { destroy, clear };
}
