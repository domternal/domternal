/**
 * Block (display) LaTeX math node (atom). The LaTeX source lives in the `latex`
 * attribute (serialized as `data-latex`); the visual math is produced by the node
 * view via the injected renderer. Authoring: the `insertMathBlock` command, the
 * `$$` input rule, and slash/toolbar items.
 */
import { Node, localizeMessage, localizedLabel, coreMessages } from '@domternal/core';
import { mathMessages } from './messages.js';
import type { CommandSpec, ToolbarItem, FloatingMenuItem } from '@domternal/core';
import { InputRule } from '@domternal/pm/inputrules';
import { NodeSelection } from '@domternal/pm/state';
import type { EditorState } from '@domternal/pm/state';
import { MATH_BLOCK_NAME } from './shared.js';
import type { MathOptions } from './shared.js';
import { createMathNodeView } from './createMathNodeView.js';
import { MathEditing, mathEditPluginKey } from './MathEditing.js';

export type MathBlockOptions = MathOptions;

declare module '@domternal/core' {
  interface RawCommands {
    insertMathBlock: CommandSpec<[latex?: string]>;
  }
}

export const MathBlock = Node.create<MathOptions>({
  name: MATH_BLOCK_NAME,
  group: 'block',
  atom: true,
  selectable: true,
  draggable: true,

  addOptions() {
    return {
      renderer: null,
      HTMLAttributes: {},
    };
  },

  addAttributes() {
    return {
      latex: {
        default: '',
        parseHTML: (element: HTMLElement): string => element.getAttribute('data-latex') ?? '',
        renderHTML: (attributes: Record<string, unknown>): Record<string, string> => {
          const latex = (attributes['latex'] as string | undefined) ?? '';
          return latex ? { 'data-latex': latex } : {};
        },
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="math-block"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'div',
      {
        ...this.options.HTMLAttributes,
        ...HTMLAttributes,
        'data-type': 'math-block',
      },
    ];
  },

  leafText(node) {
    const latex = (node.attrs['latex'] as string | undefined) ?? '';
    return latex ? `$$${latex}$$` : '';
  },

  addExtensions() {
    return [MathEditing.configure({ renderer: this.options.renderer })];
  },

  addNodeView() {
    return createMathNodeView({
      renderer: this.options.renderer,
      displayMode: true,
      editKey: mathEditPluginKey,
      ...(this.editor?.i18n ? { i18n: this.editor.i18n } : {}),
    });
  },

  addCommands() {
    return {
      insertMathBlock:
        (latex = '') =>
        ({ tr, dispatch }) => {
          const type = this.nodeType;
          if (!type) return false;
          const { $from, $to } = tr.selection;
          if ($from.parent.type.spec.code) return false;
          // Prefer replacing an empty line, but keep the required first paragraph
          // of a list item. Only allow an exact fit so the editor opens on the
          // equation and never splits a fixed structure such as a disclosure.
          const depth = $from.depth;
          const container = depth > 0 ? $from.node(depth - 1) : $to.parent;
          const index = depth > 0 ? $from.index(depth - 1) : $to.index();
          const replaceLine = depth > 0 && $from.parent.isTextblock &&
            $from.parent.content.size === 0 && container.canReplaceWith(index, index + 1, type);
          const after = depth > 0 ? index + 1 : index;
          if (!replaceLine && !container.canReplaceWith(after, after, type)) return false;
          if (dispatch) {
            const node = type.create({ latex });
            const end = depth > 0 ? $from.after(depth) : $to.pos;
            const pos = replaceLine ? $from.before(depth) : end;
            tr.replaceWith(pos, end, node);
            if (!latex) {
              tr.setMeta(mathEditPluginKey, { pos, latex: '', displayMode: true });
            }
            dispatch(tr);
          }
          return true;
        },
    };
  },

  addKeyboardShortcuts() {
    return {
      // Keyboard path to edit a selected equation (WCAG 2.1.1): when the block
      // math atom is node-selected, Enter opens the same edit popover as a click.
      Enter: () => {
        const editor = this.editor;
        const type = this.nodeType;
        if (!editor?.view.editable || !type) return false;
        const { selection } = editor.state;
        if (!(selection instanceof NodeSelection) || selection.node.type !== type) return false;
        const latex = selection.node.attrs['latex'] as string;
        editor.view.dispatch(
          editor.state.tr.setMeta(mathEditPluginKey, { pos: selection.from, latex, displayMode: true }),
        );
        return true;
      },
    };
  },

  addInputRules() {
    const type = this.nodeType;
    if (!type) return [];
    return [
      new InputRule(
        /^\$\$$/,
        (state: EditorState, _match: RegExpMatchArray, start: number, end: number) => {
          const $start = state.doc.resolve(start);
          const depth = $start.depth;
          if (depth === 0 || $start.parent.type.spec.code) return null;
          // Only an otherwise empty line: the equation takes the place of the
          // whole line, so text after the caret would be deleted with it. A
          // selection that runs on past the end of the line stays ordinary typing.
          if (end !== $start.end()) return null;
          const container = $start.node(depth - 1);
          const index = $start.index(depth - 1);
          const node = type.create({ latex: '' });
          const { tr } = state;
          let pos: number;
          if (container.canReplaceWith(index, index + 1, type)) {
            pos = $start.before();
            tr.replaceWith(pos, $start.after(), node);
          } else if (container.canReplaceWith(index + 1, index + 1, type)) {
            // The container needs its leading textblock (a list or task item is
            // `paragraph block*`): keep the emptied line and put the equation
            // after it, as insertMathBlock does, so the editor opens on it.
            tr.delete(start, end);
            pos = tr.mapping.map($start.after());
            tr.insert(pos, node);
          } else {
            // No block equation fits here, such as in a details summary.
            return null;
          }
          tr.setMeta(mathEditPluginKey, { pos, latex: '', displayMode: true });
          return tr;
        },
      ),
    ];
  },

  addToolbarItems(): ToolbarItem[] {
    const i18n = this.editor?.i18n;
    const group = localizeMessage(i18n, coreMessages.groupInsert);
    return [
      {
        type: 'button',
        name: 'mathBlock',
        command: 'insertMathBlock',
        icon: 'sigma',
        ...localizedLabel(i18n, mathMessages.block),
        group: 'insert',
        groupLabel: group.text, groupLabelLanguage: group.language,
        priority: 44,
      },
    ];
  },

  addFloatingMenuItems(): FloatingMenuItem[] {
    const i18n = this.editor?.i18n;
    const group = localizeMessage(i18n, coreMessages.groupAdvanced);
    const description = localizeMessage(i18n, mathMessages.blockDescription);
    return [
      {
        name: 'mathBlock',
        ...localizedLabel(i18n, mathMessages.block),
        description: description.text, descriptionLanguage: description.language,
        icon: 'sigma',
        group: 'Advanced',
        groupLabel: group.text, groupLabelLanguage: group.language,
        priority: 79,
        keywords: [...(i18n?.getSearchAliases(mathMessages.block) ?? mathMessages.block.technicalAliases ?? [])],
        command: 'insertMathBlock',
      },
    ];
  },
});
