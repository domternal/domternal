import { ApplicationRef, createComponent, type EnvironmentInjector, type InputSignal, type Type } from '@angular/core';
import type { BlockViewProps, BlockViewRenderer } from '@domternal/core';

/** Mount a component with a public view input in the application's injector. */
export function AngularBlockView<Attrs extends object>(
  component: Type<{ view: BlockViewProps<Attrs> | InputSignal<BlockViewProps<Attrs>> }>,
  environmentInjector: EnvironmentInjector,
): BlockViewRenderer<Attrs> {
  return (host, initial) => {
    const app = environmentInjector.get(ApplicationRef);
    const ref = createComponent(component, { environmentInjector, hostElement: host });
    const update = (view: BlockViewProps<Attrs>): void => {
      ref.setInput('view', view);
      ref.changeDetectorRef.detectChanges();
    };
    try {
      app.attachView(ref.hostView);
      update(initial);
    } catch (error) {
      ref.destroy();
      throw error;
    }
    return { update, destroy() { ref.destroy(); } };
  };
}
