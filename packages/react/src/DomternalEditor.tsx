import { forwardRef, useImperativeHandle } from 'react';
import type { Content, JSONContent, Editor } from '@domternal/core';
import { useEditor, type UseEditorOptions } from './useEditor.js';
import { readUpdateHTML } from './useEditorState.js';
import { EditorProvider } from './EditorContext.js';

export interface DomternalEditorProps extends Omit<UseEditorOptions, 'outputFormat'> {
  /** Additional CSS class for the .dm-editor wrapper. */
  className?: string;
  /** Output format for onChange. @default 'html' */
  outputFormat?: 'html' | 'json';
  /** Controlled value. When provided, editor content syncs to this value. */
  value?: Content;
  /** Called when content changes (controlled mode). */
  onChange?: (value: string | JSONContent) => void;
  /** Additional content inside the provider, before the dm-editor wrapper as siblings. */
  children?: React.ReactNode;
}

export interface DomternalEditorRef {
  editor: Editor | null;
  htmlContent: string;
  jsonContent: JSONContent | null;
  isEmpty: boolean;
  isFocused: boolean;
  isEditable: boolean;
}

/**
 * All-in-one editor component with integrated state management and context.
 *
 * Wraps children with EditorProvider automatically, so toolbar, bubble menu,
 * and emoji picker components can access the editor via context.
 *
 * @example
 * ```tsx
 * const editorRef = useRef<DomternalEditorRef>(null);
 *
 * <DomternalEditor
 *   ref={editorRef}
 *   extensions={[Bold, Italic, Heading]}
 *   content="<p>Hello</p>"
 *   onUpdate={({ editor }) => console.log(editor.getHTML())}
 * />
 * ```
 *
 * @example Controlled mode
 * ```tsx
 * const [html, setHtml] = useState('<p>Hello</p>');
 * <DomternalEditor value={html} onChange={setHtml} outputFormat="html" />
 * ```
 */
export const DomternalEditor = forwardRef<DomternalEditorRef, DomternalEditorProps>(
  function DomternalEditor(props, ref) {
    const {
      className,
      outputFormat = 'html',
      value,
      onChange,
      content,
      children,
      ...editorOptions
    } = props;

    const { editor, editorRef } = useEditor({
      ...editorOptions,
      content: value !== undefined ? value : content ?? '',
      outputFormat,
      onUpdate: ({ editor }) => {
        editorOptions.onUpdate?.({ editor });
        if (!editor.isDestroyed) onChange?.(outputFormat === 'html' ? readUpdateHTML(editor) : editor.getJSON());
      },
    });

    // A ref is read on demand. Subscribing to the full state here would render
    // and serialize both formats on every edit, even without a ref.
    useImperativeHandle(ref, () => {
      let json: { doc: Editor['state']['doc']; value: JSONContent } | undefined;
      return {
        editor,
        get htmlContent() {
          return editor && !editor.isDestroyed ? readUpdateHTML(editor) : '';
        },
        get jsonContent() {
          if (!editor || editor.isDestroyed) return null;
          const { doc } = editor.state;
          if (json?.doc !== doc) json = { doc, value: editor.getJSON() };
          return json.value;
        },
        get isEmpty() { return !editor || editor.isDestroyed || editor.isEmpty; },
        get isFocused() { return !!editor && !editor.isDestroyed && editor.isFocused; },
        get isEditable() { return !editor || editor.isDestroyed || editor.isEditable; },
      };
    }, [editor]);

    const classes = className ? `dm-editor ${className}` : 'dm-editor';

    return (
      <EditorProvider editor={editor}>
        {children}
        <div className={classes} data-dm-editor-ui="">
          <div ref={editorRef} />
        </div>
      </EditorProvider>
    );
  },
);
