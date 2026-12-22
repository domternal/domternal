import type { Node as PMNode } from '@domternal/pm/model';

// Keep raw node.textContent unchanged for commands that use it for positions.
// Respect custom leaf serializers, including those provided by extensions.
export function plainTextLeaf(node: PMNode): string {
  return node.type.spec.leafText?.(node) ?? (node.type.name === 'hardBreak' ? '\n' : '');
}
