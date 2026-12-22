# Custom blocks in Domternal 2.x

Use `defineBlock` for a block with editable text or nested blocks and an
optional row of controls. Core owns the editable body and serializes the same
document in all four integrations. The controls are outside the editable region.
Use matching builds of Core and the wrapper that include this API.

## A shared review block

```ts
// review.ts
import { defineBlock, type BlockViewProps, type BlockViewRenderer } from '@domternal/core';

export interface Review {
  approved: boolean;
}

export type ReviewView = BlockViewProps<Review>;
export type ReviewRenderer = BlockViewRenderer<Review>;

export function review(view?: ReviewRenderer) {
  return defineBlock<Review>({
    name: 'review',
    attributes: { approved: false },
    ...(view ? { view } : {}),
  });
}
```

Add `review(controls)` to the editor's `extensions` once. The examples below
define `controls` for each integration. Start with
`<div data-dm-block="review">Draft</div><p>After</p>`, or insert the following
JSON with `editor.commands.insertContent`.

```json
{ "type": "review", "attrs": { "approved": false }, "content": [{ "type": "text", "text": "Draft" }] }
```

The example uses a native button, a stable accessible name, a pressed state
and a disabled state. Space and Enter work without custom keyboard handlers.
The example flag is document content. Any application approval policy needs
its own authorization and trusted record of decisions.

### Vanilla

The mount function is the adapter. Keep listeners independent per occurrence.
Use `textContent` when displaying user-provided strings.

```ts
import type { ReviewRenderer, ReviewView } from './review';

const controls: ReviewRenderer = (host, initial) => {
  const button = host.appendChild(document.createElement('button'));
  button.type = 'button';
  button.textContent = 'Approved';
  const update = (view: ReviewView) => {
    button.disabled = !view.editable;
    button.setAttribute('aria-pressed', String(view.attrs.approved));
    button.onclick = () => view.updateAttributes({ approved: !view.attrs.approved });
  };
  update(initial);
  return { update, destroy() { button.onclick = null; } };
};
```

### React

```tsx
import { ReactBlockView } from '@domternal/react';
import type { ReviewView } from './review';

const controls = ReactBlockView(function Approval({ view }: { view: ReviewView }) {
  return <button type="button" disabled={!view.editable} aria-pressed={view.attrs.approved}
    onClick={() => view.updateAttributes({ approved: !view.attrs.approved })}>Approved</button>;
});
```

This separate React root supplies Domternal's editor context. Pass additional
application dependencies explicitly or wrap the control in its own providers.

### Vue

```ts
import { defineComponent, h, type PropType } from 'vue';
import { VueBlockView } from '@domternal/vue';
import type { Review, ReviewView } from './review';

const controls = VueBlockView<Review>(defineComponent({
  props: { view: { type: Object as PropType<ReviewView>, required: true } },
  setup(props) {
    return () => h('button', {
      type: 'button',
      disabled: !props.view.editable,
      'aria-pressed': String(props.view.attrs.approved),
      onClick: () => props.view.updateAttributes({ approved: !props.view.attrs.approved }),
    }, 'Approved');
  },
}));
```

The Vue wrapper forwards the owner's app context. Read the latest `props.view`
on each render to reflect a change of state.

### Angular

```ts
import { Component, EnvironmentInjector, inject, input } from '@angular/core';
import { AngularBlockView } from '@domternal/angular';
import type { ReviewView } from './review';

@Component({
  selector: 'review-approval',
  standalone: true,
  template: `<button type="button" [disabled]="!view().editable"
    [attr.aria-pressed]="view().attrs.approved"
    (click)="view().updateAttributes({ approved: !view().attrs.approved })">Approved</button>`,
})
class Approval {
  readonly view = input.required<ReviewView>();
}

// Call from a component field initializer or another injection context.
export function reviewControls() {
  return AngularBlockView(Approval, inject(EnvironmentInjector));
}
```

Use `readonly extensions = [review(reviewControls())]` in the owning component.
The adapter supplies the `view` input and releases the component when the
block disappears.

## Behavior and limits

- Attribute keys use camelCase. Defaults are strings, finite numbers or
  booleans. Core writes them as `data-dm-attr-*` values. It ignores undeclared
  markup attributes and uses declared defaults for invalid numbers or booleans.
- The default body is `inline*`. Use `content: 'block+'` for nested blocks and
  include a paragraph node in the schema. For other markup, inline atoms or
  free placement of the content slot, use `Node.create` with `addNodeView`.
- Read `view.selected` for a node selection and `view.getPos()` when you need
  the current document position. The editor can move a block between calls.
  `updateAttributes` and `deleteNode` use the current position. They return
  false for a locked editor, a disposed view or a transaction filter veto.
  Attribute updates also reject unknown keys and invalid primitive types.
- Scope asynchronous work to the view's lifetime. Cancel subscriptions and
  pending work at unmount. If one editor switches files, check the application's
  document identity before applying an asynchronous result.
- Use `review()` without a renderer on the server. HTML and JSON include
  content and attributes only. A custom block needs its own mapping for
  specialized export formats.
