import { createApp, defineComponent, h, inject, nextTick, onUnmounted, provide, type PropType } from 'vue';
import { expect, it, vi } from 'vitest';
import { defineBlock, type BlockViewProps } from '@domternal/core';
import { DomternalEditor } from '../DomternalEditor.js';
import { useCurrentEditor } from '../EditorContext.js';
import { VueBlockView } from './VueBlockView.js';

it('forwards Vue providers, updates the view and disposes the controls once', async () => {
  interface Attrs { done: boolean }
  const dispose = vi.fn();
  const component = defineComponent({
    props: { view: { type: Object as PropType<BlockViewProps<Attrs>>, required: true } },
    setup(props) {
      const owner = inject<string>('owner');
      const { editor } = useCurrentEditor();
      onUnmounted(dispose);
      return () => h('button', {
        disabled: editor.value !== props.view.editor,
        onClick: () => props.view.updateAttributes({ done: true }),
      }, props.view.attrs.done ? 'Done' : owner);
    },
  });
  const task = defineBlock({ name: 'notice', attributes: { done: false }, view: VueBlockView<Attrs>(component) });
  const host = document.createElement('main');
  const app = createApp({
    setup() {
      provide('owner', 'Mark complete');
      return () => h(DomternalEditor, {
        extensions: [task], content: '<div data-dm-block="notice">Body</div>',
      });
    },
  });
  app.mount(host);
  try {
    await nextTick();
    const button = host.querySelector('button')!;
    expect(button.textContent).toBe('Mark complete');
    button.click();
    await nextTick();
    expect(button.textContent).toBe('Done');
    expect(host.querySelector('[data-node-view-content]')?.textContent).toBe('Body');
  } finally { app.unmount(); }
  expect(dispose).toHaveBeenCalledOnce();
});
