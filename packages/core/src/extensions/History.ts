import { coreMessages } from '../messages/core.js';
import { localizedLabel } from '../utils/localizeMessage.js';
import { localizedGroup } from '../messages/presentation.js';
/**
 * History Extension
 *
 * Provides undo/redo functionality using prosemirror-history.
 */
import { createAccumulatingDispatch } from '../commandPropsBuilder.js';
import { isPreview, recordHistorySteps } from '../helpers/chainPreview.js';
import { Plugin } from '@domternal/pm/state';
import { history, isHistoryTransaction, undo, redo } from '@domternal/pm/history';
import { Extension } from '../Extension.js';
import type { CommandSpec } from '../types/Commands.js';
import type { ToolbarItem } from '../types/Toolbar.js';

declare module '@domternal/core' {
  interface RawCommands {
    undo: CommandSpec;
    redo: CommandSpec;
  }
}

export interface HistoryOptions {
  /**
   * Maximum number of undo steps to keep in history.
   * @default 100
   */
  depth: number;

  /**
   * Time in milliseconds to group changes into a single undo step.
   * Changes within this delay will be combined.
   * @default 500
   */
  newGroupDelay: number;
}

function historyCommand(apply: typeof undo): CommandSpec {
  return () => ({ state, tr, dispatch }) => {
    if (tr.docChanged || tr.storedMarksSet || isHistoryTransaction(tr)) return false;
    // Preview the event on the checker's isolated transaction only.
    const accepted = apply(state, dispatch ?? (isPreview(tr) ? createAccumulatingDispatch(tr) : undefined));
    if (isHistoryTransaction(tr)) recordHistorySteps(tr);
    return accepted;
  };
}

export const History = /* @__PURE__ */ Extension.create<HistoryOptions>({
  name: 'history',

  addOptions() {
    return {
      depth: 100,
      newGroupDelay: 500,
    };
  },

  addCommands() {
    return {
      undo: historyCommand(undo),
      redo: historyCommand(redo),
    };
  },

  addToolbarItems(): ToolbarItem[] {
    return [
      {
        type: 'button',
        name: 'undo',
        command: 'undo',
        icon: 'arrowCounterClockwise',
        ...localizedLabel(this.editor?.i18n, coreMessages.undo),
        shortcut: 'Mod-Z',
        group: 'history',
        ...localizedGroup(this.editor?.i18n, coreMessages.groupHistory),
        priority: 200,
      },
      {
        type: 'button',
        name: 'redo',
        command: 'redo',
        icon: 'arrowClockwise',
        ...localizedLabel(this.editor?.i18n, coreMessages.redo),
        shortcut: 'Mod-Shift-Z',
        group: 'history',
        ...localizedGroup(this.editor?.i18n, coreMessages.groupHistory),
        priority: 190,
      },
    ];
  },

  addKeyboardShortcuts() {
    return {
      'Mod-z': () => this.editor?.commands.undo() ?? false,
      'Mod-Shift-z': () => this.editor?.commands.redo() ?? false,
      'Mod-y': () => this.editor?.commands.redo() ?? false,
    };
  },

  addProseMirrorPlugins() {
    // Keep the upstream key, commands and beforeinput handler. Reinitialize
    // only this field, and only when a replacement survives all filters.
    const { spec }: Plugin<unknown> = history(this.options);
    const field = spec.state;
    if (!field) throw new Error('History requires a state field');
    return [new Plugin<unknown>({
      ...spec,
      state: {
        ...field,
        apply(tr, previous, oldState, next) {
          if (tr.getMeta('domternal:resetHistory') === true) {
            return field.init.call(this, { doc: tr.doc }, next);
          }
          return field.apply.call(this, tr, previous, oldState, next);
        },
      },
    })];
  },
});
