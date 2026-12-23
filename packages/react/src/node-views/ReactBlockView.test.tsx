import { act } from 'react';
import { expect, it, vi } from 'vitest';
import { defineBlock, Editor, StarterKit, type BlockViewProps } from '@domternal/core';
import { useCurrentEditor } from '../EditorContext.js';
import { ReactBlockView } from './ReactBlockView.js';

it('updates React controls in the owning editor without replacing the editable body', async () => {
  const env = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
  env.IS_REACT_ACT_ENVIRONMENT = true;
  const owner = vi.fn();
  const view = ReactBlockView(function Toggle({ view }: { view: BlockViewProps<{ done: boolean }> }) {
    owner(useCurrentEditor().editor);
    return <button disabled={!view.editable} onClick={() => view.updateAttributes({ done: true })}>
      {view.attrs.done ? 'Done' : 'Complete'}
    </button>;
  });
  const task = defineBlock({ name: 'notice', attributes: { done: false }, view });
  const editor = new Editor({ extensions: [StarterKit, task] });
  try {
    act(() => { editor.setContent('<div data-dm-block="notice">Body</div>'); });
    const button = editor.view.dom.querySelector('button');
    if (!button) throw new Error('Expected the block control.');
    expect(owner).toHaveBeenLastCalledWith(editor);
    expect(button.textContent).toBe('Complete');
    act(() => { button.click(); });
    expect(button.textContent).toBe('Done');
    expect(editor.state.doc.firstChild?.textContent).toBe('Body');
    act(() => { editor.setEditable(false); });
    expect(button.disabled).toBe(true);
  } finally {
    await act(async () => { editor.destroy(); await Promise.resolve(); });
    delete env.IS_REACT_ACT_ENVIRONMENT;
  }
});
