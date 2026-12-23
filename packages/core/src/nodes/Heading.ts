import { coreMessages } from '../messages/core.js';
import { localizedLabel } from '../utils/localizeMessage.js';
import { localizedDescription, localizedGroup, messageAliases } from '../messages/presentation.js';
/**
 * Heading Node
 *
 * Block-level heading elements (h1-h6).
 * Supports configurable levels and markdown-style input rules.
 */

import { Node } from '../Node.js';
import { textblockTypeInputRule } from '../helpers/textblockTypeInputRule.js';
import { keymap } from '@domternal/pm/keymap';
import { Plugin, PluginKey, TextSelection } from '@domternal/pm/state';
import {
  configuredHeadingLevels, headingCannotStand, headingLevelAttribute, resolveHeadingLevel, unconfiguredTagPriority,
} from '../utils/headingLevel.js';
import { pastedAttributesPlugin } from '../utils/pastedAttributes.js';
import { extensionSchema } from '../utils/extensionSchema.js';
import type { CommandSpec } from '../types/Commands.js';
import type { ToolbarItem, ToolbarButton } from '../types/Toolbar.js';
import type { FloatingMenuItem } from '../types/FloatingMenu.js';

declare module '@domternal/core' {
  interface RawCommands {
    setHeading: CommandSpec<[attributes?: { level?: number }]>;
    toggleHeading: CommandSpec<[attributes?: { level?: number }]>;
  }
}

export interface HeadingOptions {
  /**
   * The heading levels this editor offers: a list of whole numbers
   * from 1 to 6. The first one is the default level. A repeated level counts
   * once, at its first position. An empty list disables heading parsing and
   * commands; stored headings still render as h1.
   */
  levels: number[];
  HTMLAttributes: Record<string, unknown>;
}

export const Heading = /* @__PURE__ */ Node.create<HeadingOptions>({
  name: 'heading',
  group: 'block',
  content: 'inline*',
  defining: true,

  addOptions() {
    return {
      levels: [1, 2, 3, 4],
      HTMLAttributes: {},
    };
  },

  addAttributes() {
    // Checked while the schema is built, so a misconfiguration fails the editor or SSR helper.
    const levels = configuredHeadingLevels(this.options.levels);
    return {
      level: {
        ...headingLevelAttribute(levels),
        // Every heading tag parses at the level it renders at, as JSON content loads it.
        parseHTML: (element: HTMLElement) => {
          const match = /^H([1-6])$/i.exec(element.tagName);
          return match?.[1] ? resolveHeadingLevel(parseInt(match[1], 10), levels) : levels[0] ?? 1;
        },
        renderHTML: () => {
          // Level is used in the tag name, not as an attribute
          return {};
        },
      },
    };
  },

  parseHTML() {
    // `this` is properly typed via ThisType<NodeContext<HeadingOptions>>
    // Every heading tag parses as a heading at the nearest configured level, as
    // JSON content loads it, instead of as a paragraph. A tag the levels lack
    // ranks below every rule at priority 1 or above, so an application node that
    // parses it wins, and among nodes built from Heading the one whose levels
    // hold the nearest level wins. Where a heading cannot stand, every heading
    // tag, a configured one too, parses as that block's text instead of moving
    // out of its list item, summary or preformatted block, which would split the
    // list or empty the summary.
    const levels = configuredHeadingLevels(this.options.levels);
    if (levels.length === 0) return [];
    const unconfigured = [1, 2, 3, 4, 5, 6].filter((level) => !levels.includes(level));
    // The schema is read at parse time: whether a list item, summary or code block can hold the
    // heading depends on the nodes it holds.
    const extension = this as object;
    const name = this.name;
    const standing = (element: HTMLElement): Record<string, never> | null => {
      const schema = extensionSchema(extension);
      const heading = schema?.nodes[name];
      return headingCannotStand(element, schema && heading ? { schema, heading } : undefined) ? null : {};
    };
    return [
      ...levels.map((level) => ({ tag: `h${String(level)}`, getAttrs: standing })),
      ...unconfigured.map((level) => ({
        tag: `h${String(level)}`,
        priority: unconfiguredTagPriority(level, levels),
        getAttrs: standing,
      })),
    ];
  },

  renderHTML({ node, HTMLAttributes }) {
    // A stored level the configuration lacks, for example from a client with
    // more levels, renders at the nearest configured level; the document keeps it.
    const level = resolveHeadingLevel(node.attrs['level'], configuredHeadingLevels(this.options.levels));
    return [`h${String(level)}`, { ...this.options.HTMLAttributes, ...HTMLAttributes }, 0];
  },

  addCommands() {
    const { name, options } = this;
    return {
      setHeading:
        (attributes?: { level?: number }) =>
        ({ commands }) => {
          const levels = configuredHeadingLevels(options.levels);
          const level = attributes?.level ?? levels[0] ?? 1;
          if (!levels.includes(level)) {
            return false;
          }
          return commands.setBlockType(name, { level });
        },
      toggleHeading:
        (attributes?: { level?: number }) =>
        ({ commands }) => {
          const levels = configuredHeadingLevels(options.levels);
          const level = attributes?.level ?? levels[0] ?? 1;
          if (!levels.includes(level)) {
            return false;
          }
          return commands.toggleBlockType(name, 'paragraph', { level });
        },
    };
  },

  addKeyboardShortcuts() {
    const shortcuts: Record<string, () => boolean> = {};
    const { options, editor } = this;

    configuredHeadingLevels(options.levels).forEach((level) => {
      shortcuts[`Mod-Alt-${String(level)}`] = () => {
        return editor?.commands['toggleHeading']?.({ level }) ?? false;
      };
    });

    // Notion-style Enter on a heading. Lives in addKeyboardShortcuts
    // (the COLLECTED keymap, plugin index 1 in the editor) rather than
    // in addProseMirrorPlugins so it fires BEFORE the BaseKeymap plugin
    // (index 2+, the angular wrapper's `DEFAULT_EXTENSIONS` register
    // BaseKeymap before user extensions). Without that ordering,
    // BaseKeymap's `liftEmptyBlock` would claim Enter on an empty
    // heading first and lift it out of its parent.
    //
    // Behaviour:
    //  - End of NON-EMPTY heading -> insert a paragraph as the next
    //    sibling and move the caret into it.
    //  - EMPTY heading -> convert IN PLACE to a paragraph (no extra
    //    block; lets users back out of an accidental `# ` input rule).
    //  - Mid / start-of-non-empty heading -> return false so the
    //    default split runs (text splits in place; both halves stay
    //    heading).
    //
    // ListItem.Enter / TaskItem.Enter both early-bail when the cursor
    // is in a non-paragraph textblock, so this handler also fires for
    // headings nested INSIDE a list item.
    shortcuts['Enter'] = (): boolean => {
      if (!editor) return false;
      const { state, view } = editor;
      const { selection } = state;
      if (!selection.empty) return false;
      const { $from } = selection;
      if ($from.parent.type.name !== 'heading') return false;

      const paragraphType = state.schema.nodes['paragraph'];
      if (!paragraphType) return false;

      // Empty heading: convert to paragraph in place.
      if ($from.parent.content.size === 0) {
        view.dispatch(
          state.tr.setNodeMarkup($from.before($from.depth), paragraphType).scrollIntoView(),
        );
        return true;
      }

      // Non-empty: only act at the END of the heading.
      if ($from.parentOffset !== $from.parent.content.size) return false;

      const after = $from.after($from.depth);
      const $after = state.doc.resolve(after);
      const indexAfter = $after.index();
      // Schema check: parent must accept paragraph at this position.
      // Critical for nested-in-li context where the listItem's content
      // rule (`paragraph block*`) restricts what can land where.
      if (!$after.parent.canReplaceWith(indexAfter, indexAfter, paragraphType)) {
        return false;
      }

      const tr = state.tr.insert(after, paragraphType.create());
      // Caret at offset 0 inside the new paragraph (`after + 1` skips
      // the paragraph's open token).
      tr.setSelection(TextSelection.create(tr.doc, after + 1));
      view.dispatch(tr.scrollIntoView());
      return true;
    };

    return shortcuts;
  },

  addToolbarItems(): ToolbarItem[] {
    const iconMap: Record<number, string> = {
      1: 'textHOne',
      2: 'textHTwo',
      3: 'textHThree',
      4: 'textHFour',
    };

    const headingItems: ToolbarButton[] = configuredHeadingLevels(this.options.levels)
      .filter((level) => level <= 4)
      .map((level) => ({
        type: 'button' as const,
        name: `heading${String(level)}`,
        command: 'toggleHeading',
        commandArgs: [{ level }],
        isActive: { name: 'heading', attributes: { level } },
        icon: iconMap[level] ?? 'textH',
        ...localizedLabel(this.editor?.i18n, coreMessages.headingLevel, { level }),
        shortcut: `Mod-Alt-${String(level)}`,
      }));

    const paragraphItem: ToolbarButton = {
      type: 'button',
      name: 'paragraph',
      command: 'setParagraph',
      isActive: 'paragraph',
      icon: 'textT',
      ...localizedLabel(this.editor?.i18n, coreMessages.normalText),
      shortcut: 'Mod-Alt-0',
    };

    return [
      {
        type: 'dropdown',
        name: 'heading',
        icon: 'textH',
        ...localizedLabel(this.editor?.i18n, coreMessages.heading),
        items: [paragraphItem, ...headingItems],
        group: 'blocks',
        ...localizedGroup(this.editor?.i18n, coreMessages.groupBlocks),
        priority: 200,
        dynamicIcon: true,
      },
    ];
  },

  addFloatingMenuItems(): FloatingMenuItem[] {
    const iconMap: Record<number, string> = {
      1: 'textHOne',
      2: 'textHTwo',
      3: 'textHThree',
    };
    const descriptionMap = {
      1: localizedDescription(this.editor?.i18n, coreMessages.headingBigDescription),
      2: localizedDescription(this.editor?.i18n, coreMessages.headingMediumDescription),
      3: localizedDescription(this.editor?.i18n, coreMessages.headingSmallDescription),
    };
    // Only levels 1-3 in the quick-insert menu; deeper levels stay toolbar-only.
    return configuredHeadingLevels(this.options.levels)
      .filter((level) => level <= 3)
      .map((level): FloatingMenuItem => ({
        name: `heading-${String(level)}`,
        ...localizedLabel(this.editor?.i18n, coreMessages.headingLevel, { level }),
        ...(level === 1 || level === 2 || level === 3
          ? descriptionMap[level]
          : localizedDescription(this.editor?.i18n, coreMessages.headingDescription)),
        icon: iconMap[level] ?? 'textH',
        group: 'Basic',
        ...localizedGroup(this.editor?.i18n, coreMessages.groupBasic),
        priority: 210 - level * 10,
        keywords: messageAliases(this.editor?.i18n, coreMessages.headingLevel, [`h${String(level)}`]),
        shortcut: '#'.repeat(level) + ' ',
        command: 'toggleHeading',
        commandArgs: [{ level }],
      }));
  },

  addProseMirrorPlugins() {
    const { options, editor } = this;

    // Build a map from code (e.g. 'Digit2') to heading level for levels
    // where Alt produces special characters on macOS, preventing the
    // regular keymap from matching.
    const codeToLevel: Record<string, number> = {};
    for (const level of configuredHeadingLevels(options.levels)) {
      codeToLevel[`Digit${String(level)}`] = level;
    }
    // Also handle Mod-Alt-0 for setParagraph
    codeToLevel['Digit0'] = 0;

    return [
      // Keeps levels that are not heading levels out of pasted slice context.
      pastedAttributesPlugin('unsupported-heading-level'),
      new Plugin({
        key: new PluginKey('headingKeydownFix'),
        props: {
          handleDOMEvents: {
            keydown(view, event) {
              // A handleDOMEvents keydown runs before PM's editable gate (unlike
              // a keymap), so without this a read-only editor still changes level.
              if (!view.editable) return false;
              if (!event.altKey || !(event.metaKey || event.ctrlKey)) return false;
              const level = codeToLevel[event.code];
              if (level === undefined) return false;

              event.preventDefault();
              if (level === 0) {
                editor?.commands['setParagraph']?.();
              } else {
                editor?.commands['toggleHeading']?.({ level });
              }
              return true;
            },
          },
        },
      }),
      keymap({
        Backspace: ((state, dispatch) => {
          const { selection } = state;
          if (!selection.empty) return false;

          const { $from } = selection;
          if ($from.parentOffset !== 0) return false;
          if ($from.parent.type.name !== 'heading') return false;

          const paragraphType = state.schema.nodes['paragraph'];
          if (!paragraphType) return false;

          if (dispatch) {
            dispatch(
              state.tr.setNodeMarkup($from.before($from.depth), paragraphType).scrollIntoView()
            );
          }
          return true;
        }),
      }),
    ];
  },

  addInputRules() {
    const { nodeType, options } = this;

    if (!nodeType) {
      return [];
    }

    const levels = configuredHeadingLevels(options.levels);
    if (levels.length === 0) return [];
    const maxLevel = Math.max(...levels);
    return [
      textblockTypeInputRule({
        find: new RegExp(`^(#{1,${String(maxLevel)}})\\s$`),
        type: nodeType,
        getAttributes: (match) => {
          const hashes = match[1];
          if (!hashes) {
            return null;
          }
          const level = hashes.length;
          // Only convert if this level is enabled
          if (!levels.includes(level)) {
            return null;
          }
          return { level };
        },
      }),
    ];
  },
});
