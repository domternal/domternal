/**
 * Floating menu shown when text is selected. Contextual formatting toolbar.
 */
import { Extension } from '../Extension.js';
import { Plugin, PluginKey, TextSelection } from '@domternal/pm/state';
import type { EditorView } from '@domternal/pm/view';
import type { EditorState } from '@domternal/pm/state';
import type { Editor } from '../Editor.js';
import { positionFloatingOnce } from '../utils/positionFloating.js';
import { createAdoptablePluginView } from '../utils/createAdoptablePluginView.js';

export const bubbleMenuPluginKey = new PluginKey('bubbleMenu');

// Default shouldShow: text selection with actual content in an editable editor
function defaultShouldShow({
  editor,
  state,
  from,
  to,
}: {
  editor: Editor;
  view: EditorView;
  state: EditorState;
  from: number;
  to: number;
}): boolean {
  const { selection } = state;

  // Must have a non-empty selection
  if (selection.empty) return false;

  // Must be a text selection (not NodeSelection for images/HR)
  if (!(selection instanceof TextSelection)) return false;

  // Must have actual text content (double-click empty paragraph produces from!=to but no text)
  if (!state.doc.textBetween(from, to).length) return false;

  // Don't show if editor is not editable
  if (!editor.isEditable) return false;

  // Don't show inside table cells - the cell toolbar handles table formatting.
  // Extensions can opt-in via a custom shouldShow if needed.
  const $from = state.doc.resolve(from);
  for (let d = $from.depth; d > 0; d--) {
    const name = $from.node(d).type.name;
    if (name === 'tableCell' || name === 'tableHeader') return false;
  }

  return true;
}

export interface BubbleMenuOptions {
  /**
   * The HTML element that contains the menu.
   * Must be provided by the user.
   */
  element: HTMLElement | null;

  /**
   * Duration in ms to wait before showing the menu.
   * @default 0
   */
  updateDelay: number;

  /**
   * Function to determine if the menu should be shown.
   * By default, shows for text selections with actual content in an editable editor.
   */
  shouldShow: (props: {
    editor: Editor;
    view: EditorView;
    state: EditorState;
    from: number;
    to: number;
  }) => boolean;

  /**
   * Placement of the menu relative to the selection.
   * @default 'top'
   */
  placement: 'top' | 'bottom';

  /**
   * Offset in pixels from the selection.
   * @default 8
   */
  offset: number;
}

interface BubbleMenuPluginState {
  visible: boolean;
  from: number;
  to: number;
}

export interface CreateBubbleMenuPluginOptions {
  pluginKey: PluginKey;
  editor: Editor;
  element: HTMLElement;
  shouldShow?: BubbleMenuOptions['shouldShow'];
  placement?: 'top' | 'bottom';
  offset?: number;
  updateDelay?: number;
}

/**
 * Creates a standalone BubbleMenu ProseMirror plugin.
 * Can be used by framework wrappers (Angular, React, Vue) to create the plugin
 * independently of the extension system.
 */
export function createBubbleMenuPlugin(options: CreateBubbleMenuPluginOptions): Plugin {
  const {
    pluginKey,
    editor,
    element,
    shouldShow = defaultShouldShow,
    placement = 'top',
    offset = 8,
    updateDelay = 0,
  } = options;

  let updateTimeout: ReturnType<typeof setTimeout> | null = null;
  let focusTimeout: ReturnType<typeof setTimeout> | null = null;
  let mouseupTimeout: ReturnType<typeof setTimeout> | null = null;
  let cleanupFloating: (() => void) | null = null;

  const updatePosition = (view: EditorView, from: number, to: number): void => {
    cleanupFloating?.();
    cleanupFloating = null;
    if (view.isDestroyed || view.state.selection.from !== from || view.state.selection.to !== to) {
      element.removeAttribute('data-show');
      return;
    }
    const document = view.state.doc;
    let active = true;

    // For NodeSelection (images, HRs, etc.), use the actual DOM element
    // for precise alignment. coordsAtPos gives paragraph-wide coords
    // which misaligns the menu for small centered nodes.
    const sel = view.state.selection;
    let reference: Element | { getBoundingClientRect: () => DOMRect } | null = null;
    if ('node' in sel) {
      const dom = view.nodeDOM(from);
      if (dom instanceof HTMLElement) reference = dom;
    }
    reference ??= {
      getBoundingClientRect: () => {
        // Floating UI can measure after a later transaction or after disposal.
        if (!active || view.isDestroyed || view.state.doc !== document
          || view.state.selection.from !== from || view.state.selection.to !== to) return new DOMRect();
        const start = view.coordsAtPos(from);
        const end = view.coordsAtPos(to);
        return new DOMRect(
          start.left,
          start.top,
          end.right - start.left,
          end.bottom - start.top,
        );
      },
    };

    const disposePosition = positionFloatingOnce(reference, element, {
      placement,
      offsetValue: offset,
    });
    cleanupFloating = () => {
      active = false;
      disposePosition();
    };

    element.setAttribute('data-show', '');
  };

  const hideMenu = (): void => {
    cleanupFloating?.();
    cleanupFloating = null;
    element.removeAttribute('data-show');
  };

  // When the user clicks outside the bubble menu and outside the editor
  // (e.g. on the toolbar), suppress the menu until the selection is set again.
  let suppressed = false;

  // Suppress bubble menu during active mouse drag inside the editor.
  // Without this, the bubble menu appears mid-drag, and its DOM element
  // blocks prosemirror-tables' posAtCoords() from resolving the cell
  // under the cursor - preventing TextSelection → CellSelection conversion.
  let mouseDown = false;

  const onDocumentMousedown = (e: MouseEvent): void => {
    const target = e.target as Node | null;
    if (!target) return;
    // A target that left the document between pointerdown and mousedown says
    // nothing about where the click landed, and every check below reads it as
    // "outside". Hiding on that guess swallows the click that follows.
    if (!target.isConnected) return;
    // Click inside bubble menu - ignore (handled by onMenuMousedown)
    if (element.contains(target)) return;
    // Click inside editor - let ProseMirror handle selection change
    if (editor.view.dom.contains(target)) return;
    // Click inside an editor-UI overlay (NotionColorPicker, popovers carrying
    // [data-dm-editor-ui]) - treat as part of the bubble menu's interaction
    // surface so the menu doesn't dismiss while the user is operating its
    // own dropdown. Matches the whitelist `onBlur` already uses below.
    // `Element`, not `HTMLElement`: icons are SVG nodes.
    if (target instanceof Element && target.closest('[data-dm-editor-ui]')) return;
    // Outside everything - hide and suppress until selection changes
    hideMenu();
    suppressed = true;
  };

  // Prevent blur when clicking inside the bubble menu
  const onMenuMousedown = (e: Event): void => {
    e.preventDefault();
  };

  // Initially hide
  hideMenu();

  return new Plugin({
    key: pluginKey,

    state: {
      init: (): BubbleMenuPluginState => ({
        visible: false,
        from: 0,
        to: 0,
      }),
      apply: (tr, prevValue, _oldState, newState): BubbleMenuPluginState => {
        const { selection } = newState;
        const { from, to } = selection;

        // Re-selecting the same range asks a dismissed menu back. Typing, a
        // remote edit and a plain focus() leave `selectionSet` false, so none
        // of them can pop it back over a selection the user has left alone.
        if (tr.selectionSet || from !== prevValue.from || to !== prevValue.to) {
          suppressed = false;
        }

        // Determine visibility. The read-only gate applies before any custom
        // shouldShow (the wrappers build their own), which must not opt back in.
        const visible =
          !suppressed &&
          !selection.empty &&
          editor.isEditable &&
          shouldShow({
            editor,
            view: editor.view,
            state: newState,
            from,
            to,
          });

        return { visible, from, to };
      },
    },

    view: (view) => createAdoptablePluginView(editor, view, (editorView) => {
      // Move element inside .dm-editor (position:relative) so it uses
      // position:absolute - CSS compositor handles scroll, zero jitter.
      const editorEl = editorView.dom.closest('.dm-editor');
      if (editorEl && element.parentElement !== editorEl) {
        editorEl.appendChild(element);
      }

      // Track mouse drag to suppress bubble menu during active drag.
      const onEditorMousedown = (e: MouseEvent): void => {
        if (e.button !== 0) return; // only primary button
        mouseDown = true;
        hideMenu();
      };
      const onDocumentMouseup = (): void => {
        if (!mouseDown) return;
        mouseDown = false;
        // Defer to let ProseMirror finalize selection changes from the mouseup
        mouseupTimeout = setTimeout(() => {
          if (mouseDown) return; // new drag started
          const currentState = pluginKey.getState(editor.view.state) as
            | BubbleMenuPluginState
            | undefined;
          if (currentState?.visible) {
            updatePosition(editor.view, currentState.from, currentState.to);
          }
        });
      };

      const onFocus = (): void => {
        // Re-evaluate after focus (selection may have settled).
        // Must re-check shouldShow with current state - plugin state may be stale
        // if blur/focus happened without a transaction (e.g. cell handle click,
        // browser extension, or external focus change).
        focusTimeout = setTimeout(() => {
          if (suppressed) {
            hideMenu();
            return;
          }
          if (mouseDown) return; // don't show during drag
          const { selection } = editor.view.state;
          const { from, to } = selection;
          // Same unconditional read-only gate as the plugin state above.
          const show =
            !selection.empty &&
            editor.isEditable &&
            shouldShow({
              editor,
              view: editor.view,
              state: editor.view.state,
              from,
              to,
            });
          if (show) {
            updatePosition(editor.view, from, to);
          } else {
            hideMenu();
          }
        });
      };

      const onBlur = ({ event }: { event: FocusEvent }): void => {
        // Don't hide if focus moved to the bubble menu itself or to any
        // overlay that opts into editor-UI semantics by carrying the
        // [data-dm-editor-ui] marker (e.g. NotionColorPicker, popovers).
        // Matches the same whitelist `SelectionDecoration` uses to avoid
        // collapsing the range selection.
        const related = event.relatedTarget;
        if (related instanceof HTMLElement) {
          if (element.contains(related)) return;
          if (related.closest('[data-dm-editor-ui]')) return;
        }
        hideMenu();
      };

      // Dismiss when another overlay opens (e.g. table dropdown)
      const onDismissOverlays = (): void => {
        hideMenu();
        suppressed = true;
      };

      element.addEventListener('mousedown', onMenuMousedown, { capture: true });
      document.addEventListener('mousedown', onDocumentMousedown);
      editorView.dom.addEventListener('mousedown', onEditorMousedown);
      document.addEventListener('mouseup', onDocumentMouseup);
      editorEl?.addEventListener('dm:dismiss-overlays', onDismissOverlays);
      editor.on('focus', onFocus);
      editor.on('blur', onBlur);

      return {
        update: (view, prevState) => {
          // Skip during IME composition
          if (view.composing) return;

          // Read-only retracts an already-visible menu. The plugin `apply`
          // reads editability one tick before updateState refreshes it, so the
          // view side is the fresh-value backstop (like the block handle's).
          if (!view.editable) {
            hideMenu();
            return;
          }

          const state = pluginKey.getState(view.state) as
            | BubbleMenuPluginState
            | undefined;
          const prevPluginState = pluginKey.getState(prevState) as
            | BubbleMenuPluginState
            | undefined;

          // Skip if nothing changed - but reposition when the doc changed
          // while the menu is visible (e.g. image float attribute changed,
          // the DOM element moved but the selection stayed at the same pos)
          // A dismissal hides the element without a transaction, so an unchanged
          // state is no reason to leave the DOM as it is. A pending show counts
          // as shown, or no-op transactions would keep re-arming its timer.
          const domShown = element.hasAttribute('data-show') || updateTimeout !== null;
          if (
            state?.visible === prevPluginState?.visible &&
            state?.from === prevPluginState?.from &&
            state?.to === prevPluginState?.to &&
            !(state?.visible && view.state.doc !== prevState.doc) &&
            domShown === Boolean(state?.visible)
          ) {
            return;
          }

          // Clear pending update
          if (updateTimeout) {
            clearTimeout(updateTimeout);
            updateTimeout = null;
          }

          if (state?.visible && !mouseDown) {
            // Show menu with delay
            if (updateDelay > 0) {
              updateTimeout = setTimeout(() => {
                updatePosition(view, state.from, state.to);
              }, updateDelay);
            } else {
              updatePosition(view, state.from, state.to);
            }
          } else {
            hideMenu();
          }
        },

        destroy: () => {
          editor.off('focus', onFocus);
          editor.off('blur', onBlur);
          element.removeEventListener('mousedown', onMenuMousedown, {
            capture: true,
          });
          document.removeEventListener('mousedown', onDocumentMousedown);
          editorView.dom.removeEventListener('mousedown', onEditorMousedown);
          document.removeEventListener('mouseup', onDocumentMouseup);
          editorEl?.removeEventListener('dm:dismiss-overlays', onDismissOverlays);
          if (updateTimeout) {
            clearTimeout(updateTimeout);
          }
          if (focusTimeout) {
            clearTimeout(focusTimeout);
          }
          if (mouseupTimeout) {
            clearTimeout(mouseupTimeout);
          }
          hideMenu();
        },
      };
    }),
  });
}

export const BubbleMenu = /* @__PURE__ */ Extension.create<BubbleMenuOptions>({
  name: 'bubbleMenu',

  addOptions() {
    return {
      element: null,
      updateDelay: 0,
      shouldShow: defaultShouldShow,
      placement: 'top' as const,
      offset: 8,
    };
  },

  addProseMirrorPlugins() {
    const { element, updateDelay, shouldShow, placement, offset } =
      this.options;

    if (!element) {
      return [];
    }

    const editor = this.editor as Editor | null;
    if (!editor) {
      return [];
    }

    return [
      createBubbleMenuPlugin({
        pluginKey: bubbleMenuPluginKey,
        editor,
        element,
        shouldShow,
        placement,
        offset,
        updateDelay,
      }),
    ];
  },
});
