import { afterEach, describe, expect, it } from 'vitest';
import { Document, Editor, History, Paragraph, Text } from '@domternal/core';
import { NodeSelection } from '@domternal/pm/state';
import { Image } from './Image.js';

const editors: Editor[] = [];

function mount(inline = true, enableTransforms = false): Editor {
  const instance = new Editor({
    element: document.createElement('div'),
    extensions: [Document, Paragraph, Text, History, Image.configure({ inline, enableTransforms })],
    content: '<p>Brand</p>',
  });
  editors.push(instance);
  return instance;
}

afterEach(() => { editors.splice(0).forEach(editor => { editor.destroy(); }); });

describe('inline image vertical alignment', () => {
  it.each([
    ['top', 'text-top'], ['middle', 'middle'], ['bottom', 'text-bottom'], ['baseline', 'baseline'],
  ] as const)('renders %s in the editor and serialized HTML', (verticalAlign, css) => {
    const editor = mount();
    expect(editor.commands.setImage({ src: '/brand.png', width: '36', verticalAlign })).toBe(true);
    const wrapper = editor.view.dom.querySelector<HTMLElement>('.dm-image-resizable');
    expect(wrapper?.style.verticalAlign).toBe(css);
    const html = editor.getHTML();
    expect(html).toContain('vertical-align: ' + css);
    editor.commands.setContent(html);
    expect(editor.state.doc.nodeAt(1)?.attrs).toMatchObject({ verticalAlign, float: 'none', width: '36' });
    editor.commands.setContent('<p><img src="/brand.png" style="vertical-align:' + css + '">Brand</p>');
    expect(editor.state.doc.nodeAt(1)?.attrs['verticalAlign']).toBe(verticalAlign);
  });

  it('updates the selection in place, returns it to the line and undoes the entire placement change', () => {
    const editor = mount();
    editor.commands.setContent('<p><img src="/brand.png" style="float:left">Brand</p>');
    expect(editor.can().setImageVerticalAlign('middle')).toBe(false);
    editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, 1)));
    const before = editor.getJSON();
    expect(editor.can().setImageVerticalAlign('middle')).toBe(true);
    expect(editor.getJSON()).toEqual(before);
    expect(editor.commands.setImageVerticalAlign('middle')).toBe(true);
    expect(editor.state.selection).toBeInstanceOf(NodeSelection);
    expect(editor.state.doc.nodeAt(1)?.attrs).toMatchObject({ verticalAlign: 'middle', float: 'none' });
    expect(editor.commands.undo()).toBe(true);
    expect(editor.getJSON()).toEqual(before);
    expect(editor.commands.redo()).toBe(true);
    expect(editor.view.dom.querySelector<HTMLElement>('.dm-image-resizable')?.style.verticalAlign).toBe('middle');
  });

  it('positions the transformed viewport and preserves the setting through HTML', () => {
    const editor = mount(true, true);
    editor.commands.setImage({ src: '/brand.png', verticalAlign: 'top',
      imageTransform: { naturalWidth: 120, naturalHeight: 120, rotation: 90 } });
    const holder = document.createElement('div');
    holder.innerHTML = editor.getHTML();
    expect(holder.querySelector<HTMLElement>('[data-dm-image-viewport]')?.style.verticalAlign).toBe('text-top');
    editor.commands.setContent(holder.innerHTML);
    expect(editor.state.doc.nodeAt(1)?.attrs['verticalAlign']).toBe('top');
  });

  it('keeps unspecified placement and ignores unsafe CSS values', () => {
    const editor = mount();
    const bad = 'middle;position:fixed' as 'middle';
    expect(editor.commands.setImage({ src: '/brand.png', verticalAlign: bad })).toBe(false);
    editor.commands.setContent('<p><img src="/brand.png" align="middle">Brand</p>');
    expect(editor.state.doc.nodeAt(1)?.attrs).toMatchObject({ verticalAlign: 'middle', float: 'none' });
    editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, 1)));
    expect(editor.commands.setImageVerticalAlign(bad)).toBe(false);
    editor.commands.setContent('<p><img src="/brand.png">Brand</p>');
    expect(editor.getHTML()).toBe('<p><img src="/brand.png">Brand</p>');
    editor.view.dispatch(editor.state.tr.setNodeAttribute(1, 'verticalAlign', bad));
    expect(editor.getHTML()).not.toContain('fixed');
    expect(editor.view.dom.querySelector<HTMLElement>('.dm-image-resizable')?.style.verticalAlign).toBe('');
    const block = mount(false);
    expect(block.schema.nodes['image']?.spec.attrs).not.toHaveProperty('verticalAlign');
    expect(block.commands.setImage({ src: '/brand.png', verticalAlign: 'middle' })).toBe(false);
  });
});
