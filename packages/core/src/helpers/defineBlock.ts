import { Plugin } from '@domternal/pm/state';
import type { EditorView, NodeViewConstructor } from '@domternal/pm/view';
import type { Editor } from '../Editor.js';
import { Node } from '../Node.js';
import type { AttributeSpecs } from '../types/AttributeSpec.js';

type Value = string | number | boolean;

/** One snapshot of a block's controls. The editor owns its editable children. */
export interface BlockViewProps<Attrs extends object> {
  readonly editor: Editor;
  readonly attrs: Readonly<Attrs>;
  readonly selected: boolean;
  readonly editable: boolean;
  readonly getPos: () => number | undefined;
  readonly updateAttributes: (patch: Partial<Attrs>) => boolean;
  readonly deleteNode: () => boolean;
}

/** Mount once into the non-editable controls host. Never replace the surrounding DOM. */
export type BlockViewRenderer<Attrs extends object> = (
  host: HTMLElement, initial: BlockViewProps<Attrs>,
) => {
  update(props: BlockViewProps<Attrs>): void;
  destroy(): void;
};

function matches(value: unknown, fallback: Value): value is Value {
  return typeof value === typeof fallback && (typeof value !== 'number' || Number.isFinite(value));
}

function attributeSpecs(defaults: Record<string, Value>): AttributeSpecs {
  const specs: AttributeSpecs = {};
  for (const [key, fallback] of Object.entries(defaults)) {
    if (!/^[a-z][a-zA-Z0-9]*$/u.test(key) || key === 'constructor'
      || !['string', 'number', 'boolean'].includes(typeof fallback) || !matches(fallback, fallback)) {
      throw new TypeError('Expected camelCase block attributes with string, boolean or finite number defaults.');
    }
    const attribute = 'data-dm-attr-' + key.replace(/[A-Z]/gu, c => '-' + c.toLowerCase());
    specs[key] = {
      default: fallback,
      validate(value) {
        if (!matches(value, fallback)) throw new TypeError('Invalid block attribute: ' + key);
      },
      parseHTML(element) {
        const raw = element.getAttribute(attribute);
        if (raw === null || (raw.trim() === '' && typeof fallback !== 'string')) return fallback;
        if (typeof fallback === 'boolean') return raw === 'true' || (raw !== 'false' && fallback);
        if (typeof fallback === 'number') return Number.isFinite(Number(raw)) ? Number(raw) : fallback;
        return raw;
      },
      renderHTML(attrs) {
        const value = attrs[key];
        return { [attribute]: String(matches(value, fallback) ? value : fallback) };
      },
    };
  }
  return specs;
}

/**
 * Define an editable block with optional framework controls. Only declared
 * primitive attributes and document children participate in serialization.
 * Use Node.create for custom markup, inline atoms or a different content slot.
 */
export function defineBlock<Attrs extends object>(config: {
  name: string;
  // Validate after inference so a false default still accepts true on update.
  attributes: Attrs extends Record<keyof Attrs, Value> ? Attrs : never;
  content?: 'inline*' | 'block+';
  view?: BlockViewRenderer<Attrs>;
}): Node {
  const { name, view: mount, content = 'inline*' } = config;
  const specs = attributeSpecs(config.attributes);
  const base = Node.create({
    name, group: 'block', content, defining: true,
    addAttributes: () => specs,
    parseHTML: () => [{ tag: 'div[data-dm-block="' + name + '"]', priority: 60 }],
    renderHTML: ({ HTMLAttributes }) => ['div', { ...HTMLAttributes, 'data-dm-block': name }, 0],
  });
  if (!mount) return base;

  // One observer per view and block type, rather than one listener per instance
  // on every keystroke. A filtered setEditable can still refresh the view.
  const observers = new WeakMap<EditorView, Set<() => void>>();
  return base.extend({
    addProseMirrorPlugins() {
      return [new Plugin({
        view(view) {
          let editable = view.editable;
          return {
            update() {
              if (view.editable === editable) return;
              editable = view.editable;
              observers.get(view)?.forEach(refresh => { refresh(); });
            },
          };
        },
      })];
    },
    addNodeView() {
      const editor = this.editor as unknown as Editor;
      return renderer(editor, specs, mount, observers);
    },
  });
}

function renderer<Attrs extends object>(
  editor: Editor, specs: AttributeSpecs, mount: BlockViewRenderer<Attrs>,
  observers: WeakMap<EditorView, Set<() => void>>,
): NodeViewConstructor {
  return (initial, view, readPos) => {
    const doc = view.dom.ownerDocument;
    const dom = doc.createElement('div');
    dom.dataset['dmBlock'] = initial.type.name;
    const controls = doc.createElement('div');
    controls.contentEditable = 'false';
    controls.setAttribute('data-dm-block-controls', '');
    const contentDOM = doc.createElement('div');
    contentDOM.setAttribute('data-node-view-content', '');
    dom.append(controls, contentDOM);
    let node = initial;
    let selected = false;
    let destroyed = false;
    const getPos = (): number | undefined => {
      if (destroyed || editor.isDestroyed || view.isDestroyed) return undefined;
      const pos = readPos();
      // Replacing a document can retain the view for an equal node without calling update.
      return pos !== undefined && view.state.doc.nodeAt(pos)?.eq(node) ? pos : undefined;
    };
    const updateAttributes = (patch: Partial<Attrs>): boolean => {
      const pos = getPos();
      if (pos === undefined || !view.editable) return false;
      const attrs = { ...node.attrs };
      for (const [key, value] of Object.entries(patch)) {
        if (!Object.hasOwn(specs, key) || !matches(value, specs[key]?.default as Value)) return false;
        attrs[key] = value;
      }
      const state = view.state;
      view.dispatch(state.tr.setNodeMarkup(pos, undefined, attrs, node.marks));
      return state !== view.state;
    };
    const deleteNode = (): boolean => {
      const pos = getPos();
      if (pos === undefined || !view.editable) return false;
      const state = view.state;
      view.dispatch(state.tr.delete(pos, pos + node.nodeSize));
      return state !== view.state;
    };
    const snapshot = (): BlockViewProps<Attrs> => ({
      editor, attrs: node.attrs as Readonly<Attrs>, editable: view.editable, selected,
      getPos, updateAttributes, deleteNode,
    });
    const mounted = mount(controls, snapshot());
    const refresh = (): void => { if (!destroyed) mounted.update(snapshot()); };
    let listeners = observers.get(view);
    if (!listeners) observers.set(view, listeners = new Set());
    listeners.add(refresh);
    return {
      dom, contentDOM,
      update(next) {
        if (next.type !== node.type) return false;
        const changed = !node.sameMarkup(next);
        node = next;
        if (changed) refresh();
        return true;
      },
      selectNode() { selected = true; dom.classList.add('ProseMirror-selectednode'); refresh(); },
      deselectNode() { selected = false; dom.classList.remove('ProseMirror-selectednode'); refresh(); },
      ignoreMutation: mutation => controls.contains(mutation.target),
      stopEvent: event => controls.contains(event.target as globalThis.Node | null),
      destroy() {
        if (destroyed) return;
        destroyed = true;
        listeners.delete(refresh);
        mounted.destroy();
      },
    };
  };
}
