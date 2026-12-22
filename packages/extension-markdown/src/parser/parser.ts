/**
 * Markdown to ProseMirror parser. markdown-it produces the token stream; the
 * handler set is derived from what the schema actually contains, so Markdown
 * features without a schema counterpart degrade to plain text instead of
 * failing (tables without the table extension, strikethrough without the
 * strike mark, and so on).
 */
import MarkdownIt from 'markdown-it';
import { Fragment } from '@domternal/pm/model';
import type { Node as PMNode, NodeType, Schema } from '@domternal/pm/model';
import { resolveAttributeValue } from '@domternal/core';
import { addMathBlockRule, addMathInlineRule } from './mathRules.js';
import { MarkdownParseState } from './state.js';
import { allowedImageSource, allowedLinkHref } from '../urls.js';

type Token = ReturnType<MarkdownIt['parse']>[number];
type TokenHandler = (state: MarkdownParseState, token: Token) => void;

export interface MarkdownParser {
  /** Parse a Markdown string into a document node of the schema. */
  parse(markdown: string): PMNode;
}

function attrFrom(token: Token, name: string): string | null {
  const value = token.attrGet(name);
  return value === null || value === '' ? null : value;
}

function cellAlign(token: Token): Record<string, string> | null {
  const style = token.attrGet('style');
  if (style === null) return null;
  const match = /text-align:\s*(left|center|right)/.exec(style);
  const align = match?.[1];
  return align === undefined ? null : { textAlign: align };
}

function altText(token: Token): string {
  return (token.children ?? [])
    .filter((child) => child.type === 'text' || child.type === 'text_special' || child.type === 'code_inline')
    .map((child) => child.content)
    .join('');
}

const TASK_PREFIX = /^\[( |x|X)\](?: |$)/;

/**
 * GFM task lists arrive as bullet lists whose items start with a checkbox
 * marker. A bullet list converts only when EVERY item carries the marker:
 * the schema does not allow mixing task and plain items in one list.
 */
function transformTaskLists(doc: PMNode, schema: Schema): PMNode {
  const taskList = schema.nodes['taskList'];
  const taskItem = schema.nodes['taskItem'];
  const bulletList = schema.nodes['bulletList'];
  const listItem = schema.nodes['listItem'];
  if (
    taskList === undefined ||
    taskItem === undefined ||
    bulletList === undefined ||
    listItem === undefined
  ) {
    return doc;
  }

  const itemMarker = (item: PMNode): string | null => {
    if (item.type !== listItem) return null;
    const paragraph = item.firstChild;
    if (paragraph?.isTextblock !== true) return null;
    const first = paragraph.firstChild;
    if (first?.isText !== true) return null;
    // A marked marker (e.g. bold) is styled text, not a GFM checkbox.
    // Escaped brackets are indistinguishable after inline parsing and
    // convert too; that divergence from cmark-gfm is accepted.
    if (first.marks.length > 0) return null;
    const match = TASK_PREFIX.exec(first.text ?? '');
    return match === null ? null : (match[1] ?? ' ');
  };

  const convertItem = (item: PMNode): PMNode => {
    const marker = itemMarker(item);
    const children: PMNode[] = [];
    item.forEach((child, _offset, index) => {
      if (index === 0 && child.isTextblock) {
        const inline: PMNode[] = [];
        child.forEach((inlineChild, _o, inlineIndex) => {
          if (inlineIndex === 0 && inlineChild.isText) {
            const stripped = (inlineChild.text ?? '').replace(TASK_PREFIX, '');
            if (stripped !== '') {
              inline.push(
                (inlineChild as PMNode & { withText: (text: string) => PMNode }).withText(stripped)
              );
            }
            return;
          }
          inline.push(inlineChild);
        });
        children.push(child.copy(Fragment.from(inline)));
        return;
      }
      children.push(child);
    });
    return taskItem.create({ checked: marker === 'x' || marker === 'X' }, children);
  };

  const map = (node: PMNode): PMNode => {
    if (node.isLeaf) return node;
    const mapped: PMNode[] = [];
    node.forEach((child) => {
      mapped.push(map(child));
    });
    const rebuilt = node.copy(Fragment.from(mapped));
    if (rebuilt.type !== bulletList || rebuilt.childCount === 0) return rebuilt;
    const items: PMNode[] = [];
    rebuilt.forEach((item) => {
      items.push(item);
    });
    if (!items.every((item) => itemMarker(item) !== null)) return rebuilt;
    return taskList.create(null, items.map(convertItem));
  };

  return map(doc);
}

function buildMarkdownIt(schema: Schema): MarkdownIt {
  const md = new MarkdownIt('default', { html: false, linkify: true });
  const hasTableSchema =
    schema.nodes['table'] !== undefined &&
    schema.nodes['tableRow'] !== undefined &&
    schema.nodes['tableCell'] !== undefined &&
    schema.nodes['tableHeader'] !== undefined;
  if (!hasTableSchema) md.disable('table');
  if (schema.nodes['image'] === undefined) md.disable('image');
  if (schema.marks['strike'] === undefined) md.disable('strikethrough');
  if (schema.marks['link'] === undefined) {
    md.disable(['link', 'linkify', 'autolink']);
    md.set({ linkify: false });
  }
  // Each rule registers only when its node exists: an inline-math-only
  // schema must not produce math_block tokens nobody handles.
  if (schema.nodes['mathInline'] !== undefined) addMathInlineRule(md);
  if (schema.nodes['mathBlock'] !== undefined) addMathBlockRule(md);
  return md;
}

export function createMarkdownParser(schema: Schema): MarkdownParser {
  const md = buildMarkdownIt(schema);
  const handlers: Record<string, TokenHandler> = {};

  const handleTokens = (state: MarkdownParseState, tokens: Token[]): void => {
    for (const token of tokens) {
      const handler = handlers[token.type];
      if (handler === undefined) {
        throw new Error(`No markdown token handler for "${token.type}"`);
      }
      handler(state, token);
    }
  };

  const node = (name: string): NodeType | undefined => schema.nodes[name];

  const block = (
    tokenName: string,
    nodeName: string,
    getAttrs?: (token: Token) => Record<string, unknown> | null,
    fallback?: 'paragraph'
  ): void => {
    const type = node(nodeName);
    if (type === undefined) {
      // Wrapper missing from the schema: content flows into the parent,
      // textblocks fall back to plain paragraphs.
      const fallbackType = fallback === 'paragraph' ? node('paragraph') : undefined;
      handlers[`${tokenName}_open`] = (state) => {
        if (fallbackType !== undefined) state.openNode(fallbackType);
      };
      handlers[`${tokenName}_close`] = (state) => {
        if (fallbackType !== undefined) state.closeNode();
      };
      return;
    }
    handlers[`${tokenName}_open`] = (state, token) => {
      state.openNode(type, getAttrs?.(token) ?? null);
    };
    handlers[`${tokenName}_close`] = (state) => {
      state.closeNode();
    };
  };

  const inlineMark = (tokenName: string, markName: string): void => {
    const type = schema.marks[markName];
    if (type === undefined) {
      // Mark missing from the schema: keep the text, drop the formatting.
      ignore(`${tokenName}_open`, `${tokenName}_close`);
      return;
    }
    handlers[`${tokenName}_open`] = (state) => {
      state.openMark(type.create(null));
    };
    handlers[`${tokenName}_close`] = (state) => {
      state.closeMark(type);
    };
  };

  /**
   * Links open a mark only for an href the schema's link keeps, as loading
   * JSON content would; any other keeps its text. Links never nest, but the
   * stack keeps each close paired with its own open.
   */
  const linkMark = (): void => {
    const type = schema.marks['link'];
    if (type === undefined) {
      ignore('link_open', 'link_close');
      return;
    }
    const opened: boolean[] = [];
    handlers['link_open'] = (state, token) => {
      const href = allowedLinkHref(schema, type.name, attrFrom(token, 'href'));
      opened.push(href !== null);
      if (href !== null) state.openMark(type.create({ href, title: attrFrom(token, 'title') }));
    };
    handlers['link_close'] = (state) => {
      if (opened.pop() === true) state.closeMark(type);
    };
  };

  const cell = (tokenName: string, nodeName: string): void => {
    const cellType = node(nodeName);
    const paragraphType = node('paragraph');
    if (cellType === undefined || paragraphType === undefined) return;
    handlers[`${tokenName}_open`] = (state, token) => {
      state.openNode(cellType, cellAlign(token));
      state.openNode(paragraphType);
    };
    handlers[`${tokenName}_close`] = (state) => {
      state.closeNode();
      state.closeNode();
    };
  };

  /**
   * A heading where the node being built cannot take one, such as at the
   * start of a list item, whose first block must be a paragraph, parses as a
   * paragraph with its text, as HTML does, so the item holds no empty
   * paragraph before a heading.
   */
  const headingWhereItCannotStand = (): void => {
    const headingType = node('heading');
    const paragraphType = node('paragraph');
    const open = handlers['heading_open'];
    const close = handlers['heading_close'];
    if (headingType === undefined || paragraphType === undefined || open === undefined || close === undefined) return;
    const asParagraph: boolean[] = [];
    handlers['heading_open'] = (state, token) => {
      const text = !state.canAppend(headingType) && state.canAppend(paragraphType);
      asParagraph.push(text);
      if (text) state.openNode(paragraphType);
      else open(state, token);
    };
    handlers['heading_close'] = (state, token) => {
      if (asParagraph.pop() === true) state.closeNode();
      else close(state, token);
    };
  };

  const ignore = (...tokenNames: string[]): void => {
    for (const name of tokenNames) {
      handlers[name] = () => {
        // Structural token with no ProseMirror counterpart.
      };
    }
  };

  block('paragraph', 'paragraph');
  // A level the Heading configuration lacks parses at the nearest configured
  // level, as HTML and JSON content do; a heading node without Heading's level
  // rules keeps the level as written.
  block('heading', 'heading', (token) => ({
    level: resolveAttributeValue(schema, 'heading', 'level', Number(token.tag.slice(1)) || 1),
  }), 'paragraph');
  headingWhereItCannotStand();
  block('blockquote', 'blockquote');
  block('bullet_list', 'bulletList');
  block('ordered_list', 'orderedList', (token) => {
    const start = Number(token.attrGet('start') ?? '1');
    return { start: Number.isFinite(start) && start >= 0 ? start : 1 };
  });
  block('list_item', 'listItem');
  block('table', 'table');
  block('tr', 'tableRow');
  cell('th', 'tableHeader');
  cell('td', 'tableCell');
  ignore('thead_open', 'thead_close', 'tbody_open', 'tbody_close');

  handlers['inline'] = (state, token) => {
    handleTokens(state, token.children ?? []);
  };
  handlers['text'] = (state, token) => {
    state.addText(token.content);
  };
  handlers['text_special'] = (state, token) => {
    state.addText(token.content);
  };
  handlers['softbreak'] = (state) => {
    state.addText(' ');
  };

  const hardBreakType = node('hardBreak');
  handlers['hardbreak'] = (state) => {
    if (hardBreakType !== undefined) {
      state.addNode(hardBreakType, null);
    } else {
      state.addText(' ');
    }
  };

  const codeBlockType = node('codeBlock') ?? node('paragraph');
  const mathBlockType = node('mathBlock');
  if (codeBlockType !== undefined) {
    const addCodeBlock = (state: MarkdownParseState, content: string, language: string | null): void => {
      const text = content.replace(/\n$/, '');
      const attrs = codeBlockType.name === 'codeBlock' ? { language } : null;
      state.addNode(codeBlockType, attrs, text === '' ? [] : [schema.text(text)]);
    };
    handlers['fence'] = (state, token) => {
      const language = token.info.trim().split(/\s+/)[0] ?? '';
      // A `math` fence is block math, as GitHub and GitLab read it.
      if (language === 'math' && mathBlockType !== undefined) {
        state.addNode(mathBlockType, { latex: token.content.replace(/\n$/, '') });
        return;
      }
      addCodeBlock(state, token.content, language === '' ? null : language);
    };
    handlers['code_block'] = (state, token) => {
      addCodeBlock(state, token.content, null);
    };
  }

  const horizontalRuleType = node('horizontalRule');
  handlers['hr'] = (state) => {
    if (horizontalRuleType !== undefined) state.addNode(horizontalRuleType, null);
  };

  const codeMarkType = schema.marks['code'];
  handlers['code_inline'] = (state, token) => {
    if (codeMarkType === undefined) {
      state.addText(token.content);
      return;
    }
    const mark = codeMarkType.create(null);
    state.openMark(mark);
    state.addText(token.content);
    state.closeMark(codeMarkType);
  };

  inlineMark('strong', 'bold');
  inlineMark('em', 'italic');
  inlineMark('s', 'strike');
  linkMark();

  const imageType = node('image');
  if (imageType !== undefined) {
    handlers['image'] = (state, token) => {
      const src = allowedImageSource(imageType, attrFrom(token, 'src'));
      const alt = altText(token);
      // A source the Image would not load keeps the alternative text.
      if (src === null) {
        state.addText(alt);
        return;
      }
      const attrs = { src, alt: alt === '' ? null : alt, title: attrFrom(token, 'title') };
      if (imageType.isInline) {
        state.addNode(imageType, attrs);
        return;
      }
      const image = imageType.createAndFill(attrs);
      if (image === null) return;
      if (state.topType().name === 'paragraph') {
        state.splitAround(image);
      } else {
        state.addText(alt);
      }
    };
  }

  const mathInlineType = node('mathInline');
  if (mathInlineType !== undefined) {
    handlers['math_inline'] = (state, token) => {
      state.addNode(mathInlineType, { latex: token.content });
    };
  }
  if (mathBlockType !== undefined) {
    handlers['math_block'] = (state, token) => {
      state.addNode(mathBlockType, { latex: token.content });
    };
  }

  return {
    parse(markdown: string): PMNode {
      const state = new MarkdownParseState(schema);
      handleTokens(state, md.parse(markdown, {}));
      return transformTaskLists(state.finish(), schema);
    },
  };
}

/** One-shot convenience wrapper around {@link createMarkdownParser}. */
export function parseMarkdown(markdown: string, schema: Schema): PMNode {
  return createMarkdownParser(schema).parse(markdown);
}
