import '@angular/compiler';
import { ApplicationRef, Component, EnvironmentInjector, provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { BrowserTestingModule, platformBrowserTesting } from '@angular/platform-browser/testing';
import { expect, it } from 'vitest';
import { defineBlock, Editor, StarterKit, type BlockViewProps } from '@domternal/core';
import { AngularBlockView } from './angular-block-view.js';

try { TestBed.initTestEnvironment(BrowserTestingModule, platformBrowserTesting()); } catch { /* shared environment */ }

class Toggle {
  view!: BlockViewProps<{ done: boolean }>;
}
Component({
  selector: 'task-toggle', standalone: true, inputs: ['view'],
  template: `<button [disabled]="!view.editable" (click)="view.updateAttributes({done: true})">
    {{view.attrs.done ? 'Done' : 'Complete'}}
  </button>`,
})(Toggle);

it('updates Angular control inputs and detaches the component on block removal', () => {
  TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
  const app = TestBed.inject(ApplicationRef);
  const views = app.viewCount;
  const view = AngularBlockView(Toggle, TestBed.inject(EnvironmentInjector));
  const task = defineBlock({ name: 'notice', attributes: { done: false }, view });
  const editor = new Editor({ extensions: [StarterKit, task], content: '<div data-dm-block="notice">Body</div>' });
  try {
    const button = editor.view.dom.querySelector('button')!;
    expect(app.viewCount).toBe(views + 1);
    expect(button.textContent.trim()).toBe('Complete');
    button.click();
    expect(button.textContent.trim()).toBe('Done');
    expect(editor.state.doc.firstChild?.textContent).toBe('Body');
    editor.setEditable(false);
    expect(button.disabled).toBe(true);
    editor.setContent('<p>After</p>');
    expect(app.viewCount).toBe(views);
  } finally {
    editor.destroy();
    TestBed.resetTestingModule();
  }
});
