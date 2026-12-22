/**
 * SSR Helpers
 *
 * Utilities for server-side rendering and content conversion.
 * - generateHTML: Convert JSON content to HTML string
 * - generateJSON: Convert HTML string to JSON content
 * - generateText: Extract plain text from JSON content
 *
 * Note: SSR environment requires 'linkedom' package (optional peer dependency).
 */
import { plainTextLeaf } from './plainText.js';
import {
  Node as PMNode,
  DOMSerializer,
  DOMParser as PMDOMParser,
} from '@domternal/pm/model';
import type { Schema } from '@domternal/pm/model';
import type { AnyExtension, JSONContent } from '../types/index.js';
import { ExtensionManager } from '../ExtensionManager.js';
import { normalizeContent, type NormalizeContentOptions } from './normalizeContent.js';
import { serializeChildren } from '../utils/serializeChildren.js';

// Declare global require for Node.js environment
declare const require: (id: string) => unknown;

interface Linkedom {
  parseHTML: (html: string) => { document: Document };
}

interface NodeModuleBuiltin {
  createRequire: (path: string) => (id: string) => unknown;
}

/**
 * Build a ProseMirror schema from extensions.
 * No editor view, plugins or lifecycle hooks are created. Extension schema and
 * storage factories must work without a browser or a live editor.
 * Share the same extension factory and configuration with the editing surface.
 */
export function createSchema(extensions: AnyExtension[]): Schema {
  // Create a minimal editor-like object for ExtensionManager
  const mockEditor = {
    state: null,
    view: null,
    schema: null,
    commands: {},
  };

  const manager = new ExtensionManager(
    { extensions },
    mockEditor as never
  );
  return manager.schema;
}

/**
 * Load the optional linkedom peer synchronously.
 * Dynamic require keeps linkedom out of browser builds.
 */
function loadLinkedom(): Linkedom {
  // A Node.js ES module has no require. Node.js 20.16 and 22.3 expose the module
  // built-in without an import, so both builds create a require that resolves
  // linkedom from this file. The ES module build cannot test for require first:
  // esbuild rewrites that test to its own require shim, which always exists.
  const { process } = globalThis as { process?: { getBuiltinModule?: (id: string) => unknown } };
  const nodeModule = process?.getBuiltinModule?.('node:module') as NodeModuleBuiltin | undefined;
  if (nodeModule) return nodeModule.createRequire(import.meta.url)('linkedom') as Linkedom;
  // Older Node.js versions, and other runtimes that provide require.
  return require('linkedom') as Linkedom;
}

/**
 * Get a DOM document for parsing/serialization.
 * Uses native document in browser, linkedom in Node.js.
 */
function getDocument(): Document {
  // Browser environment
  if (typeof window !== 'undefined') {
    return window.document;
  }

  // Server environment - try linkedom
  let linkedom: Linkedom;
  try {
    linkedom = loadLinkedom();
  } catch {
    throw new Error(
      'SSR requires "linkedom" package. Install it with: pnpm add linkedom, or pass options.document'
    );
  }
  return linkedom.parseHTML('<!DOCTYPE html><html><body></body></html>').document;
}

export interface GenerateHTMLOptions extends NormalizeContentOptions {
  /**
   * Custom document implementation. If not provided, uses native document
   * in browser or linkedom in Node.js.
   */
  document?: Document;
}

/**
 * Generate HTML string from JSON content.
 *
 * @param content - The JSON content to convert
 * @param extensions - Extensions that define the schema
 * @param options - Optional configuration
 * @returns HTML string
 *
 * @example
 * ```ts
 * const html = generateHTML(
 *   { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hello' }] }] },
 *   [Document, Paragraph, Text]
 * );
 * // Returns: '<p>Hello</p>'
 * ```
 */
export function generateHTML(
  content: JSONContent,
  extensions: AnyExtension[],
  options: GenerateHTMLOptions = {}
): string {
  const schema = createSchema(extensions);
  // Unknown list markers load as the default marker, unsupported heading levels as the nearest configured level.
  const doc = PMNode.fromJSON(schema, normalizeContent(content, schema, options));
  const targetDocument = options.document ?? getDocument();

  const serializer = DOMSerializer.fromSchema(schema);
  const fragment = serializer.serializeFragment(doc.content, {
    document: targetDocument,
  });

  const container = targetDocument.createElement('div');
  container.appendChild(fragment);

  // Attribute values escaped as the HTML standard writes them, also under linkedom.
  return serializeChildren(container);
}

export interface GenerateJSONOptions {
  /**
   * Custom document implementation. If not provided, uses native document
   * in browser or linkedom in Node.js.
   */
  document?: Document;
}

/**
 * Generate JSON content from HTML string.
 *
 * @param html - The HTML string to convert
 * @param extensions - Extensions that define the schema
 * @param options - Optional configuration
 * @returns JSON content object
 *
 * @example
 * ```ts
 * const json = generateJSON(
 *   '<p>Hello</p>',
 *   [Document, Paragraph, Text]
 * );
 * // Returns: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hello' }] }] }
 * ```
 */
export function generateJSON(
  html: string,
  extensions: AnyExtension[],
  options: GenerateJSONOptions = {}
): JSONContent {
  const schema = createSchema(extensions);
  const targetDocument = options.document ?? getDocument();

  // Parse HTML into DOM
  const container = targetDocument.createElement('div');
  container.innerHTML = html;

  // Use ProseMirror's DOMParser
  const parser = PMDOMParser.fromSchema(schema);
  const doc = parser.parse(container);

  return doc.toJSON() as JSONContent;
}

export interface GenerateTextOptions extends NormalizeContentOptions {
  /**
   * Separator between block elements.
   * @default '\n\n'
   */
  blockSeparator?: string;
}

/**
 * Generate plain text from JSON content.
 *
 * @param content - The JSON content to extract text from
 * @param extensions - Extensions that define the schema
 * @param options - Optional configuration
 * @returns Plain text string
 *
 * @example
 * ```ts
 * const text = generateText(
 *   { type: 'doc', content: [
 *     { type: 'paragraph', content: [{ type: 'text', text: 'Hello' }] },
 *     { type: 'paragraph', content: [{ type: 'text', text: 'World' }] }
 *   ]},
 *   [Document, Paragraph, Text]
 * );
 * // Returns: 'Hello\n\nWorld'
 * ```
 */
export function generateText(
  content: JSONContent,
  extensions: AnyExtension[],
  options: GenerateTextOptions = {}
): string {
  const { blockSeparator = '\n\n' } = options;
  const schema = createSchema(extensions);
  const doc = PMNode.fromJSON(schema, normalizeContent(content, schema, options));

  return doc.textBetween(0, doc.content.size, blockSeparator, plainTextLeaf);
}
