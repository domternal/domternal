import { act } from 'react';
import { expect, it } from 'vitest';
import { Document, Editor, Node, Paragraph, Text } from '@domternal/core';
import { ReactNodeViewRenderer } from './ReactNodeViewRenderer.js';

it('routes deletion through the owning editor when the node view renderer is cached', async () => {
  const renderer = ReactNodeViewRenderer(({ deleteNode }) =>
    <button onClick={deleteNode}>Remove</button>, { contentDOMElement: null });
  const Widget = Node.create({
    name: 'widget', group: 'block', atom: true,
    renderHTML: () => ['section'],
    addNodeView: () => renderer,
  });
  const extensions = [Document, Paragraph, Text, Widget];
  const content = { type: 'doc', content: [{ type: 'widget' }, { type: 'paragraph' }] };
  const env = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
  env.IS_REACT_ACT_ENVIRONMENT = true;
  const first = new Editor({ extensions });
  const second = new Editor({ extensions });
  try {
    await act(async () => {
      first.setContent(content);
      second.setContent(content);
      await Promise.resolve();
    });
    const button = first.view.dom.querySelector('button');
    if (!button) throw new Error('Missing React node view');
    await act(async () => {
      button.click();
      await new Promise(resolve => setTimeout(resolve, 0));
    });
    expect(first.state.doc.firstChild?.type.name).toBe('paragraph');
    expect(second.getJSON()).toEqual(content);
  } finally {
    await act(async () => {
      first.destroy();
      second.destroy();
      await new Promise(resolve => setTimeout(resolve, 0));
    });
    delete env.IS_REACT_ACT_ENVIRONMENT;
  }
});
