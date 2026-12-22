import { coreMessages } from '../messages/core.js';
import { localizedLabel } from '../utils/localizeMessage.js';
import { localizedGroup } from '../messages/presentation.js';
/**
 * Underline Mark
 *
 * Applies underline formatting to text.
 *
 * @example
 * ```ts
 * import { Underline } from '@domternal/core';
 *
 * const editor = new Editor({
 *   extensions: [Document, Paragraph, Text, Underline],
 * });
 *
 * // Toggle underline with keyboard shortcut: Mod-u
 * ```
 */
import { Mark } from '../Mark.js';
import type { CommandSpec } from '../types/Commands.js';
import type { ToolbarItem } from '../types/Toolbar.js';

/**
 * Options for the Underline mark
 */
export interface UnderlineOptions {
  /**
   * HTML attributes to add to the rendered element
   */
  HTMLAttributes: Record<string, unknown>;
}

/**
 * Underline mark for text formatting
 */
export const Underline = /* @__PURE__ */ Mark.create<UnderlineOptions>({
  name: 'underline',

  group: 'formatting',

  addOptions() {
    return {
      HTMLAttributes: {},
    };
  },

  parseHTML() {
    return [
      { tag: 'u' },
      {
        style: 'text-decoration',
        getAttrs: (value) => {
          if (typeof value !== 'string') return false;
          // text-decoration can be "underline" or "underline dotted" etc.
          return value.includes('underline') ? {} : false;
        },
      },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    return ['u', { ...this.options.HTMLAttributes, ...HTMLAttributes }, 0];
  },

  addKeyboardShortcuts() {
    return {
      'Mod-u': () => this.editor?.commands['toggleMark']?.('underline') ?? false,
    };
  },

  addCommands() {
    return {
      setUnderline:
        () =>
        ({ commands }) => commands.setMark('underline'),
      unsetUnderline:
        () =>
        ({ commands }) => commands.unsetMark('underline'),
      toggleUnderline:
        () =>
        ({ commands }) => commands.toggleMark('underline'),
    };
  },

  addToolbarItems(): ToolbarItem[] {
    return [
      {
        type: 'button',
        name: 'underline',
        command: 'toggleUnderline',
        isActive: 'underline',
        icon: 'textUnderline',
        ...localizedLabel(this.editor?.i18n, coreMessages.underline),
        shortcut: 'Mod-U',
        group: 'format',
        ...localizedGroup(this.editor?.i18n, coreMessages.groupFormat),
        priority: 180,
      },
    ];
  },
});

declare module '@domternal/core' {
  interface RawCommands {
    setUnderline: CommandSpec;
    unsetUnderline: CommandSpec;
    toggleUnderline: CommandSpec;
  }
}
