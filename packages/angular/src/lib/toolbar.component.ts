import type { OnDestroy } from '@angular/core';
import { escapePresentationText } from './presentation.js';
import {
  Component,
  ChangeDetectionStrategy,
  ViewEncapsulation,
  input,
  signal,
  effect,
  inject,
  NgZone,
  ElementRef,
  untracked,
} from '@angular/core';
import { DomSanitizer, type SafeHtml } from '@angular/platform-browser';

import {
  ToolbarController,
  defaultIcons,
  positionFloatingOnce,
  refocusEditorAfterCommand,
  coreMessages,
} from '@domternal/core';
import type {
  ToolbarItem,
  ToolbarButton,
  ToolbarDropdown,
  ToolbarControllerEditor,
  IconSet,
  ToolbarGroup,
  ToolbarLayoutEntry,

  Editor} from '@domternal/core';

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/.test(navigator.userAgent);

@Component({
  selector: 'domternal-toolbar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  host: {
    'class': 'dm-toolbar',
    'role': 'toolbar',
    'data-dm-editor-ui': '',
    '[attr.aria-label]': 'toolbarLabel()',
    '[attr.lang]': 'uiLanguage()',
    '(keydown)': 'onKeydown($event)',
  },
  template: `
    @for (group of groups(); track group.name; let gi = $index) {
      @if (gi > 0) {
        <div class="dm-toolbar-separator" role="separator"></div>
      }
      <div class="dm-toolbar-group" role="group" [attr.aria-label]="group.label ?? (group.name || toolsLabel())" [attr.lang]="group.labelLanguage ?? (group.name ? '' : toolsLanguage())">
        @for (item of group.items; track item.name) {
          @if (item.type === 'button') {
            <button
              type="button"
              class="dm-toolbar-button"
              [class.dm-toolbar-button--active]="isActive(item.name)"
              [attr.aria-pressed]="isActive(item.name)"
              [attr.aria-expanded]="getAriaExpanded(asButton(item))"
              [attr.aria-label]="asButton(item).label"
              [attr.data-dm-command]="commandName(asButton(item))"
              [attr.lang]="asButton(item).labelLanguage ?? ''"
              [title]="getTooltip(asButton(item))"
              [tabindex]="getFlatIndex(item.name) === focusedIndex() ? 0 : -1"
              [disabled]="isDisabled(item.name)"
              [innerHTML]="getCachedIcon(asButton(item).icon)"
              (mousedown)="$event.preventDefault()"
              (click)="onButtonClick(asButton(item), $event)"
              (focus)="onButtonFocus(item.name)"
            ></button>
          }
          @if (item.type === 'dropdown') {
            <div class="dm-toolbar-dropdown-wrapper">
              <button
                type="button"
                class="dm-toolbar-button dm-toolbar-dropdown-trigger"
                [class.dm-toolbar-button--active]="isDropdownActive(asDropdown(item))"
                [attr.aria-expanded]="openDropdown() === asDropdown(item).name"
                [attr.aria-haspopup]="'true'"
                [attr.aria-label]="asDropdown(item).label"
                [attr.lang]="asDropdown(item).labelLanguage ?? ''"
                [title]="asDropdown(item).label"
                [tabindex]="getFlatIndex(item.name) === focusedIndex() ? 0 : -1"
                [disabled]="isDisabled(asDropdown(item).name)"
                [attr.data-dropdown]="asDropdown(item).name"
                (mousedown)="$event.preventDefault()"
                (click)="onDropdownToggle(asDropdown(item))"
                (focus)="onButtonFocus(item.name)"
              >
                @if (getDropdownTriggerText(asDropdown(item)); as text) {
                  <span class="dm-toolbar-trigger-label" [attr.lang]="getDropdownTriggerLanguage(asDropdown(item))">{{ text }}</span>
                  <svg class="dm-dropdown-caret" width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M2 4l3 3 3-3" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
                } @else {
                  <span [innerHTML]="getDropdownTriggerHtml(asDropdown(item))"></span>
                }
                @if (getDropdownIndicatorColor(asDropdown(item)); as color) {
                  <span class="dm-toolbar-color-indicator" [style.background-color]="color"></span>
                }
              </button>
              @if (openDropdown() === asDropdown(item).name) {
                @if (asDropdown(item).layout === 'grid') {
                  <div class="dm-toolbar-dropdown-panel dm-color-palette" role="menu"
                    [attr.aria-label]="asDropdown(item).label"
                    [attr.lang]="asDropdown(item).labelLanguage ?? ''"
                       [attr.style]="getGridStyle(asDropdown(item))">
                    @for (sub of asDropdown(item).items; track sub.name) {
                      @if (sub.color) {
                        <button
                          type="button"
                          class="dm-color-swatch"
                          [class.dm-color-swatch--active]="isActive(sub.name)"
                          role="menuitem"
                          [disabled]="isDisabled(sub.name)"
                          [attr.tabindex]="-1"
                          [attr.aria-label]="sub.label"
                          [attr.lang]="sub.labelLanguage ?? ''"
                          [title]="getTooltip(sub)"
                          [style.background-color]="sub.color"
                          (mousedown)="$event.preventDefault()"
                          (click)="onDropdownItemClick(sub)"
                        ></button>
                      } @else {
                        <button
                          type="button"
                          class="dm-color-palette-reset"
                          role="menuitem"
                          [disabled]="isDisabled(sub.name)"
                          [attr.tabindex]="-1"
                          [attr.aria-label]="sub.label"
                          [attr.lang]="sub.labelLanguage ?? ''"
                          [title]="getTooltip(sub)"
                          [attr.tabindex]="-1"
                          (mousedown)="$event.preventDefault()"
                          (click)="onDropdownItemClick(sub)"
                        ><span [innerHTML]="getCachedIcon(sub.icon)"></span> {{ sub.label }}</button>
                      }
                    }
                  </div>
                } @else {
                  <div class="dm-toolbar-dropdown-panel" role="menu"
                    [attr.aria-label]="asDropdown(item).label"
                    [attr.lang]="asDropdown(item).labelLanguage ?? ''"
                       [attr.data-display-mode]="asDropdown(item).displayMode ?? null">
                    @for (sub of asDropdown(item).items; track sub.name) {
                      <button
                        type="button"
                        class="dm-toolbar-dropdown-item"
                        [class.dm-toolbar-dropdown-item--active]="isActive(sub.name)"
                        role="menuitem"
                        [disabled]="isDisabled(sub.name)"
                        [attr.tabindex]="-1"
                        [attr.aria-label]="sub.label"
                        [attr.lang]="sub.labelLanguage ?? ''"
                        [title]="getTooltip(sub)"
                        [attr.style]="sub.style ?? null"
                        (mousedown)="$event.preventDefault()"
                        (click)="onDropdownItemClick(sub, $event)"
                      >
                        @if (asDropdown(item).displayMode !== 'text') { <span [innerHTML]="getCachedIcon(sub.icon)"></span> }
                        @if (asDropdown(item).displayMode !== 'icon') { {{ sub.label }} }
                      </button>
                    }
                  </div>
                }
              }
            </div>
          }
        }
      </div>
    }
  `,
})
export class DomternalToolbarComponent implements OnDestroy {
  readonly editor = input.required<Editor>();
  readonly icons = input<IconSet | null>(null);
  readonly layout = input<ToolbarLayoutEntry[]>();

  /** Exposed state signals for template */
  readonly groups = signal<ToolbarGroup[]>([]);
  readonly focusedIndex = signal(0);
  readonly openDropdown = signal<string | null>(null);
  /** Bumped on active state changes to trigger re-evaluation of isActive() */
  readonly activeVersion = signal(0);

  private controller: ToolbarController | null = null;
  private clickOutsideHandler: ((e: Event) => void) | null = null;
  private escapeKeydownHandler: ((e: KeyboardEvent) => void) | null = null;
  private dismissOverlayHandler: (() => void) | null = null;
  private editorEl: HTMLElement | null = null;
  private cleanupFloating: (() => void) | null = null;
  private ngZone = inject(NgZone);
  private elRef = inject<ElementRef<HTMLElement>>(ElementRef);
  private sanitizer = inject(DomSanitizer);

  /** SafeHtml cache - same reference returned for same key, prevents DOM churn */
  private htmlCache = new Map<string, SafeHtml>();

  private readonly dropdownCaret = '<svg class="dm-dropdown-caret" width="10" height="10" viewBox="0 0 10 10"><path d="M2 4l3 3 3-3" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  constructor() {
    effect(() => {
      const editor = this.editor();
      untracked(() => { this.setupController(editor); });
    });
  }

  ngOnDestroy(): void {
    this.destroyController();
  }

  // === Template helpers ===

  isActive(name: string): boolean {
    this.activeVersion(); // subscribe to changes
    return this.controller?.activeMap.get(name) ?? false;
  }

  isDisabled(name: string): boolean {
    this.activeVersion(); // subscribe to changes
    return this.controller?.disabledMap.get(name) ?? false;
  }

  isDropdownActive(dropdown: ToolbarDropdown): boolean {
    if (dropdown.layout === 'grid') return false; // color dropdowns use bar indicator instead
    if (dropdown.dynamicLabel) return false; // label text already communicates state
    this.activeVersion(); // subscribe to changes
    return dropdown.items.some((item: ToolbarButton) => this.controller?.activeMap.get(item.name) ?? false);
  }

  /** Returns trigger innerHTML: dynamic icon and caret. */
  getDropdownTriggerHtml(dropdown: ToolbarDropdown): SafeHtml {
    this.activeVersion(); // subscribe to changes
    if (dropdown.layout === 'grid') {
      return this.getCachedTriggerIcon(dropdown.icon);
    }

    const activeItem = dropdown.items.find((item: ToolbarButton) => this.controller?.activeMap.get(item.name));

    // Non-grid dropdown - show active sub-item's label as text
    if (dropdown.dynamicLabel) {
      if (activeItem) return this.getCachedTriggerLabel(activeItem.label);

      // Try reading CSS property from DOM (inline or computed depending on property)
      if (dropdown.computedStyleProperty) {
        let computed: string | null;
        if (dropdown.computedStyleProperty === 'font-family') {
          // Font-family: read ONLY inline style (explicit mark), not computed (browser default)
          computed = this.getInlineStyleAtCursor(dropdown.computedStyleProperty);
          if (computed) {
            const first = computed.split(',')[0]?.replace(/['"]+/g, '').trim();
            computed = first ?? null;
          }
        } else {
          computed = this.getComputedStyleAtCursor(dropdown.computedStyleProperty);
        }
        if (computed) return this.getCachedTriggerLabel(computed);
      }

      if (dropdown.dynamicLabelFallback) {
        return this.getCachedTriggerLabel(dropdown.dynamicLabelFallback);
      }
      return this.getCachedTriggerLabel(dropdown.icon, true);
    }
    const icon = dropdown.dynamicIcon && activeItem ? activeItem.icon : dropdown.icon;
    return this.getCachedTriggerIcon(icon);
  }

  getDropdownIndicatorColor(dropdown: ToolbarDropdown): string | null {
    if (dropdown.layout !== 'grid') return null;
    this.activeVersion(); // subscribe to changes
    const activeItem = dropdown.items.find((item: ToolbarButton) => this.controller?.activeMap.get(item.name));
    const color = activeItem?.color ?? dropdown.defaultIndicatorColor;
    return typeof color === 'string' && color.trim() ? color : null;
  }

  toolbarLabel(): string {
    this.activeVersion();
    return this.editor().i18n.t(coreMessages.toolbarLabel);
  }

  toolsLabel(): string {
    this.activeVersion();
    return this.editor().i18n.t(coreMessages.toolsGroup);
  }

  toolsLanguage(): string {
    this.activeVersion();
    return this.editor().i18n.resolve(coreMessages.toolsGroup).language;
  }

  uiLanguage(): string {
    this.activeVersion();
    return this.editor().i18n.resolve(coreMessages.toolbarLabel).language;
  }

  getDropdownTriggerText(dropdown: ToolbarDropdown): string | null {
    this.activeVersion();
    if (!dropdown.dynamicLabel || dropdown.layout === 'grid') return null;
    const activeItem = dropdown.items.find((item) => this.controller?.activeMap.get(item.name));
    if (activeItem) return activeItem.label;
    if (dropdown.computedStyleProperty) {
      const computed = dropdown.computedStyleProperty === 'font-family'
        ? this.getInlineStyleAtCursor(dropdown.computedStyleProperty)?.split(',')[0]?.replace(/['"]+/g, '').trim()
        : this.getComputedStyleAtCursor(dropdown.computedStyleProperty);
      if (computed) return computed;
    }
    return dropdown.dynamicLabelFallback ?? null;
  }

  getDropdownTriggerLanguage(dropdown: ToolbarDropdown): string {
    this.activeVersion();
    const activeItem = dropdown.items.find((item) => this.controller?.activeMap.get(item.name));
    if (activeItem) return activeItem.labelLanguage ?? '';
    if (dropdown.computedStyleProperty) {
      const computed = dropdown.computedStyleProperty === 'font-family'
        ? this.getInlineStyleAtCursor(dropdown.computedStyleProperty)
        : this.getComputedStyleAtCursor(dropdown.computedStyleProperty);
      if (computed) return '';
    }
    return dropdown.labelLanguage ?? '';
  }

  /**
   * Returns 'true' when an emitEvent button's panel is open, null otherwise.
   * Maps to [attr.aria-expanded] - null removes the attribute entirely.
   */
  getAriaExpanded(item: ToolbarButton): string | null {
    if (!item.emitEvent) return null;
    this.activeVersion(); // subscribe to changes
    return this.controller?.expandedMap.get(item.name) ? 'true' : null;
  }

  getFlatIndex(name: string): number {
    return this.controller?.getFlatIndex(name) ?? -1;
  }

  getTooltip(item: ToolbarButton): string {
    if (item.shortcut) {
      const parts = item.shortcut.split('-');
      const mapped = parts.map((p: string) => {
        if (p === 'Mod') return isMac ? '\u2318' : 'Ctrl';
        if (p === 'Shift') return isMac ? '\u21E7' : 'Shift';
        if (p === 'Alt') return isMac ? '\u2325' : 'Alt';
        return p.toUpperCase();
      });
      const shortcut = isMac ? mapped.join('') : mapped.join('+');
      return `${item.label} (${shortcut})`;
    }
    return item.label;
  }

  getCachedIcon(name: string): SafeHtml {
    const key = `i:${name}`;
    let cached = this.htmlCache.get(key);
    if (!cached) {
      cached = this.sanitizer.bypassSecurityTrustHtml(this.resolveIconSvg(name));
      this.htmlCache.set(key, cached);
    }
    return cached;
  }

  getCachedTriggerLabel(label: string, isIcon?: boolean): SafeHtml {
    const key = `tl:${String(isIcon)}:${label}`;
    let cached = this.htmlCache.get(key);
    if (!cached) {
      const content = isIcon ? this.resolveIconSvg(label) : escapePresentationText(label);
      cached = this.sanitizer.bypassSecurityTrustHtml(
        `<span class="dm-toolbar-trigger-label">${content}</span>` + this.dropdownCaret,
      );
      this.htmlCache.set(key, cached);
    }
    return cached;
  }

  getCachedTriggerIcon(iconName: string): SafeHtml {
    const key = `t:${iconName}`;
    let cached = this.htmlCache.get(key);
    if (!cached) {
      cached = this.sanitizer.bypassSecurityTrustHtml(this.resolveIconSvg(iconName) + this.dropdownCaret);
      this.htmlCache.set(key, cached);
    }
    return cached;
  }

  getCachedItemContent(iconName: string, label: string, displayMode?: 'icon-text' | 'text' | 'icon'): SafeHtml {
    const mode = displayMode ?? 'icon-text';
    const key = `dc:${iconName}:${label}:${mode}`;
    let cached = this.htmlCache.get(key);
    if (!cached) {
      let html: string;
      if (mode === 'text') {
        html = escapePresentationText(label);
      } else if (mode === 'icon') {
        html = this.resolveIconSvg(iconName);
      } else {
        html = this.resolveIconSvg(iconName) + ' ' + escapePresentationText(label);
      }
      cached = this.sanitizer.bypassSecurityTrustHtml(html);
      this.htmlCache.set(key, cached);
    }
    return cached;
  }

  protected commandName(item: ToolbarButton): string | null {
    return typeof item.command === 'string' ? item.command : null;
  }

  asButton(item: ToolbarItem): ToolbarButton {
    return item as ToolbarButton;
  }

  asDropdown(item: ToolbarItem): ToolbarDropdown {
    return item as ToolbarDropdown;
  }

  getGridStyle(dropdown: ToolbarDropdown): string {
    return `--dm-palette-columns: ${String(dropdown.gridColumns ?? 10)}`;
  }

  // === Event handlers ===

  onButtonClick(item: ToolbarButton, event?: MouseEvent): void {
    // Close any open dropdown when clicking a regular button
    if (this.openDropdown()) {
      this.cleanupFloating?.();
      this.cleanupFloating = null;
      this.controller?.closeDropdown();
      this.syncState();
    }

    if (item.emitEvent) {
      const anchor = event?.currentTarget as HTMLElement | undefined;
      // emitEvent is a dynamic string; cast needed to bypass strict EventEmitter<EditorEvents> typing
      (this.editor().emit as (e: string, d: unknown) => void)(item.emitEvent, { anchorElement: anchor });
      return;
    }
    this.controller?.executeCommand(item);

    // If the button was activated via keyboard (Enter/Space on a focused
    // toolbar button), refocus the editor so the browser renders the
    // ::selection highlight for the still-active range.
    // Keyboard-triggered click events have detail === 0.
    // Always refocus editor after executing a command via toolbar button.
    // Mouse clicks already keep focus via mousedown.preventDefault();
    // keyboard activations (Enter/Space) need explicit refocus.
    refocusEditorAfterCommand(this.editor().view);
  }

  onDropdownToggle(dropdown: ToolbarDropdown): void {
    this.cleanupFloating?.();
    this.cleanupFloating = null;
    this.controller?.toggleDropdown(dropdown.name);
    this.syncState();

    // Position the panel after Angular renders it (tracks resize, not scroll)
    if (this.openDropdown()) {
      requestAnimationFrame(() => {
        const trigger = this.elRef.nativeElement.querySelector<HTMLElement>(
          `[aria-expanded="true"]`,
        );
        const panel = trigger?.parentElement?.querySelector<HTMLElement>(
          '.dm-toolbar-dropdown-panel',
        );
        if (trigger && panel) {
          // List dropdowns align to trigger's left edge; grid/picker dropdowns center
          const placement = dropdown.layout === 'grid' ? 'bottom' : 'bottom-start';
          this.cleanupFloating = positionFloatingOnce(trigger, panel, {
            placement,
            offsetValue: 4,
          });
        }
      });
    }
  }

  onDropdownItemClick(item: ToolbarButton, event?: Event): void {
    // For emitEvent items, use the dropdown trigger as anchor (sub-item gets removed when dropdown closes)
    let anchor: HTMLElement | undefined;
    if (item.emitEvent && event?.currentTarget) {
      const wrapper = (event.currentTarget as HTMLElement).closest('.dm-toolbar-dropdown-wrapper');
      anchor = wrapper?.querySelector('.dm-toolbar-dropdown-trigger') as HTMLElement | undefined;
    }
    this.cleanupFloating?.();
    this.cleanupFloating = null;
    this.controller?.closeDropdown();
    if (item.emitEvent) {
      (this.editor().emit as (e: string, d: unknown) => void)(item.emitEvent, { anchorElement: anchor });
    } else {
      this.controller?.executeCommand(item);
    }

    // Refocus editor so ::selection highlight stays visible
    refocusEditorAfterCommand(this.editor().view);
  }

  onButtonFocus(name: string): void {
    const index = this.controller?.getFlatIndex(name) ?? -1;
    if (index >= 0) {
      this.controller?.setFocusedIndex(index);
    }
  }

  onKeydown(event: KeyboardEvent): void {
    const controller = this.controller;
    if (!controller || event.defaultPrevented || event.isComposing) return;

    const open = controller.openDropdown;
    switch (event.key) {
      case 'ArrowRight':
      case 'ArrowLeft':
        event.preventDefault();
        if (open) this.closeMenu();
        if (event.key === 'ArrowRight') controller.navigateNext();
        else controller.navigatePrev();
        this.focusCurrentButton();
        break;
      case 'Home':
      case 'End':
        event.preventDefault();
        if (open) {
          this.focusDropdownItem(event.key === 'Home' ? 1 : -1, true);
        } else {
          if (event.key === 'Home') controller.navigateFirst();
          else controller.navigateLast();
          this.focusCurrentButton();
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
          this.focusDropdownItem(direction);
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
              this.focusDropdownItem(direction, true);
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
          this.closeMenu();
          this.focusCurrentButton();
        }
        break;
    }
  }

  // === Private ===

  private closeMenu(): void {
    this.cleanupFloating?.();
    this.cleanupFloating = null;
    this.controller?.closeDropdown();
    this.syncState();
  }

  private focusDropdownItem(direction: 1 | -1, edge = false): void {
    const panel = this.elRef.nativeElement.querySelector<HTMLElement>('.dm-toolbar-dropdown-panel');
    if (!panel) return;
    const items = Array.from(panel.querySelectorAll<HTMLElement>('[role="menuitem"]:enabled'));
    if (!items.length) return;
    const idx = edge ? -1 : items.findIndex(item => item.matches(':focus'));
    const next = idx === -1
      ? (direction > 0 ? 0 : items.length - 1)
      : (idx + direction + items.length) % items.length;
    items[next]?.focus();
  }

  private resolveIconSvg(name: string): string {
    const customIcons = this.icons();
    if (customIcons) {
      return customIcons[name] ?? '';
    }
    return defaultIcons[name] ?? '';
  }

  private setupController(editor: Editor): void {
    this.destroyController();

    this.controller = new ToolbarController(
      editor as unknown as ToolbarControllerEditor,
      () => { this.ngZone.run(() => { this.syncState(); }); },
      this.layout(),
    );
    this.controller.subscribe();
    this.syncState();

    // Click outside to close dropdown
    this.clickOutsideHandler = (e: Event) => {
      if (this.openDropdown() && !e.composedPath().includes(this.elRef.nativeElement)) {
        this.cleanupFloating?.();
        this.cleanupFloating = null;
        this.controller?.closeDropdown();
        this.ngZone.run(() => { this.syncState(); });
      }
    };
    document.addEventListener('mousedown', this.clickOutsideHandler);

    // Escape from anywhere: opening a dropdown with the mouse leaves focus
    // outside the toolbar, so the host keydown handler never sees the key.
    // Focus stays put, since the caret is usually still in the editor.
    this.escapeKeydownHandler = (e: KeyboardEvent) => {
      if (!this.openDropdown()) return;
      if (e.key !== 'Escape') return;
      // Focus inside the toolbar belongs to the host handler, which also
      // restores focus. Not defaultPrevented: ProseMirror prevents Escape
      // first whenever the caret is in the editor.
      if (this.elRef.nativeElement.contains(document.activeElement)) return;
      this.cleanupFloating?.();
      this.cleanupFloating = null;
      this.controller?.closeDropdown();
      this.ngZone.run(() => { this.syncState(); });
      e.preventDefault();
    };
    document.addEventListener('keydown', this.escapeKeydownHandler);

    // Listen for dismiss-overlays (e.g. table handle clicks that stopPropagation on mousedown)
    this.editorEl = editor.view.dom.closest('.dm-editor');
    if (this.editorEl) {
      this.dismissOverlayHandler = () => {
        if (this.openDropdown()) {
          this.cleanupFloating?.();
          this.cleanupFloating = null;
          this.controller?.closeDropdown();
          this.ngZone.run(() => { this.syncState(); });
        }
      };
      this.editorEl.addEventListener('dm:dismiss-overlays', this.dismissOverlayHandler);
    }
  }

  private destroyController(): void {
    this.cleanupFloating?.();
    this.cleanupFloating = null;
    if (this.clickOutsideHandler) {
      document.removeEventListener('mousedown', this.clickOutsideHandler);
      this.clickOutsideHandler = null;
    }
    if (this.escapeKeydownHandler) {
      document.removeEventListener('keydown', this.escapeKeydownHandler);
      this.escapeKeydownHandler = null;
    }
    if (this.dismissOverlayHandler && this.editorEl) {
      this.editorEl.removeEventListener('dm:dismiss-overlays', this.dismissOverlayHandler);
      this.dismissOverlayHandler = null;
      this.editorEl = null;
    }
    if (this.controller) {
      this.controller.destroy();
      this.controller = null;
    }
  }

  private syncState(): void {
    if (!this.controller) return;

    // Only update groups if they actually changed (initial build or rebuild)
    const controllerGroups = this.controller.groups;
    if (this.groups() !== controllerGroups) {
      this.groups.set(controllerGroups);
    }

    this.focusedIndex.set(this.controller.focusedIndex);
    this.openDropdown.set(this.controller.openDropdown);

    // Bump version to trigger isActive() re-evaluation without creating new objects
    this.activeVersion.update(v => v + 1);
  }

  private getComputedStyleAtCursor(prop: string): string | null {
    try {
      const { from } = this.editor().state.selection;
      const resolved = this.editor().view.domAtPos(from);
      const el = resolved.node instanceof HTMLElement
        ? resolved.node
        : resolved.node.parentElement;
      if (!el) return null;
      // Prefer inline style (explicit mark) over computed style (inherited from heading, etc.)
      return el.style.getPropertyValue(prop)
        || window.getComputedStyle(el).getPropertyValue(prop)
        || null;
    } catch {
      return null;
    }
  }

  /** Read only inline style - no computed fallback (used for font-family). */
  private getInlineStyleAtCursor(prop: string): string | null {
    try {
      const { from } = this.editor().state.selection;
      const resolved = this.editor().view.domAtPos(from);
      const el = resolved.node instanceof HTMLElement
        ? resolved.node
        : resolved.node.parentElement;
      if (!el) return null;
      return el.style.getPropertyValue(prop) || null;
    } catch {
      return null;
    }
  }

  private focusCurrentButton(): void {
    const idx = this.controller?.focusedIndex ?? 0;
    const buttons = this.elRef.nativeElement.querySelectorAll<HTMLButtonElement>(
      '.dm-toolbar-button'
    );
    buttons[idx]?.focus();
  }
}
