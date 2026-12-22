import { getCurrentInstance, inject, provide, shallowRef, watchEffect } from 'vue';
import type { InjectionKey, ShallowRef } from 'vue';
import type { Editor } from '@domternal/core';
import { appContextStore } from './utils.js';

/**
 * Typed injection key for the editor instance.
 * Components use this via provide/inject to share the editor
 * without prop drilling.
 */
export const EDITOR_KEY: InjectionKey<ShallowRef<Editor | null>> = Symbol('domternal-editor');

/**
 * Provides an editor instance to all descendant components via Vue's
 * provide/inject system. Also stores the appContext in the WeakMap
 * for VueNodeViewRenderer to forward the provide/inject chain.
 *
 * @example
 * ```ts
 * const { editor } = useEditor({ extensions, content });
 * provideEditor(editor);
 * ```
 */
export function provideEditor(editor: ShallowRef<Editor | null>): void {
  provide(EDITOR_KEY, editor);

  // Also support applications that provide a manually constructed editor.
  const bind = captureEditorContext();
  watchEffect(() => {
    const current = editor.value;
    if (current && !appContextStore.has(current)) bind(current);
  });
}

/** Capture the owning component during setup, including for later rebuilds. */
export function captureEditorContext(): (editor: Editor) => void {
  const instance = getCurrentInstance();
  return editor => {
    if (!instance) return;
    // Keep the app's config and the component's live provide/inject chain.
    const context = Object.create(instance.appContext) as typeof instance.appContext;
    const owner = instance as unknown as { provides: typeof context.provides };
    context.provides = owner.provides;
    appContextStore.set(editor, context);
  };
}

/**
 * Access the editor instance from the nearest provider.
 *
 * @returns `{ editor }` where editor is a ShallowRef that may be null
 *   if the provider has no editor yet or if used outside a provider.
 *
 * @example
 * ```ts
 * const { editor } = useCurrentEditor();
 * if (editor.value) {
 *   editor.value.commands.toggleBold();
 * }
 * ```
 */
export function useCurrentEditor(): { editor: ShallowRef<Editor | null> } {
  const editor = inject(EDITOR_KEY, shallowRef(null));
  return { editor };
}
