import { expect, it, vi } from 'vitest';
import { defineBlock } from '@domternal/core';
import type { BlockViewRenderer } from '../index.js';
import { DomternalEditor } from './DomternalEditor.js';

it('mounts DOM controls once, reuses the button and releases it on wrapper teardown', () => {
  const destroy = vi.fn();
  const view: BlockViewRenderer<{ done: boolean }> = (host, initial) => {
    const button = host.appendChild(document.createElement('button'));
    button.textContent = 'Complete';
    button.onclick = () => initial.updateAttributes({ done: true });
    return { update(next) { button.textContent = next.attrs.done ? 'Done' : 'Complete'; }, destroy };
  };
  const task = defineBlock({ name: 'notice', attributes: { done: false }, view });
  const host = document.createElement('main');
  const wrapper = new DomternalEditor(host, {
    extensions: [task], content: '<div data-dm-block="notice">Body</div>',
  });
  try {
    const button = host.querySelector('button')!;
    expect(button.textContent).toBe('Complete');
    button.click();
    expect(button.textContent).toBe('Done');
    expect(wrapper.htmlContent).toContain('data-dm-attr-done="true"');
    expect(wrapper.htmlContent).not.toContain('button');
  } finally { wrapper.destroy(); }
  expect(destroy).toHaveBeenCalledOnce();
});
