/**
 * Markdown paste: when the clipboard carries plain text that looks like
 * Markdown, including syntax-highlighted source HTML, parse it into rich content.
 * Plain prose, bare URLs (linkPastePlugin territory), and code block targets pass through.
 */
import { placeClipboardPaste } from '@domternal/core/clipboard';
import { Fragment, Slice } from '@domternal/pm/model';
import type { Node as PMNode, NodeType, ResolvedPos } from '@domternal/pm/model';
import { Plugin, PluginKey } from '@domternal/pm/state';
import type { Transaction } from '@domternal/pm/state';
import type { MarkdownParser } from './parser/parser.js';

export const markdownPastePluginKey = new PluginKey('markdownPaste');

// Bounded quantifiers: unbounded `+` goes quadratic on pathological pastes
// like thousands of `[` (CodeQL); 999 covers any real span or row.
const BLOCK_SYNTAX =
  /^(#{1,6} |> |[-*+] |\d+\. |```|\$\$|\[( |x|X)\] |\|.{1,999}\||(---|\*\*\*|___)\s*$)/m;
const INLINE_SYNTAX =
  /(\*\*[^*\n]{1,999}\*\*|__[^_\n]{1,999}__|\[[^\]\n]{1,999}\]\([^)\n]{1,999}\)|`[^`\n]{1,999}`|~~[^~\n]{1,999}~~|!\[[^\]\n]{0,999}\]\([^)\n]{1,999}\))/;

export function looksLikeMarkdown(text: string): boolean {
  return BLOCK_SYNTAX.test(text) || INLINE_SYNTAX.test(text);
}

/** Accept source formatting only when it represents the same literal text. */
function isMarkdownSourceHTML(html: string, text: string, ownerDocument: Document): boolean {
  const template = ownerDocument.createElement('template');
  template.innerHTML = html;
  const elements = template.content.querySelectorAll('*');
  const preservesSpaces = (value: string): boolean =>
    value === 'pre' || value === 'pre-wrap' || value === 'break-spaces';
  let preservesWhitespace = false;

  for (const element of Array.from(elements)) {
    // Editor slices and semantic content must keep their original structure.
    if (element.hasAttribute('data-pm-slice') || element.hasAttribute('data-type')) return false;
    const tag = element.tagName;
    if (tag === 'META' && element.hasAttribute('charset') && element.attributes.length === 1) {
      continue;
    }
    if (!['PRE', 'DIV', 'SPAN', 'BR'].includes(tag)) return false;
    if (tag === 'PRE' || preservesSpaces((element as HTMLElement).style.whiteSpace)) {
      preservesWhitespace = true;
    }
  }
  if (!preservesWhitespace) return false;

  const chunks: string[] = [];
  const output = { length: 0, endsWithNewline: false };
  const append = (value: string): void => {
    if (value === '') return;
    chunks.push(value);
    output.length += value.length;
    output.endsWithNewline = value.endsWith('\n');
  };
  interface Frame {
    node: Node;
    sourceWhitespace?: boolean;
    blockStart?: number;
  }
  const stack: Frame[] = [{ node: template.content }];

  // An explicit stack also handles deeply nested source spans without recursion.
  while (stack.length > 0) {
    const entry = stack.pop();
    if (entry === undefined) break;
    if (entry.blockStart !== undefined) {
      if (output.length === entry.blockStart || !output.endsWithNewline) append('\n');
      continue;
    }
    const { node } = entry;
    if (node.nodeType === 3) {
      const value = node.nodeValue ?? '';
      if (entry.sourceWhitespace !== true && value.trim() !== '') return false;
      append(value);
      continue;
    }
    const whitespace = node.nodeType === 1 ? (node as HTMLElement).style.whiteSpace : '';
    const sourceWhitespace =
      whitespace === ''
        ? node.nodeName === 'PRE' || entry.sourceWhitespace === true
        : preservesSpaces(whitespace);
    if (node.nodeName === 'BR') {
      append('\n');
      continue;
    }
    const isBlock = node.nodeName === 'DIV' || node.nodeName === 'PRE';
    if (isBlock) {
      if (output.length > 0 && !output.endsWithNewline) append('\n');
      stack.push({ node, blockStart: output.length });
    }
    for (let child = node.lastChild; child !== null; child = child.previousSibling) {
      stack.push({ node: child, sourceWhitespace });
    }
  }

  const normalize = (value: string): string =>
    value.replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ');
  let rendered = normalize(chunks.join(''));
  let source = normalize(text);
  // A block wrapper may add one final line break, or a clipboard flavor may omit it.
  const trailingLines = (value: string): number => {
    let offset = value.length;
    while (offset > 0 && value[offset - 1] === '\n') offset--;
    return value.length - offset;
  };
  const finalLineDifference = trailingLines(rendered) - trailingLines(source);
  if (finalLineDifference === 1) rendered = rendered.slice(0, -1);
  else if (finalLineDifference === -1) source = source.slice(0, -1);
  if (rendered === source) return true;
  if (!source.includes('\t')) return false;

  // Source editors expand tabs for HTML display. Only those whitespace runs
  // may differ; the parser still receives the original text and its indentation.
  let renderedOffset = 0;
  let sourceOffset = 0;
  while (sourceOffset < source.length) {
    const character = source[sourceOffset];
    if (character === ' ' || character === '\t') {
      let spaces = 0;
      let tabs = 0;
      while (source[sourceOffset] === ' ' || source[sourceOffset] === '\t') {
        if (source[sourceOffset] === '\t') tabs++;
        else spaces++;
        sourceOffset++;
      }
      const renderedStart = renderedOffset;
      while (rendered[renderedOffset] === ' ') renderedOffset++;
      const renderedSpaces = renderedOffset - renderedStart;
      if (tabs > 0 ? renderedSpaces < spaces + tabs : renderedSpaces !== spaces) return false;
    } else {
      if (rendered[renderedOffset] !== character) return false;
      renderedOffset++;
      sourceOffset++;
    }
  }
  return renderedOffset === rendered.length;
}

/**
 * The blocks a parsed document puts after a textblock of `type`, without the empty ones of that
 * type the parse made because the document starts with one, as a title, which join it.
 */
function blocksAfter(doc: PMNode, type: NodeType): Fragment {
  const blocks: PMNode[] = [];
  doc.forEach(node => {
    if (blocks.length > 0 || node.type !== type || node.content.size > 0) blocks.push(node);
  });
  return Fragment.fromArray(blocks);
}

/** An isolated textblock that cannot accept these blocks as siblings, such as a summary. */
export function blocksWouldSplitParent($pos: ResolvedPos, doc: PMNode): boolean {
  if (!$pos.parent.isTextblock || !$pos.parent.type.spec.isolating || !$pos.depth) return false;
  const after = $pos.index(-1) + 1;
  return !$pos.node(-1).canReplace(after, after, blocksAfter(doc, $pos.parent.type));
}

/** Whether a parsed document holds text or a leaf node, such as a rule or an image. */
function showsSomething(doc: PMNode): boolean {
  let found = false;
  doc.descendants(node => {
    if (node.isText ? node.text !== '' : node.isLeaf) found = true;
    return !found;
  });
  return found;
}

export function markdownPastePlugin(getParser: () => MarkdownParser): Plugin {
  return new Plugin({
    key: markdownPastePluginKey,
    props: {
      handlePaste(view, event) {
        const clipboard = event.clipboardData;
        if (clipboard === null) return false;
        const text = clipboard.getData('text/plain');
        if (text === '' || !looksLikeMarkdown(text)) return false;
        // Inside code blocks, pasted text stays literal.
        if (view.state.selection.$from.parent.type.spec.code === true) return false;

        let doc;
        try {
          const html = clipboard.getData('text/html');
          if (html !== '' && !isMarkdownSourceHTML(html, text, view.dom.ownerDocument))
            return false;
          doc = getParser().parse(text);
        } catch {
          // A parser failure must fall back to the default plain-text paste,
          // never escape the paste event handler.
          return false;
        }
        // Markdown that parses to nothing visible, such as a rule or a fence opener the schema
        // has no node for, or an empty heading, pastes as the text it was instead of nothing.
        if (!showsSomething(doc)) return false;
        const first = doc.content.firstChild;
        const single = doc.content.childCount === 1 && first !== null;
        // One paragraph gives its text, as anywhere.
        const paragraph = single && first.type.name === 'paragraph';
        let slice = new Slice(paragraph ? first.content : doc.content, 0, 0);
        let tr: Transaction | undefined;
        let placementChecked = false;
        const place = (content: Fragment): Transaction | undefined => {
          if (!placementChecked) {
            placementChecked = true;
            tr = placeClipboardPaste(view, content);
          }
          return tr;
        };
        if (!view.state.selection.$from.sameParent(view.state.selection.$to)) place(doc.content);
        // A textblock blocks cannot leave, inside a parent that takes no block beside it, such as a
        // details summary, takes text only: blocks pasted there split its parent. One line there
        // gives its text if it parses as a textblock other than code, as a heading, and pastes as
        // the text it was otherwise. Several lines go where the textblock's node places pasted
        // blocks, as Details puts them in its content, or paste as the text they were.
        const { $from } = view.state.selection;
        const textOnly = blocksWouldSplitParent($from, doc);
        if (tr === undefined && textOnly && !paragraph) {
          if (!/[\n\r]/.test(text.trim())) {
            if (!single || !first.isTextblock || first.type.spec.code === true) return false;
            slice = new Slice(first.content, 0, 0);
          } else if (place(doc.content) === undefined) return false;
        }
        view.dispatch(
          (place(slice.content) ?? view.state.tr).replaceSelection(slice).scrollIntoView()
            .setMeta('paste', true).setMeta('uiEvent', 'paste')
        );
        return true;
      },
    },
  });
}
