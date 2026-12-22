import { coreMessages } from '../messages/core.js';
import { localizedLabel } from '../utils/localizeMessage.js';
import { localizedGroup } from '../messages/presentation.js';
/**
 * TextColor Extension
 *
 * Adds text color styling via the TextStyle mark.
 * Requires TextStyle mark to be enabled.
 *
 * @example
 * ```ts
 * import { TextStyle, TextColor } from '@domternal/core';
 *
 * const editor = new Editor({
 *   extensions: [
 *     // ... other extensions
 *     TextStyle,
 *     TextColor, // uses the default 25-color palette
 *   ],
 * });
 *
 * editor.commands.setTextColor('#ff0000');
 * editor.commands.unsetTextColor();
 * ```
 */
import { Extension } from '../Extension.js';
import { normalizeColor } from '../helpers/normalizeColor.js';
import type { CommandSpec } from '../types/Commands.js';
import type { ToolbarItem } from '../types/Toolbar.js';
import { TextStyle } from '../marks/TextStyle.js';
import { isBlankStyleValue, isSafeCssValue } from '../helpers/isSafeCssValue.js';
import { textColorPreview, textColorReadabilityPlugin } from '../utils/textColorReadability.js';
import type { TextColorPreview, TextColorPreviewMark } from '../utils/textColorReadability.js';
import { ExtensionConfigurationError } from '../ExtensionConfigurationError.js';

declare module '@domternal/core' {
  interface RawCommands {
    setTextColor: CommandSpec<[color: string]>;
    unsetTextColor: CommandSpec;
    setTextColorToken: CommandSpec<[token: string | null]>;
    unsetTextColorToken: CommandSpec;
  }
}

/**
 * Default 25-color palette (5 columns x 5 rows).
 * Row 1: neutrals (black → white)
 * Row 2: pastel tints
 * Row 3: vivid / saturated
 * Row 4: medium shades
 * Row 5: dark shades
 *
 * Columns: Red, Orange/Yellow, Green, Blue, Purple
 */
export const DEFAULT_TEXT_COLORS: string[] = [
  // Row 1 - Neutrals
  '#000000', '#595959', '#a6a6a6', '#d9d9d9', '#ffffff',
  // Row 2 - Pastel
  '#ffc9c9', '#fff3bf', '#b2f2bb', '#a5d8ff', '#d0bfff',
  // Row 3 - Vivid
  '#e03131', '#f08c00', '#2f9e44', '#1971c2', '#7048e8',
  // Row 4 - Medium
  '#ff6b6b', '#ffd43b', '#69db7c', '#4dabf7', '#9775fa',
  // Row 5 - Dark
  '#c92a2a', '#e67700', '#2b8a3e', '#1864ab', '#6741d9',
];

export interface TextColorOptions {
  /**
   * List of color values for the palette.
   * Defaults to a 25-color grid (5 cols x 5 rows).
   * Pass a custom array to restrict to specific colors.
   */
  colors: string[];

  /**
   * Number of columns in the palette grid.
   * @default 5
   */
  columns: number;

  /**
   * `auto` adjusts hard-to-read literal colors in the live editor using the measured background. Requires the theme's
   * readability styles. Stored content, serialization, clipboard HTML and print keep the authored color. Token colors,
   * translucent text and paint this policy cannot measure are unchanged. Custom mark views take precedence.
   * @default 'original'
   */
  contrast?: 'original' | 'auto';
}

export interface TextColorStorage {
  /** Apply this extension's presentation policy to an isolated schema-rendered preview, without editing its content. */
  preview(root: HTMLElement, marks: readonly TextColorPreviewMark[]): TextColorPreview | null;
}
export type { TextColorPreview, TextColorPreviewMark } from '../utils/textColorReadability.js';

export const TextColor = /* @__PURE__ */ Extension.create<TextColorOptions, TextColorStorage>({
  name: 'textColor',

  dependencies: ['textStyle'],

  addOptions() {
    return {
      colors: DEFAULT_TEXT_COLORS,
      columns: 5,
      contrast: 'original',
    };
  },

  addStorage() {
    return { preview: (root, marks) => this.options.contrast === 'auto' ? textColorPreview(root, marks) : null };
  },

  onBeforeCreate() {
    const contrast: unknown = this.options.contrast;
    if (contrast !== undefined && contrast !== 'original' && contrast !== 'auto') {
      throw new ExtensionConfigurationError("TextColor contrast must be 'original' or 'auto'.");
    }
  },

  addProseMirrorPlugins() {
    return this.options.contrast === 'auto' ? [textColorReadabilityPlugin()] : [];
  },

  addGlobalAttributes() {
    return [
      {
        types: ['textStyle'],
        attributes: {
          color: {
            default: null,
            parseHTML: (element: HTMLElement) => {
              const raw = element.style.color.replace(/['"]+/g, '');
              return raw ? normalizeColor(raw) : null;
            },
            renderHTML: (attributes: Record<string, unknown>) => {
              const color = attributes['color'] as string | null;
              // Token wins: when a named token is set we render the data
              // attribute (below) and skip the inline style to avoid mixed
              // sources of truth for the same visual color.
              const token = attributes['colorToken'] as string | null;
              // A stored value that could add a declaration or load a
              // resource is not written; the document keeps it.
              if (!color || token || !isSafeCssValue(color)) return null;
              return { style: `color: ${color}` };
            },
          },
          colorToken: {
            default: null,
            parseHTML: (element: HTMLElement) => element.getAttribute('data-text-color'),
            renderHTML: (attributes: Record<string, unknown>) => {
              const token = attributes['colorToken'] as string | null;
              if (!token) return null;
              return { 'data-text-color': token };
            },
          },
        },
      },
    ];
  },

  addCommands() {
    return {
      // Hex-based color. Mutual exclusion: clears the named token so the
      // legacy hex picker and Notion-style picker can't write conflicting
      // values to the same mark.
      setTextColor:
        (color: string) =>
        ({ commands }) => {
          // An empty value, such as a "Default" option, clears the color.
          if (isBlankStyleValue(color)) return commands.unsetTextColor();
          if (!isSafeCssValue(color)) return false;
          return commands.setMark('textStyle', { color, colorToken: null });
        },

      unsetTextColor:
        () =>
        ({ commands }) => {
          // Clear both the hex color and the named token so the "Default" swatch
          // also resets token-based colors.
          if (!commands.setMark('textStyle', { color: null, colorToken: null })) return false;
          commands.removeEmptyTextStyle();
          return true;
        },

      // Named-token color. Mutual exclusion: clears the hex `color` so the
      // theme-aware data attribute is the only source of truth.
      setTextColorToken:
        (token: string | null) =>
        ({ commands }) => {
          if (!commands.setMark('textStyle', { colorToken: token, color: null })) return false;
          if (token === null) commands.removeEmptyTextStyle();
          return true;
        },

      unsetTextColorToken:
        () =>
        ({ commands }) => {
          if (!commands.setMark('textStyle', { colorToken: null })) return false;
          commands.removeEmptyTextStyle();
          return true;
        },
    };
  },

  addExtensions() {
    return [TextStyle];
  },

  addToolbarItems(): ToolbarItem[] {
    if (this.options.colors.length === 0) return [];

    return [
      {
        type: 'dropdown',
        name: 'textColor',
        icon: 'textAUnderline',
        ...localizedLabel(this.editor?.i18n, coreMessages.textColor),
        group: 'textStyle',
        ...localizedGroup(this.editor?.i18n, coreMessages.groupTextStyle),
        priority: 200,
        layout: 'grid',
        gridColumns: this.options.columns,
        defaultIndicatorColor: '#000000',
        items: [
          {
            type: 'button' as const,
            name: 'unsetTextColor',
            command: 'unsetTextColor',
            icon: 'prohibit',
            ...localizedLabel(this.editor?.i18n, coreMessages.textColorDefault),
          },
          ...this.options.colors.map((color, i) => ({
            type: 'button' as const,
            name: `textColor-${color}`,
            command: 'setTextColor',
            commandArgs: [color],
            isActive: { name: 'textStyle', attributes: { color } },
            icon: '',
            label: color,
            color,
            priority: 200 - i,
          })),
        ],
      },
    ];
  },
});
