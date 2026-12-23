import { defineComponent, getCurrentInstance, h } from 'vue';
import type { PropType } from 'vue';
import type { Content, AnyExtension, FocusPosition, EditorPreset, JSONContent, Editor, I18nOptions } from '@domternal/core';
import { useEditorBinding, type UseEditorOptions } from './useEditor.js';
import { useEditorState } from './useEditorState.js';
import { provideEditor } from './EditorContext.js';

export interface DomternalEditorProps {
  extensions?: AnyExtension[];
  /** Include the built-in undo manager at creation. Defaults to true. */
  history?: boolean;
  content?: Content;
  documentKey?: string | number;
  editable?: boolean;
  /** UI translations and formatting settings. Replacements update the existing editor. */
  i18n?: I18nOptions;
  /** Editing experience preset; 'notion' paints dm-notion-mode on the wrapper. Create-time only. */
  preset?: EditorPreset;
  autofocus?: FocusPosition;
  immediatelyRender?: boolean;
  outputFormat?: 'html' | 'json';
  modelValue?: Content;
  class?: string;
  onCreate?: (editor: Editor) => void;
  onUpdate?: (props: { editor: Editor }) => void;
  onSelectionChange?: (props: { editor: Editor }) => void;
  onFocus?: (props: { editor: Editor; event: FocusEvent }) => void;
  onBlur?: (props: { editor: Editor; event: FocusEvent }) => void;
  onDestroy?: () => void;
  onContentError?: UseEditorOptions['onContentError'];
  onContentDiagnostic?: UseEditorOptions['onContentDiagnostic'];
}

/**
 * All-in-one editor component with v-model support and integrated context.
 *
 * Wraps children with provideEditor automatically, so toolbar, bubble menu,
 * and emoji picker components can access the editor via inject.
 *
 * @example Basic usage
 * ```vue
 * <DomternalEditor
 *   :extensions="[Bold, Italic, Heading]"
 *   content="<p>Hello</p>"
 * />
 * ```
 *
 * @example v-model (two-way binding)
 * ```vue
 * <DomternalEditor v-model="content" :extensions="extensions" />
 * ```
 *
 * @example With children (toolbar, bubble menu)
 * ```vue
 * <DomternalEditor :extensions="extensions" v-model="content">
 *   <DomternalToolbar />
 *   <DomternalBubbleMenu :contexts="{ text: ['bold', 'italic'] }" />
 * </DomternalEditor>
 * ```
 */
export const DomternalEditor = defineComponent({
  name: 'DomternalEditor',
  props: {
    extensions: { type: Array as PropType<AnyExtension[]>, default: undefined },
    history: { type: Boolean, default: true },
    documentKey: { type: [String, Number], default: undefined },
    content: { type: [String, Object] as PropType<Content>, default: undefined },
    editable: { type: Boolean, default: true },
    i18n: { type: Object as PropType<I18nOptions>, default: undefined },
    preset: { type: String as PropType<EditorPreset>, default: undefined },
    autofocus: { type: [Boolean, String, Number] as PropType<FocusPosition>, default: false },
    immediatelyRender: { type: Boolean, default: false },
    outputFormat: { type: String as PropType<'html' | 'json'>, default: 'html' },
    modelValue: { type: [String, Object] as PropType<Content>, default: undefined },
    class: { type: String, default: undefined },
    onCreate: { type: Function as PropType<(editor: Editor) => void>, default: undefined },
    onUpdate: { type: Function as PropType<(props: { editor: Editor }) => void>, default: undefined },
    onSelectionChange: { type: Function as PropType<(props: { editor: Editor }) => void>, default: undefined },
    onFocus: { type: Function as PropType<(props: { editor: Editor; event: FocusEvent }) => void>, default: undefined },
    onBlur: { type: Function as PropType<(props: { editor: Editor; event: FocusEvent }) => void>, default: undefined },
    onDestroy: { type: Function as PropType<() => void>, default: undefined },
    onContentError: { type: Function as PropType<UseEditorOptions['onContentError']>, default: undefined },
    onContentDiagnostic: { type: Function as PropType<UseEditorOptions['onContentDiagnostic']>, default: undefined },
  },
  emits: {
    'update:modelValue': (_value: Content | JSONContent) => true,
  },
  setup(props, { slots, emit, expose }) {
    const owner = getCurrentInstance();
    const hasModelListener = (): boolean => {
      // Vue removes declared event listeners from attrs. Check the current
      // vnode so a parent can add or remove a listener after mount.
      const listeners = owner?.vnode.props;
      return !!(listeners?.['onUpdate:modelValue'] ?? listeners?.['onUpdate:model-value']
        ?? listeners?.['onUpdate:modelValueOnce'] ?? listeners?.['onUpdate:model-valueOnce']);
    };
    const { editor, editorRef } = useEditorBinding(props, value => { emit('update:modelValue', value); }, hasModelListener);

    const state = useEditorState(editor);

    // Expose editor + state via template ref
    expose({
      editor,
      htmlContent: state.htmlContent,
      jsonContent: state.jsonContent,
      isEmpty: state.isEmpty,
      isFocused: state.isFocused,
      isEditable: state.isEditable,
    });

    // Provide editor to descendant components
    provideEditor(editor);

    return () => {
      const classes = props.class ? `dm-editor ${props.class}` : 'dm-editor';
      return [
        h('div', { class: classes, 'data-dm-editor-ui': '' }, [h('div', { ref: editorRef })]),
        slots['default']?.(),
      ];
    };
  },
});
