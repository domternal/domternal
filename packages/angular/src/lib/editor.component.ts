import type { ElementRef, InputSignal, OnDestroy } from '@angular/core';
import {
  Component,
  ViewEncapsulation,
  afterNextRender,
  computed,
  forwardRef,
  signal,
  ChangeDetectionStrategy,
  inject,
  NgZone,
  effect,
  input,
  output,
  viewChild,
  untracked,
} from '@angular/core';
import type { ControlValueAccessor } from '@angular/forms';
import { NG_VALUE_ACCESSOR } from '@angular/forms';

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
  I18nOptions,
  JSONContent,
  TransactionEventProps,
  FocusEventProps,
  ContentErrorProps,
  ContentDiagnosticProps,
} from '@domternal/core';

export const DEFAULT_EXTENSIONS: AnyExtension[] = [Document, Paragraph, Text, BaseKeymap, History];

function sameExtensions(a: readonly AnyExtension[], b: readonly AnyExtension[]): boolean {
  return a.length === b.length && a.every((extension, index) => extension === b[index]);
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

@Component({
  selector: 'domternal-editor',
  template: '<div #editorRef></div>',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  host: { class: 'dm-editor', 'data-dm-editor-ui': '' },
  styles: [`:host { display: block; }`],
  providers: [
    {
      provide: NG_VALUE_ACCESSOR,
      useExisting: forwardRef(() => DomternalEditorComponent),
      multi: true,
    },
  ],
})
export class DomternalEditorComponent implements ControlValueAccessor, OnDestroy {
  // === Template ref ===
  readonly editorRef = viewChild.required<ElementRef<HTMLDivElement>>('editorRef');

  // === Inputs ===
  readonly extensions = input<AnyExtension[]>([]);
  /**
   * Whether the built-in History extension is included. Disable it when an
   * extension brings its own undo/redo, such as collaborative editing.
   */
  readonly history = input(true);
  readonly content = input<Content>('');
  /** Change this alongside the document to reset local history even for equal content. */
  readonly documentKey: InputSignal<string | number | undefined> = input<string | number>();
  readonly editable = input(true);
  /**
   * Editing experience preset. `'notion'` paints `dm-notion-mode` on this
   * component's host and switches preset-aware extensions to their Notion
   * behavior, replacing the hand-written class. Create-time only.
   */
  readonly preset = input<EditorPreset | undefined>(undefined);
  /** Replace UI translations without recreating the editor or changing its form value. */
  readonly i18n = input<I18nOptions | undefined>(undefined);
  readonly autofocus = input<FocusPosition>(false);
  readonly outputFormat = input<'html' | 'json'>('html');

  // === Outputs ===
  readonly editorCreated = output<Editor>();
  readonly contentUpdated = output<{ editor: Editor }>();
  readonly selectionChanged = output<{ editor: Editor }>();
  readonly focusChanged = output<{ editor: Editor; event: FocusEvent }>();
  readonly blurChanged = output<{ editor: Editor; event: FocusEvent }>();
  readonly editorDestroyed = output();
  /**
   * The initial content does not match the schema, so the editor starts
   * empty. Also reports rejected form writes, content inputs and schema changes.
   */
  readonly contentError = output<Omit<ContentErrorProps, 'editor'> & { editor: Editor }>();
  /**
   * Content loaded with replaced values, such as an unknown list marker that
   * became the default marker or a heading level the configuration lacks that
   * became the nearest configured level. The report for the initial content
   * is emitted once the editor is ready, before `editorCreated`; later
   * reports come from setContent (including a changed `content` input or form
   * value), insertContent and normalizeContentAttributes.
   */
  readonly contentDiagnostic = output<Omit<ContentDiagnosticProps, 'editor'> & { editor: Editor }>();

  // === Signals (read-only public state) ===
  private _document = signal<Editor['state']['doc'] | null>(null);
  private _isEmpty = signal(true);
  private _isFocused = signal(false);
  /**
   * The `editable` input as a new object on each change, so a form report can
   * name the input value it arrived after.
   */
  private _editableInput = computed(() => ({ editable: this.editable() }));
  /** The disabled state a bound form control last reported, and the input value it arrived after. */
  private _formReport = signal<{ disabled: boolean; after: { editable: boolean } } | null>(null);

  // Compute each format on demand. A document change invalidates both
  // snapshots, but a selection change does not cause a serialization.
  readonly htmlContent = computed(() => this._document() && this._editor ? this._editor.getHTML() : '');
  readonly jsonContent = computed<JSONContent | null>(() =>
    this._document() && this._editor ? this._editor.getJSON() : null);
  readonly isEmpty = this._isEmpty.asReadonly();
  readonly isFocused = this._isFocused.asReadonly();
  /**
   * Whether the editor accepts edits. The `editable` input and a bound form
   * control's disabled state both set it, and whichever changed last decides,
   * as a linked signal would.
   */
  readonly isEditable = computed(() => {
    if (this._rejected()) return false;
    const input = this._editableInput();
    const form = this._formReport();
    return form?.after === input ? !form.disabled : input.editable;
  });

  // === Editor instance ===
  private _editor: Editor | null = null;
  /** The editable state the current editor was last given. */
  private _appliedEditable: boolean | null = null;
  private _hadI18nInput = false;
  private _rejected = signal<{ content: Content } | null>(null);
  private _builtExtensions: AnyExtension[] = [];
  private _lastContent: Content = '';
  private _syncedKey: string | number | undefined;
  private _syncedInput: Content = '';

  get editor(): Editor | null {
    return this._editor;
  }

  // === ControlValueAccessor ===
  private onChange?: (value: Content) => void;
  private onTouched: () => void = () => { /* noop until registerOnTouched */ };
  private _pendingContent: Content | undefined;
  // FormControl writes are synchronous, while Angular may still have to bind
  // new extensions. Retain the source until the next input reconciliation.
  private readonly _formWrites = signal(0);
  private _formSource: { value: Content; doc: Editor['state']['doc'] } | undefined;

  private ngZone = inject(NgZone);

  constructor() {
    afterNextRender(() => {
      this.createEditor();
    });

    effect(() => {
      const i18n = this.i18n();
      if (!this._editor || this._editor.isDestroyed) return;
      untracked(() => {
        if (i18n !== undefined || this._hadI18nInput) this._editor?.i18n.set(i18n ?? {});
        this._hadI18nInput = i18n !== undefined;
      });
    });

    // React to the editable input and the form's disabled state
    effect(() => {
      const editable = this.isEditable();
      untracked(() => {
        this.applyEditable(editable);
      });
    });

    // Read the two inputs in one effect so a replacement document never
    // passes through the previous schema. A format change alone is inert.
    let previousExtensions: AnyExtension[] | undefined;
    let previousKey: string | number | undefined;
    effect(() => {
      const content = this.content();
      const key = this.documentKey();
      const extensions = this.extensions();
      this._formWrites();
      const form = this._formSource;
      this._formSource = undefined;
      const changed = content !== this._lastContent;
      const keyChanged = !Object.is(key, previousKey);
      if (!changed && !keyChanged && previousExtensions && sameExtensions(extensions, previousExtensions)) return;
      this._lastContent = content;
      previousKey = key;
      previousExtensions = [...extensions];
      const editor = this._editor;
      if (!editor || editor.isDestroyed) return;
      untracked(() => {
        const rejected = this._rejected();
        if (!Object.is(key, this._syncedKey)) {
          // A form can switch documents without writing an equal value again.
          // Prefer the pending write, but never replay it over a newer edit.
          const value = changed || !this.onChange ? content
            : form?.doc === editor.state.doc ? form.value
            : rejected ? rejected.content : editor.getJSON();
          this.applyContent(value, true);
        } else if (keyChanged && rejected && !this.onChange && content === this._syncedInput) {
          // Returning to the original input after a veto must preserve any
          // local edits that have not yet been echoed back to the component.
          this._rejected.set(null);
          this.applyEditable(this.isEditable());
          if (!sameExtensions(this._builtExtensions, extensions)) this.recreateEditor(editor.getJSON(), false);
        } else if (changed) {
          this.applyContent(content);
        } else if (rejected) {
          this.applyContent(rejected.content);
        } else if (!sameExtensions(this._builtExtensions, extensions)) {
          // A mark unknown to the previous schema would be lost in getJSON().
          // Never replay the form source over a newer local edit.
          if (form?.doc === editor.state.doc) this.recreateEditor(form.value, true);
          else this.recreateEditor(editor.getJSON(), false);
        }
      });
    });
  }

  // === Lifecycle ===

  ngOnDestroy(): void {
    this._editor?.destroy();
  }

  // === ControlValueAccessor implementation ===

  writeValue(value: Content): void {
    this._formSource = undefined;
    this.applyContent(value, !Object.is(this.documentKey(), this._syncedKey));
    const editor = this._editor;
    if (editor && !editor.isDestroyed && !this._rejected()) {
      this._formSource = { value, doc: editor.state.doc };
      this._formWrites.update(count => count + 1);
    }
  }

  private applyContent(value: Content, switched = false): void {
    if (!this._editor || this._editor.isDestroyed) {
      this._pendingContent = value;
      return;
    }

    // Older supported Core peers predate silent history resets.
    if (!sameExtensions(this._builtExtensions, this.extensions())
      || (switched && typeof this._editor.holdsJSONContent !== 'function')) {
      this.recreateEditor(value, true);
      return;
    }
    const holds = !switched && (this.outputFormat() === 'html'
      ? value === this.htmlContent()
      : holdsJSONContent(this._editor, value));
    if (!holds && !this._editor.setContent(value, false)) {
      this.reject(this._editor, value, true, null);
      return;
    }
    if (switched) this._syncedKey = this.documentKey();
    this._syncedInput = this.content();
    if (this._rejected()) {
      this._rejected.set(null);
      this.applyEditable(this.isEditable());
    }
  }

  registerOnChange(fn: (value: Content) => void): void {
    this.onChange = fn;
  }

  registerOnTouched(fn: () => void): void {
    this.onTouched = fn;
  }

  setDisabledState(isDisabled: boolean): void {
    untracked(() => {
      // Until the editor exists an enabled control leaves the editable input in
      // charge, so the state Angular reports when it binds one keeps
      // [editable]="false". A disabled control holds from the start.
      if (!isDisabled && !this._editor) {
        this._formReport.set(null);
        return;
      }
      this._formReport.set({ disabled: isDisabled, after: this._editableInput() });
      // disable() and enable() reach the editor at once, not when the effect runs.
      this.applyEditable(this.isEditable());
    });
  }

  // === Private ===

  /** Gives the editor `editable` unless it already has it: setEditable dispatches a transaction. */
  private applyEditable(editable: boolean): void {
    const editor = this._editor;
    if (!editor || editor.isDestroyed || this._appliedEditable === editable) return;
    this._appliedEditable = editable;
    editor.setEditable(editable);
  }

  private reject(editor: Editor, content: Content, external: boolean, cause: unknown): void {
    if (external) {
      this._rejected.set({ content });
      this.applyEditable(false);
    }
    this.contentError.emit({
      editor, content,
      error: cause instanceof Error ? cause : new Error('The editor rejected the replacement document.'),
    });
  }

  private recreateEditor(candidate: Content, external: boolean): void {
    const editor = this._editor;
    if (!editor || editor.isDestroyed) return;
    try {
      createDocument(candidate, createSchema(this.configuredExtensions()));
    } catch (error) {
      this.reject(editor, candidate, external, error);
      return;
    }
    editor.destroy();
    this._rejected.set(null);
    this._pendingContent = candidate;
    this.createEditor();
  }

  private configuredExtensions(): AnyExtension[] {
    const defaults = this.history()
      ? DEFAULT_EXTENSIONS
      : DEFAULT_EXTENSIONS.filter((extension) => extension.name !== 'history');
    return [...defaults, ...this.extensions()];
  }

  private createEditor(): void {
    const initialContent = this._pendingContent !== undefined ? this._pendingContent : this.content();
    this._pendingContent = undefined;
    this._builtExtensions = [...this.extensions()];
    this._syncedKey = this.documentKey();
    this._syncedInput = this.content();
    const preset = this.preset();
    const i18n = this.i18n();
    const editable = this.isEditable();
    this._hadI18nInput = i18n !== undefined;

    // Reports the editor makes while it is constructed wait until it is
    // announced, just before editorCreated: its view does not exist yet.
    let constructionReports: (() => void)[] | null = [];
    const report = (deliver: () => void): void => {
      if (constructionReports) constructionReports.push(deliver);
      else deliver();
    };

    const editor: Editor = new Editor({
      element: this.editorRef().nativeElement,
      extensions: this.configuredExtensions(),
      content: initialContent,
      editable,
      autofocus: this.autofocus(),
      ...(preset ? { preset } : {}),
      ...(i18n !== undefined ? { i18n } : {}),
      onContentError: (props) => {
        report(() => { this.ngZone.run(() => { this.contentError.emit({ ...props, editor }); }); });
      },
      onContentDiagnostic: (props) => {
        report(() => { this.ngZone.run(() => { this.contentDiagnostic.emit({ ...props, editor }); }); });
      },
    });
    this._editor = editor;
    this._appliedEditable = editable;

    // Set initial signal values
    this._document.set(editor.state.doc);
    this._isEmpty.set(editor.isEmpty);
    this._isFocused.set(editor.isFocused);

    // The host can also call destroy() on the instance from editorCreated.
    // Release the signals and pending form snapshot on either teardown path.
    editor.on('destroy', () => {
      if (this._editor !== editor) return;
      this._editor = null;
      this._document.set(null);
      this._isEmpty.set(true);
      this._isFocused.set(false);
      this._formSource = undefined;
      this._rejected.set(null);
      this.ngZone.run(() => { this.editorDestroyed.emit(); });
    });

    // The signals follow every accepted document change, including one an
    // appended transaction made and programmatic writes (writeValue, [content])
    // that set skipUpdate. Those writes emit nothing and leave the reactive form
    // pristine: contentUpdated and the form follow core's update event.
    editor.on('transaction', ({ transaction, appendedTransactions = [] }: TransactionEventProps) => {
      if (!transaction.docChanged && !appendedTransactions.some(appended => appended.docChanged)) return;
      this.ngZone.run(() => {
        this._document.set(editor.state.doc);
        this._isEmpty.set(editor.isEmpty);
      });
    });

    editor.on('update', () => {
      if (this._rejected()) return;
      this.ngZone.run(() => {
        this.contentUpdated.emit({ editor });
        if (editor.isDestroyed || this._editor !== editor) return;
        // A form can mutate its own JSON without touching the signal's snapshot.
        this.onChange?.(this.outputFormat() === 'html' ? this.htmlContent() : editor.getJSON());
      });
    });

    editor.on('selectionUpdate', () => {
      this.ngZone.run(() => {
        this.selectionChanged.emit({ editor });
      });
    });

    editor.on('focus', ({ event }: FocusEventProps) => {
      this.ngZone.run(() => {
        this._isFocused.set(true);
        this.focusChanged.emit({ editor, event });
      });
    });

    editor.on('blur', ({ event }: FocusEventProps) => {
      this.ngZone.run(() => {
        this._isFocused.set(false);
        this.blurChanged.emit({ editor, event });
        this.onTouched();
      });
    });

    const reports = constructionReports;
    constructionReports = null;
    reports.forEach((deliver) => { deliver(); });
    if (editor.isDestroyed) return;

    // Emit editor created
    this.ngZone.run(() => {
      this.editorCreated.emit(editor);
    });
  }
}
