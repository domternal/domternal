import type { JSONAttribute, JSONContent } from '../types/index.js';

function copyAttribute(value: JSONAttribute): JSONAttribute {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(copyAttribute);
  return copyAttributes(value);
}

function copyAttributes(attrs: Record<string, JSONAttribute>): Record<string, JSONAttribute> {
  const copy = { ...attrs };
  for (const [key, value] of Object.entries(copy)) {
    if (value !== null && typeof value === 'object') copy[key] = copyAttribute(value);
  }
  return copy;
}

// ProseMirror builds a new tree for toJSON but shares node and mark attributes
// with the live document. Only copy those branches, including nested values.
export function detachAttributes(json: JSONContent): JSONContent {
  if (json.attrs) json.attrs = copyAttributes(json.attrs);
  json.marks?.forEach(mark => {
    if (mark.attrs) mark.attrs = copyAttributes(mark.attrs);
  });
  json.content?.forEach(detachAttributes);
  return json;
}

// Node.fromJSON builds fresh attribute bags, but keeps nested values by
// reference. Copy only paths containing mutable attributes on the way in.
function nested(attrs: Record<string, JSONAttribute>): boolean {
  return Object.values(attrs).some(value => value !== null && typeof value === 'object');
}

export function isolateInput(node: JSONContent): JSONContent {
  let result = node;
  if (node.attrs && nested(node.attrs)) result = { ...node, attrs: copyAttributes(node.attrs) };
  if (node.marks?.some(mark => mark.attrs && nested(mark.attrs))) {
    result = { ...result, marks: node.marks.map(mark => mark.attrs ? { ...mark, attrs: copyAttributes(mark.attrs) } : mark) };
  }
  const content = node.content;
  if (content) {
    let children: JSONContent[] | undefined;
    content.forEach((child, index) => {
      const next = isolateInput(child);
      if (next !== child) {
        children ??= content.slice();
        children[index] = next;
      }
    });
    if (children) result = { ...result, content: children };
  }
  return result;
}
