import { markRaw, onMounted, onScopeDispose, ref, shallowRef, watch } from 'vue';
import type { Ref, ShallowRef } from 'vue';
import { captureEditorContext } from './EditorContext.js';
import { readUpdateHTML } from './useEditorState.js';
import {
  Editor,
  Document,
  Paragraph,
  Text,
  BaseKeymap,
  History,
  normalizeContent,
  createSchema,
  createDocument,
} from '@domternal/core';
import type {
  Content,
  JSONContent,
  AnyExtension,
  FocusPosition,
  EditorPreset,
  FocusEventProps,
  I18nOptions,
  ContentErrorProps,
  ContentDiagnosticProps,
} from '@domternal/core';

export const DEFAULT_EXTENSIONS: AnyExtension[] = [Document, Paragraph, Text, BaseKeymap, History];

export interface UseEditorOptions {
  /** Custom extensions to add to the editor. */
  extensions?: AnyExtension[];
  /**
   * Whether the built-in History extension is included. Disable it when an
   * extension brings its own undo/redo, such as collaborative editing.
   * @default true
   */
  history?: boolean;
  /** Initial editor content (HTML string or JSON). */
  content?: Content;
  /** Change this key on document switches, even when both documents have identical content. */
  documentKey?: string | number;
  /** Whether the editor is editable. @default true */
  editable?: boolean;
  /** UI translations and formatting settings. Replacements update the existing editor. */
  i18n?: I18nOptions | undefined;
  /**
   * Editing experience preset. `'notion'` paints `dm-notion-mode` on the
   * `.dm-editor` wrapper and switches preset-aware extensions to their
   * Notion behavior, replacing the hand-written class. Create-time only.
   */
  preset?: EditorPreset;
  /** Where to autofocus on mount. @default false */
  autofocus?: FocusPosition;
  /** Output format for content comparison. @default 'html' */
  outputFormat?: 'html' | 'json';
  /**
   * Set to true to create the editor synchronously during setup instead of
   * waiting for onMounted. Only useful when SSR is not a concern.
   * @default false
   */
  immediatelyRender?: boolean;
  /** Called when the editor instance is created. */
  onCreate?: (editor: Editor) => void;
  /** Called when the document content changes. */
  onUpdate?: (props: { editor: Editor }) => void;
  /** Called when the selection changes without content change. */
  onSelectionChange?: (props: { editor: Editor }) => void;
  /** Called when the editor gains focus. */
  onFocus?: (props: { editor: Editor; event: FocusEvent }) => void;
  /** Called when the editor loses focus. */
  onBlur?: (props: { editor: Editor; event: FocusEvent }) => void;
  /** Called before the editor is destroyed. */
  onDestroy?: () => void;
  /**
   * Called when the initial content does not match the schema, so the editor
   * starts empty. Also reports rejected external writes and schema changes.
   */
  onContentError?: (props: Omit<ContentErrorProps, 'editor'> & { editor: Editor }) => void;
  /**
   * Called when content loaded with replaced values, such as an unknown list
   * marker that became the default marker or a heading level the
   * configuration lacks that became the nearest configured level. The report
   * for the initial content is delivered once the editor is ready, before
   * `onCreate`; later reports come from setContent (including a changed
   * `content` value), insertContent and normalizeContentAttributes.
   */
  onContentDiagnostic?: (props: Omit<ContentDiagnosticProps, 'editor'> & { editor: Editor }) => void;
}

function holdsJSONContent(editor: Editor & { holdsJSONContent?(value: Content): boolean }, content: Content): boolean {
  if (typeof editor.holdsJSONContent === 'function') return editor.holdsJSONContent(content);
  // Compatibility with earlier supported 1.8.x peers without this method.
  if (!content || typeof content !== 'object' || Array.isArray(content)) return false;
  const sorted = (value: Content): string => JSON.stringify(value, (_key, item: unknown) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return item;
    const record = item as Record<string, unknown>;
    return Object.fromEntries(Object.keys(record).sort().map(key => [key, record[key]]));
  });
  const current = sorted(editor.getJSON());
  if (sorted(content) === current) return true;
  const loaded = normalizeContent(content, editor.schema);
  return loaded !== content && sorted(loaded) === current;
}

/**
 * Core composable for creating and managing a Domternal editor instance.
 *
 * @example
 * ```ts
 * const { editor, editorRef } = useEditor({ extensions, content });
 * ```
 *
 * @example SSR-safe (default in Vue - onMounted never runs on server)
 * ```ts
 * const { editor, editorRef } = useEditor({ extensions, content });
 * // editor.value is null until onMounted
 * ```
 */
export function useEditor(options: UseEditorOptions = {}): {
  editor: ShallowRef<Editor | null>;
  editorRef: Ref<HTMLDivElement | undefined>;
} {
  return useEditorBinding(options);
}

// Vue supplies absent optional props as undefined. Keep the reactive props
// object intact so event handlers and watchers read the latest values.
type EditorBinding = { readonly [K in keyof UseEditorOptions]?: UseEditorOptions[K] | undefined } & {
  readonly modelValue?: Content | undefined;
};

export function useEditorBinding(
  options: EditorBinding,
  emitModelValue?: (value: string | JSONContent) => void,
  hasModelListener?: () => boolean,
): ReturnType<typeof useEditor> {
  const bindContext = captureEditorContext();
  const editor = shallowRef<Editor | null>(null);
  const editorRef = ref<HTMLDivElement>();
  const readContent = (): Content | undefined => options.modelValue !== undefined ? options.modelValue : options.content;
  let syncedContent: Content | undefined;
  let syncedKey = options.documentKey;
  let emitted: { value: Content; doc: Editor['state']['doc'] } | undefined;
  let builtExtensions: readonly AnyExtension[] = [];
  let blocked = false;

  function wireEvents(ed: Editor): void {
    ed.on('destroy', () => {
      if (editor.value !== ed) return;
      editor.value = null;
      emitted = undefined;
      options.onDestroy?.();
    });
    // Follow core's events, which count changes that appended transactions make
    // and skip programmatic writes (setContent(content, false)) that set skipUpdate.
    ed.on('update', () => {
      if (blocked) return;
      options.onUpdate?.({ editor: ed });
      if (!emitModelValue || ed.isDestroyed || hasModelListener?.() === false) return;
      const value = options.outputFormat === 'json' ? ed.getJSON() : readUpdateHTML(ed);
      if (options.modelValue !== undefined) emitted = { value, doc: ed.state.doc };
      emitModelValue(value);
    });
    ed.on('selectionUpdate', () => {
      options.onSelectionChange?.({ editor: ed });
    });

    ed.on('focus', ({ event }: FocusEventProps) => {
      options.onFocus?.({ editor: ed, event });
    });

    ed.on('blur', ({ event }: FocusEventProps) => {
      options.onBlur?.({ editor: ed, event });
    });
  }

  function configuredExtensions(): AnyExtension[] {
    const defaults = (options.history ?? true)
      ? DEFAULT_EXTENSIONS
      : DEFAULT_EXTENSIONS.filter((extension) => extension.name !== 'history');

    return [...defaults, ...(options.extensions ?? [])];
  }

  function createEditorInstance(element: HTMLElement, initialContent: Content, focus: FocusPosition): Editor {
    // Reports the editor makes while it is constructed wait until it is
    // announced, just before onCreate: its view does not exist yet.
    let constructionReports: (() => void)[] | null = [];
    const report = (deliver: () => void): void => {
      if (constructionReports) constructionReports.push(deliver);
      else deliver();
    };

    const ed: Editor = new Editor({
      element,
      // Initial node views are constructed before the editor ref is assigned.
      onBeforeCreate: ({ editor }) => { bindContext(editor as Editor); },
      extensions: configuredExtensions(),
      content: initialContent,
      editable: options.editable ?? true,
      autofocus: focus,
      ...(options.preset ? { preset: options.preset } : {}),
      ...(options.i18n !== undefined ? { i18n: options.i18n } : {}),
      onContentError: (props) => {
        report(() => { options.onContentError?.({ ...props, editor: ed }); });
      },
      onContentDiagnostic: (props) => {
        report(() => {
          // Advisory, as in core: a throwing callback never interrupts the editor.
          try {
            options.onContentDiagnostic?.({ ...props, editor: ed });
          } catch { /* advisory */ }
        });
      },
    });

    markRaw(ed);
    wireEvents(ed);
    emitted = undefined;
    syncedContent = readContent();
    syncedKey = options.documentKey;
    builtExtensions = [...(options.extensions ?? [])];
    blocked = false;
    editor.value = ed;
    const reports = constructionReports;
    constructionReports = null;
    try {
      reports.forEach((deliver) => { deliver(); });
      if (!ed.isDestroyed) options.onCreate?.(ed);
    } catch (error) {
      editor.value = null;
      try { ed.destroy(); } catch { /* Preserve the host error. */ }
      throw error;
    }
    return ed;
  }

  function destroyCurrentEditor(insertClone = true): void {
    const current = editor.value;
    if (!current || current.isDestroyed) {
      editor.value = null;
      return;
    }
    editor.value = null;
    emitted = undefined;
    try {
      options.onDestroy?.();

      // Clone editor DOM before destroy to prevent content flash during unmount
      // transitions. The recreate path (insertClone=false) immediately mounts a
      // new editor in the same place, so it must skip the clone to avoid leaving
      // an orphan copy in the live container.
      if (insertClone) {
        const dom = current.view.dom;
        const parent = dom.parentNode;
        if (parent) {
          const clone = dom.cloneNode(true) as HTMLElement;
          clone.style.pointerEvents = 'none';
          parent.insertBefore(clone, dom);
        }
      }

    } finally {
      current.destroy();
    }
  }

  const immediate = options.immediatelyRender;
  if (immediate) {
    const element = document.createElement('div');
    createEditorInstance(element, readContent() ?? '', options.autofocus ?? false);
  }

  onMounted(() => {
    const ed = editor.value;
    if (immediate) {
      // immediatelyRender path: the editor was created detached during setup.
      // Adopt its DOM into the mount node so it is not left blank.
      const mount = editorRef.value;
      if (mount && ed && !ed.isDestroyed) ed.adoptDom(mount);
      return;
    }

    const element = editorRef.value ?? document.createElement('div');
    createEditorInstance(element, readContent() ?? '', options.autofocus ?? false);
  });

  onScopeDispose(() => {
    destroyCurrentEditor();
  });

  // Sync editable - watch options object property, not destructured primitive
  watch(
    () => options.editable ?? true,
    (newEditable) => {
      const ed = editor.value;
      if (ed && !ed.isDestroyed) {
        if (!blocked) ed.setEditable(newEditable);
      }
    },
  );

  // Replace supplied settings, including a single reset when they are removed.
  watch(
    () => options.i18n,
    (settings) => {
      const ed = editor.value;
      if (ed && !ed.isDestroyed) ed.i18n.set(settings ?? {});
    },
  );

  function reject(ed: Editor, candidate: Content, error: unknown): void {
    blocked = !Object.is(options.documentKey, syncedKey) || readContent() !== syncedContent;
    const editable = !blocked && (options.editable ?? true);
    if (ed.isEditable !== editable) ed.setEditable(editable);
    options.onContentError?.({
      editor: ed, content: candidate,
      error: error instanceof Error ? error : new Error('The editor rejected the replacement document.'),
    });
  }

  // Read both inputs in one pass so a document for a new schema never goes
  // through the previous schema. Compare inline extension arrays by item.
  watch(
    [readContent, () => [...(options.extensions ?? [])], () => options.documentKey],
    ([content, next, key], [oldContent, oldList, oldKey]) => {
      const ed = editor.value;
      if (!ed || ed.isDestroyed) return;
      const matches = (items: readonly AnyExtension[]): boolean =>
        next.length === items.length && next.every((item, index) => item === items[index]);
      if (Object.is(key, oldKey) && content === oldContent && matches(oldList)) return;
      const switched = !Object.is(key, syncedKey);
      const changed = content !== undefined && content !== syncedContent;
      // Older core peers without structural comparison also predate silent history resets.
      if (!matches(builtExtensions) || (switched && typeof ed.holdsJSONContent !== 'function')) {
        const candidate = changed || switched ? content ?? '' : ed.getJSON();
        try {
          createDocument(candidate, createSchema(configuredExtensions()));
        } catch (error) {
          reject(ed, candidate, error);
          return;
        }
        const element = ed.view.dom.parentElement ?? document.createElement('div');
        destroyCurrentEditor(false);
        createEditorInstance(element, candidate, false);
        return;
      }

      // Avoid serializing the document again when v-model echoes this edit.
      const echo = emitted?.doc === ed.state.doc && emitted.value === content;
      emitted = undefined;
      if (switched || (changed && !echo)) {
        const candidate = content ?? '';
        const holds = !switched && (options.outputFormat === 'json'
          ? holdsJSONContent(ed, candidate) : candidate === ed.getHTML());
        if (!holds && !ed.setContent(candidate, false)) {
          reject(ed, candidate, null);
          return;
        }
      }
      syncedContent = content;
      syncedKey = key;
      if (blocked && (options.editable ?? true)) ed.setEditable(true);
      blocked = false;
    },
    { flush: 'post' },
  );

  return { editor, editorRef };
}
