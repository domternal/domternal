/**
 * Mention Suggestion Plugin
 *
 * Headless ProseMirror plugin that watches for trigger characters (e.g. '@', '#'),
 * tracks the query, supports async item fetching with debounce, and calls render
 * callbacks so framework wrappers can display a dropdown picker.
 *
 * Adapted from the emoji suggestion plugin with additions:
 * - Async items support with configurable debounce
 * - Multiple plugin instances (one per trigger, unique PluginKey)
 * - Inline decoration on active trigger+query range
 * - invalidNodes context check
 * - appendText after insertion
 */
import { Plugin, PluginKey } from '@domternal/pm/state';
import type { EditorState, Transaction } from '@domternal/pm/state';
import type { EditorView } from '@domternal/pm/view';
import type { NodeType } from '@domternal/pm/model';
import { Decoration, DecorationSet } from '@domternal/pm/view';
import type { I18nService } from '@domternal/core';

// ─── Public Types ────────────────────────────────────────────────────────────

/** A single mention item returned by the items() callback. */
export interface MentionItem {
  /** Unique identifier (e.g., user ID, tag slug). */
  id: string;
  /** Display text (e.g., "John Doe", "feature-request"). */
  label: string;
  /** Optional language of the source label. This is not serialized into the mention. */
  labelLanguage?: string;
  /** Allow extra data (avatar URL, email, role, etc.). */
  [key: string]: unknown;
}

/** Configuration for a single mention trigger. */
export interface MentionTrigger {
  /** Trigger character. Default: '@' */
  char: string;
  /** Unique name for this trigger type (e.g., 'user', 'tag'). */
  name: string;
  /** Fetch items matching a query. Supports sync and async (Promise). */
  items: (props: { query: string; trigger: MentionTrigger }) => MentionItem[] | Promise<MentionItem[]>;
  /** Render callbacks for the suggestion popup. */
  render?: () => MentionSuggestionRenderer;
  /** Minimum query length before showing suggestions. Default: 0 */
  minQueryLength?: number;
  /** Allow spaces in query. Default: false */
  allowSpaces?: boolean;
  /** Text to append after mention insertion. Default: ' ' (space) */
  appendText?: string;
  /** Node types where suggestion should NOT activate (e.g. ['codeBlock']). Default: [] */
  invalidNodes?: string[];
  /** Debounce delay in ms for items() calls. Use >0 for async/API-backed items. Default: 0 (immediate) */
  debounce?: number;
  /** CSS class for the inline decoration on the active trigger+query range. Default: 'mention-suggestion' */
  decorationClass?: string;
  /** HTML tag for the inline decoration element. Default: 'span' */
  decorationTag?: string;
  /**
   * Controls whether the suggestion should be shown. Return `false` to suppress.
   * Useful for collaboration (suppress suggestions triggered by remote cursors)
   * or any custom logic based on editor state.
   */
  shouldShow?: (props: { state: EditorState; view: EditorView }) => boolean;
}

/** Props passed to suggestion renderer callbacks. */
export interface MentionSuggestionProps {
  /** Editor-local UI translation service. Omitted by legacy standalone integrations. */
  i18n?: I18nService;
  /** Changes when UI translations refresh, without re-fetching mention items. */
  localeRevision?: number;
  /** Current query string (text after trigger char). */
  query: string;
  /** Document range of the trigger + query (for replacement). */
  range: { from: number; to: number };
  /** Filtered mention items matching the query. */
  items: MentionItem[];
  /** Call to insert a mention and close the suggestion. */
  command: (item: MentionItem) => void;
  /** Returns the client rect of the cursor for positioning the popup. */
  clientRect: (() => DOMRect | null) | null;
  /** The ProseMirror editor DOM element (for appending popups inside the editor tree). */
  element: HTMLElement;
}

/** Render callbacks for the suggestion popup. */
export interface MentionSuggestionRenderer {
  /** Called when suggestion is first activated. */
  onStart: (props: MentionSuggestionProps) => void;
  /** Called when query, items or UI translations change. */
  onUpdate: (props: MentionSuggestionProps) => void;
  /** Called when suggestion is deactivated. */
  onExit: () => void;
  /** Called on keydown - return true to prevent default editor handling. */
  onKeyDown: (event: KeyboardEvent) => boolean;
}

// ─── Internal Types ──────────────────────────────────────────────────────────

interface SuggestionPluginOptions {
  trigger: MentionTrigger;
  nodeType: NodeType | null;
  /** Editor-local UI translation service for built-in and custom renderers. */
  i18n?: I18nService;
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

// ─── Plugin Key Registry ─────────────────────────────────────────────────────

const pluginKeyCache = new Map<string, PluginKey<SuggestionState>>();

/** Get or create a PluginKey for a given trigger name. */
function getPluginKey(triggerName: string): PluginKey<SuggestionState> {
  let key = pluginKeyCache.get(triggerName);
  if (!key) {
    key = new PluginKey<SuggestionState>(`mentionSuggestion_${triggerName}`);
    pluginKeyCache.set(triggerName, key);
  }
  return key;
}

// ─── Query Detection ─────────────────────────────────────────────────────────

// Query characters: letters, combining marks and digits in any script, the
// underscore, dot, plus sign and hyphen, and the zero width non-joiner and
// joiner (U+200C, U+200D) that Persian and Sinhala names use inside a word.
// The second pattern also accepts the space, for allowSpaces.
const QUERY_CHARS = /^[\p{L}\p{M}\p{N}_.+\-\u200C\u200D]*$/u;
const QUERY_CHARS_SPACED = /^[\p{L}\p{M}\p{N}_.+\- \u200C\u200D]*$/u;

// What may precede the trigger: any whitespace, including the no-break and
// ideographic spaces, or an inline leaf such as a hard break or another
// mention, which textBetween below renders as U+FFFC.
const TRIGGER_BOUNDARY = /[\s\ufffc]/;

/**
 * Extracts the suggestion query from the current text before the cursor.
 * Returns null if no active suggestion is found.
 */
function findMentionQuery(
  state: EditorState,
  triggerChar: string,
  allowSpaces: boolean,
  invalidNodes: string[],
): { query: string; range: { from: number; to: number } } | null {
  const { selection } = state;

  // Only work with collapsed cursor selections
  if (!selection.empty) return null;

  const { $from } = selection;

  // Don't activate inside code contexts (codeBlock node or inline code mark)
  if ($from.parent.type.spec.code) return null;
  const activeMarks = state.storedMarks ?? $from.marks();
  if (activeMarks.some((m) => m.type.name === 'code')) return null;

  // Check if cursor is in a custom invalid node
  if (invalidNodes.length > 0) {
    const parentNodeType = $from.parent.type.name;
    if (invalidNodes.includes(parentNodeType)) return null;
  }

  const textBefore = $from.parent.textBetween(
    0,
    $from.parentOffset,
    undefined,
    '\ufffc',
  );

  // Find the last trigger character
  const triggerIndex = textBefore.lastIndexOf(triggerChar);
  if (triggerIndex === -1) return null;

  // The trigger must start the textblock or follow whitespace or an inline leaf
  if (triggerIndex > 0 && !TRIGGER_BOUNDARY.test(textBefore[triggerIndex - 1] ?? '')) return null;

  const queryText = textBefore.slice(triggerIndex + triggerChar.length);

  // A hard break or another leaf inside the query reads as U+FFFC and fails here
  const validPattern = allowSpaces ? QUERY_CHARS_SPACED : QUERY_CHARS;
  if (!validPattern.test(queryText)) return null;

  const from = $from.start() + triggerIndex;
  const to = $from.pos;

  return { query: queryText, range: { from, to } };
}

// ─── Plugin Factory ──────────────────────────────────────────────────────────

/**
 * Creates a ProseMirror plugin for mention suggestion/autocomplete.
 * One plugin instance per trigger.
 */
export function createMentionSuggestionPlugin(
  options: SuggestionPluginOptions,
): Plugin {
  const { trigger, nodeType, i18n } = options;
  const triggerChar = trigger.char;
  const minQueryLength = trigger.minQueryLength ?? 0;
  const allowSpaces = trigger.allowSpaces ?? false;
  const appendText = trigger.appendText ?? ' ';
  const invalidNodes = trigger.invalidNodes ?? [];
  const getItems = trigger.items;
  const getRender = trigger.render;

  const key = getPluginKey(trigger.name);
  let renderer: MentionSuggestionRenderer | null = null;
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  let renderedProps: MentionSuggestionProps | null = null;
  let renderedLocaleRevision = i18n?.getSnapshot().revision;
  let requestId = 0;

  const debounceMs = trigger.debounce ?? 0;
  const decorationClass = trigger.decorationClass ?? 'mention-suggestion';
  const decorationTag = trigger.decorationTag ?? 'span';
  const shouldShow = trigger.shouldShow;

  function cleanup(): void {
    if (debounceTimer !== null) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
  }

  function closeRenderer(): void {
    renderedProps = null;
    const current = renderer;
    renderer = null;
    current?.onExit();
  }

  function cancel(): void {
    cleanup();
    requestId += 1;
    closeRenderer();
  }

  function notifyRenderer(props: MentionSuggestionProps): void {
    renderedLocaleRevision = i18n?.getSnapshot().revision;
    const current = { ...props, ...(i18n ? { i18n, localeRevision: i18n.getSnapshot().revision } : {}) };
    renderedProps = current;
    if (!renderer && getRender) {
      renderer = getRender();
      renderer.onStart(current);
    } else if (renderer) {
      renderer.onUpdate(current);
    }
  }

  return new Plugin<SuggestionState>({
    key,

    state: {
      init(): SuggestionState {
        return { ...INITIAL_STATE };
      },

      apply(
        tr: Transaction,
        prev: SuggestionState,
        _oldState: EditorState,
        newState: EditorState,
      ): SuggestionState {
        // Dismiss via Escape key (or programmatic dismiss)
        if (tr.getMeta(key) === 'dismiss' || tr.getMeta('domternal:editable') === false
          || tr.getMeta('domternal:replaceDocument') === true) {
          return { ...INITIAL_STATE };
        }

        // Check if this transaction is from user input
        const isUserInput = tr.docChanged || tr.selectionSet;
        if (!isUserInput) return prev;

        const result = findMentionQuery(newState, triggerChar, allowSpaces, invalidNodes);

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

    view(editorView) {
      let previousState = editorView.state;
      const refreshLocale = (): void => {
        if (renderedLocaleRevision === i18n?.getSnapshot().revision) return;
        renderedLocaleRevision = i18n?.getSnapshot().revision;
        const state = key.getState(editorView.state);
        if (renderer && renderedProps && state?.active && state.range) {
          notifyRenderer({ ...renderedProps, query: state.query, range: state.range });
        }
      };
      const unsubscribeI18n = i18n?.subscribe(refreshLocale);
      return {
        update(view: EditorView) {
          // Core repaints the same state for locale changes. Reuse the resolved
          // suggestions so translations cannot start another request or debounce.
          if (view.state === previousState && view.editable) {
            refreshLocale();
            return;
          }
          previousState = view.state;
          const pluginState = key.getState(view.state);
          if (!pluginState) return;

          if (view.editable && pluginState.active && pluginState.range) {
            // Check shouldShow - if it returns false, treat as inactive
            if (shouldShow && !shouldShow({ state: view.state, view })) {
              cancel();
              return;
            }

            // Metadata updates do not supersede an in-flight lookup.
            if (renderedProps && renderedProps.query === pluginState.query
              && renderedProps.range.from === pluginState.range.from && renderedProps.range.to === pluginState.range.to) {
              refreshLocale();
              return;
            }

            cleanup();
            const fetchId = ++requestId;
            const command = (item: MentionItem): void => {
              const currentState = key.getState(view.state);
              if (fetchId !== requestId || view.isDestroyed || !view.editable || !currentState?.range || !nodeType) return;

              const { tr } = view.state;
              const node = nodeType.create({
                id: item.id,
                label: item.label,
                type: trigger.name,
              });

              tr.replaceWith(currentState.range.from, currentState.range.to, node);

              if (appendText) {
                tr.insertText(appendText);
              }

              view.dispatch(tr);
            };

            const clientRect = (): DOMRect | null => {
              const currentState = key.getState(view.state);
              if (!currentState?.range) return null;
              try {
                const coords = view.coordsAtPos(currentState.range.from);
                return new DOMRect(coords.left, coords.top, 0, coords.bottom - coords.top);
              } catch {
                return null;
              }
            };

            // Fetch items and notify renderer
            const fetchAndRender = (): void => {
              const cur = key.getState(view.state);
              if (fetchId !== requestId || !cur?.active || !cur.range) return;

              const query = cur.query;
              const deliver = (items: MentionItem[]): void => {
                const latest = key.getState(view.state);
                if (fetchId !== requestId || !latest?.active || !latest.range || latest.query !== query) return;
                notifyRenderer({ query, range: latest.range, items, command, clientRect, element: view.dom });
              };
              const result = getItems({ query, trigger });
              if (Array.isArray(result)) {
                deliver(result);
              } else {
                // There must be no selectable rows from the previous request,
                // including when this lookup rejects or never settles.
                if (fetchId === requestId) closeRenderer();
                void result.then(deliver, () => { /* An unavailable query has no options. */ });
              }
            };

            if (debounceMs > 0) {
              closeRenderer();
              // Debounced: delay the entire items() call to avoid hammering APIs
              debounceTimer = setTimeout(fetchAndRender, debounceMs);
            } else {
              // Immediate: call items() now
              fetchAndRender();
            }
          } else {
            cancel();
          }
        },

        destroy() {
          unsubscribeI18n?.();
          cancel();
        },
      };
    },

    props: {
      // Use handleDOMEvents.keydown instead of handleKeyDown so that
      // suggestion key handling fires BEFORE keymap plugins (which use
      // handleKeyDown and would otherwise intercept Enter/ArrowUp/ArrowDown).
      handleDOMEvents: {
        keydown(view: EditorView, event: KeyboardEvent): boolean {
          // Keys that belong to an IME composition stay with the browser. Safari
          // fires the Enter that commits a conversion after compositionend, so
          // isComposing is false there and only keyCode 229 marks it.
          // eslint-disable-next-line @typescript-eslint/no-deprecated
          if (!view.editable || event.isComposing || event.keyCode === 229 || view.composing) return false;
          const state = key.getState(view.state);
          if (!state?.active) return false;

          // Escape closes suggestion
          if (event.key === 'Escape') {
            event.preventDefault();
            const { tr } = view.state;
            tr.setMeta(key, 'dismiss');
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

      decorations(state: EditorState): DecorationSet {
        const pluginState = key.getState(state);
        if (!pluginState?.active || !pluginState.range) {
          return DecorationSet.empty;
        }

        return DecorationSet.create(state.doc, [
          Decoration.inline(pluginState.range.from, pluginState.range.to, {
            class: decorationClass,
            nodeName: decorationTag,
          }),
        ]);
      },
    },
  });
}

// ─── Utilities ───────────────────────────────────────────────────────────────

/**
 * Programmatically dismiss the mention suggestion for a given trigger.
 * Dispatches a meta transaction to reset the plugin state.
 */
export function dismissMentionSuggestion(
  view: EditorView,
  triggerName: string,
): void {
  const key = getPluginKey(triggerName);
  const { tr } = view.state;
  tr.setMeta(key, 'dismiss');
  view.dispatch(tr);
}
