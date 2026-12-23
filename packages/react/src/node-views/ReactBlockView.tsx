import type { ComponentType } from 'react';
import { createRoot } from 'react-dom/client';
import type { BlockViewProps, BlockViewRenderer } from '@domternal/core';
import { EditorProvider } from '../EditorContext.js';

/** Render the controls for defineBlock. The editable body remains outside React. */
export function ReactBlockView<Attrs extends object>(
  Component: ComponentType<{ view: BlockViewProps<Attrs> }>,
): BlockViewRenderer<Attrs> {
  return (host, initial) => {
    const root = createRoot(host);
    const update = (view: BlockViewProps<Attrs>): void => {
      root.render(<EditorProvider editor={view.editor}><Component view={view} /></EditorProvider>);
    };
    update(initial);
    // An owner can unmount during React's own commit. Release this independent
    // root immediately afterwards, once React has finished its current work.
    return { update, destroy() { queueMicrotask(() => { root.unmount(); }); } };
  };
}
