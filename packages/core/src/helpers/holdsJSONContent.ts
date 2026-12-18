import type { Node as PMNode } from '@domternal/pm/model';
import type { Content } from '../types/Content.js';
import { normalizeContent } from './normalizeContent.js';

/** JSON objects have unordered keys. Arrays, including marks and children, are ordered. */
function equalJSON(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (left === null || right === null || typeof left !== 'object' || typeof right !== 'object') return false;
  if (Array.isArray(left)) {
    if (!Array.isArray(right) || left.length !== right.length) return false;
    for (let index = 0; index < left.length; index++) {
      if (!equalJSON(left[index], right[index])) return false;
    }
    return true;
  }
  if (Array.isArray(right)) return false;
  const keys = Object.keys(left);
  if (keys.length !== Object.keys(right).length) return false;
  for (const key of keys) {
    if (!Object.hasOwn(right, key)
      || !equalJSON((left as Record<string, unknown>)[key], (right as Record<string, unknown>)[key])) return false;
  }
  return true;
}

export function holdsJSONContent(doc: PMNode, content: Content): boolean {
  if (!content || typeof content !== 'object' || Array.isArray(content)) return false;
  // Compare before normalization as a shared document may still hold an
  // unsupported marker. Echoing its own JSON must not rewrite the document.
  const current: unknown = doc.toJSON();
  if (equalJSON(current, content)) return true;
  const loaded = normalizeContent(content, doc.type.schema);
  return loaded !== content && equalJSON(current, loaded);
}
