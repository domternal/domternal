import { Fragment, useCallback, type ReactNode } from 'react';
import type {
  Editor,
  IconSet,
  ToolbarButton as ToolbarButtonType,
  ToolbarItem,
  ToolbarLayoutEntry,
} from '@domternal/core';
import { coreMessages, refocusEditorAfterCommand } from '@domternal/core';
import { useCurrentEditor } from '../EditorContext.js';
import { useToolbarController } from './useToolbarController.js';
import { useToolbarIcons } from './useToolbarIcons.js';
import { useTooltip } from './useTooltip.js';
import { useKeyboardNav } from './useKeyboardNav.js';
import { getComputedStyleAtCursor, getInlineStyleAtCursor } from './useComputedStyle.js';
import { ToolbarButton } from './ToolbarButton.js';
import { ToolbarDropdown } from './ToolbarDropdown.js';

export interface DomternalToolbarProps {
  /** The editor instance. If omitted, uses EditorProvider context. */
  editor?: Editor;
  /** Custom icon set. When provided, only these icons are used (no defaultIcons fallback). */
  icons?: IconSet;
  /** Custom toolbar layout. */
  layout?: ToolbarLayoutEntry[];
}

export function DomternalToolbar({ editor: editorProp, icons, layout }: DomternalToolbarProps): ReactNode {
  const { editor: contextEditor } = useCurrentEditor();
  const editor = editorProp ?? contextEditor;

  const {
    controller: controllerRef,
    groups,
    focusedIndex,
    openDropdown,
    activeVersion,
    toolbarRef,
    isActive,
    isDisabled,
    isDropdownActive,
    getAriaExpanded,
    getFlatIndex,
    handleDropdownToggle,
    closeDropdown,
  } = useToolbarController(editor, layout);

  const {
    getCachedIcon,
  } = useToolbarIcons(icons);

  const { getTooltip } = useTooltip();
  const { onKeyDown } = useKeyboardNav(controllerRef, toolbarRef, closeDropdown);

  const onButtonClick = useCallback((item: ToolbarButtonType, event: React.MouseEvent): void => {
    if (!editor) return;

    // Close any open dropdown first
    if (controllerRef.current?.openDropdown) {
      closeDropdown();
    }

    if (item.emitEvent) {
      const anchor = event.currentTarget as HTMLElement;
      (editor.emit as (e: string, d: unknown) => void)(item.emitEvent, { anchorElement: anchor });
      return;
    }
    controllerRef.current?.executeCommand(item);

    // Always refocus editor after executing a command via toolbar button.
    // Mouse clicks already keep focus via mousedown.preventDefault();
    // keyboard activations (Enter/Space) need explicit refocus.
    refocusEditorAfterCommand(editor.view);
  }, [editor, closeDropdown, controllerRef]);

  const onDropdownItemClick = useCallback((item: ToolbarButtonType, event: React.MouseEvent): void => {
    if (!editor) return;

    let anchor: HTMLElement | undefined;
    if (item.emitEvent) {
      const wrapper = (event.currentTarget as HTMLElement).closest('.dm-toolbar-dropdown-wrapper');
      anchor = wrapper?.querySelector<HTMLElement>('.dm-toolbar-dropdown-trigger') ?? undefined;
    }

    closeDropdown();

    if (item.emitEvent) {
      (editor.emit as (e: string, d: unknown) => void)(item.emitEvent, { anchorElement: anchor });
    } else {
      controllerRef.current?.executeCommand(item);
    }

    // Refocus editor so ::selection highlight stays visible
    refocusEditorAfterCommand(editor.view);
  }, [editor, closeDropdown, controllerRef]);

  const onButtonFocus = useCallback((name: string): void => {
    const index = controllerRef.current?.getFlatIndex(name) ?? -1;
    if (index >= 0) {
      controllerRef.current?.setFocusedIndex(index);
    }
  }, [controllerRef]);

  // Force re-read of activeVersion in render to subscribe to state changes
  void activeVersion;

  if (!editor) return null;
  const toolbarLabel = editor.i18n.resolve(coreMessages.toolbarLabel);
  const toolsGroup = editor.i18n.resolve(coreMessages.toolsGroup);

  return (
    <div
      ref={toolbarRef}
      className="dm-toolbar"
      role="toolbar"
      aria-label={toolbarLabel.text}
      lang={toolbarLabel.language}
      data-dm-editor-ui=""
      onKeyDown={onKeyDown}
    >
      {groups.map((group, gi) => (
        <Fragment key={group.name}>
          {gi > 0 && <div className="dm-toolbar-separator" role="separator" />}
          <div className="dm-toolbar-group" role="group" aria-label={group.label ?? (group.name || toolsGroup.text)} lang={group.labelLanguage ?? (group.name ? '' : toolsGroup.language)}>
          {group.items.map((item: ToolbarItem) => {
            if (item.type === 'button') {
              const btn = item;
              return (
                <ToolbarButton
                  key={btn.name}
                  item={btn}
                  isActive={isActive(btn.name)}
                  isDisabled={isDisabled(btn.name)}
                  tabIndex={getFlatIndex(btn.name) === focusedIndex ? 0 : -1}
                  tooltip={getTooltip(btn)}
                  iconHtml={getCachedIcon(btn.icon)}
                  ariaExpanded={getAriaExpanded(btn)}
                  onClick={onButtonClick}
                  onFocus={onButtonFocus}
                />
              );
            }
            if (item.type === 'dropdown') {
              const dd = item;
              const activeItem = dd.items.find((sub: ToolbarButtonType) => controllerRef.current?.activeMap.get(sub.name));

              // Handle dynamic label with computed style
              let computedLabel: string | undefined;
              if (dd.dynamicLabel && !activeItem && dd.computedStyleProperty) {
                let computed: string | null;
                if (dd.computedStyleProperty === 'font-family') {
                  computed = getInlineStyleAtCursor(editor, dd.computedStyleProperty);
                  if (computed) {
                    const first = computed.split(',')[0]?.replace(/['"]+/g, '').trim();
                    computed = first ?? null;
                  }
                } else {
                  computed = getComputedStyleAtCursor(editor, dd.computedStyleProperty);
                }
                if (computed) {
                  // Re-generate trigger with computed value
                  computedLabel = computed;
                }
              }

              return (
                <ToolbarDropdown
                  key={dd.name}
                  dropdown={dd}
                  isOpen={openDropdown === dd.name}
                  isActive={isActive}
                  isItemDisabled={isDisabled}
                  isDropdownActive={isDropdownActive(dd)}
                  isDisabled={isDisabled(dd.name)}
                  tabIndex={getFlatIndex(dd.name) === focusedIndex ? 0 : -1}
                  activeItem={activeItem}
                  computedLabel={computedLabel}
                  getCachedIcon={getCachedIcon}
                  onToggle={handleDropdownToggle}
                  onItemClick={onDropdownItemClick}
                  onFocus={onButtonFocus}
                />
              );
            }
            return null;
          })}
          </div>
        </Fragment>
      ))}
    </div>
  );
}
