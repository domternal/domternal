import type { Editor } from '@domternal/core';

// Keep working with core peers that predate Editor.isComposing.
export function composing(editor: Editor, event: KeyboardEvent): boolean {
  const compat = editor as { isComposing?: (event: KeyboardEvent) => boolean };
  // eslint-disable-next-line @typescript-eslint/no-deprecated
  return compat.isComposing?.(event) ?? (event.isComposing || event.keyCode === 229 || editor.view.composing);
}
