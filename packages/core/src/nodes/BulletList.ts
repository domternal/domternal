import { coreMessages } from '../messages/core.js';
import { localizedLabel } from '../utils/localizeMessage.js';
import { localizedDescription, localizedGroup, messageAliases } from '../messages/presentation.js';
/**
 * BulletList Node
 *
 * Block-level unordered list container.
 * Supports markdown-style input rules and keyboard shortcuts.
 */

import { Node } from '../Node.js';
import { wrappingInputRule, notInsideList } from '../helpers/wrappingInputRule.js';
import type { CommandSpec } from '../types/Commands.js';
import type { ToolbarItem } from '../types/Toolbar.js';
import type { FloatingMenuItem } from '../types/FloatingMenu.js';
import { ListItem } from './ListItem.js';
import { listMarkerAttribute } from '../utils/listMarker.js';

declare module '@domternal/core' {
  interface RawCommands {
    toggleBulletList: CommandSpec;
    turnIntoBulletList: CommandSpec;
  }
}

export interface BulletListOptions {
  HTMLAttributes: Record<string, unknown>;
  itemTypeName: string;
}

export const BulletList = /* @__PURE__ */ Node.create<BulletListOptions>({
  name: 'bulletList',
  group: 'block list',
  content: 'listItem+',

  addOptions() {
    return {
      HTMLAttributes: {},
      itemTypeName: 'listItem',
    };
  },

  addAttributes() {
    return { listStyleType: listMarkerAttribute('bulletList') };
  },

  parseHTML() {
    return [{ tag: 'ul' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['ul', { ...this.options.HTMLAttributes, ...HTMLAttributes }, 0];
  },

  addCommands() {
    const { name, options } = this;
    return {
      toggleBulletList:
        () =>
        ({ commands }) => {
          return commands.toggleList(name, options.itemTypeName);
        },
      // Notion "turn into" (slash menu / block menu): convert only the cursor's
      // item and split the run, instead of retyping the whole list.
      turnIntoBulletList:
        () =>
        ({ commands }) => {
          return commands.toggleList(name, options.itemTypeName, undefined, { perItem: true });
        },
    };
  },

  addToolbarItems(): ToolbarItem[] {
    return [
      {
        type: 'button',
        name: 'bulletList',
        command: 'toggleBulletList',
        isActive: 'bulletList',
        icon: 'listBullets',
        ...localizedLabel(this.editor?.i18n, coreMessages.bulletList),
        shortcut: 'Mod-Shift-8',
        group: 'lists',
        ...localizedGroup(this.editor?.i18n, coreMessages.groupListsToolbar),
        priority: 200,
      },
    ];
  },

  addFloatingMenuItems(): FloatingMenuItem[] {
    return [
      {
        name: 'bullet-list',
        ...localizedLabel(this.editor?.i18n, coreMessages.bulletedList),
        ...localizedDescription(this.editor?.i18n, coreMessages.bulletedListDescription),
        icon: 'listBullets',
        group: 'Lists',
        ...localizedGroup(this.editor?.i18n, coreMessages.groupLists),
        priority: 200,
        keywords: messageAliases(this.editor?.i18n, coreMessages.bulletedList),
        shortcut: '- ',
        command: 'turnIntoBulletList',
        // Don't offer "Bulleted list" while cursor is already inside one,
        // otherwise picking it lifts the user out of the list.
        hideWhenInside: ['bulletList'],
      },
    ];
  },

  addKeyboardShortcuts() {
    const { editor } = this;
    return {
      'Mod-Shift-8': () => {
        return editor?.commands['toggleBulletList']?.() ?? false;
      },
    };
  },

  addExtensions() {
    return [ListItem];
  },

  addInputRules() {
    const { nodeType } = this;

    if (!nodeType) {
      return [];
    }

    return [
      // - item
      wrappingInputRule({ find: /^\s*[-]\s$/, type: nodeType, guard: notInsideList, joinForward: true }),
      // * item
      wrappingInputRule({ find: /^\s*[*]\s$/, type: nodeType, guard: notInsideList, joinForward: true }),
      // + item
      wrappingInputRule({ find: /^\s*[+]\s$/, type: nodeType, guard: notInsideList, joinForward: true }),
    ];
  },
});
