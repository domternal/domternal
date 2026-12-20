import { expect, it } from 'vitest';
import type { NodeViewConstructor } from '@domternal/pm/view';
import { Editor } from './Editor.js';
import type { NodeViewContext } from './ExtensionManager.js';
import { Node } from './Node.js';
import { Document } from './nodes/Document.js';
import { Paragraph } from './nodes/Paragraph.js';
import { Text } from './nodes/Text.js';

it('restores a cached constructor context after a nested editor renders or throws', () => {
  const calls: unknown[] = [];
  let nested: (() => void) | undefined;
  const renderer: NodeViewConstructor & { __domternalContext?: NodeViewContext } = () => {
    calls.push(renderer.__domternalContext?.editor);
    const render = nested;
    if (!render) throw new Error('Rejected nested render');
    nested = undefined;
    expect(render).toThrow('Rejected nested render');
    calls.push(renderer.__domternalContext?.editor);
    return { dom: document.createElement('section') };
  };
  const Widget = Node.create({ name: 'widget', group: 'block', atom: true, addNodeView: () => renderer });
  const extensions = [Document, Paragraph, Text, Widget];
  const first = new Editor({ extensions });
  const second = new Editor({ extensions });
  try {
    const content = { type: 'doc', content: [{ type: 'widget' }] };
    nested = () => { second.setContent(content); };
    first.setContent(content);
    expect(calls).toEqual([first, second, first]);
    expect(renderer.__domternalContext).toBeUndefined();
  } finally {
    first.destroy();
    second.destroy();
  }
});
