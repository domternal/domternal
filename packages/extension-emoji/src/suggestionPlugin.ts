/**
 * Suggestion Plugin for Emoji Autocomplete
 *
 * Headless ProseMirror plugin that watches for a trigger character (default: ':'),
 * tracks the query, and calls render callbacks so framework wrappers can display
 * a dropdown picker.
 *
 * This is a zero-dependency implementation - no external suggestion library needed.
 */
import type { I18nService } from '@domternal/core';
import { Plugin, PluginKey } from '@domternal/pm/state';
import type { EditorState, Transaction } from '@domternal/pm/state';
import type { EditorView } from '@domternal/pm/view';
import type { Node as PMNode, NodeType } from '@domternal/pm/model';
import type { EmojiItem } from './emojis.js';
import type { EmojiStorage } from './Emoji.js';

/** Plugin key for external access to suggestion state. */
export const emojiSuggestionPluginKey = new PluginKey<SuggestionState>(
  'emojiSuggestion',
);

export interface SuggestionProps {
  /** Optional per-editor localization for built-in and custom renderers. */
  i18n?: I18nService | undefined;
  /** A locale update retains the current query, results and active item. */
  updateReason?: 'locale';
  /** Current query string (text after trigger char). */
  query: string;
  /** Document range of the trigger + query (for replacement). */
  range: { from: number; to: number };
  /** Filtered emoji items matching the query. */
  items: EmojiItem[];
  /** Call to insert an emoji and close the suggestion. */
  command: (item: EmojiItem) => void;
  /** Returns the client rect of the cursor for positioning the popup. */
  clientRect: (() => DOMRect | null) | null;
  /** The ProseMirror editor DOM element (for appending popups inside the editor tree). */
  element: HTMLElement;
}

export interface SuggestionRenderer {
  /** Called when suggestion is first activated. */
  onStart: (props: SuggestionProps) => void;
  /** Called when query or items change. */
  onUpdate: (props: SuggestionProps) => void;
  /** Called when suggestion is deactivated. */
  onExit: () => void;
  /** Called on keydown - return true to prevent default editor handling. */
  onKeyDown: (event: KeyboardEvent) => boolean;
}

export interface SuggestionOptions {
  /** Trigger character. Default: ':' */
  char?: string;
  /** Minimum query length before showing suggestions. Default: 0 */
  minQueryLength?: number;
  /** Filter/sort items for a given query. */
  items?: (props: { query: string }) => EmojiItem[];
  /** Render callbacks for the suggestion popup. */
  render?: () => SuggestionRenderer;
  /** Allow spaces in query. Default: false */
  allowSpaces?: boolean;
}

interface SuggestionPluginOptions extends SuggestionOptions {
  i18n?: I18nService | undefined;
  editor: unknown;
  nodeType: NodeType | null;
  storage: EmojiStorage;
  plainText: boolean;
}

interface SuggestionState {
  active: boolean;
  query: string;
  range: { from: number; to: number } | null;
}

const INITIAL_STATE: SuggestionState = {
  active: false,
  query: '',
  range: null,
};

/**
 * Flattens inline leaves for query detection: a hard break reads as a line
 * start ('\n') and any other leaf as U+FFFC. Each leaf stays one character,
 * so offsets in the text still match document positions.
 */
function leafText(leaf: PMNode): string {
  return leaf.type.name === 'hardBreak' ? '\n' : '\ufffc';
}

/**
 * Extracts the suggestion query from the current text before the cursor.
 * Returns null if no active suggestion is found.
 */
function findSuggestionQuery(
  state: EditorState,
  triggerChar: string,
  allowSpaces: boolean,
): { query: string; range: { from: number; to: number } } | null {
  const { selection } = state;

  // Only work with collapsed cursor selections
  if (!selection.empty) return null;

  const { $from } = selection;

  // Don't activate inside code contexts (codeBlock node or inline code mark)
  if ($from.parent.type.spec.code) return null;
  const activeMarks = state.storedMarks ?? $from.marks();
  if (activeMarks.some((m) => m.type.name === 'code')) return null;

  const textBefore = $from.parent.textBetween(
    0,
    $from.parentOffset,
    undefined,
    leafText,
  );

  // Find the last trigger character
  const triggerIndex = textBefore.lastIndexOf(triggerChar);
  if (triggerIndex === -1) return null;

  // The trigger must start the textblock, start a line after a hard break or
  // follow a plain space. Other inline nodes do not count, so a colon typed right
  // after a mention stays text, and neither does the no-break space that French
  // puts before a colon.
  const before = textBefore[triggerIndex - 1];
  if (triggerIndex > 0 && before !== ' ' && before !== '\n') return null;

  const queryText = textBefore.slice(triggerIndex + triggerChar.length);

  // Validate query: no spaces (unless allowed), only valid chars
  if (!allowSpaces && queryText.includes(' ')) return null;

  // Query must be alphanumeric/underscore/dash/plus, so a hard break inside it fails too
  if (!/^[a-zA-Z0-9_+\- ]*$/.test(queryText)) return null;

  const from = $from.start() + triggerIndex;
  const to = $from.pos;

  return { query: queryText, range: { from, to } };
}

/**
 * Creates a ProseMirror plugin for emoji suggestion/autocomplete.
 */
export function createSuggestionPlugin(
  options: SuggestionPluginOptions,
): Plugin {
  const triggerChar = options.char ?? ':';
  const minQueryLength = options.minQueryLength ?? 0;
  const allowSpaces = options.allowSpaces ?? false;
  const getItems = options.items;
  const getRender = options.render;
  const { nodeType, storage, plainText } = options;

  let renderer: SuggestionRenderer | null = null;

  return new Plugin<SuggestionState>({
    key: emojiSuggestionPluginKey,

    state: {
      init(): SuggestionState {
        return { ...INITIAL_STATE };
      },

      apply(tr: Transaction, prev: SuggestionState, _oldState: EditorState, newState: EditorState): SuggestionState {
        // Dismiss via Escape key (or programmatic dismiss)
        if (tr.getMeta(emojiSuggestionPluginKey) === 'dismiss' || tr.getMeta('domternal:editable') === false
          || tr.getMeta('domternal:replaceDocument') === true) {
          return { ...INITIAL_STATE };
        }

        // Check if this transaction is from user input
        const isUserInput = tr.docChanged || tr.selectionSet;
        if (!isUserInput) return prev;

        const result = findSuggestionQuery(newState, triggerChar, allowSpaces);

        if (result && result.query.length >= minQueryLength) {
          return {
            active: true,
            query: result.query,
            range: result.range,
          };
        }

        // If was active and now no match, deactivate
        if (prev.active) {
          return { ...INITIAL_STATE };
        }

        return prev;
      },
    },

    view(initialView) {
      let previousState: SuggestionState | undefined;
      let currentProps: SuggestionProps | null = null;
      let localeRevision = options.i18n?.getSnapshot().revision;
      const update = (view: EditorView): void => {
        const state = emojiSuggestionPluginKey.getState(view.state);
        if (!state) return;
        const nextRevision = options.i18n?.getSnapshot().revision;
        if (state === previousState) {
          if (nextRevision !== localeRevision && currentProps && renderer) {
            localeRevision = nextRevision;
            renderer.onUpdate({ ...currentProps, updateReason: 'locale' });
          }
          return;
        }
        previousState = state;
        localeRevision = nextRevision;

        if (view.editable && state.active && state.range) {
          const items = getItems
            ? getItems({ query: state.query })
            : storage.searchEmoji(state.query);

          const command = (item: EmojiItem): void => {
            if (view.isDestroyed || !view.editable || !state.range || emojiSuggestionPluginKey.getState(view.state) !== state) return;

            const { tr } = view.state;

            if (plainText) {
              tr.replaceWith(
                state.range.from,
                state.range.to,
                view.state.schema.text(item.emoji),
              );
            } else if (nodeType) {
              const node = nodeType.create({ name: item.name });
              tr.replaceWith(state.range.from, state.range.to, node);
            }

            // Add a space after the emoji
            tr.insertText(' ');
            view.dispatch(tr);

            storage.addFrequentlyUsed(item.name);
          };

          const clientRect = (): DOMRect | null => {
            if (!state.range) return null;
            try {
              const coords = view.coordsAtPos(state.range.from);
              return new DOMRect(coords.left, coords.top, 0, coords.bottom - coords.top);
            } catch {
              return null;
            }
          };

          const props: SuggestionProps = {
            i18n: options.i18n,
            query: state.query,
            range: state.range,
            items,
            command,
            clientRect,
            element: view.dom,
          };

          currentProps = props;
          if (!renderer && getRender) {
            renderer = getRender();
            renderer.onStart(props);
          } else if (renderer) {
            renderer.onUpdate(props);
          }
        } else if (renderer) {
          currentProps = null;
          renderer.onExit();
          renderer = null;
        }
      };
      const unsubscribeI18n = options.i18n?.subscribe(() => { update(initialView); });
      return {
        update,
        destroy() {
          unsubscribeI18n?.();
          if (renderer) {
            renderer.onExit();
            renderer = null;
          }
        },
      };
    },

    props: {
      // Use handleDOMEvents.keydown instead of handleKeyDown so that
      // suggestion key handling fires BEFORE keymap plugins (which use
      // handleKeyDown and would otherwise intercept Enter/ArrowUp/ArrowDown).
      handleDOMEvents: {
        keydown(view: EditorView, event: KeyboardEvent): boolean {
          // Safari may identify the final composition key only by its legacy code.
          // eslint-disable-next-line @typescript-eslint/no-deprecated
          if (!view.editable || event.isComposing || event.keyCode === 229 || view.composing) return false;
          const state = emojiSuggestionPluginKey.getState(view.state);
          if (!state?.active) return false;

          // Escape closes suggestion
          if (event.key === 'Escape') {
            event.preventDefault();
            const { tr } = view.state;
            tr.setMeta(emojiSuggestionPluginKey, 'dismiss');
            view.dispatch(tr);
            return true;
          }

          // Delegate to renderer for ArrowUp/Down/Enter
          if (renderer) {
            const handled = renderer.onKeyDown(event);
            if (handled) {
              event.preventDefault();
            }
            return handled;
          }

          return false;
        },
      },
    },
  });
}
