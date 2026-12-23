import type { Ref } from 'vue';
import type { ToolbarController } from '@domternal/core';

export function useKeyboardNav(
  controllerRef: { readonly current: ToolbarController | null },
  toolbarRef: Ref<HTMLDivElement | undefined>,
  closeDropdown: () => void,
): {
  onKeyDown: (event: KeyboardEvent) => void;
  focusCurrentButton: () => void;
} {
  function focusCurrentButton(): void {
    const buttons = toolbarRef.value?.querySelectorAll<HTMLElement>('.dm-toolbar-button');
    const controller = controllerRef.current;
    if (buttons && controller) {
      const btn = buttons[controller.focusedIndex];
      btn?.focus();
    }
  }

  function focusDropdownItem(direction: 1 | -1, edge = false): void {
    const panel = toolbarRef.value?.querySelector<HTMLElement>('.dm-toolbar-dropdown-panel');
    if (!panel) return;
    const items = Array.from(panel.querySelectorAll<HTMLElement>('[role="menuitem"]:enabled'));
    if (!items.length) return;
    const idx = edge ? -1 : items.findIndex(item => item.matches(':focus'));
    const next = idx === -1
      ? (direction > 0 ? 0 : items.length - 1)
      : (idx + direction + items.length) % items.length;
    items[next]?.focus();
  }

  function onKeyDown(event: KeyboardEvent): void {
    const controller = controllerRef.current;
    if (!controller || event.defaultPrevented || event.isComposing) return;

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
  }

  return { onKeyDown, focusCurrentButton };
}
