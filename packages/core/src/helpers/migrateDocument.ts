import type { Schema } from '@domternal/pm/model';
import type { JSONContent, JSONMark } from '../types/Content.js';
import { checkJSONShape } from './createDocument.js';
import { contentReport, normalizeInto } from './normalizeContent.js';
import { detachAttributes } from './jsonSnapshot.js';

/** Application schema revision, independent of the installed editor release. */
export interface VersionedDocument {
  readonly version: number;
  readonly doc: JSONContent;
}

export interface DocumentMigrationOptions {
  readonly targetVersion: number;
  /** Key n upgrades a detached document from revision n to n + 1. */
  readonly steps?: Readonly<Record<number, (doc: JSONContent) => JSONContent>>;
}

export type MigrationErrorCode =
  | 'invalid-version' | 'future-version' | 'missing-step' | 'step-failed' | 'incompatible-document';

export class DocumentMigrationError extends Error {
  constructor(readonly code: MigrationErrorCode, readonly version: number, cause?: unknown) {
    super(`Document migration failed (${code}) at revision ${String(version)}`, { cause });
    this.name = 'DocumentMigrationError';
  }
}

function checkAttribute(value: unknown): void {
  if (value === null || typeof value === 'string' || typeof value === 'boolean' || Number.isFinite(value)) return;
  if (Array.isArray(value)) {
    for (const item of value) checkAttribute(item);
  } else if (typeof value === 'object' && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)) {
    for (const item of Object.values(value)) checkAttribute(item);
  } else {
    throw new RangeError('Expected JSON attribute data');
  }
}

function checkFields(value: JSONContent | JSONMark, schema: Schema, mark: boolean): void {
  if (typeof value.type !== 'string') throw new RangeError('Expected a type name');
  const type = (mark ? schema.marks : schema.nodes)[value.type];
  if (!type) throw new RangeError(`Unknown type: ${value.type}`);
  const allowed = mark ? ['type', 'attrs'] : ['type', 'attrs', 'content', 'marks', 'text'];
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) throw new RangeError(`Unknown field: ${key}`);
  }
  if (value.attrs !== undefined) {
    const attrs: unknown = value.attrs;
    if (attrs === null || typeof attrs !== 'object' || Array.isArray(attrs)) {
      throw new RangeError('Expected an attribute object');
    }
    checkAttribute(value.attrs);
    for (const key of Object.keys(value.attrs)) {
      if (!Object.hasOwn(type.spec.attrs ?? {}, key)) throw new RangeError(`Unknown attribute: ${value.type}.${key}`);
    }
  }
}

// ProseMirror can silently discard an unknown attribute on a known type.
// Check the source before constructing a node or accepting schema defaults.
function checkFieldsInTree(node: JSONContent, schema: Schema): void {
  checkFields(node, schema, false);
  if (node.marks !== undefined) {
    if (!Array.isArray(node.marks)) throw new RangeError('Expected a mark array');
    for (const mark of node.marks) checkFields(mark, schema, true);
  }
  node.content?.forEach(child => { checkFieldsInTree(child, schema); });
}

/**
 * Upgrade a stored JSON document in isolation. Never mutate the source or a
 * live editor. A future revision or incomplete migration path is an error.
 * The final schema must accept every field without lossy normalization.
 */
export function migrateDocument(
  input: VersionedDocument,
  schema: Schema,
  { targetVersion, steps = {} }: DocumentMigrationOptions,
): VersionedDocument {
  const { version } = input;
  for (const n of [version, targetVersion]) {
    if (!Number.isSafeInteger(n) || n < 0) throw new DocumentMigrationError('invalid-version', n);
  }
  if (version > targetVersion) throw new DocumentMigrationError('future-version', version);
  const path = [];
  for (let n = version; n < targetVersion; n++) {
    const step = Object.hasOwn(steps, n) ? steps[n] : undefined;
    if (typeof step !== 'function') throw new DocumentMigrationError('missing-step', n);
    path.push(step);
  }
  let doc: JSONContent;
  try {
    doc = structuredClone(input.doc);
  } catch (error) {
    throw new DocumentMigrationError('incompatible-document', version, error);
  }
  let revision = version;
  for (const step of path) {
    try {
      doc = step(doc);
    } catch (error) {
      throw new DocumentMigrationError('step-failed', revision, error);
    }
    revision++;
  }
  try {
    checkJSONShape(doc, schema, true);
    if (doc.marks?.length) throw new RangeError('Document replacements cannot preserve root marks');
    checkFieldsInTree(doc, schema);
    const report = contentReport();
    const normalized = normalizeInto(doc, schema, report);
    if (report.total) throw new RangeError('A migration must resolve unsupported attributes explicitly');
    const result = schema.nodeFromJSON(normalized);
    result.check();
    return { version: targetVersion, doc: detachAttributes(result.toJSON() as JSONContent) };
  } catch (error) {
    throw new DocumentMigrationError('incompatible-document', revision, error);
  }
}
