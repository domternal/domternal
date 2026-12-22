import { findParentNode, isInListItemLabel, liftCurrentListItem } from '@domternal/core';
import type { Command } from '@domternal/core';
import { Fragment } from '@domternal/pm/model';
import type { Node, NodeRange, ResolvedPos } from '@domternal/pm/model';
import { NodeSelection, Selection, TextSelection } from '@domternal/pm/state';

interface Replacement {
  from: number;
  to: number;
  content: Fragment;
  summaryPos?: number;
}

function checked(doc: Node, replacement: Replacement): Replacement | null {
  const { from, to, content } = replacement;
  const $start = doc.resolve(from);
  const $end = doc.resolve(to);
  return $start.sameParent($end) && $start.parent.canReplace($start.index(), $end.index(), content)
    ? replacement : null;
}

/** Preserve the list around selected items, including task state and numbering. */
function listPart(range: NodeRange, start: number, end: number): Node {
  const { parent, $from, depth } = range;
  const items = $from.doc.slice($from.posAtIndex(start, depth), $from.posAtIndex(end, depth)).content;
  if (!start) return parent.copy(items);

  const attrs = { ...parent.attrs };
  // Only the first part keeps the original wrapper's identity.
  delete attrs['id'];
  if (parent.type.name === 'orderedList') attrs['start'] = Number(attrs['start']) + start;
  return parent.type.create(attrs, items, parent.marks);
}

function wrap($from: ResolvedPos, $to: ResolvedPos): Replacement | null {
  const { doc } = $from;
  const { details, detailsContent, detailsSummary } = doc.type.schema.nodes;
  if (!details || !detailsContent || !detailsSummary) return null;
  for (let d = $from.depth; d > 0; d--) {
    if ($from.node(d).type === details) return null;
  }

  let range = $from.blockRange($to);
  if (!range) return null;
  // A list label is required at index zero. Wrap its item with the list instead.
  if (!range.startIndex && ['listItem', 'taskItem'].includes(range.parent.type.name)) {
    const list = $from.node(range.depth - 1);
    range = $from.blockRange($to, node => node === list);
    if (!range) return null;
  }

  let from = range.start;
  let to = range.end;
  let blocks = doc.slice(from, to).content;
  const result: Node[] = [];
  let after: Node | undefined;
  if (['orderedList', 'bulletList', 'taskList'].includes(range.parent.type.name)) {
    const { depth, startIndex, endIndex, parent } = range;
    from = $from.before(depth);
    to = $from.after(depth);
    if (startIndex) result.push(listPart(range, 0, startIndex));
    blocks = Fragment.from(listPart(range, startIndex, endIndex));
    if (endIndex < parent.childCount) after = listPart(range, endIndex, parent.childCount);
  }

  // A text selection spanning cells or rows contains structural nodes.
  // Never insert them as direct children of detailsContent.
  if (!detailsContent.validContent(blocks)) return null;
  const summaryPos = from + (result[0]?.nodeSize ?? 0) + 2;
  result.push(details.create(null, [detailsSummary.create(), detailsContent.create(null, blocks)]));
  if (after) result.push(after);
  return checked(doc, { from, to, content: Fragment.fromArray(result), summaryPos });
}

function unwrap(doc: Node, from: number, details: Node): Replacement | null {
  const summary = details.firstChild;
  const body = details.lastChild;
  if (!summary || !body) return null;
  let content = body.content;
  if (summary.content.size) {
    const type = doc.resolve(from).parent.type.contentMatch.defaultType;
    if (!type?.validContent(summary.content)) return null;
    content = content.addToStart(type.create(null, summary.content));
  }
  return checked(doc, { from, to: from + details.nodeSize, content });
}

type Action = 'set' | 'unset' | 'toggle';

/** Validate every cell before making the first change. Apply right to left. */
function cellChanges(selection: Selection, action: Action): Replacement[] | null {
  const cells = selection.ranges.map(({ $from, $to }) => {
    const node = $from.parent.childCount === 1 ? $from.parent.firstChild : null;
    return { $from, $to, details: node?.type.name === 'details' ? node : null };
  });
  const removing = action === 'unset' || (action === 'toggle' && cells.every(cell => cell.details));
  const changes: Replacement[] = [];
  for (const { $from, $to, details } of cells) {
    if (removing ? !details : details) continue;
    const change = details ? unwrap($from.doc, $from.pos, details) : wrap($from, $to);
    if (!change) return null;
    changes.push(change);
  }
  return changes.sort((a, b) => b.from - a.from);
}

/** Prefer a selected disclosure over its ancestors, including in a nested body. */
export function selectedDetails(selection: Selection): { node: Node; pos: number } | null {
  if (selection instanceof NodeSelection && selection.node.type.name === 'details') {
    return { node: selection.node, pos: selection.from };
  }
  return findParentNode(node => node.type.name === 'details')(selection) ?? null;
}

export function changeDetails(action: Action): Command {
  return ({ state, tr, dispatch }) => {
    const { selection } = tr;
    if ('$anchorCell' in selection || selection.ranges.length > 1) {
      const changes = cellChanges(selection, action);
      if (!changes?.length) return false;
      if (dispatch) {
        for (const { from, to, content } of changes) tr.replaceWith(from, to, content);
        dispatch(tr.scrollIntoView());
      }
      return true;
    }

    const current = selectedDetails(selection);
    if (current ? action === 'set' : action === 'unset') return false;

    // A label conversion lifts the current item before wrapping. Stage that lift on
    // the pending state so a failed wrap cannot leave partial edits in a chain.
    const lift = !current && action === 'toggle' && selection.empty && isInListItemLabel(selection.$from);
    const target = lift ? state.tr : tr;
    if (lift && !liftCurrentListItem(state, target)) return false;

    const change = current ? unwrap(target.doc, current.pos, current.node)
      : wrap(target.selection.$from, target.selection.$to);
    if (!change) return false;
    if (dispatch) {
      const { from, to, content, summaryPos } = change;
      target.replaceWith(from, to, content);
      const $start = target.doc.resolve(from);
      target.setSelection(summaryPos !== undefined
        ? TextSelection.create(target.doc, summaryPos)
        : Selection.findFrom($start, 1, true) ?? Selection.near($start));
      dispatch(target.scrollIntoView());
    }
    return true;
  };
}
