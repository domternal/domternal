import { PluginKey, positionFloating, defaultIcons, copyThemeClass } from '@domternal/core';
import type { Editor } from '@domternal/core';
import type { NodeType } from '@domternal/pm/model';
import { Plugin, NodeSelection, TextSelection } from '@domternal/pm/state';
import type { Selection, Transaction } from '@domternal/pm/state';
import type { ImageOptions } from './Image.js';
import { imageMessages } from './messages.js';
import { imageClipboardProps } from './imageClipboard.js';
import type { ImageFileInsertion } from './imageUploadPlugin.js';
import { cancelImageResize } from './imageResize.js';

type ImageTarget = { mode: 'edit'; pos: number } | { mode: 'insert'; selection: Selection; token: object };

function mapTarget(tr: Transaction, target: ImageTarget, nodeType: NodeType): ImageTarget | null {
  if (target.mode === 'edit') {
    // An upload may land immediately before this image. Never transfer its alt text to a replacement.
    const mapped = tr.mapping.mapResult(target.pos, 1);
    return mapped.deleted || tr.doc.nodeAt(mapped.pos)?.type !== nodeType ? null : { ...target, pos: mapped.pos };
  }
  const { selection } = target;
  if (selection.empty && tr.mapping.mapResult(selection.from).deletedAcross) return null;
  if (selection instanceof TextSelection && !selection.empty) {
    // Exclude text inserted just outside the original range.
    const from = tr.mapping.map(selection.from, 1);
    const to = tr.mapping.map(selection.to, -1);
    if (from >= to) return null;
    return { ...target, selection: TextSelection.between(tr.doc.resolve(from), tr.doc.resolve(to)) };
  }
  if (selection instanceof NodeSelection && tr.mapping.mapResult(selection.from).deleted) return null;
  const mapped = selection.map(tr.doc, tr.mapping);
  return !selection.empty && mapped.empty ? null : { ...target, selection: mapped };
}

// Keep working with core peers that predate Editor.isComposing.
function composing(editor: Editor, event: KeyboardEvent): boolean {
  const compat = editor as { isComposing?: (event: KeyboardEvent) => boolean };
  // eslint-disable-next-line @typescript-eslint/no-deprecated
  return compat.isComposing?.(event) ?? (event.isComposing || event.keyCode === 229 || editor.view.composing);
}

export function createImagePopover(
  editor: Editor,
  nodeType: NodeType,
  files: ImageFileInsertion,
  options: ImageOptions,
  storage: Record<string, unknown>,
  accepts: (src: string) => boolean,
): Plugin<ImageTarget | null> {
  // --- Build popover DOM ---
  const el = document.createElement('div');
  el.className = 'dm-image-popover';
  el.setAttribute('data-dm-editor-ui', '');

  const urlInput = document.createElement('input');
  urlInput.type = 'url';
  urlInput.className = 'dm-image-popover-input';

  const altInput = document.createElement('input');
  altInput.type = 'text';
  // Own class (shares styling with the URL input via the theme) so selectors
  // targeting `.dm-image-popover-input` stay unambiguous to the URL field.
  altInput.className = 'dm-image-popover-alt-input';
  // Shown only in the edit menu (clicking an existing image), not on insert.
  altInput.hidden = true;

  const applyBtn = document.createElement('button');
  applyBtn.type = 'button';
  applyBtn.className = 'dm-image-popover-btn dm-image-popover-apply';
  applyBtn.innerHTML = defaultIcons['check'] ?? '';

  const browseBtn = document.createElement('button');
  browseBtn.type = 'button';
  browseBtn.className = 'dm-image-popover-btn dm-image-popover-browse';
  browseBtn.innerHTML = defaultIcons['image'] ?? '';

  const fields = document.createElement('div');
  fields.className = 'dm-image-popover-fields';
  fields.appendChild(urlInput);
  fields.appendChild(altInput);
  el.appendChild(fields);
  el.appendChild(applyBtn);
  el.appendChild(browseBtn);

  let isOpen = false;
  let cleanupFloating: (() => void) | null = null;
  let toggleAnchor: HTMLElement | null = null;
  const popoverKey = new PluginKey<ImageTarget | null>('imageFileBrowser');
  let pendingChoice: { token: object; detach: () => void } | undefined;
  let editing = false;
  // The alt field as the edit menu filled it, so applying it unchanged changes nothing.
  let prefilledAlt = '';

  let refreshingLabels = false;
  const refreshLabels = (): void => {
    if (refreshingLabels) return;
    refreshingLabels = true;
    try {
      let revision: number;
      do {
        revision = editor.i18n.getSnapshot().revision;
        const url = editor.i18n.resolve(imageMessages.urlLabel);
        const alt = editor.i18n.resolve(imageMessages.altLabel);
        const apply = editing
          ? editor.i18n.resolve(imageMessages.applyAlt)
          : editor.i18n.resolve(imageMessages.applyInsert);
        const browse = editor.i18n.resolve(imageMessages.browse);
        urlInput.placeholder = editor.i18n.t(imageMessages.urlPlaceholder);
        urlInput.setAttribute('aria-label', url.text);
        urlInput.lang = url.language;
        altInput.placeholder = editor.i18n.t(imageMessages.altPlaceholder);
        altInput.setAttribute('aria-label', alt.text);
        altInput.lang = alt.language;
        applyBtn.title = apply.text;
        applyBtn.setAttribute('aria-label', apply.text);
        applyBtn.lang = apply.language;
        browseBtn.title = browse.text;
        browseBtn.setAttribute('aria-label', browse.text);
        browseBtn.lang = browse.language;
      } while (revision !== editor.i18n.getSnapshot().revision);
    } finally {
      refreshingLabels = false;
    }
  };

  const showPopover = (anchorElement?: HTMLElement, prefill?: { pos: number; alt: string }): void => {
    if (editor.isDestroyed || !editor.view.editable) return;
    toggleAnchor = anchorElement ?? null;
    editing = prefill !== undefined;
    // Insert mode shows only the URL field (+ browse); the edit menu shows
    // only the alt field.
    urlInput.value = '';
    altInput.value = prefill?.alt ?? '';
    prefilledAlt = altInput.value;
    urlInput.hidden = editing;
    // Without an uploadHandler or allowBase64 a chosen file could not be stored.
    browseBtn.hidden = editing || !files.canStore();
    altInput.hidden = !editing;
    refreshLabels();
    el.setAttribute('data-show', '');
    isOpen = true;
    storage['isOpen'] = true;
    // The popover is appended to document.body. Refresh the theme
    // cascade on every show so runtime toggles propagate.
    copyThemeClass(editor.view, el);
    // Track the target in plugin state, including changes appended while opening the menu.
    const { state } = editor.view;
    const target: ImageTarget = prefill ? { mode: 'edit', pos: prefill.pos }
      : { mode: 'insert', selection: state.selection, token: {} };
    editor.view.dispatch(state.tr.setMeta(popoverKey, target));
    const current = popoverKey.getState(editor.view.state);
    if (!el.hasAttribute('data-show') || current?.mode !== target.mode ||
      (current.mode === 'insert' && target.mode === 'insert' && current.token !== target.token)) {
      resetPopover();
      return;
    }

    const reference: Element | { getBoundingClientRect: () => DOMRect } = anchorElement ?? {
      getBoundingClientRect: () => {
        const state = editor.view.state;
        const target = popoverKey.getState(state);
        const coords = editor.view.coordsAtPos(target?.mode === 'insert' ? target.selection.from : state.selection.from);
        return new DOMRect(coords.left, coords.top, 0, coords.bottom - coords.top);
      },
    };

    cleanupFloating?.();
    cleanupFloating = positionFloating(reference, el, {
      placement: 'bottom',
      offsetValue: 4,
    });

    // In edit mode the alt field is the point, so focus it directly.
    (prefill ? altInput : urlInput).focus();
  };

  const resetPopover = (): void => {
    toggleAnchor = null;
    cleanupFloating?.();
    cleanupFloating = null;
    el.removeAttribute('data-show');
    isOpen = false;
    editing = false;
    storage['isOpen'] = false;
  };

  const hidePopover = (): void => {
    if (!isOpen) return;
    resetPopover();
    // Dispatch to trigger toolbar expanded state refresh
    editor.view.dispatch(editor.view.state.tr.setMeta(popoverKey, null));
  };

  const closePopover = (): void => {
    hidePopover();
    editor.view.focus();
  };

  const applyUrl = (): void => {
    if (!isOpen || editor.isDestroyed || !editor.view.editable) return;
    const { state } = editor.view;
    const target = popoverKey.getState(state);
    if (!target) { hidePopover(); return; }
    if (target.mode === 'edit') {
      // Edit menu: only the alt text changes; the existing src is kept. A field applied as
      // it was filled changes nothing, so a decorative image (alt "") stays decorative; a
      // changed field stores the trimmed text, or null (no description) when it is empty.
      const editingPos = target.pos;
      const node = state.doc.nodeAt(editingPos);
      if (altInput.value !== prefilledAlt && node?.type === nodeType) {
        const alt = altInput.value.trim() || null;
        const tr = state.tr.setNodeMarkup(editingPos, undefined, { ...node.attrs, alt });
        editor.view.dispatch(tr);
      }
    } else {
      const src = urlInput.value.trim();
      if (src && accepts(src) && !target.selection.$from.parent.type.spec.code) {
        editor.chain().command(({ tr }) => {
          tr.setSelection(target.selection);
          return true;
        }).setImage({ src }).run();
      }
    }
    closePopover();
  };

  const openFileBrowser = (): void => {
    if (!isOpen || editor.isDestroyed || !editor.view.editable) return;
    const { view } = editor;
    const target = popoverKey.getState(view.state);
    if (target?.mode !== 'insert' || target.selection.$from.parent.type.spec.code) {
      hidePopover();
      return;
    }
    const { token } = target;
    // Keep tracking the target throughout the native chooser, even though the popover is hidden.
    resetPopover();
    const input = view.dom.ownerDocument.createElement('input');
    input.type = 'file';
    input.accept = options.allowedMimeTypes.join(',');
    const detach = (): void => {
      input.removeEventListener('change', finish);
      input.removeEventListener('cancel', finish);
      pendingChoice = undefined;
    };
    const finish = (event: Event): void => {
      detach();
      if (editor.isDestroyed || !view.editable) return;
      const current = popoverKey.getState(view.state);
      if (current?.mode !== 'insert' || current.token !== token) return;
      const file = event.type === 'change' ? input.files?.[0] : undefined;
      if (file && !current.selection.$from.parent.type.spec.code) {
        files.insert(view, [file], { at: 'command', pos: current.selection.from });
      }
      const latest = popoverKey.getState(view.state);
      if (!view.isDestroyed && latest?.mode === 'insert' && latest.token === token) {
        view.dispatch(view.state.tr.setMeta(popoverKey, null));
        view.focus();
      }
    };
    pendingChoice = { token, detach };
    input.addEventListener('change', finish);
    input.addEventListener('cancel', finish);
    view.dispatch(view.state.tr.setMeta('addToHistory', false));
    if (popoverKey.getState(view.state) === target) input.click();
  };

  // Event: toolbar button or Ctrl+Shift+I
  const onInsertImage = (data: { anchorElement?: HTMLElement }): void => {
    if (isOpen) {
      closePopover();
    } else {
      showPopover(data.anchorElement);
    }
  };

  // Event: 'Edit alt text' bubble action. Open an alt-only menu pre-filled
  // with the selected image's current alt text. Anchor to the image element
  // (stable), not the bubble button, which is detached when the popover
  // opens - floating-ui would then hide the popover via referenceHidden.
  const onEditImage = (): void => {
    if (isOpen) { closePopover(); return; }
    const { selection } = editor.view.state;
    if (!(selection instanceof NodeSelection) || selection.node.type !== nodeType) return;
    const dom = editor.view.nodeDOM(selection.from);
    const anchor = dom instanceof HTMLElement ? dom : undefined;
    const attrs = selection.node.attrs as { alt?: string | null };
    showPopover(anchor, { pos: selection.from, alt: attrs.alt ?? '' });
  };

  // Popover event listeners. The focusable order depends on the mode:
  // insert shows [url, apply, browse], the edit menu shows [alt, apply].
  const focusables = (): HTMLElement[] =>
    editing ? [altInput, applyBtn] : [urlInput, applyBtn, browseBtn].filter(element => !element.hidden);
  const moveFocus = (current: HTMLElement, dir: 1 | -1): void => {
    const list = focusables();
    const i = list.indexOf(current);
    if (i === -1) { list[0]?.focus(); return; }
    list[(i + dir + list.length) % list.length]?.focus();
  };

  const onInputKeydown = (e: KeyboardEvent): void => {
    if (composing(editor, e)) return;
    if (e.key === 'Enter') { e.preventDefault(); applyUrl(); }
    else if (e.key === 'Escape') { e.preventDefault(); closePopover(); }
    else if (e.key === 'Tab') { e.preventDefault(); moveFocus(e.target as HTMLElement, e.shiftKey ? -1 : 1); }
  };

  const onButtonKeydown = (e: KeyboardEvent): void => {
    if (composing(editor, e)) return;
    if (e.key === 'Escape') { e.preventDefault(); closePopover(); }
    else if (e.key === 'Enter') { e.preventDefault(); (e.target as HTMLElement).click(); }
    else if (e.key === 'Tab') { e.preventDefault(); moveFocus(e.target as HTMLElement, e.shiftKey ? -1 : 1); }
  };

  const onClickOutside = (e: MouseEvent): void => {
    if (!isOpen || el.contains(e.target as globalThis.Node)) return;
    if (toggleAnchor && (toggleAnchor === e.target || toggleAnchor.contains(e.target as globalThis.Node))) return;
    hidePopover();
  };

  const onPreventBlur = (e: MouseEvent): void => { e.preventDefault(); };

  return new Plugin<ImageTarget | null>({
    key: popoverKey,
    state: {
      init: () => null,
      apply(tr, target) {
        if (tr.getMeta('domternal:editable') === false || tr.getMeta('domternal:replaceDocument') === true) return null;
        const meta = tr.getMeta(popoverKey) as ImageTarget | null | undefined;
        if (meta !== undefined) return meta;
        return target && tr.docChanged ? mapTarget(tr, target, nodeType) : target;
      },
    },
    props: imageClipboardProps<ImageTarget | null>(files),
    view() {
      refreshLabels();
      const unsubscribeI18n = editor.i18n.subscribe(refreshLabels);
      // Append popover to body (escape overflow:hidden on .dm-editor)
      document.body.appendChild(el);

      // Register popover event listeners
      urlInput.addEventListener('keydown', onInputKeydown);
      altInput.addEventListener('keydown', onInputKeydown);
      applyBtn.addEventListener('mousedown', onPreventBlur);
      applyBtn.addEventListener('click', applyUrl);
      applyBtn.addEventListener('keydown', onButtonKeydown);
      browseBtn.addEventListener('mousedown', onPreventBlur);
      browseBtn.addEventListener('click', openFileBrowser);
      browseBtn.addEventListener('keydown', onButtonKeydown);
      document.addEventListener('mousedown', onClickOutside);

      // 'insertImage'/'editImage' are dynamic events not in EditorEvents - cast once
      interface DynEvents { on(e: string, fn: typeof onInsertImage): void; off(e: string, fn: typeof onInsertImage): void }
      const dynEditor = editor as unknown as DynEvents;
      dynEditor.on('insertImage', onInsertImage);
      dynEditor.on('editImage', onEditImage);

      return {
        update(view) {
          if (!view.editable) cancelImageResize(view);
          // Avoid dispatching when an edit becomes unavailable during a view update.
          const target = popoverKey.getState(view.state);
          if (isOpen && (!view.editable || !target)) resetPopover();
          if (pendingChoice && (!view.editable || target?.mode !== 'insert' || target.token !== pendingChoice.token)) {
            pendingChoice.detach();
          }
        },
        destroy() {
          pendingChoice?.detach();
          unsubscribeI18n();
          resetPopover();
          urlInput.removeEventListener('keydown', onInputKeydown);
          altInput.removeEventListener('keydown', onInputKeydown);
          applyBtn.removeEventListener('mousedown', onPreventBlur);
          applyBtn.removeEventListener('click', applyUrl);
          applyBtn.removeEventListener('keydown', onButtonKeydown);
          browseBtn.removeEventListener('mousedown', onPreventBlur);
          browseBtn.removeEventListener('click', openFileBrowser);
          browseBtn.removeEventListener('keydown', onButtonKeydown);
          document.removeEventListener('mousedown', onClickOutside);
          dynEditor.off('insertImage', onInsertImage);
          dynEditor.off('editImage', onEditImage);
          el.remove();
        },
      };
    },

  });
}
