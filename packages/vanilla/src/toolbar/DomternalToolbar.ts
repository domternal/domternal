import {
  ToolbarController,
  positionFloatingOnce,
  refocusEditorAfterCommand,
  coreMessages,
} from '@domternal/core';
import type {
  Editor,
  IconSet,
  ToolbarButton,
  ToolbarControllerEditor,
  ToolbarDropdown,
  ToolbarLayoutEntry,
  ToolbarGroup,
} from '@domternal/core';
import { assertBrowser } from '../shared/isBrowser.js';
import { getTooltip } from './tooltip.js';
import { createIconCache, DROPDOWN_CARET } from './iconCache.js';
import type { IconCache } from './iconCache.js';
import { getComputedStyleAtCursor, getInlineStyleAtCursor } from './computedStyle.js';
import { patchIconText, setPresentationLanguage } from '../shared/presentation.js';

export interface DomternalToolbarOptions {
  /** Editor instance the toolbar binds to. */
  editor: Editor;
  /** Optional icon set override. Falls back to `defaultIcons` per key. */
  icons?: IconSet;
  /**
   * Optional custom layout (item names + separators + custom dropdowns).
   * When omitted, items are grouped by their declared `group` property and
   * sorted by priority within each group.
   *
   * @example
   * ```ts
   * new DomternalToolbar(host, {
   *   editor,
   *   layout: ['bold', 'italic', 'underline', '|', 'heading', '|', 'undo', 'redo'],
   * });
   * ```
   */
  layout?: ToolbarLayoutEntry[];
}

/**
 * `DomternalToolbar` - vanilla DOM toolbar bound to an editor's items.
 *
 * Mounts a `ToolbarController` from `@domternal/core` and renders its state
 * (groups, active map, disabled map, dropdown state) into the host element.
 *
 * Re-renders are batched via `requestAnimationFrame` so transaction-rate
 * updates don't thrash the DOM. Button DOM nodes are reused across renders
 * (only their classes/attrs update) to preserve focus when navigating with
 * the keyboard.
 *
 * @example
 * ```ts
 * import { Editor, StarterKit } from '@domternal/core';
 * import { DomternalToolbar } from '@domternal/vanilla';
 * import '@domternal/theme';
 *
 * const editor = new Editor({
 *   element: document.getElementById('editor')!,
 *   extensions: [StarterKit],
 * });
 *
 * const toolbar = new DomternalToolbar(document.getElementById('toolbar')!, {
 *   editor,
 *   // Optional custom layout:
 *   // layout: ['bold', 'italic', '|', 'heading'],
 * });
 *
 * // Update later:
 * toolbar.setLayout(['bold', 'italic', 'underline']);
 *
 * // Cleanup:
 * toolbar.destroy();
 * ```
 *
 * **Events dispatched** (CustomEvent, `detail` shape in brackets):
 * - `dropdownopen` - `{ name: string }` - emitted when a dropdown opens
 * - `dropdownclose` - `{ name: string }` - emitted when a dropdown closes
 */
export class DomternalToolbar extends EventTarget {
  readonly host: HTMLElement;

  /** The editor instance this toolbar is bound to. */
  get editor(): Editor {
    return this.#editor;
  }

  /** Underlying controller. Exposed for power-user introspection. */
  get controller(): ToolbarController {
    return this.#controller;
  }

  #controller: ToolbarController;
  #editor: Editor;
  #layout: ToolbarLayoutEntry[] | undefined;
  #iconCache: IconCache;
  #abortCtl = new AbortController();
  #destroyed = false;

  /** Tracks the groups array reference to detect "structure changed" vs "state changed". */
  #lastGroupsRef: readonly unknown[] | null = null;

  /** Maps top-level button/dropdown name -> rendered trigger element. */
  #buttonEls = new Map<string, HTMLButtonElement>();
  /** Trigger markup last written, so a re-render does not rewrite it blindly. */
  #structureKey = '';
  #pointerDown = false;

  /** Rendered dropdown panel elements (created lazily when opened). */
  #dropdownPanelEl: HTMLElement | null = null;
  #cleanupFloating: (() => void) | null = null;

  #renderPending = false;
  #renderRaf = 0;
  #editorEl: HTMLElement | null = null;

  constructor(host: HTMLElement, options: DomternalToolbarOptions) {
    super();
    assertBrowser('DomternalToolbar');

    if (!(host instanceof HTMLElement)) {
      throw new TypeError(
        '[DomternalToolbar] host must be an HTMLElement. ' +
          'Pass a DOM node (e.g. document.querySelector("#toolbar")).',
      );
    }
    // Runtime guard for JS users who bypass TS type-checking.
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
    if (!options.editor) {
      throw new TypeError('[DomternalToolbar] options.editor is required.');
    }

    this.host = host;
    this.#editor = options.editor;
    this.#layout = options.layout;
    this.#iconCache = createIconCache(options.icons);

    // Host setup
    this.host.classList.add('dm-toolbar');
    this.host.setAttribute('role', 'toolbar');
    this.host.setAttribute('data-dm-editor-ui', '');

    // Controller
    this.#controller = new ToolbarController(
      this.#editor as unknown as ToolbarControllerEditor,
      () => { this.#scheduleRender(); },
      this.#layout,
    );
    this.#controller.subscribe();

    // Wire global listeners (AbortController scoped)
    this.#attachListeners();

    // Initial paint
    this.#render();
  }

  // === Getters ===

  get openDropdown(): string | null {
    return this.#controller.openDropdown;
  }

  // === Setters ===

  setLayout(layout: ToolbarLayoutEntry[] | undefined): void {
    if (this.#destroyed) return;
    this.#layout = layout;
    // ToolbarController doesn't expose a public setLayout, so recreate.
    // Destroy + new is the documented pattern.
    this.#controller.destroy();
    this.#controller = new ToolbarController(
      this.#editor as unknown as ToolbarControllerEditor,
      () => { this.#scheduleRender(); },
      this.#layout,
    );
    this.#controller.subscribe();
    this.#lastGroupsRef = null; // force full rebuild
    this.#scheduleRender();
  }

  setIcons(icons: IconSet | undefined): void {
    if (this.#destroyed) return;
    this.#iconCache.setIcons(icons);
    this.#lastGroupsRef = null; // force full rebuild (icons baked into innerHTML)
    this.#scheduleRender();
  }

  closeDropdown(): void {
    if (this.#destroyed) return;
    this.#controller.closeDropdown();
  }

  destroy(): void {
    if (this.#destroyed) return;
    this.#destroyed = true;

    cancelAnimationFrame(this.#renderRaf);
    this.#abortCtl.abort();
    this.#cleanupFloating?.();
    this.#cleanupFloating = null;
    this.#controller.destroy();

    this.#dropdownPanelEl?.remove();
    this.#dropdownPanelEl = null;
    this.host.replaceChildren();
    this.#buttonEls.clear();
  }

  // === Lifecycle helpers ===

  #attachListeners(): void {
    const { signal } = this.#abortCtl;
    this.host.addEventListener('pointerdown', () => { this.#pointerDown = true; }, { signal });
    const releasePointer = (): void => {
      if (!this.#pointerDown) return;
      this.#pointerDown = false;
      this.#scheduleRender();
    };
    document.addEventListener('pointerup', releasePointer, { signal });
    document.addEventListener('pointercancel', releasePointer, { signal });

    // Outside-click closes any open dropdown
    document.addEventListener(
      'mousedown',
      (e) => {
        if (!this.#controller.openDropdown) return;
        const path = e.composedPath();
        if (path.includes(this.host)) return;
        if (this.#dropdownPanelEl && path.includes(this.#dropdownPanelEl)) return;
        this.closeDropdown();
      },
      { signal },
    );

    // Escape from anywhere: opening a dropdown with the mouse leaves focus
    // outside the toolbar, so the host handler below never sees the key.
    document.addEventListener(
      'keydown',
      (e) => {
        if (!this.#controller.openDropdown) return;
        if (e.key !== 'Escape') return;
        // Focus inside the toolbar belongs to the host handler, which also
        // restores focus. Not defaultPrevented: ProseMirror prevents Escape
        // first whenever the caret is in the editor.
        if (this.host.contains(document.activeElement)) return;
        this.closeDropdown();
        e.preventDefault();
      },
      { signal },
    );

    // Keyboard navigation on toolbar host
    this.host.addEventListener(
      'keydown',
      (e) => { this.#onKeyDown(e); },
      { signal },
    );

    // Cooperative dismissal across editor overlays
    this.#editorEl = this.#editor.view.dom.closest<HTMLElement>('.dm-editor');
    this.#editorEl?.addEventListener(
      'dm:dismiss-overlays',
      () => {
        if (this.#controller.openDropdown) {
          this.closeDropdown();
        }
      },
      { signal },
    );
  }

  // === Render ===

  #scheduleRender(): void {
    if (this.#renderPending) return;
    this.#renderPending = true;
    this.#renderRaf = requestAnimationFrame(() => {
      this.#renderPending = false;
      if (this.#destroyed) return;
      this.#render();
    });
  }

  #render(): void {
    const groups = this.#controller.groups;
    const message = this.#editor.i18n.resolve(coreMessages.toolbarLabel);
    this.host.setAttribute('aria-label', message.text);
    setPresentationLanguage(this.host, message.language);
    const groupsChanged = groups !== this.#lastGroupsRef;
    if (groupsChanged) {
      const structureKey = JSON.stringify(groups.map((group) => [group.name, group.items.map((item) =>
        item.type === 'dropdown'
          ? [item.type, item.name, item.layout, item.displayMode, item.items.map((sub) => [sub.name, Boolean(sub.color)])]
          : [item.type, item.name]) ]));
      if (this.#lastGroupsRef === null || structureKey !== this.#structureKey) {
        if (this.#pointerDown) return;
        this.#renderGroupsStructure(groups);
        this.#structureKey = structureKey;
      } else {
        const elements = this.host.querySelectorAll<HTMLElement>('.dm-toolbar-group');
        groups.forEach((group, index) => {
          const element = elements[index];
          if (element) this.#updateGroupPresentation(element, group);
        });
      }
      this.#lastGroupsRef = groups;
    }
    this.#updateButtonStates();
    this.#renderDropdown();
  }

  #renderGroupsStructure(groups: readonly ToolbarGroup[]): void {
    // Wipe and rebuild structure. Button refs are tracked so subsequent
    // state updates target individual DOM nodes (no full rebuild per tx).
    // Also drop any open dropdown panel reference - replaceChildren() removed
    // it from DOM; renderDropdown() will recreate it next pass if still open.
    this.#cleanupFloating?.();
    this.#cleanupFloating = null;
    this.#dropdownPanelEl = null;
    this.host.replaceChildren();
    this.#buttonEls.clear();

    groups.forEach((group, gi) => {
      if (gi > 0) {
        const sep = document.createElement('div');
        sep.className = 'dm-toolbar-separator';
        sep.setAttribute('role', 'separator');
        this.host.appendChild(sep);
      }

      const groupEl = document.createElement('div');
      groupEl.className = 'dm-toolbar-group';
      groupEl.setAttribute('role', 'group');
      this.#updateGroupPresentation(groupEl, group);

      for (const item of group.items) {
        if (item.type === 'button') {
          const btnEl = this.#createButton(item);
          groupEl.appendChild(btnEl);
          this.#buttonEls.set(item.name, btnEl);
        } else if (item.type === 'dropdown') {
          const wrapper = this.#createDropdownTrigger(item);
          groupEl.appendChild(wrapper);
        }
      }

      this.host.appendChild(groupEl);
    });
  }

  #updateGroupPresentation(element: HTMLElement, group: ToolbarGroup): void {
    const fallback = this.#editor.i18n.resolve(coreMessages.toolsGroup);
    element.setAttribute('aria-label', group.label ?? (group.name || fallback.text));
    setPresentationLanguage(element, group.labelLanguage ?? (group.name ? undefined : fallback.language));
  }

  #createButton(item: ToolbarButton): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'dm-toolbar-button';
    btn.innerHTML = this.#iconCache.getIcon(item.icon);
    btn.setAttribute('aria-label', item.label);
    if (typeof item.command === 'string') btn.setAttribute('data-dm-command', item.command);
    btn.title = getTooltip(item);
    if (item.style) btn.setAttribute('style', item.style);

    btn.addEventListener('mousedown', (e) => { e.preventDefault(); });
    btn.addEventListener('click', (e) => { this.#onButtonClick(item, e); });
    btn.addEventListener('focus', () => { this.#onButtonFocus(item.name); });

    return btn;
  }

  #createDropdownTrigger(dd: ToolbarDropdown): HTMLElement {
    const wrapper = document.createElement('div');
    wrapper.className = 'dm-toolbar-dropdown-wrapper';

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'dm-toolbar-button dm-toolbar-dropdown-trigger';
    btn.setAttribute('aria-haspopup', 'true');
    btn.setAttribute('aria-label', dd.label);
    btn.title = dd.label;
    btn.setAttribute('data-dropdown', dd.name);
    this.#updateTriggerContent(btn, dd);

    btn.addEventListener('mousedown', (e) => { e.preventDefault(); });
    btn.addEventListener('click', () => { this.#onDropdownToggle(dd); });
    btn.addEventListener('focus', () => { this.#onButtonFocus(dd.name); });

    wrapper.appendChild(btn);
    this.#buttonEls.set(dd.name, btn);
    return wrapper;
  }

  #updateTriggerContent(button: HTMLButtonElement, dd: ToolbarDropdown): void {
    const activeItem = dd.items.find((sub) => this.#controller.activeMap.get(sub.name));
    let labelLanguage = activeItem ? activeItem.labelLanguage : dd.labelLanguage;
    let label = dd.dynamicLabel ? activeItem?.label ?? dd.dynamicLabelFallback ?? null : null;

    // Dynamic-label dropdown reading computed style at cursor (e.g. font-size)
    if (dd.dynamicLabel && !activeItem && dd.computedStyleProperty) {
      let computed: string | null;
      if (dd.computedStyleProperty === 'font-family') {
        computed = getInlineStyleAtCursor(this.#editor, dd.computedStyleProperty);
        if (computed) {
          const first = computed.split(',')[0]?.replace(/['"]+/g, '').trim();
          computed = first ?? null;
        }
      } else {
        computed = getComputedStyleAtCursor(this.#editor, dd.computedStyleProperty);
      }
      if (computed) {
        label = computed;
        labelLanguage = undefined;
      }
    }
    if (dd.layout === 'grid') {
      patchIconText(button, this.#iconCache.getIcon(dd.icon), null, {
        caret: DROPDOWN_CARET,
        color: activeItem?.color ?? dd.defaultIndicatorColor ?? null,
      });
    } else {
      const icon = dd.dynamicIcon && activeItem ? activeItem.icon : dd.icon;
      const triggerIcon = label === null && dd.dynamicLabel
        ? `<span class="dm-toolbar-trigger-label">${this.#iconCache.getIcon(icon)}</span>`
        : this.#iconCache.getIcon(icon);
      patchIconText(button, label === null ? triggerIcon : '', label, {
        caret: DROPDOWN_CARET,
        textClass: 'dm-toolbar-trigger-label',
      });
      const text = button.querySelector<HTMLElement>('.dm-toolbar-trigger-label');
      if (text) setPresentationLanguage(text, labelLanguage);
    }
  }

  #updateButtonStates(): void {
    const groups = this.#controller.groups;
    const focusedIndex = this.#controller.focusedIndex;

    for (const group of groups) {
      for (const item of group.items) {
        if (item.type === 'button') {
          this.#updateButton(item, focusedIndex);
        } else if (item.type === 'dropdown') {
          this.#updateDropdownTrigger(item, focusedIndex);
        }
      }
    }
  }

  #updateButton(item: ToolbarButton, focusedIndex: number): void {
    const btn = this.#buttonEls.get(item.name);
    if (!btn) return;
    btn.setAttribute('aria-label', item.label);
    if (typeof item.command === 'string') btn.setAttribute('data-dm-command', item.command);
    else btn.removeAttribute('data-dm-command');
    btn.title = getTooltip(item);
    setPresentationLanguage(btn, item.labelLanguage);
    const isActive = this.#controller.activeMap.get(item.name) ?? false;
    const isDisabled = this.#controller.disabledMap.get(item.name) ?? false;
    const flat = this.#controller.getFlatIndex(item.name);

    btn.classList.toggle('dm-toolbar-button--active', isActive);
    btn.disabled = isDisabled;
    btn.setAttribute('aria-pressed', String(isActive));
    btn.tabIndex = flat === focusedIndex ? 0 : -1;

    if (item.emitEvent) {
      const expanded = this.#controller.expandedMap.get(item.name) === true;
      if (expanded) {
        btn.setAttribute('aria-expanded', 'true');
      } else {
        btn.removeAttribute('aria-expanded');
      }
    }
  }

  #updateDropdownTrigger(dd: ToolbarDropdown, focusedIndex: number): void {
    const btn = this.#buttonEls.get(dd.name);
    if (!btn) return;
    btn.setAttribute('aria-label', dd.label);
    btn.title = dd.label;
    setPresentationLanguage(btn, dd.labelLanguage);

    const isDisabled = this.#controller.disabledMap.get(dd.name) ?? false;
    const isOpen = this.#controller.openDropdown === dd.name;
    const flat = this.#controller.getFlatIndex(dd.name);

    // dropdown trigger active when its currently-active sub-item exists
    const isDropdownActive = dd.layout !== 'grid'
      && !dd.dynamicLabel
      && dd.items.some((sub) => this.#controller.activeMap.get(sub.name) ?? false);

    btn.classList.toggle('dm-toolbar-button--active', isDropdownActive);
    btn.disabled = isDisabled;
    btn.setAttribute('aria-expanded', String(isOpen));
    btn.tabIndex = flat === focusedIndex ? 0 : -1;

    // Patch dynamic labels independently of icon nodes to preserve a press.
    this.#updateTriggerContent(btn, dd);
  }

  #renderDropdown(): void {
    const openName = this.#controller.openDropdown;
    const currentPanel = this.#dropdownPanelEl;

    // Nothing to do
    if (openName === null && currentPanel === null) return;

    // Closing: remove panel
    if (openName === null) {
      this.#cleanupFloating?.();
      this.#cleanupFloating = null;
      currentPanel?.remove();
      this.#dropdownPanelEl = null;
      return;
    }

    // Open: find the dropdown definition
    const dd = this.#findDropdown(openName);
    if (!dd) return;

    // Update labels and command availability without replacing the focused item.
    if (currentPanel?.dataset['dropdownPanel'] === openName) {
      currentPanel.setAttribute('aria-label', dd.label);
      setPresentationLanguage(currentPanel, dd.labelLanguage);
      for (const sub of dd.items) {
        const button = Array.from(currentPanel.querySelectorAll<HTMLButtonElement>('[data-dropdown-item]'))
          .find((entry) => entry.dataset['dropdownItem'] === sub.name);
        if (!button) continue;
        button.disabled = this.#controller.isDisabled(sub);
        button.setAttribute('aria-label', sub.label);
        button.title = getTooltip(sub);
        setPresentationLanguage(button, sub.labelLanguage);
        if (!sub.color) this.#updateItemContent(button, sub, dd.displayMode);
      }
      return;
    }

    // Replace any prior panel (shouldn't happen but be safe)
    this.#cleanupFloating?.();
    this.#cleanupFloating = null;
    currentPanel?.remove();

    const panel = this.#createDropdownPanel(dd);
    const trigger = this.#buttonEls.get(dd.name);
    if (!trigger) return;

    // Append to wrapper so theme styles position relative
    trigger.parentElement?.appendChild(panel);
    this.#dropdownPanelEl = panel;

    requestAnimationFrame(() => {
      if (this.#destroyed || !panel.isConnected) return;
      const placement = dd.layout === 'grid' ? 'bottom' : 'bottom-start';
      this.#cleanupFloating = positionFloatingOnce(trigger, panel, {
        placement,
        offsetValue: 4,
      });
    });

    this.dispatchEvent(new CustomEvent('dropdownopen', { detail: { name: openName } }));
  }

  #createDropdownPanel(dd: ToolbarDropdown): HTMLElement {
    const panel = document.createElement('div');
    panel.dataset['dropdownPanel'] = dd.name;
    panel.setAttribute('role', 'menu');
    panel.setAttribute('aria-label', dd.label);
    setPresentationLanguage(panel, dd.labelLanguage);

    if (dd.layout === 'grid') {
      panel.className = 'dm-toolbar-dropdown-panel dm-color-palette';
      panel.style.setProperty('--dm-palette-columns', String(dd.gridColumns ?? 10));

      for (const sub of dd.items) {
        if (sub.color) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'dm-color-swatch';
          btn.dataset['dropdownItem'] = sub.name;
          setPresentationLanguage(btn, sub.labelLanguage);
          if (this.#controller.activeMap.get(sub.name)) {
            btn.classList.add('dm-color-swatch--active');
          }
          btn.setAttribute('role', 'menuitem');
          btn.disabled = this.#controller.isDisabled(sub);
          btn.tabIndex = -1;
          btn.setAttribute('aria-label', sub.label);
          btn.title = getTooltip(sub);
          btn.style.backgroundColor = sub.color;
          btn.addEventListener('mousedown', (e) => { e.preventDefault(); });
          btn.addEventListener('click', (e) => { this.#onDropdownItemClick(sub, e); });
          panel.appendChild(btn);
        } else {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'dm-color-palette-reset';
          btn.dataset['dropdownItem'] = sub.name;
          setPresentationLanguage(btn, sub.labelLanguage);
          btn.setAttribute('role', 'menuitem');
          btn.disabled = this.#controller.isDisabled(sub);
          btn.tabIndex = -1;
          btn.setAttribute('aria-label', sub.label);
          btn.title = getTooltip(sub);
          this.#updateItemContent(btn, sub);
          btn.addEventListener('mousedown', (e) => { e.preventDefault(); });
          btn.addEventListener('click', (e) => { this.#onDropdownItemClick(sub, e); });
          panel.appendChild(btn);
        }
      }
      return panel;
    }

    // Standard list dropdown
    panel.className = 'dm-toolbar-dropdown-panel';
    if (dd.displayMode) panel.setAttribute('data-display-mode', dd.displayMode);

    for (const sub of dd.items) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'dm-toolbar-dropdown-item';
      btn.dataset['dropdownItem'] = sub.name;
      setPresentationLanguage(btn, sub.labelLanguage);
      if (this.#controller.activeMap.get(sub.name)) {
        btn.classList.add('dm-toolbar-dropdown-item--active');
      }
      btn.setAttribute('role', 'menuitem');
      btn.disabled = this.#controller.isDisabled(sub);
      btn.tabIndex = -1;
      btn.setAttribute('aria-label', sub.label);
      btn.title = getTooltip(sub);
      this.#updateItemContent(btn, sub, dd.displayMode);
      if (sub.style) btn.setAttribute('style', sub.style);
      btn.addEventListener('mousedown', (e) => { e.preventDefault(); });
      btn.addEventListener('click', (e) => { this.#onDropdownItemClick(sub, e); });
      panel.appendChild(btn);
    }
    return panel;
  }

  #updateItemContent(button: HTMLButtonElement, item: ToolbarButton, mode?: 'icon-text' | 'text' | 'icon'): void {
    patchIconText(button, mode === 'text' ? '' : this.#iconCache.getIcon(item.icon), mode === 'icon' ? null : item.label);
  }

  #findButton(name: string): ToolbarButton | undefined {
    for (const group of this.#controller.groups) {
      for (const item of group.items) {
        if (item.type === 'button' && item.name === name) return item;
        if (item.type === 'dropdown') {
          const child = item.items.find((sub) => sub.name === name);
          if (child) return child;
        }
      }
    }
    return undefined;
  }

  #findDropdown(name: string): ToolbarDropdown | null {
    for (const group of this.#controller.groups) {
      for (const item of group.items) {
        if (item.type === 'dropdown' && item.name === name) {
          return item;
        }
      }
    }
    return null;
  }

  // === Event handlers ===

  #onButtonClick(item: ToolbarButton, event: MouseEvent): void {
    const current = this.#findButton(item.name);
    if (!current) return;
    item = current;
    if (this.#controller.openDropdown) {
      this.closeDropdown();
    }

    if (item.emitEvent) {
      const target = event.target as HTMLElement | null;
      const anchor = target?.closest<HTMLElement>('.dm-toolbar-button') ?? target ?? undefined;
      (this.#editor.emit as (e: string, d: unknown) => void)(
        item.emitEvent,
        { anchorElement: anchor },
      );
      return;
    }

    this.#controller.executeCommand(item);

    // Refocus editor so caret stays visible (mousedown.preventDefault holds
    // focus on mouse path; keyboard activations need explicit refocus).
    refocusEditorAfterCommand(this.#editor.view);
  }

  #onDropdownToggle(dd: ToolbarDropdown): void {
    const wasOpen = this.#controller.openDropdown === dd.name;
    if (wasOpen) {
      this.closeDropdown();
      this.dispatchEvent(new CustomEvent('dropdownclose', { detail: { name: dd.name } }));
      return;
    }

    // Close any prior dropdown before opening new one (controller does this
    // via toggleDropdown internally too, but emit close event explicitly)
    if (this.#controller.openDropdown) {
      const prev = this.#controller.openDropdown;
      this.dispatchEvent(new CustomEvent('dropdownclose', { detail: { name: prev } }));
    }

    this.#cleanupFloating?.();
    this.#cleanupFloating = null;
    this.#controller.toggleDropdown(dd.name);
  }

  #onDropdownItemClick(item: ToolbarButton, event: MouseEvent): void {
    const current = this.#findButton(item.name);
    if (!current) return;
    item = current;
    let anchor: HTMLElement | undefined;
    if (item.emitEvent) {
      const wrapper = (event.target as HTMLElement).closest('.dm-toolbar-dropdown-wrapper');
      anchor = wrapper?.querySelector<HTMLElement>('.dm-toolbar-dropdown-trigger') ?? undefined;
    }

    this.closeDropdown();

    if (item.emitEvent) {
      (this.#editor.emit as (e: string, d: unknown) => void)(
        item.emitEvent,
        { anchorElement: anchor },
      );
    } else {
      this.#controller.executeCommand(item);
    }

    refocusEditorAfterCommand(this.#editor.view);
  }

  #onButtonFocus(name: string): void {
    const index = this.#controller.getFlatIndex(name);
    if (index >= 0) {
      this.#controller.setFocusedIndex(index);
    }
  }

  // === Keyboard navigation ===

  #onKeyDown(event: KeyboardEvent): void {
    const controller = this.#controller;
    if (event.defaultPrevented || event.isComposing) return;

    const open = controller.openDropdown;
    switch (event.key) {
      case 'ArrowRight':
      case 'ArrowLeft':
        event.preventDefault();
        if (open) this.closeDropdown();
        if (event.key === 'ArrowRight') controller.navigateNext();
        else controller.navigatePrev();
        this.#focusCurrentButton();
        break;
      case 'Home':
      case 'End':
        event.preventDefault();
        if (open) {
          this.#focusDropdownItem(event.key === 'Home' ? 1 : -1, true);
        } else {
          if (event.key === 'Home') controller.navigateFirst();
          else controller.navigateLast();
          this.#focusCurrentButton();
        }
        break;
      case 'Enter':
      case ' ':
      case 'ArrowDown':
      case 'ArrowUp': {
        const direction = event.key === 'ArrowUp' ? -1 : 1;
        if (open) {
          if (event.key === 'Enter' || event.key === ' ') return;
          event.preventDefault();
          this.#focusDropdownItem(direction);
          return;
        }
        const trigger = event.target;
        if (!(trigger instanceof HTMLElement && trigger.matches('.dm-toolbar-dropdown-trigger'))) return;
        event.preventDefault();
        trigger.click();
        // Wait for the deferred toolbar render without stealing focus after Tab or Escape.
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            if (controller.openDropdown && trigger.matches(':focus[aria-expanded="true"]')) {
              this.#focusDropdownItem(direction, true);
            }
          });
        });
        break;
      }
      case 'Tab':
      case 'Escape':
        if (open) {
          // Native Tab should continue from the trigger, even if the item is removed.
          if (event.key === 'Escape') event.preventDefault();
          this.closeDropdown();
          this.#focusCurrentButton();
        }
        break;
    }
  }

  #focusCurrentButton(): void {
    const buttons = this.host.querySelectorAll<HTMLElement>('.dm-toolbar-button');
    // item() returns null when focusedIndex is out of range, but the DOM lib
    // mistypes it as non-null; widen and optional-chain to avoid a TypeError.
    const btn = buttons.item(this.#controller.focusedIndex) as HTMLElement | null;
    btn?.focus();
  }

  #focusDropdownItem(direction: 1 | -1, edge = false): void {
    const panel = this.#dropdownPanelEl;
    if (!panel) return;
    const items = Array.from(panel.querySelectorAll<HTMLElement>('[role="menuitem"]:enabled'));
    if (!items.length) return;
    const idx = edge ? -1 : items.findIndex(item => item.matches(':focus'));
    const next = idx === -1
      ? (direction > 0 ? 0 : items.length - 1)
      : (idx + direction + items.length) % items.length;
    items[next]?.focus();
  }
}
