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
