import { useCallback } from 'react';
import type { ToolbarController } from '@domternal/core';

export function useKeyboardNav(
  controllerRef: React.RefObject<ToolbarController | null>,
  toolbarRef: React.RefObject<HTMLDivElement | null>,
  closeDropdown: () => void,
): {
  onKeyDown: (event: React.KeyboardEvent) => void;
  focusCurrentButton: () => void;
} {
  const focusCurrentButton = useCallback((): void => {
    const idx = controllerRef.current?.focusedIndex ?? 0;
    const buttons = toolbarRef.current?.querySelectorAll<HTMLButtonElement>('.dm-toolbar-button');
    buttons?.[idx]?.focus();
  }, [controllerRef, toolbarRef]);

  const focusDropdownItem = useCallback((direction: 1 | -1, edge = false): void => {
    const panel = toolbarRef.current?.querySelector<HTMLElement>('.dm-toolbar-dropdown-panel');
    if (!panel) return;
    const items = Array.from(panel.querySelectorAll<HTMLElement>('[role="menuitem"]:enabled'));
    if (!items.length) return;
    const idx = edge ? -1 : items.findIndex(item => item.matches(':focus'));
    const next = idx === -1
      ? (direction > 0 ? 0 : items.length - 1)
      : (idx + direction + items.length) % items.length;
    items[next]?.focus();
  }, [toolbarRef]);

  const onKeyDown = useCallback((event: React.KeyboardEvent): void => {
    const controller = controllerRef.current;
    if (!controller || event.defaultPrevented || event.nativeEvent.isComposing) return;

    const open = controller.openDropdown;
    switch (event.key) {
      case 'ArrowRight':
      case 'ArrowLeft':
        event.preventDefault();
        if (open) closeDropdown();
        if (event.key === 'ArrowRight') controller.navigateNext();
        else controller.navigatePrev();
        focusCurrentButton();
        break;
      case 'Home':
      case 'End':
        event.preventDefault();
        if (open) {
          focusDropdownItem(event.key === 'Home' ? 1 : -1, true);
        } else {
          if (event.key === 'Home') controller.navigateFirst();
          else controller.navigateLast();
          focusCurrentButton();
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
          focusDropdownItem(direction);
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
              focusDropdownItem(direction, true);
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
          closeDropdown();
          focusCurrentButton();
        }
        break;
    }
  }, [closeDropdown, focusCurrentButton, focusDropdownItem, controllerRef]);

  return { onKeyDown, focusCurrentButton };
}
