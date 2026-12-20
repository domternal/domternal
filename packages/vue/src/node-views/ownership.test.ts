import { createApp, defineComponent, h, inject, nextTick, provide, ref } from 'vue';
import { expect, it } from 'vitest';
import { Bold, Node } from '@domternal/core';
import { DomternalEditor } from '../DomternalEditor.js';
import { useCurrentEditor } from '../EditorContext.js';
import { VueNodeViewRenderer } from './VueNodeViewRenderer.js';

const View = defineComponent({
  inheritAttrs: false,
  setup() {
    const owner = inject<string>('owner');
    const { editor } = useCurrentEditor();
    return () => h('button', { onClick() { editor.value?.setContent('<p>Changed</p>'); } }, owner);
  },
});
const renderer = VueNodeViewRenderer(View, { contentDOMElement: null });
const Widget = Node.create({
  name: 'widget', group: 'block', atom: true,
  renderHTML: () => ['section'],
  parseHTML: () => [{ tag: 'section' }],
  addNodeView: () => renderer,
});

it.each([false, true])('isolates sibling node views on mount and rebuild, immediate=%s', async immediate => {
  const extended = ref(false);
  const Owner = defineComponent({
    props: { name: { type: String, required: true } },
    setup(props) {
      provide('owner', props.name);
      return () => h(DomternalEditor, {
        immediatelyRender: immediate,
        extensions: extended.value ? [Widget, Bold] : [Widget],
        content: '<section></section><p>Initial</p>',
      });
    },
  });
  const app = createApp({ render: () => [h(Owner, { name: 'One' }), h(Owner, { name: 'Two' })] });
  const element = document.createElement('main');
  app.mount(element);
  const labels = (): (string | null)[] => Array.from(element.querySelectorAll('button'), button => button.textContent);
  try {
    await nextTick();
    expect(labels()).toEqual(['One', 'Two']);
    extended.value = true;
    await nextTick();
    expect(labels()).toEqual(['One', 'Two']);
    element.querySelector('button')!.click();
    await nextTick();
    expect(Array.from(element.querySelectorAll('.ProseMirror'), ed => ed.textContent)).toEqual(['Changed', 'TwoInitial']);
  } finally {
    app.unmount();
  }
});
