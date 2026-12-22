/**
 * Markdown parse state: token stream in, ProseMirror nodes out. Same shape as
 * prosemirror-markdown's parse state, built on `@domternal/pm` types.
 */
import { Mark } from '@domternal/pm/model';
import type { Attrs, ContentMatch, MarkType, Node as PMNode, NodeType, Schema } from '@domternal/pm/model';

interface StackFrame {
  type: NodeType;
  attrs: Attrs | null;
  content: PMNode[];
  /** Position in the parent's content expression after the children already parsed. */
  match: ContentMatch | null;
  /** Discard the frame when it closes empty (paragraph split around a block image). */
  discardWhenEmpty: boolean;
}

function maybeMerge(a: PMNode, b: PMNode): PMNode | null {
  if (a.isText && b.isText && Mark.sameSet(a.marks, b.marks)) {
    return (a as PMNode & { withText: (text: string) => PMNode }).withText(
      (a.text ?? '') + (b.text ?? '')
    );
  }
  return null;
}

export class MarkdownParseState {
  readonly schema: Schema;
  private readonly stack: StackFrame[] = [];
  private marks: readonly Mark[] = Mark.none;
  private readonly enclosingMarks: (readonly Mark[])[] = [];

  constructor(schema: Schema) {
    this.schema = schema;
    this.openNode(schema.topNodeType);
  }

  private top(): StackFrame {
    const frame = this.stack[this.stack.length - 1];
    if (frame === undefined) throw new Error('markdown parse stack underflow');
    return frame;
  }

  /** The node type currently being built (for split decisions). */
  topType(): NodeType {
    return this.top().type;
  }

  /**
   * @experimental Whether the node being built can take a child of this type next, for a
   * token handler that places a block only where the schema allows it.
   */
  canAppend(type: NodeType): boolean {
    return !!this.top().match?.matchType(type);
  }

  push(node: PMNode): void {
    const frame = this.top();
    frame.content.push(node);
    frame.match = frame.match?.matchType(node.type) ?? null;
  }

  addText(text: string): void {
    if (text === '') return;
    const content = this.top().content;
    const last = content[content.length - 1];
    const node = this.schema.text(text, this.marks);
    const merged = last !== undefined ? maybeMerge(last, node) : null;
    if (merged !== null) {
      content[content.length - 1] = merged;
    } else {
      this.push(node);
    }
  }

  openMark(mark: Mark): void {
    // An inner mark can exclude an outer one, or reuse its type. Markdown
    // closes in nesting order, so restore the exact set from the opening tag.
    this.enclosingMarks.push(this.marks);
    this.marks = mark.addToSet(this.marks);
  }

  closeMark(type: MarkType): void {
    this.marks = this.enclosingMarks.pop() ?? type.removeFromSet(this.marks);
  }

  addNode(type: NodeType, attrs: Attrs | null, content?: PMNode[]): PMNode | null {
    const node = type.createAndFill(attrs, content, type.isInline ? this.marks : undefined);
    if (node === null) return null;
    this.push(node);
    return node;
  }

  openNode(type: NodeType, attrs: Attrs | null = null, discardWhenEmpty = false): void {
    this.stack.push({ type, attrs, content: [], match: type.contentMatch, discardWhenEmpty });
  }

  closeNode(): PMNode | null {
    this.marks = Mark.none;
    this.enclosingMarks.length = 0;
    const frame = this.stack.pop();
    if (frame === undefined) throw new Error('markdown parse stack underflow');
    if (frame.discardWhenEmpty && frame.content.length === 0) return null;
    const node = frame.type.createAndFill(frame.attrs, frame.content);
    if (node === null) return null;
    this.push(node);
    return node;
  }

  /**
   * Close the innermost frame and reopen the same type after inserting
   * `node` as a sibling: how a block-level image escapes its paragraph.
   */
  splitAround(node: PMNode): void {
    const frame = this.stack.pop();
    if (frame === undefined) throw new Error('markdown parse stack underflow');
    if (frame.content.length > 0) {
      const closed = frame.type.createAndFill(frame.attrs, frame.content);
      if (closed !== null) this.push(closed);
    }
    this.push(node);
    this.openNode(frame.type, frame.attrs, true);
  }

  /** Build the final document; called once after all tokens are consumed. */
  finish(): PMNode {
    while (this.stack.length > 1) this.closeNode();
    const frame = this.stack.pop();
    if (frame === undefined) throw new Error('markdown parse stack underflow');
    const doc = frame.type.createAndFill(frame.attrs, frame.content);
    if (doc === null) throw new Error('markdown parse produced an invalid document');
    return doc;
  }
}
