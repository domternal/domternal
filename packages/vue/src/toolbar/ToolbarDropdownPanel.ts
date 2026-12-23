import { defineComponent, h } from 'vue';
import type { PropType, VNode } from 'vue';
import type { ToolbarButton, ToolbarDropdown } from '@domternal/core';
import { useTooltip } from './useTooltip.js';

export const ToolbarDropdownPanel = defineComponent({
  name: 'ToolbarDropdownPanel',
  props: {
    dropdown: { type: Object as PropType<ToolbarDropdown>, required: true },
    isActive: { type: Function as PropType<(name: string) => boolean>, required: true },
    isDisabled: { type: Function as PropType<(name: string) => boolean>, required: true },
    getCachedIcon: {
      type: Function as PropType<(icon: string) => string>,
      required: true,
    },
  },
  emits: ['itemClick'],
  setup(props, { emit }) {
    const { getTooltip } = useTooltip();
    return () => {
      const { dropdown, isActive, getCachedIcon } = props;

      if (dropdown.layout === 'grid') {
        return h(
          'div',
          {
            class: 'dm-toolbar-dropdown-panel dm-color-palette',
            role: 'menu',
            'aria-label': dropdown.label,
            lang: dropdown.labelLanguage ?? '',
            style: { '--dm-palette-columns': String(dropdown.gridColumns ?? 10) },
          },
          dropdown.items.map((sub: ToolbarButton) =>
            sub.color
              ? h('button', {
                  key: sub.name,
                  type: 'button',
                  class: ['dm-color-swatch', isActive(sub.name) && 'dm-color-swatch--active'],
                  role: 'menuitem',
                  disabled: props.isDisabled(sub.name),
                  tabindex: -1,
                  'aria-label': sub.label,
                  lang: sub.labelLanguage ?? '',
                  title: getTooltip(sub),
                  style: { backgroundColor: sub.color },
                  onMousedown: (e: MouseEvent) => { e.preventDefault(); },
                  onClick: (e: MouseEvent) => { emit('itemClick', sub, e); },
                })
              : h('button', {
                  key: sub.name,
                  type: 'button',
                  class: 'dm-color-palette-reset',
                  role: 'menuitem',
                  disabled: props.isDisabled(sub.name),
                  tabindex: -1,
                  'aria-label': sub.label,
                  lang: sub.labelLanguage ?? '',
                  title: getTooltip(sub),
                  onMousedown: (e: MouseEvent) => { e.preventDefault(); },
                  onClick: (e: MouseEvent) => { emit('itemClick', sub, e); },
                }, [
                  h('span', { style: { display: 'contents' }, 'aria-hidden': 'true', innerHTML: getCachedIcon(sub.icon) }),
                  ' ', sub.label,
                ]),
          ),
        );
      }

      return h(
        'div',
        {
          class: 'dm-toolbar-dropdown-panel',
          role: 'menu',
          'aria-label': dropdown.label,
          lang: dropdown.labelLanguage ?? '',
          'data-display-mode': dropdown.displayMode ?? null,
        },
        dropdown.items.map((sub: ToolbarButton) =>
          h('button', {
            key: sub.name,
            type: 'button',
            class: ['dm-toolbar-dropdown-item', isActive(sub.name) && 'dm-toolbar-dropdown-item--active'],
            role: 'menuitem',
            disabled: props.isDisabled(sub.name),
            tabindex: -1,
            'aria-label': sub.label,
            lang: sub.labelLanguage ?? '',
            title: getTooltip(sub),
            onVnodeMounted: (vnode: VNode) => {
              if (sub.style && vnode.el) (vnode.el as HTMLElement).setAttribute('style', sub.style);
            },
            onMousedown: (e: MouseEvent) => { e.preventDefault(); },
            onClick: (e: MouseEvent) => { emit('itemClick', sub, e); },
          }, [
            dropdown.displayMode !== 'text'
              ? h('span', { style: { display: 'contents' }, 'aria-hidden': 'true', innerHTML: getCachedIcon(sub.icon) })
              : null,
            dropdown.displayMode !== 'icon' ? (dropdown.displayMode === 'text' ? sub.label : ' ' + sub.label) : null,
          ]),
        ),
      );
    };
  },
});
