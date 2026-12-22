/**
 * Math editing popover. A companion extension (auto-included by both math nodes,
 * deduplicated by name) that owns a single shared popover: a LaTeX `<textarea>`
 * with a live preview. Clicking a math node dispatches an edit signal (plugin
 * meta); the plugin opens the popover anchored to that node. Enter (or blur)
 * applies, Escape cancels, an empty value deletes the node.
 */
import { Extension, positionFloating, copyThemeClass, localizeMessage } from '@domternal/core';
import { Plugin, PluginKey } from '@domternal/pm/state';
import type { Transaction } from '@domternal/pm/state';
import type { EditorView } from '@domternal/pm/view';
import type { MathRenderer } from './renderer.js';
import { MATH_INLINE_NAME, MATH_BLOCK_NAME } from './shared.js';
import { mathMessages } from './messages.js';

/** Payload carried by the edit signal (a transaction meta). */
export interface MathEditEvent {
  /** Document position of the math node to edit. */
  pos: number;
  /** Current LaTeX source. */
  latex: string;
  /** Block (display) math when true. */
  displayMode: boolean;
}

interface MathEditPluginState {
  edit: MathEditEvent | null;
  /** A mapped position must not reopen the field and reset an unsaved draft. */
  request: number;
  /** A new request may need to commit the previous draft before switching. */
  previous: MathEditEvent | null;
}

function mapEquation(edit: MathEditEvent | null, tr: Transaction): MathEditEvent | null {
  if (!edit || !tr.docChanged) return edit;
  // Follow the atom to the right of an insertion at its start. A replacement
  // ends the edit even if the new atom has exactly the same LaTeX.
  const { pos, deleted } = tr.mapping.mapResult(edit.pos, 1);
  if (deleted) return null;
  const node = tr.doc.nodeAt(pos);
  const type = edit.displayMode ? MATH_BLOCK_NAME : MATH_INLINE_NAME;
  // Attribute-only transactions can change the source without moving the atom.
  if (node?.type.name !== type || node.attrs['latex'] !== edit.latex) return null;
  return pos === edit.pos ? edit : { ...edit, pos };
}

/** Plugin key used to open the editor for a math node via a transaction meta. */
export const mathEditPluginKey = new PluginKey<MathEditPluginState>('mathEditing');

export interface MathEditingOptions {
  /** Renderer used for the live preview. */
  renderer: MathRenderer | null;
}

export const MathEditing = Extension.create<MathEditingOptions>({
  name: 'mathEditing',

  addOptions() {
    return { renderer: null };
  },

  addProseMirrorPlugins() {
    const renderer = this.options.renderer;
    const i18n = this.editor?.i18n;

    const el = document.createElement('div');
    el.className = 'dm-math-popover';
    el.setAttribute('data-dm-editor-ui', '');

    const textarea = document.createElement('textarea');
    textarea.className = 'dm-math-popover-input';
    textarea.rows = 2;
    textarea.spellcheck = false;

    const preview = document.createElement('div');
    preview.className = 'dm-math-popover-preview';

    const refreshLabels = (): void => {
      const revision = i18n?.getSnapshot().revision;
      const source = localizeMessage(i18n, mathMessages.source);
      const placeholder = localizeMessage(i18n, mathMessages.preview);
      if (revision !== i18n?.getSnapshot().revision) { refreshLabels(); return; }
      textarea.setAttribute('aria-label', source.text);
      textarea.lang = source.language;
      preview.setAttribute('data-placeholder', placeholder.text);
      if (!textarea.value) preview.lang = placeholder.language;
      else preview.removeAttribute('lang');
    };

    el.appendChild(textarea);
    el.appendChild(preview);

    let currentView: EditorView | null = null;
    let currentPos: number | null = null;
    let draft: { view: EditorView; start: number; end: number; direction: HTMLTextAreaElement['selectionDirection'] } | null = null;
    let currentDisplayMode = false;
    let isOpen = false;
    let openedEmpty = false;
    let cleanupFloating: (() => void) | null = null;

    const renderPreview = (latex: string): void => {
      preview.classList.remove('dm-math-error');
      refreshLabels();
      if (!latex) {
        preview.textContent = '';
        return;
      }
      if (!renderer) {
        preview.textContent = latex;
        return;
      }
      try {
        preview.innerHTML = renderer.renderToString(latex, { displayMode: currentDisplayMode });
      } catch {
        preview.classList.add('dm-math-error');
        preview.textContent = latex;
      }
    };

    const close = (): void => {
      if (!isOpen) return;
      isOpen = false;
      currentPos = null;
      openedEmpty = false;
      cleanupFloating?.();
      cleanupFloating = null;
      el.removeAttribute('data-show');
    };

    const apply = (opts?: { refocus?: boolean }): void => {
      const view = currentView;
      const pos = currentPos;
      const latex = textarea.value.trim();
      const refocus = opts?.refocus !== false;
      close();
      if (!view?.editable || pos === null) return;
      // The position can be stale after intervening edits, so confirm it still
      // points at a math node before mutating; otherwise we would write a bogus
      // latex attr onto, or delete, an unrelated node.
      const node = pos <= view.state.doc.content.size ? view.state.doc.nodeAt(pos) : null;
      if (!node || (node.type.name !== MATH_INLINE_NAME && node.type.name !== MATH_BLOCK_NAME)) {
        if (refocus) view.focus();
        return;
      }
      if (!latex) {
        view.dispatch(view.state.tr.delete(pos, pos + node.nodeSize));
      } else if (latex !== (node.attrs['latex'] as string | undefined)) {
        view.dispatch(view.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, latex }));
      }
      if (refocus) view.focus();
    };

    const cancel = (): void => {
      const view = currentView;
      const pos = currentPos;
      const wasEmpty = openedEmpty;
      close();
      if (!view?.editable) return;
      // A freshly inserted, still-empty equation that the user cancels out of
      // should not be left behind as a dangling "New equation" atom.
      if (pos !== null && wasEmpty && pos <= view.state.doc.content.size) {
        const node = view.state.doc.nodeAt(pos);
        if (
          node &&
          (node.type.name === MATH_INLINE_NAME || node.type.name === MATH_BLOCK_NAME) &&
          !(node.attrs['latex'] as string | undefined)?.trim()
        ) {
          view.dispatch(view.state.tr.delete(pos, pos + node.nodeSize));
        }
      }
      view.focus();
    };

    const openPopover = (edit: MathEditEvent, resume = false): void => {
      const view = currentView;
      if (!view?.editable) return;
      currentPos = edit.pos;
      currentDisplayMode = edit.displayMode;
      openedEmpty = edit.latex.trim() === '';
      if (!resume) textarea.value = edit.latex;
      renderPreview(textarea.value);
      el.setAttribute('data-show', '');
      isOpen = true;
      copyThemeClass(view, el);

      const anchor = view.nodeDOM(edit.pos);
      const reference: Element | { getBoundingClientRect: () => DOMRect } =
        anchor instanceof HTMLElement
          ? anchor
          : {
              getBoundingClientRect: (): DOMRect => {
                const coords = view.coordsAtPos(edit.pos);
                return new DOMRect(coords.left, coords.top, 0, coords.bottom - coords.top);
              },
            };
      cleanupFloating?.();
      cleanupFloating = positionFloating(reference, el, {
        // Block math renders full-width and centered, so anchor the popover to the
        // block's center; inline math wraps its node tightly, so anchor to its start.
        placement: currentDisplayMode ? 'bottom' : 'bottom-start',
        offsetValue: 6,
      });
      // `data-show` flips the field from visibility:hidden to visible, but focus()
      // before a style flush no-ops (still computed-hidden). Read offsetHeight to
      // flush layout so the synchronous focus() lands; refocusEditorAfterCommand
      // then sees focus is already here and yields instead of stealing it back.
      void el.offsetHeight;
      textarea.focus();
      if (!resume) textarea.select();
    };

    const onInput = (): void => {
      renderPreview(textarea.value);
    };

    const onKeydown = (e: KeyboardEvent): void => {
      // Older peers lack the shared guard. Safari can send the final
      // composition key after compositionend with just its legacy code.
      const editor = this.editor as { isComposing?(event: KeyboardEvent): boolean } | null;
      // eslint-disable-next-line @typescript-eslint/no-deprecated
      if (editor?.isComposing?.(e) ?? (e.isComposing || e.keyCode === 229 || currentView?.composing)) return;
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        apply();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        cancel();
      }
    };

    const onClickOutside = (e: MouseEvent): void => {
      if (!isOpen) return;
      const target = e.target as globalThis.Node;
      if (el.contains(target)) return;
      // Only pull focus back into the editor when the click landed inside it; a
      // click on an element outside the editor keeps its own focus.
      const insideEditor = currentView ? currentView.dom.contains(target) : false;
      apply({ refocus: insideEditor });
    };

    const onFocusOut = (e: FocusEvent): void => {
      if (!isOpen) return;
      const next = e.relatedTarget as globalThis.Node | null;
      if (next && el.contains(next)) return; // focus stayed within the popover
      // Focus left the popover (e.g. Tab out): apply, honoring the "blur applies"
      // contract, without yanking focus back into the editor.
      apply({ refocus: false });
    };

    let lastRequest = 0;

    return [
      new Plugin<MathEditPluginState>({
        key: mathEditPluginKey,
        state: {
          init: (): MathEditPluginState => ({ edit: null, request: 0, previous: null }),
          apply: (tr, prev): MathEditPluginState => {
            if (tr.getMeta('domternal:replaceDocument') === true) {
              return { edit: null, request: prev.request, previous: null };
            }
            const meta = tr.getMeta(mathEditPluginKey) as MathEditEvent | undefined;
            if (!meta && !tr.docChanged) return prev;
            const edit = mapEquation(prev.edit, tr);
            if (meta) return { edit: meta, request: prev.request + 1, previous: edit };
            const previous = mapEquation(prev.previous, tr);
            return edit === prev.edit && previous === prev.previous
              ? prev
              : { edit, request: prev.request, previous };
          },
        },
        view(editorView) {
          currentView = editorView;
          refreshLabels();
          const unsubscribeI18n = i18n?.subscribe(refreshLabels);
          document.body.appendChild(el);
          textarea.addEventListener('input', onInput);
          textarea.addEventListener('keydown', onKeydown);
          el.addEventListener('focusout', onFocusOut);
          document.addEventListener('mousedown', onClickOutside);
          if (draft?.view === editorView) {
            const { start, end, direction } = draft;
            draft = null;
            const state = mathEditPluginKey.getState(editorView.state);
            if (state?.edit && state.request === lastRequest && editorView.editable) {
              openPopover(state.edit, true);
              textarea.setSelectionRange(start, end, direction);
            }
          }

          return {
            update(view): void {
              currentView = view;
              const state = mathEditPluginKey.getState(view.state);
              if (!state) return;
              if (!view.editable) {
                lastRequest = state.request;
                close();
                return;
              }
              if (state.request === lastRequest) {
                if (!state.edit) close();
                else if (isOpen) currentPos = state.edit.pos;
                return;
              }
              lastRequest = state.request;
              if (isOpen) {
                currentPos = state.previous?.pos ?? null;
                apply({ refocus: false });
              }
              // Committing an empty previous draft deletes its atom and can
              // shift the new target. Read the mapped position after dispatch.
              const next = mathEditPluginKey.getState(view.state)?.edit;
              if (next) openPopover(next);
            },
            destroy(): void {
              unsubscribeI18n?.();
              // Reconfiguring a live view synchronously recreates plugin views.
              // Keep the textarea's draft and selection for that same view only.
              if (isOpen) {
                draft = {
                  view: editorView, start: textarea.selectionStart, end: textarea.selectionEnd,
                  direction: textarea.selectionDirection,
                };
                queueMicrotask(() => { draft = null; });
              }
              close();
              textarea.removeEventListener('input', onInput);
              textarea.removeEventListener('keydown', onKeydown);
              el.removeEventListener('focusout', onFocusOut);
              document.removeEventListener('mousedown', onClickOutside);
              el.remove();
              currentView = null;
            },
          };
        },
      }),
    ];
  },
});
