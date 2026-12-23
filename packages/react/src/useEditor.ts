import { type DependencyList, useEffect, useLayoutEffect, useRef, useState } from 'react';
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
  AnyExtension,
  FocusPosition,
  EditorPreset,
  FocusEventProps,
  I18nOptions,
  ContentErrorProps,
  ContentDiagnosticProps,
} from '@domternal/core';

export const DEFAULT_EXTENSIONS: AnyExtension[] = [Document, Paragraph, Text, BaseKeymap, History];
const EMPTY_EXTENSIONS: AnyExtension[] = [];
const useCommitEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

export interface UseEditorOptions {
  /**
   * Custom extensions to add to the editor. Items are compared one by one:
   * adding, removing, reordering or replacing one recreates the editor and
   * keeps its draft unless `content` also changed. A new array with the same items in the same
   * order, such as an inline `[StarterKit]`, keeps the current editor. Each
   * `configure()` call returns a new extension, so create configured
   * extensions at module scope or in `useMemo`.
   */
  extensions?: AnyExtension[];
  /**
   * Whether the built-in History extension is included. Disable it when an
   * extension brings its own undo/redo, such as collaborative editing.
   * Read when the editor is created; pass `deps` to apply a change.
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
   * Create the editor in a layout effect before the first browser paint.
   * The first render still receives null so React can discard suspended work
   * without creating views or leaking event handlers. Client only.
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
 * Whether `next` holds the same extension objects, in the same order, as
 * `built`, the copy taken when the current editor was created. A new array
 * with the same items, such as an inline `[StarterKit]` in JSX, is not a
 * change. A `configure()` call during render returns a new extension, so it
 * still counts as one.
 */
function sameExtensions(next: readonly AnyExtension[], built: readonly AnyExtension[]): boolean {
  return next.length === built.length && next.every((extension, index) => extension === built[index]);
}

/**
 * Core hook for creating and managing a Domternal editor instance.
 *
 * @param options - Editor configuration
 * @param deps - Optional dependency array. When any value changes, the editor
 *   is destroyed and recreated, keeping its draft unless `content` also changed. Useful for dynamic
 *   configuration that requires a full editor rebuild.
 *
 * @example
 * ```tsx
 * const { editor, editorRef } = useEditor({ extensions, content });
 * return <div className="dm-editor"><div ref={editorRef} /></div>;
 * ```
 *
 * @example Editor available before the first paint (client-only apps)
 * ```tsx
 * const { editor, editorRef } = useEditor({
 *   extensions,
 *   content,
 *   immediatelyRender: true,
 * });
 * ```
 *
 * @example Update UI translations without recreating the editor
 * ```tsx
 * const { editor, editorRef } = useEditor({ extensions, content, i18n: { locale, messages } });
 * ```
 */
export interface UseEditorResult {
  editor: Editor | null;
  editorRef: React.RefObject<HTMLDivElement | null>;
}

export function useEditor(options: UseEditorOptions = {}, deps?: DependencyList): UseEditorResult {
  const {
    extensions = EMPTY_EXTENSIONS,
    history = true,
    content = '',
    documentKey,
    editable = true,
    autofocus = false,
    outputFormat = 'html',
    immediatelyRender = false,
  } = options;

  const editorRef = useRef<HTMLDivElement>(null);
  const instanceRef = useRef<Editor | null>(null);
  const pendingDocument = useRef<Editor['state']['doc'] | null>(null);
  const syncedI18nRef = useRef(options.i18n);

  // Suspense can abandon a render while the previous document remains editable.
  // Publish handlers only at commit, in the same phase as the document switch.
  const callbacksRef = useRef(options);
  useCommitEffect(() => { callbacksRef.current = options; });

  // Keep the previous draft available for recovery, without sending its
  // edits to a parent that has switched to a rejected document.
  const blockedRef = useRef(false);
  const failedRef = useRef<{ documentKey: string | number | undefined; content: Content; extensions: AnyExtension[]; deps: DependencyList | undefined } | null>(null);

  // The `content` prop value the current editor already carries, so the
  // content-sync effect only reacts to REAL prop changes. Without it, the
  // effect's mount run compares the source string against the round-trip
  // `getHTML()` (they practically never match: attribute order, entities)
  // and echoes a full-document `setContent` on every mount; the mapped-
  // through selection then lands at the document END, which is a
  // NodeSelection when the document ends in an atom (e.g. block math),
  // disabling every mark button until the user clicks into the editor.
  const syncedContentRef = useRef<Content | null>(null);
  const syncedKeyRef = useRef(documentKey);

  // A copy of the extensions the current editor was built from. A new array is
  // compared with it, so an item pushed into the original array in place still
  // counts as a change once a copy of that array is passed.
  const extensionsRef = useRef<readonly AnyExtension[]>(extensions);

  // Track deps for recreation
  const depsRef = useRef(deps);

  // Reports the editor makes while it is constructed wait here until the
  // editor is announced, just before onCreate: its view does not exist yet,
  // so only announce the document once the view is ready. Later
  // reports are delivered as they happen.
  const constructionReportsRef = useRef<(() => void)[] | null>(null);

  function report(deliver: () => void): void {
    const pending = constructionReportsRef.current;
    if (pending) pending.push(deliver);
    else deliver();
  }

  function deliverConstructionReports(): void {
    const pending = constructionReportsRef.current ?? [];
    constructionReportsRef.current = null;
    pending.forEach((deliver) => { deliver(); });
  }

  /** Wire transaction, focus, blur event handlers to an editor instance. */
  function wireEvents(ed: Editor): void {
    // The host can dispose the public editor before React removes the owner.
    // Normal unmount and recreation clear the instance before destroying it.
    ed.on('destroy', () => {
      if (instanceRef.current !== ed) return;
      instanceRef.current = null;
      failedRef.current = null;
      setEditor(null);
      callbacksRef.current.onDestroy?.();
    });
    // Follow core's events, which count changes that appended transactions make
    // and skip programmatic writes (setContent(content, false)) that set skipUpdate.
    ed.on('update', () => {
      if (!blockedRef.current) callbacksRef.current.onUpdate?.({ editor: ed });
    });
    ed.on('selectionUpdate', () => {
      callbacksRef.current.onSelectionChange?.({ editor: ed });
    });

    ed.on('focus', ({ event }: FocusEventProps) => {
      callbacksRef.current.onFocus?.({ editor: ed, event });
    });

    ed.on('blur', ({ event }: FocusEventProps) => {
      callbacksRef.current.onBlur?.({ editor: ed, event });
    });
  }

  function configuredExtensions(): AnyExtension[] {
    const defaults = history
      ? DEFAULT_EXTENSIONS
      : DEFAULT_EXTENSIONS.filter((extension) => extension.name !== 'history');
    return [...defaults, ...extensions];
  }

  /** Construct an editor, wire events, and register it in refs. */
  function buildEditorInstance(element: HTMLElement, initialContent: Content, focus: FocusPosition): Editor {
    constructionReportsRef.current = [];
    const ed: Editor = new Editor({
      element,
      extensions: configuredExtensions(),
      content: initialContent,
      editable,
      autofocus: focus,
      ...(options.preset ? { preset: options.preset } : {}),
      ...(options.i18n !== undefined ? { i18n: options.i18n } : {}),
      onContentError: (props) => {
        report(() => { callbacksRef.current.onContentError?.({ ...props, editor: ed }); });
      },
      onContentDiagnostic: (props) => {
        report(() => {
          // Advisory, as in core: a throwing callback never interrupts the editor.
          try {
            callbacksRef.current.onContentDiagnostic?.({ ...props, editor: ed });
          } catch { /* advisory */ }
        });
      },
    });

    wireEvents(ed);
    instanceRef.current = ed;
    extensionsRef.current = [...extensions];
    depsRef.current = deps;
    syncedI18nRef.current = options.i18n;
    // The new editor carries the current prop value (directly, or as the
    // preserved snapshot of it on recreation): the content-sync effect must
    // not echo it back as a full-document replace.
    syncedContentRef.current = content;
    syncedKeyRef.current = documentKey;
    blockedRef.current = false;
    failedRef.current = null;
    return ed;
  }

  function announceEditor(ed: Editor): void {
    try {
      deliverConstructionReports();
      if (!ed.isDestroyed) callbacksRef.current.onCreate?.(ed);
    } catch (error) {
      // React has no effect cleanup to run if setup never returned.
      instanceRef.current = null;
      try { ed.destroy(); } catch { /* Preserve the host error. */ }
      throw error;
    }
  }

  function createEditorInstance(element: HTMLElement, initialContent: Content, focus: FocusPosition): void {
    const ed = buildEditorInstance(element, initialContent, focus);
    setEditor(ed);
    announceEditor(ed);
  }

  /** Destroy current editor, preserving content for recreation. */
  function destroyCurrentEditor(): void {
    const current = instanceRef.current;
    instanceRef.current = null;
    setEditor(null);
    if (!current || current.isDestroyed) return;
    try {
      pendingDocument.current = current.state.doc;
      callbacksRef.current.onDestroy?.();
    } finally {
      current.destroy();
    }
  }

  function reject(current: Editor, candidate: Content, error: unknown): void {
    failedRef.current = { documentKey, content, extensions: [...extensions], deps };
    blockedRef.current = !Object.is(documentKey, syncedKeyRef.current) || content !== syncedContentRef.current;
    if (blockedRef.current && current.isEditable) current.setEditable(false);
    callbacksRef.current.onContentError?.({
      editor: current, content: candidate,
      error: error instanceof Error ? error : new Error('The editor rejected the replacement document.'),
    });
  }

  function recreateEditor(current: Editor): void {
    const element = current.view.dom.parentElement ?? document.createElement('div');
    const switched = !Object.is(documentKey, syncedKeyRef.current);
    const candidate = switched || content !== syncedContentRef.current ? content : current.getJSON();
    // An incompatible schema would otherwise start empty after the old
    // editor and its undo history have already been destroyed.
    try {
      createDocument(candidate, createSchema(configuredExtensions()));
    } catch (error) {
      reject(current, candidate, error);
      return;
    }
    destroyCurrentEditor();
    pendingDocument.current = null;
    createEditorInstance(element, candidate, false);
  }

  const [editor, setEditor] = useState<Editor | null>(null);

  if (immediatelyRender && typeof window === 'undefined') {
    throw new Error('[@domternal/react] immediatelyRender: true requires a browser. Remove the option for SSR.');
  }

  function mount(): void {
    if (instanceRef.current) return;
    const element = editorRef.current ?? document.createElement('div');
    // React can replay effects for a mounted editor. Keep the immutable
    // document until then instead of serializing on every unmount.
    const initialContent = pendingDocument.current?.toJSON() as Content | undefined;
    pendingDocument.current = null;
    createEditorInstance(element, initialContent ?? content, autofocus);
  }

  // Never create resources during render. An abandoned Suspense subtree
  // has no effect cleanup. Layout effects can also replay on reveal.
  useCommitEffect(() => {
    if (immediatelyRender) mount();
  }, []);

  useEffect(() => {
    if (!immediatelyRender) mount();
    return destroyCurrentEditor;
    // Mount only. The effects below synchronize subsequent inputs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useCommitEffect(() => {
    const ed = instanceRef.current;
    if (!ed || ed.isDestroyed || syncedI18nRef.current === options.i18n) return;
    syncedI18nRef.current = options.i18n;
    ed.i18n.set(options.i18n ?? {});
  }, [options.i18n]);

  // Evaluate the document and its schema together, including a retry when
  // corrected content arrives after a failed schema change.
  useCommitEffect(() => {
    const ed = instanceRef.current;
    if (!ed || ed.isDestroyed) return;
    const matches = (items: readonly AnyExtension[], previous: DependencyList | undefined): boolean =>
      sameExtensions(extensions, items) && (deps === previous || (deps?.length === previous?.length
        && !!deps && deps.every((item, index) => Object.is(item, previous?.[index]))));
    const failed = failedRef.current;
    if (failed && Object.is(failed.documentKey, documentKey) && failed.content === content && matches(failed.extensions, failed.deps)) return;
    failedRef.current = null;
    const switched = !Object.is(documentKey, syncedKeyRef.current);
    // Older core peers without structural comparison also predate silent history resets.
    if (!matches(extensionsRef.current, depsRef.current) || (switched && typeof ed.holdsJSONContent !== 'function')) {
      recreateEditor(ed);
      return;
    }
    if (switched || content !== syncedContentRef.current) {
      const holds = !switched && (outputFormat === 'html' ? content === readUpdateHTML(ed) : holdsJSONContent(ed, content));
      if (!holds && !ed.setContent(content, false)) {
        reject(ed, content, null);
        return;
      }
      syncedContentRef.current = content;
      syncedKeyRef.current = documentKey;
    }
    blockedRef.current = false;
    // The effect compares extension items and deps above. Remaining options
    // are read on rebuild, without triggering one.
  }, [extensions, deps, content, documentKey]);

  useCommitEffect(() => {
    const ed = instanceRef.current;
    const next = editable && !blockedRef.current;
    if (ed && !ed.isDestroyed && ed.isEditable !== next) ed.setEditable(next);
  }, [editable, extensions, deps, content, documentKey]);

  return { editor, editorRef };
}
