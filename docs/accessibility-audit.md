# Editor keyboard audit

The review covers the default toolbar in Angular, React, Vue and Vanilla. It checks DOM semantics and keyboard behavior. Screen reader announcements and visual contrast still need manual verification.

| Area | Finding and change | Regression coverage |
| --- | --- | --- |
| Toolbar | A disabled command could own the only Tab stop. The controller now skips disabled buttons and fully disabled dropdowns, restores a stop when commands become available and synchronizes direct focus. | `packages/core/src/ToolbarController.test.ts` |
| Dropdowns | Menus lacked names and unavailable items still looked actionable. List and color menus use the localized trigger label and native button availability. | `packages/react/src/tutorialMenuRendering.test.tsx` |
| Keyboard | Home and End escaped the menu, Arrow Up could not open it and Tab could leave it open. Enter, Space and Arrow Down open at the first available item. Arrow Up opens at the last. Up and Down wrap, Home and End stay inside, Left and Right resume toolbar navigation, Escape returns to the trigger and Tab leaves. | `e2e/toolbar-dropdown-dismiss.spec.ts` across the four demos |

## Manual checks before release

1. With VoiceOver and Safari or NVDA and Firefox, enter a toolbar using Tab. Confirm that the name, expanded state, active formatting and available menu commands are announced after changing languages.
2. Try a read-only document, a code block and a text selection. Confirm that disabled commands never receive keyboard focus and that applying formatting preserves the selection.
3. Check focus visibility at 200% zoom, in forced colors and with a wrapped toolbar. Check both directions of Tab and confirm that scrolling a long palette leaves the focused swatch visible.

Custom renderers, floating toolbars, assistive touch input and individual extension dialogs need separate review.
