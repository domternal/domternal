import { defineComponent, h, provide, render, shallowRef, type Component } from 'vue';
import type { BlockViewProps, BlockViewRenderer } from '@domternal/core';
import { EDITOR_KEY } from '../EditorContext.js';
import { appContextStore } from '../utils.js';

/** Render a component with one reactive view prop and the owning Vue app context. */
export function VueBlockView<Attrs extends object>(
  component: Component,
): BlockViewRenderer<Attrs> {
  return (host, initial) => {
    const view = shallowRef<BlockViewProps<Attrs>>(initial);
    const root = h(defineComponent({
      setup() {
        provide(EDITOR_KEY, shallowRef(initial.editor));
        return () => h(component, { view: view.value });
      },
    }));
    root.appContext = appContextStore.get(initial.editor) ?? null;
    render(root, host);
    return {
      update(next) { view.value = next; },
      destroy() { render(null, host); },
    };
  };
}
