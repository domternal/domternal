/**
 * Pastes cells into tables ahead of prosemirror-tables' tableEditing, whose
 * own paste handler throws "No cell with offset" when a pasted cell spans rows
 * up to the table's right edge and then pastes nothing. See helpers/pasteCells.ts.
 *
 * A paste whose image files are the paste, one whose content has no text of
 * its own as Core decides, goes to the view's image destination first, so a
 * screenshot pasted over a cell selection is inserted whether Table or the
 * image node comes first, instead of clearing the cells and inserting nothing.
 */
import { Plugin, PluginKey } from '@domternal/pm/state';
import { CellSelection } from '@domternal/pm/tables';
import { pasteClipboardImageFiles } from '@domternal/core/clipboard';
import { handleTablePaste } from '../helpers/pasteCells.js';

export const tableCellPastePluginKey = new PluginKey('tableCellPaste');

/** `reportError` receives an error a paste met, whose content is then pasted at the selection. */
export function createTableCellPastePlugin(reportError?: (error: Error) => void): Plugin {
  return new Plugin({
    key: tableCellPastePluginKey,
    props: {
      handlePaste(view, event, slice) {
        if (pasteClipboardImageFiles(view, event, slice)) return true;
        // A refused file can leave an empty slice. Do not let either table
        // handler repeat it over selected cells. Real empty cells still have nodes.
        if (slice.content.size === 0 && view.state.selection instanceof CellSelection) return true;
        return handleTablePaste(view, slice, reportError);
      },
    },
  });
}
