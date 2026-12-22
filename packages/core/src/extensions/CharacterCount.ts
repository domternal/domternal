/**
 * CharacterCount Extension
 *
 * Provides character and word counting with optional limits.
 * Access counts via editor.storage.characterCount.characters() and .words()
 */
import { isHistoryTransaction } from '@domternal/pm/history';
import { graphemes } from '../helpers/graphemes.js';
import { plainTextLeaf } from '../helpers/plainText.js';
import type { Node as PMNode } from '@domternal/pm/model';
import { Plugin, PluginKey, type Transaction } from '@domternal/pm/state';
import { Extension } from '../Extension.js';

export interface CharacterCountOptions {
  /**
   * Maximum number of characters allowed. Set to null for no limit.
   * @default null
   */
  limit: number | null;

  /**
   * Maximum number of words allowed. Set to null for no limit.
   * @default null
   */
  wordLimit: number | null;

  /**
   * How to count characters:
   * - 'textSize': Count UTF-16 code units in text (default)
   * - 'grapheme': Count grapheme clusters, falling back to Unicode code points
   * - 'nodeSize': Count ProseMirror node size (includes structural characters)
   * @default 'textSize'
   */
  mode: 'textSize' | 'nodeSize' | 'grapheme';
}

export interface CharacterCountStorage {
  /**
   * Get current character count.
   */
  characters: () => number;

  /**
   * Get current word count.
   */
  words: () => number;

  /**
   * Get percentage of limit used (0-100). Returns 0 if no limit.
   */
  percentage: () => number;

  /**
   * Get remaining characters before limit. Returns Infinity if no limit.
   */
  remaining: () => number;

  /**
   * Get percentage of word limit used (0-100). Returns 0 if no word limit.
   */
  wordPercentage: () => number;

  /**
   * Get remaining words before limit. Returns Infinity if no word limit.
   */
  wordRemaining: () => number;

  /**
   * Check if limit is exceeded.
   */
  isLimitExceeded: () => boolean;
}

export const characterCountPluginKey = new PluginKey('characterCount');

// ProseMirror shares unchanged subtrees. Only segment edited text blocks again.
const counts = new WeakMap<PMNode, number>();

function countGraphemes(node: PMNode): number {
  const cached = counts.get(node);
  if (cached !== undefined) return cached;
  let count = 0;
  if (node.isTextblock) {
    // Marks do not interrupt a cluster. Inline atoms separate text runs.
    let text = '';
    const flush = (): void => {
      if (!text) return;
      for (const _part of graphemes?.segment(text) ?? text) count++;
      text = '';
    };
    node.forEach(child => {
      if (child.text) text += child.text;
      else flush();
    });
    flush();
  } else {
    node.forEach(child => { count += countGraphemes(child); });
  }
  counts.set(node, count);
  return count;
}

// Text blocks are word boundaries. Count the whole block so marks cannot
// split words. Cache only plain text, since a custom leafText callback can
// depend on state outside the immutable document.
const textSizes = new WeakMap<PMNode, number>();
const wordCounts = new WeakMap<PMNode, number>();

function countBlocks(node: PMNode, metric: 'words' | 'characters'): number {
  const cache = metric === 'words' ? wordCounts : textSizes;
  const cached = cache.get(node);
  if (cached !== undefined) return cached;
  if (!node.isTextblock && !node.isLeaf) {
    let count = 0;
    node.forEach(child => { count += countBlocks(child, metric); });
    return count;
  }

  const size = metric === 'characters';
  const text = size ? node.textContent : node.isLeaf
    ? plainTextLeaf(node)
    : node.textBetween(0, node.content.size, ' ', plainTextLeaf);
  const count = size ? text.length : text.match(/\S+/g)?.length ?? 0;
  if (node.isTextblock) {
    for (let i = 0; i < node.childCount; i++) {
      if (!node.child(i).isText) return count;
    }
    cache.set(node, count);
  }
  return count;
}

function characters(doc: PMNode, mode: CharacterCountOptions['mode']): number {
  if (mode === 'grapheme') return countGraphemes(doc);
  return mode === 'nodeSize' ? doc.nodeSize : countBlocks(doc, 'characters');
}

function words(doc: PMNode): number {
  return countBlocks(doc, 'words');
}

function percentage(count: number, limit: number): number {
  if (limit === 0) return count === 0 ? 0 : 100;
  return Math.min(100, Math.round((count / limit) * 100));
}

// y-prosemirror has already applied these edits to the shared document.
// Vetoing its projection leaves the next local edit based on stale content.
// Use the same metadata contract as imageUploadPlugin without importing Yjs.
function projectsSharedState(tr: Transaction): boolean {
  const sync: unknown = tr.getMeta('y-sync$');
  return typeof sync === 'object' && sync !== null
    && (('isChangeOrigin' in sync && sync.isChangeOrigin === true) || 'snapshot' in sync);
}

export const CharacterCount = /* @__PURE__ */ Extension.create<
  CharacterCountOptions,
  CharacterCountStorage
>({
  name: 'characterCount',

  addOptions() {
    return {
      limit: null,
      wordLimit: null,
      mode: 'textSize',
    };
  },

  addStorage() {
    return {
      characters: () => 0,
      words: () => 0,
      percentage: () => 0,
      remaining: () => Infinity,
      wordPercentage: () => 0,
      wordRemaining: () => Infinity,
      isLimitExceeded: () => false,
    };
  },

  onCreate() {
    const getCharacters = (): number => {
      const doc = this.editor?.view.state.doc;
      return doc ? characters(doc, this.options.mode) : 0;
    };

    const getWords = (): number => {
      const doc = this.editor?.view.state.doc;
      return doc ? words(doc) : 0;
    };

    this.storage.characters = getCharacters;
    this.storage.words = getWords;

    this.storage.percentage = () => {
      if (this.options.limit === null) return 0;
      return percentage(getCharacters(), this.options.limit);
    };

    this.storage.remaining = () => {
      if (this.options.limit === null) return Infinity;
      return Math.max(0, this.options.limit - getCharacters());
    };

    this.storage.wordPercentage = () => {
      if (this.options.wordLimit === null) return 0;
      return percentage(getWords(), this.options.wordLimit);
    };

    this.storage.wordRemaining = () => {
      if (this.options.wordLimit === null) return Infinity;
      return Math.max(0, this.options.wordLimit - getWords());
    };

    this.storage.isLimitExceeded = () => {
      if (this.options.limit !== null) {
        if (getCharacters() > this.options.limit) return true;
      }
      if (this.options.wordLimit !== null) {
        if (getWords() > this.options.wordLimit) return true;
      }
      return false;
    };
  },

  addProseMirrorPlugins() {
    const { limit, wordLimit, mode } = this.options;

    // If no limits, no need for filtering plugin
    if (limit === null && wordLimit === null) return [];

    return [
      new Plugin({
        key: characterCountPluginKey,
        filterTransaction: (transaction) => {
          // History restores previously accepted content, including a document
          // loaded over the limit. Blocking it strands the history cursor.
          if (!transaction.docChanged || isHistoryTransaction(transaction) || projectsSharedState(transaction)) return true;

          // An initial or shared document may already exceed either limit.
          // Let users reduce it in stages, or format it without increasing it.
          const { doc, before } = transaction;
          if (limit !== null) {
            const count = characters(doc, mode);
            if (count > limit && count > characters(before, mode)) return false;
          }
          if (wordLimit !== null) {
            const count = words(doc);
            if (count > wordLimit && count > words(before)) return false;
          }
          return true;
        },
      }),
    ];
  },
});
