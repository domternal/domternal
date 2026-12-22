import { coreMessages } from '../messages/core.js';
import { localizedLabel } from '../utils/localizeMessage.js';
import { localizedGroup } from '../messages/presentation.js';
/**
 * LineHeight Extension
 *
 * Adds line height styling to block nodes.
 *
 * @example
 * ```ts
 * import { LineHeight } from '@domternal/core';
 *
 * const editor = new Editor({
 *   extensions: [
 *     // ... other extensions
 *     LineHeight.configure({
 *       types: ['paragraph', 'heading'],
 *       lineHeights: ['1', '1.5', '2'],
 *     }),
 *   ],
 * });
 *
 * editor.commands.setLineHeight('1.5');
 * editor.commands.unsetLineHeight();
 * ```
 */
import { Extension } from '../Extension.js';
import type { CommandSpec } from '../types/Commands.js';
import type { ToolbarItem } from '../types/Toolbar.js';
import { isSafeCssValue } from '../helpers/isSafeCssValue.js';

declare module '@domternal/core' {
  interface RawCommands {
    setLineHeight: CommandSpec<[lineHeight: string]>;
    unsetLineHeight: CommandSpec;
  }
}

export interface LineHeightOptions {
  /**
   * Node types that should support line height.
   * @default ['paragraph', 'heading']
   */
  types: string[];

  /**
   * List of allowed line heights (e.g., ['1', '1.5', '2']).
   * If empty, all values are allowed.
   * @default ['1', '1.15', '1.25', '1.5', '2']
   */
  lineHeights: string[];

  /**
   * Default line height value.
   * @default null
   */
  defaultLineHeight: string | null;
}

/** A stored line height as CSS: a finite number, such as 1.5, is written as its digits. */
function cssLineHeight(value: unknown): unknown {
  return typeof value === 'number' && Number.isFinite(value) ? String(value) : value;
}

export const LineHeight = /* @__PURE__ */ Extension.create<LineHeightOptions>({
  name: 'lineHeight',

  addOptions() {
    return {
      types: ['paragraph', 'heading'],
      lineHeights: ['1', '1.15', '1.25', '1.5', '2'],
      defaultLineHeight: null,
    };
  },

  addGlobalAttributes() {
    return [
      {
        types: this.options.types,
        attributes: {
          lineHeight: {
            default: this.options.defaultLineHeight,
            parseHTML: (element: HTMLElement) => {
              return element.style.lineHeight || this.options.defaultLineHeight;
            },
            renderHTML: (attributes: Record<string, unknown>) => {
              const lineHeight = cssLineHeight(attributes['lineHeight']) as string | null;

              // Don't render if it's the default
              if (!lineHeight || lineHeight === this.options.defaultLineHeight) {
                return null;
              }

              // Validate if lineHeights list is provided
              if (
                this.options.lineHeights.length > 0 &&
                !this.options.lineHeights.includes(lineHeight)
              ) {
                return null;
              }

              // Without a list, only a value that cannot add a declaration
              // or load a resource is written, such as 1.5 stored as a
              // number; the document keeps any other.
              if (!isSafeCssValue(lineHeight)) return null;

              return { style: `line-height: ${lineHeight}` };
            },
          },
        },
      },
    ];
  },

  addCommands() {
    return {
      setLineHeight:
        (lineHeight: string) =>
        ({ commands }) => {
          // Validate if lineHeights list is provided
          if (
            this.options.lineHeights.length > 0 &&
            !this.options.lineHeights.includes(lineHeight)
          ) {
            return false;
          }
          if (!isSafeCssValue(cssLineHeight(lineHeight))) return false;

          return this.options.types
            .map((type) => commands.updateAttributes(type, { lineHeight }))
            .some(Boolean);
        },

      unsetLineHeight:
        () =>
        ({ commands }) => {
          return this.options.types
            .map((type) => commands.resetAttributes(type, 'lineHeight'))
            .some(Boolean);
        },
    };
  },

  addToolbarItems(): ToolbarItem[] {
    if (this.options.lineHeights.length === 0) return [];

    const types = this.options.types;
    return [
      {
        type: 'dropdown',
        name: 'lineHeight',
        icon: 'lineSpacing',
        ...localizedLabel(this.editor?.i18n, coreMessages.lineHeight),
        group: 'textStyle',
        ...localizedGroup(this.editor?.i18n, coreMessages.groupTextStyle),
        priority: 50,
        displayMode: 'text',
        dynamicLabel: true,
        items: [
          ...this.options.lineHeights.map((lh, i) => ({
            type: 'button' as const,
            name: `lineHeight-${lh}`,
            command: 'setLineHeight',
            commandArgs: [lh],
            isActive: types.map((t) => ({ name: t, attributes: { lineHeight: lh } })),
            icon: 'lineSpacing',
            label: lh,
            priority: 200 - i,
          })),
          {
            type: 'button' as const,
            name: 'unsetLineHeight',
            command: 'unsetLineHeight',
            icon: 'lineSpacing',
            ...localizedLabel(this.editor?.i18n, coreMessages.lineHeightDefault),
          },
        ],
      },
    ];
  },
});
