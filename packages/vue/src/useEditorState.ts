import { computed, ref, shallowRef, watch } from 'vue';
import type { ComputedRef, Ref, ShallowRef } from 'vue';
import type { Editor, JSONContent, TransactionEventProps } from '@domternal/core';
import { useDebouncedRef } from './utils.js';

/**
 * Full editor state returned when no selector is provided.
 */
export interface EditorState {
  htmlContent: Ref<string>;
  jsonContent: Ref<JSONContent | null>;
  isEmpty: Ref<boolean>;
  isFocused: Ref<boolean>;
  isEditable: Ref<boolean>;
}

/**
 * Subscribe to editor state changes.
 *
 * **Overload 1 - Full state:**
 * ```ts
 * const { htmlContent, isEmpty } = useEditorState(editor);
 * ```
 *
 * **Overload 2 - Selector (granular, avoids unnecessary re-renders):**
 * ```ts
 * const isBold = useEditorState(editor, (ed) => ed.isActive('bold'));
 * ```
 */
export function useEditorState(editor: ShallowRef<Editor | null>): EditorState;
export function useEditorState<T>(editor: ShallowRef<Editor | null>, selector: (editor: Editor) => T): ComputedRef<T | undefined>;
export function useEditorState<T>(
  editor: ShallowRef<Editor | null>,
  selector?: (editor: Editor) => T,
): EditorState | ComputedRef<T | undefined> {
  if (selector) {
    return useEditorStateSelector(editor, selector);
  }
  return useEditorStateFull(editor);
}

// --- Full state mode ---

// The transaction event precedes the model update. Share immutable HTML only
// while the editor state and translation revision still match.
const updateHTML = new WeakMap<Editor['state'], { revision: number; html: string }>();

export function readUpdateHTML(editor: Editor): string {
  const { state } = editor;
  const { revision } = editor.i18n.getSnapshot();
  const snapshot = updateHTML.get(state);
  if (snapshot?.revision === revision) return snapshot.html;
  const html = editor.getHTML();
  updateHTML.set(state, { revision, html });
  return html;
}

function useEditorStateFull(editor: ShallowRef<Editor | null>): EditorState {
  // A new document invalidates both formats. Only serialize the ones in use.
  const currentDocument = shallowRef<Editor['state']['doc'] | null>(null);
  const htmlContent = computed(() => {
    const ed = editor.value;
    return currentDocument.value && ed && !ed.isDestroyed ? readUpdateHTML(ed) : '';
  });
  const jsonContent = computed(() => {
    const ed = editor.value;
    return currentDocument.value && ed && !ed.isDestroyed ? ed.getJSON() : null;
  });
  const isEmpty = ref(true);
  const isFocused = ref(false);
  const isEditable = ref(true);

  watch(
    editor,
    (ed, _oldEd, onCleanup) => {
      const clear = (): void => {
        currentDocument.value = null;
        isEmpty.value = true;
        isFocused.value = false;
        isEditable.value = true;
      };
      if (!ed || ed.isDestroyed) {
        clear();
        return;
      }

      currentDocument.value = ed.state.doc;
      isEmpty.value = ed.isEmpty;
      isFocused.value = ed.isFocused;
      isEditable.value = ed.isEditable;

      const onTransaction = ({ transaction, appendedTransactions = [] }: TransactionEventProps): void => {
        isEditable.value = ed.isEditable;
        if (!transaction.docChanged && !appendedTransactions.some(appended => appended.docChanged)) return;
        currentDocument.value = ed.state.doc;
        isEmpty.value = ed.isEmpty;
      };

      const onFocus = (): void => {
        if (!isFocused.value) isFocused.value = true;
      };

      const onBlur = (): void => {
        if (isFocused.value) isFocused.value = false;
      };

      ed.on('transaction', onTransaction);
      ed.on('focus', onFocus);
      ed.on('blur', onBlur);
      ed.on('destroy', clear);

      onCleanup(() => {
        ed.off('transaction', onTransaction);
        ed.off('focus', onFocus);
        ed.off('blur', onBlur);
        ed.off('destroy', clear);
      });
    },
    { immediate: true, flush: 'sync' },
  );

  return { htmlContent, jsonContent, isEmpty, isFocused, isEditable };
}

// --- Selector mode ---

function useEditorStateSelector<T>(
  editor: ShallowRef<Editor | null>,
  selector: (editor: Editor) => T,
): ComputedRef<T | undefined> {
  const version = useDebouncedRef(0);
  const live = shallowRef<Editor | null>(null);

  watch(
    editor,
    (ed, _oldEd, onCleanup) => {
      live.value = ed && !ed.isDestroyed ? ed : null;
      if (!ed || ed.isDestroyed) return;

      const bump = (): void => { version.value++; };
      const clear = (): void => { live.value = null; };

      ed.on('transaction', bump);
      ed.on('focus', bump);
      ed.on('blur', bump);
      ed.on('destroy', clear);

      onCleanup(() => {
        ed.off('transaction', bump);
        ed.off('focus', bump);
        ed.off('blur', bump);
        ed.off('destroy', clear);
      });
    },
    { immediate: true, flush: 'sync' },
  );

  return computed(() => {
    // Read version to create reactive dependency
    void version.value;
    const ed = live.value;
    if (!ed || ed.isDestroyed) return undefined;
    return selector(ed);
  });
}
