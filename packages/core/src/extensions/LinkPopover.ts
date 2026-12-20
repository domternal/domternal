/**
 * LinkPopover Extension
 *
 * Provides a floating URL input popover for editing links.
 * This is a UI extension - it creates DOM elements and should only be used
 * when a visual link-editing UI is desired. In headless (core-only) setups
 * this extension can be omitted; users build their own link UI instead.
 *
 * Listens for the `linkEdit` editor event (emitted by Link's Mod-K shortcut
 * and the toolbar link button) to toggle the popover.
 *
 * Included in StarterKit by default. Disable with:
 * ```ts
 * StarterKit.configure({ linkPopover: false })
 * ```
 */
import { Plugin, PluginKey, TextSelection, type Selection } from '@domternal/pm/state';
import type { Mark as PMMark, MarkType } from '@domternal/pm/model';
import { Decoration, DecorationSet } from '@domternal/pm/view';
import { Extension } from '../Extension.js';
import { checkUrl, cleanUrl, normalizeUrlProtocol } from '../helpers/checkUrl.js';
import { linkUrlPolicy, protocolScheme } from '../marks/Link.js';
import type { LinkProtocolOptions } from '../marks/Link.js';
import { ExtensionConfigurationError } from '../ExtensionConfigurationError.js';
import { getExactMarkRange } from '../helpers/getMarkRange.js';
import { isSupportedAttributeValue } from '../utils/normalizedAttributes.js';
import { defaultIcons } from '../icons/index.js';
import { positionFloating } from '../utils/positionFloating.js';
import { copyThemeClass } from '../utils/copyThemeClass.js';
import type { Editor } from '../Editor.js';
import { coreMessages } from '../messages/core.js';

export interface LinkPopoverOptions {
  /**
   * Schemes the popover accepts, narrowing the Link's own policy, such as
   * `['https:']` to offer only web links in the popover. `null` accepts every
   * address the Link accepts. Relative references follow the Link's
   * `allowRelative` either way. Entries are read as the Link reads its own.
   * The default public value is the standard scheme list for compatibility.
   * Unless explicitly configured, the popover follows the Link policy.
   * @default ['http:', 'https:', 'mailto:', 'tel:']
   */
  protocols: readonly (string | LinkProtocolOptions)[] | null;
}

const DEFAULT_PROTOCOLS = ['http:', 'https:', 'mailto:', 'tel:'] as const;

interface LinkPopoverPluginOptions {
  editor: Editor;
  markType: MarkType;
  protocols: unknown;
}

/** A relative reference as typed: a fragment, a path, a dot path or a query. */
const RELATIVE_INPUT = /^(?:#|\/(?!\/)|\.\.?\/|\?)/;
/** Every address that can run no script and hides nothing: the floor under any link mark. */
const SCRIPT_FLOOR = { protocols: 'any', allowRelative: true, allowNetworkPath: true } as const;
const SCHEME = /^([a-z][a-z0-9+.-]*):/i;

/**
 * The address a typed value stands for. A relative reference stays as typed,
 * a network path and a bare host get the Link's default protocol, a bare
 * email address becomes a `mailto:` link, and anything with a scheme stays as
 * typed, except a host and port such as `localhost:3000`.
 */
function addressFor(value: string, defaultProtocol: string): string {
  if (RELATIVE_INPUT.test(value)) return value;
  if (value.startsWith('//')) return `${defaultProtocol}:${value}`;
  const scheme = SCHEME.exec(value)?.[1];
  const hostAndPort = scheme !== undefined && /^[^:]+:\d+(?:[/?#]|$)/.test(value)
    && (scheme.includes('.') || scheme.toLowerCase() === 'localhost');
  if (scheme !== undefined && !hostAndPort) return value;
  if (/^[^\s@/:]+@[^\s@/:]+$/.test(value)) return `mailto:${value}`;
  return `${defaultProtocol}://${value}`;
}

const linkPopoverPluginKey = new PluginKey<Selection | null>('linkPopover');

/** Numbers each popover's reason element, so the field it describes can name it. */
let reasonIds = 0;

/**
 * The popover's own schemes, read the way the Link reads its `protocols`, or
 * null to accept every scheme the Link accepts. A value that names no scheme
 * fails editor creation, as it does for the Link.
 */
function narrowingSchemes(protocols: unknown): string[] | null {
  if (protocols === undefined || protocols === null) return null;
  if (!Array.isArray(protocols)) {
    throw new ExtensionConfigurationError("LinkPopover: protocols must be null or a list of schemes, such as ['https:']");
  }
  return (protocols as unknown[]).map(entry => {
    const scheme = protocolScheme(entry);
    if (scheme === null) {
      throw new ExtensionConfigurationError(`LinkPopover: protocols entry ${JSON.stringify(entry)} is not a URL scheme`);
    }
    return scheme;
  });
}

function linkPopoverPlugin({ editor, markType, protocols }: LinkPopoverPluginOptions): Plugin {
  const narrowed = narrowingSchemes(protocols);
  const linkOptions = editor.extensionManager.extensions.find(extension => extension.name === markType.name)?.options as
    { defaultProtocol?: unknown } | undefined;
  const defaultProtocol = typeof linkOptions?.defaultProtocol === 'string' && /^[a-z][a-z0-9+.-]*$/i.test(linkOptions.defaultProtocol)
    ? linkOptions.defaultProtocol
    : 'https';

  const policy = linkUrlPolicy(linkOptions);

  /**
   * Whether the Link stores this address: its URL policy, as loading JSON
   * content applies it, the policy of its options again, which holds when an
   * extension redefines the href attribute, no script address for a custom
   * link mark, and the popover's own scheme list when one narrows it.
   */
  const accepts = (href: string): boolean => {
    if (!isSupportedAttributeValue(editor.schema, markType.name, 'href', href)) return false;
    if (policy !== null && checkUrl(href, policy).status !== 'allowed') return false;
    if (checkUrl(href, SCRIPT_FLOOR).status === 'unsafe') return false;
    const scheme = SCHEME.exec(href)?.[1];
    return narrowed === null || scheme === undefined || narrowed.includes(normalizeUrlProtocol(scheme));
  };

  // Build DOM elements
  const el = document.createElement('div');
  el.className = 'dm-link-popover';
  el.setAttribute('data-dm-editor-ui', '');
  el.style.display = 'none';

  const input = document.createElement('input');
  // The Link policy also accepts relative references and expands bare host names. Native URL
  // validity requires an absolute URL, so let the same policy own visible and native errors.
  input.type = 'text';
  input.inputMode = 'url';
  input.autocapitalize = 'off';
  input.spellcheck = false;
  input.className = 'dm-link-popover-input';

  const applyBtn = document.createElement('button');
  applyBtn.type = 'button';
  applyBtn.className = 'dm-link-popover-btn dm-link-popover-apply';
  applyBtn.innerHTML = defaultIcons['check'] ?? '';

  const removeBtn = document.createElement('button');
  removeBtn.type = 'button';
  removeBtn.className = 'dm-link-popover-btn dm-link-popover-remove';
  removeBtn.innerHTML = defaultIcons['linkBreak'] ?? '';

  // Why an address is refused, visible below the field and tied to it, so the reason
  // outlasts the browser's validation bubble and reaches assistive technology.
  const reason = document.createElement('p');
  reason.className = 'dm-link-popover-error';
  reason.id = `dm-link-popover-error-${String(++reasonIds)}`;
  reason.hidden = true;

  /** Writes the localized reason to the field and the reason element. */
  const writeReason = (): void => {
    const message = editor.i18n.resolve(coreMessages.linkInvalidUrl);
    input.setCustomValidity(message.text);
    if (reason.textContent !== message.text) reason.textContent = message.text;
    reason.lang = message.language;
  };

  const updateLabels = (): void => {
    const url = editor.i18n.resolve(coreMessages.linkUrlLabel);
    const apply = editor.i18n.resolve(coreMessages.linkApply);
    const remove = editor.i18n.resolve(coreMessages.linkRemove);
    el.lang = editor.i18n.getSnapshot().locale;
    input.placeholder = editor.i18n.t(coreMessages.linkUrlPlaceholder);
    input.setAttribute('aria-label', url.text);
    input.lang = url.language;
    applyBtn.title = apply.text;
    applyBtn.setAttribute('aria-label', apply.text);
    applyBtn.lang = apply.language;
    removeBtn.title = remove.text;
    removeBtn.setAttribute('aria-label', remove.text);
    removeBtn.lang = remove.language;
    // A refusal shown before a locale change follows it, as the labels do.
    if (input.getAttribute('aria-invalid') === 'true') writeReason();
  };

  el.appendChild(input);
  el.appendChild(applyBtn);
  el.appendChild(removeBtn);
  el.appendChild(reason);

  /**
   * Marks the input invalid with a visible, localized reason that describes it.
   * `announce` makes the reason an alert and replaces its text node, so a refused
   * Apply is spoken at once, also when the same reason is already shown.
   */
  const markInvalid = (announce: boolean): void => {
    writeReason();
    input.setAttribute('aria-invalid', 'true');
    input.setAttribute('aria-describedby', reason.id);
    if (announce) {
      reason.setAttribute('role', 'alert');
      reason.replaceChildren(document.createTextNode(reason.textContent));
    } else {
      reason.removeAttribute('role');
    }
    reason.hidden = false;
  };
  const clearInvalid = (): void => {
    input.removeAttribute('aria-invalid');
    input.removeAttribute('aria-describedby');
    input.setCustomValidity('');
    reason.hidden = true;
    reason.removeAttribute('role');
    reason.textContent = '';
  };

  let isOpen = false;
  let hasExistingLink = false;
  let existingMark: PMMark | null = null;
  let cleanupFloating: (() => void) | null = null;
  let toggleAnchor: HTMLElement | null = null;

  /** Write isOpen state to the Link mark's storage for toolbar expanded state */
  const setLinkStorageOpen = (value: boolean): void => {
    const linkStorage = editor.storage['link'] as Record<string, unknown> | undefined;
    if (linkStorage) linkStorage['isOpen'] = value;
  };

  const show = (anchorElement?: HTMLElement): void => {
    if (!editor.view.editable) return;
    toggleAnchor = anchorElement ?? null;
    // Detect existing link at cursor
    const { state } = editor.view;
    const { from, empty } = state.selection;
    let linkMark: PMMark | null = null;

    if (empty) {
      linkMark = state.doc.resolve(from).marks().find(mark => mark.type === markType) ?? null;
    } else {
      // Check marks in selection
      const { to } = state.selection;
      state.doc.nodesBetween(from, to, (node) => {
        if (linkMark) return false;
        linkMark = node.marks.find(mark => mark.type === markType) ?? null;
        return true;
      });
    }

    existingMark = linkMark;
    hasExistingLink = linkMark !== null;
    const existingHref: unknown = existingMark?.attrs['href'];
    // Only a string can be shown; a stored value that is not one, or that the
    // Link would not keep, opens marked invalid so Apply cannot store it again.
    input.value = typeof existingHref === 'string' ? existingHref : '';
    clearInvalid();
    if (hasExistingLink && !(typeof existingHref === 'string' && accepts(existingHref))) markInvalid(false);
    removeBtn.style.display = hasExistingLink ? '' : 'none';

    el.style.display = '';
    el.setAttribute('data-show', '');
    isOpen = true;
    setLinkStorageOpen(true);

    // Show a visual decoration on the selected range while the popover is
    // open. The browser removes native selection highlight when the input
    // takes focus, so we render our own via ProseMirror DecorationSet.
    // Dispatch AFTER setting storage['isOpen'] so the toolbar transaction
    // handler sees the updated value.
    editor.view.dispatch(state.tr.setMeta(linkPopoverPluginKey, state.selection));

    if (!isOpen || !linkPopoverPluginKey.getState(editor.state)) {
      hide(false);
      return;
    }

    // Position below the anchor element (toolbar/bubble-menu button) or cursor
    const reference: Element | { getBoundingClientRect: () => DOMRect } = anchorElement ?? {
      getBoundingClientRect: () => {
        const coords = editor.view.coordsAtPos(linkPopoverPluginKey.getState(editor.state)?.from ?? editor.state.selection.from);
        return new DOMRect(coords.left, coords.top, 0, coords.bottom - coords.top);
      },
    };

    // When the popover was triggered from a bubble-menu / toolbar button
    // (anchor present), reparent into the editor wrapper so it inherits
    // `.dm-editor` CSS custom properties and aligns visually with the
    // anchor button - mirrors NotionColorPicker. Without an anchor (Mod-K
    // shortcut path) keep the popover in document.body to avoid
    // overflow-clip from the editor wrapper.
    if (anchorElement) {
      const editorEl = anchorElement.closest<HTMLElement>('.dm-editor');
      if (editorEl && el.parentElement !== editorEl) {
        editorEl.appendChild(el);
      }
    } else if (el.parentElement !== document.body) {
      document.body.appendChild(el);
    }
    // Refresh on every show so runtime theme toggles propagate. Reparenting
    // back into .dm-editor (anchor path) does not need this since the editor's
    // own classes cascade, but the body-portaled path otherwise misses
    // the `dm-theme-dark` token cascade.
    copyThemeClass(editor.view, el);

    cleanupFloating?.();
    cleanupFloating = positionFloating(reference, el, {
      placement: anchorElement ? 'bottom-start' : 'bottom',
      offsetValue: 4,
    });

    input.focus();
    input.select();
  };

  const hide = (dispatch = true): void => {
    if (!isOpen) return;
    toggleAnchor = null;
    cleanupFloating?.();
    cleanupFloating = null;
    el.removeAttribute('data-show');
    el.style.display = 'none';
    isOpen = false;
    setLinkStorageOpen(false);
    // Clear pending-link decoration - dispatch AFTER setting storage['isOpen']
    // so the toolbar transaction handler sees the updated value.
    if (dispatch) editor.view.dispatch(editor.view.state.tr.setMeta(linkPopoverPluginKey, null));
    input.value = '';
    clearInvalid();
    existingMark = null;
  };

  const targetSelection = (): Selection | null =>
    isOpen && editor.view.editable ? linkPopoverPluginKey.getState(editor.state) ?? null : null;

  const selectTarget = (target: Selection): ReturnType<Editor['chain']> => editor.chain().command(({ tr }) => {
    tr.setSelection(target);
    return true;
  });

  const applyLink = (): void => {
    const target = targetSelection();
    if (!target) return;
    const value = input.value.trim();
    if (!value) {
      hide();
      editor.view.focus();
      return;
    }

    // A refused address keeps the popover open with the reason, so the
    // typed value is never lost silently.
    const href = cleanUrl(addressFor(value, defaultProtocol));
    if (!accepts(href)) {
      markInvalid(true);
      input.focus();
      return;
    }

    // If cursor is on existing link with no selection, select the full link range
    // and apply the mark in a single transaction to avoid visual flash. Only
    // the href changes: the title, target, rel and class stay.
    const { state } = editor.view;
    const { from, empty } = target;

    if (empty && hasExistingLink && existingMark) {
      // The node beside the cursor that carries the shown link, never an adjacent one.
      const $pos = state.doc.resolve(from);
      const after = $pos.parent.childAfter($pos.parentOffset);
      const before = $pos.parent.childBefore($pos.parentOffset);
      const holder = after.node && existingMark.isInSet(after.node.marks) ? after
        : before.node && existingMark.isInSet(before.node.marks) ? before : null;
      if (holder) {
        const range = getExactMarkRange(state.doc, $pos.start() + holder.offset, existingMark);
        const tr = state.tr
          .setSelection(TextSelection.create(state.doc, range.from, range.to))
          .removeMark(range.from, range.to, markType)
          .addMark(range.from, range.to, markType.create({ ...existingMark.attrs, href }));
        editor.view.dispatch(tr);
        hide();
        editor.view.focus();
        return;
      }
    }

    // setLink keeps each linked node's other attributes and stores the href
    // only when the Link's URL policy allows it, as checked above.
    selectTarget(target).setLink({ href }).run();
    hide();
    editor.view.focus();
  };

  const removeLink = (): void => {
    const target = targetSelection();
    if (!target) return;
    selectTarget(target).unsetLink().run();
    hide();
    editor.view.focus();
  };

  // Event handlers
  const onLinkEdit = (data: { anchorElement?: HTMLElement }): void => {
    if (isOpen) {
      hide();
      editor.view.focus();
    } else {
      show(data.anchorElement);
    }
  };

  const onInputKeydown = (e: KeyboardEvent): void => {
    if (editor.isComposing(e)) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      applyLink();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      hide();
      editor.view.focus();
    } else if (e.key === 'Tab') {
      e.preventDefault();
      if (e.shiftKey) {
        (hasExistingLink ? removeBtn : applyBtn).focus();
      } else {
        applyBtn.focus();
      }
    }
  };

  const onButtonKeydown = (e: KeyboardEvent): void => {
    if (editor.isComposing(e)) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      hide();
      editor.view.focus();
    } else if (e.key === 'Tab') {
      e.preventDefault();
      const target = e.target as HTMLElement;
      if (e.shiftKey) {
        if (target === applyBtn) {
          input.focus();
        } else {
          applyBtn.focus();
        }
      } else {
        if (target === applyBtn && hasExistingLink) {
          removeBtn.focus();
        } else {
          input.focus();
        }
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      (e.target as HTMLElement).click();
    }
  };

  const onClickOutside = (e: MouseEvent): void => {
    if (!isOpen || el.contains(e.target as Node)) return;
    // Skip if clicking the toolbar button that toggles this popover -
    // the button's click handler will fire onLinkEdit to toggle.
    if (toggleAnchor && (toggleAnchor === e.target || toggleAnchor.contains(e.target as Node))) return;
    hide();
  };

  const onPreventBlur = (e: MouseEvent): void => {
    e.preventDefault();
  };

  let attached = false;
  const dispose = (): void => {
    hide(false);
    el.remove();
  };

  return new Plugin({
    key: linkPopoverPluginKey,

    state: {
      init: () => null,
      apply(tr, target: Selection | null): Selection | null {
        if (tr.getMeta('domternal:editable') === false || tr.getMeta('domternal:replaceDocument')) return null;
        const meta = tr.getMeta(linkPopoverPluginKey) as Selection | null | undefined;
        if (meta !== undefined) return meta;
        if (!target || !tr.docChanged) return target;
        if (target.empty && tr.mapping.mapResult(target.from).deletedAcross) return null;
        if (target instanceof TextSelection && !target.empty) {
          // Exclude insertions just outside the original text at either edge.
          let { from, to } = target;
          for (const map of tr.mapping.maps) {
            const start = map.mapResult(from, 1);
            const end = map.mapResult(to, -1);
            // Equal-length replacements can keep both positions intact.
            if (start.pos >= end.pos || (start.deleted && end.deleted)) return null;
            from = start.pos;
            to = end.pos;
          }
          return TextSelection.between(tr.doc.resolve(from), tr.doc.resolve(to));
        }
        const mapped = target.map(tr.doc, tr.mapping);
        return !target.empty && mapped.empty ? null : mapped;
      },
    },

    props: {
      decorations(state) {
        const target = linkPopoverPluginKey.getState(state);
        if (!target || target.empty) return DecorationSet.empty;
        return DecorationSet.create(state.doc, target.ranges.map(({ $from, $to }) =>
          Decoration.inline($from.pos, $to.pos, { class: 'dm-link-pending' })));
      },
    },

    view: (view) => {
      attached = true;
      updateLabels();
      const unsubscribeI18n = editor.i18n.subscribe(updateLabels);
      // Append to document.body so it's not clipped by .dm-editor overflow:hidden
      if (!el.isConnected) document.body.appendChild(el);

      // Register all event listeners here - ProseMirror calls destroy()/view()
      // on plugin view rebuilds, so listeners must be re-attached each time.
      input.addEventListener('keydown', onInputKeydown);
      input.addEventListener('input', clearInvalid);
      applyBtn.addEventListener('mousedown', onPreventBlur);
      applyBtn.addEventListener('click', applyLink);
      applyBtn.addEventListener('keydown', onButtonKeydown);
      removeBtn.addEventListener('mousedown', onPreventBlur);
      removeBtn.addEventListener('click', removeLink);
      removeBtn.addEventListener('keydown', onButtonKeydown);
      document.addEventListener('mousedown', onClickOutside);
      editor.on('linkEdit', onLinkEdit);

      return {
        update(view) {
          if (isOpen && (!view.editable || !linkPopoverPluginKey.getState(view.state))) hide(false);
        },
        destroy: () => {
          unsubscribeI18n();
          attached = false;
          input.removeEventListener('keydown', onInputKeydown);
          input.removeEventListener('input', clearInvalid);
          applyBtn.removeEventListener('mousedown', onPreventBlur);
          applyBtn.removeEventListener('click', applyLink);
          applyBtn.removeEventListener('keydown', onButtonKeydown);
          removeBtn.removeEventListener('mousedown', onPreventBlur);
          removeBtn.removeEventListener('click', removeLink);
          removeBtn.removeEventListener('keydown', onButtonKeydown);
          document.removeEventListener('mousedown', onClickOutside);
          editor.off('linkEdit', onLinkEdit);
          // Reconfiguring other plugins rebuilds views synchronously. Keep
          // the focused input in place if its selection survived the rebuild.
          if (!editor.isDestroyed && isOpen && linkPopoverPluginKey.getState(view.state)) {
            queueMicrotask(() => { if (!attached) dispose(); });
          } else {
            dispose();
          }
        },
      };
    },
  });
}

export const LinkPopover = Extension.create<LinkPopoverOptions>({
  name: 'linkPopover',

  dependencies: ['link'],

  addOptions() {
    return {
      protocols: [...DEFAULT_PROTOCOLS],
    };
  },

  addProseMirrorPlugins() {
    const editor = this.editor as unknown as Editor;
    const markType = editor.schema.marks['link'];
    if (!markType) return [];

    const protocols = this.options.protocols;
    const untouchedDefault = Array.isArray(protocols) && protocols.length === DEFAULT_PROTOCOLS.length
      && protocols.every((value, index) => value === DEFAULT_PROTOCOLS[index]);
    return [
      linkPopoverPlugin({
        editor,
        markType,
        protocols: this.isOptionExplicit('protocols') || !untouchedDefault ? protocols : null,
      }),
    ];
  },
});
