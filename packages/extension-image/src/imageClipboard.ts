import { dropClipboardImageFiles, getClipboardPasteBehavior, pasteClipboardImageFiles } from '@domternal/core/clipboard';
import type { PluginSpec } from '@domternal/pm/state';
import type { ImageFileInsertion } from './imageUploadPlugin.js';

/** The image files of a clipboard or drop in their order: file items whose type is an image type. */
function clipboardImageFiles(data: DataTransfer | null): File[] {
  const found: File[] = [];
  if (!data) return found;
  const add = (file: File | null): void => {
    if (file?.type.startsWith('image/') === true && !found.includes(file)) found.push(file);
  };
  // A synthetic or older transfer may list its files only.
  const items = data.items as DataTransferItemList | null | undefined;
  if (items) {
    for (const item of Array.from(items)) if (item.kind === 'file') add(item.getAsFile());
  } else {
    for (const file of Array.from(data.files)) add(file);
  }
  return found;
}

/** Whether a clipboard or drop carries files and no text of either kind. */
function holdsOnlyFiles(data: DataTransfer | null): boolean {
  return data !== null && data.getData('text/html') === '' && data.getData('text/plain') === '';
}

export function imageClipboardProps<T>(files: ImageFileInsertion): NonNullable<PluginSpec<T>['props']> {
  // --- Drag overlay helpers ---
  let dragCounter = 0;

  const hasImageItems = (dt: DataTransfer | null): boolean => {
    if (!dt?.items) return false;
    for (const item of Array.from(dt.items)) {
      if (item.kind === 'file' && item.type.startsWith('image/')) return true;
    }
    return false;
  };

  return {
    handleDOMEvents: {
      dragenter(view, event) {
        if (!hasImageItems(event.dataTransfer)) return false;
        dragCounter++;
        view.dom.closest('.dm-editor')?.classList.add('dm-dragover');
        return false;
      },
      dragleave(view) {
        dragCounter--;
        if (dragCounter <= 0) {
          dragCounter = 0;
          view.dom.closest('.dm-editor')?.classList.remove('dm-dragover');
        }
        return false;
      },
      drop(view) {
        dragCounter = 0;
        view.dom.closest('.dm-editor')?.classList.remove('dm-dragover');
        return false;
      },
    },
    handlePaste(view, event, slice) {
      if (getClipboardPasteBehavior(view, event)?.assetsAlreadyHandled === true) return false;
      // Core decides whether the files are the paste: the pasted content has no text of its
      // own. It hands them to this node's insertFiles, with the one copied image's alt text.
      if (pasteClipboardImageFiles(view, event, slice)) return true;
      // Files alone that Image cannot store insert nothing, not a rendering of them.
      if (!files.canStore() && clipboardImageFiles(event.clipboardData).length > 0 && holdsOnlyFiles(event.clipboardData)) {
        event.preventDefault();
        return true;
      }
      return false;
    },
    handleDrop(view, event, slice, moved) {
      // A drag inside the editor moves its own content.
      if (moved) return false;
      // A drop's files win; Core hands them to this node's insertFiles at the drop position,
      // with the alt text of the one image the drop held for one file.
      if (dropClipboardImageFiles(view, event, slice)) {
        event.preventDefault();
        return true;
      }
      if (clipboardImageFiles(event.dataTransfer).length === 0) return false;
      // Image files alone that nothing inserts: the browser must not open them instead.
      if (holdsOnlyFiles(event.dataTransfer)) {
        event.preventDefault();
        return true;
      }
      return false;
    },
  };
}
