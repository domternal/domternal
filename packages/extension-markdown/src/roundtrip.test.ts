/**
 * Round-trip suite: serialize(parse(md)) must reproduce the Markdown exactly
 * for the supported subset, and parse(serialize(doc)) must rebuild an equal
 * document for editor-built content.
 */
import { afterAll, describe, expect, it, vi } from 'vitest';
import {
  Blockquote,
  Bold,
  BulletList,
  Code,
  CodeBlock,
  Document,
  Editor,
  HardBreak,
  Heading,
  HorizontalRule,
  Italic,
  Link,
  ListItem,
  OrderedList,
  Paragraph,
  Strike,
  TaskItem,
  TaskList,
  Text,
} from '@domternal/core';
import { Image } from '@domternal/extension-image';
import { MathBlock, MathInline } from '@domternal/extension-math';
import { Table, TableCell, TableHeader, TableRow } from '@domternal/extension-table';
import { DOMParser as PMDOMParser } from '@domternal/pm/model';
import type { Node as PMNode, Schema } from '@domternal/pm/model';
import { parseMarkdown } from './parser/parser.js';
import { createMarkdownSerializer, serializeMarkdown } from './serializer/serializer.js';

const extensions = [
  Document,
  Text,
  Paragraph,
  Heading,
  Blockquote,
  CodeBlock,
  BulletList,
  OrderedList,
  ListItem,
  TaskList,
  TaskItem,
  HorizontalRule,
  HardBreak,
  Bold,
  Italic,
  Strike,
  Code,
  Link,
  Table,
  TableRow,
  TableCell,
  TableHeader,
  Image,
  MathInline,
  MathBlock,
];

const editor = new Editor({ extensions });
const schema: Schema = editor.state.schema;
afterAll(() => {
  editor.destroy();
});

// Reference docs must be built in the SAME schema instance the parser uses:
// doc.eq compares node types by identity, not by name.
function docFrom(html: string): PMNode {
  const container = document.createElement('div');
  container.innerHTML = html;
  return PMDOMParser.fromSchema(schema).parse(container);
}

const FIXTURE = [
  '# Title',
  '',
  'Intro with **bold**, *italic*, ~~strike~~, `code`, and [link](https://x.com/ "T").',
  '',
  'Or <https://x.com/> plain, one\\',
  'two.',
  '',
  '- one',
  '- two',
  '  - nested',
  '',
  '1. first',
  '2. second',
  '',
  '- [x] done',
  '- [ ] open',
  '',
  '> quoted',
  '',
  '```ts',
  'const a = 1;',
  '```',
  '',
  '| A | B |',
  '| --- | :---: |',
  '| 1 | **2** |',
  '',
  '![pic](https://e.com/i.png "T")',
  '',
  '---',
  '',
  '$$',
  'x = 1',
  '$$',
  '',
  'Inline $a^2$ math.',
].join('\n');

describe('markdown round trip', () => {
  it.each([
    '| Title | Date |\n| :--- | ---: |\n| Review | Today |',
    '![Photo](https://example.org/a.png)',
    '## Heading',
    '1. First\n2. Last',
    '> Quote',
    '```js\nline()\n```',
    '---',
  ])('exports an individual block with the same syntax as the whole document for %s', source => {
    const original = parseMarkdown(source, schema);
    const block = original.child(0);
    const exported = serializeMarkdown(block);
    expect(exported).toEqual({ markdown: source, warnings: [] });
    expect(createMarkdownSerializer().serialize(block)).toEqual(exported);
    expect(parseMarkdown(exported.markdown, schema).eq(original)).toBe(true);
  });

  it('distinguishes explicit left alignment from no table alignment', () => {
    const input = '| A | B | C | D |\n| :--- | --- | ---: | :---: |\n| a | b | c | d |';
    const original = parseMarkdown(input, schema);
    const result = serializeMarkdown(original);
    expect(result).toEqual({ markdown: input, warnings: [] });
    expect(parseMarkdown(result.markdown, schema).eq(original)).toBe(true);
  });

  it.each([
    '- > Quote\n- Next',
    '1. Intro\n2. ![Photo](https://example.org/a.png)\n3. Last',
    '- ```ts\n  log()\n  ```\n- End',
    '- ___\n- Next',
    '- Parent\n  - > Quote\n  - Next',
  ])('keeps a block at the start of its list item in %s', source => {
    const original = parseMarkdown(source, schema);
    for (const tightLists of [false, true]) {
      const { markdown, warnings } = serializeMarkdown(original, { tightLists });
      expect(warnings).toEqual([]);
      expect(parseMarkdown(markdown, schema).eq(original), markdown).toBe(true);
    }
  });

  it('keeps a multiline title in a single heading and reports the lost break', () => {
    const { markdown, warnings } = serializeMarkdown(docFrom('<h2>First<br>Second</h2>'));
    expect(markdown).toBe('## First Second');
    expect(warnings).toEqual([expect.objectContaining({ code: 'lossy-structure', nodeType: 'heading' })]);
    expect(parseMarkdown(markdown, schema).eq(docFrom('<h2>First Second</h2>'))).toBe(true);
  });

  it('reports trailing hard breaks that Markdown cannot preserve', () => {
    const { markdown, warnings } = serializeMarkdown(docFrom('<p>First<br>Last<br><br></p>'));
    expect(markdown).toBe('First\\\nLast');
    expect(warnings).toEqual([expect.objectContaining({ code: 'lossy-structure', nodeType: 'hardBreak' })]);
  });

  it('does not rescan all preceding siblings to parse each heading', () => {
    const match = vi.spyOn(schema.topNodeType.contentMatch, 'matchFragment');
    try {
      const count = 500;
      const doc = parseMarkdown('# Title\n\n'.repeat(count), schema);
      expect(doc.childCount).toBe(count);
      expect(doc.lastChild?.type.name).toBe('heading');
      const visited = match.mock.calls.reduce((sum, [fragment]) => sum + fragment.childCount, 0);
      expect(visited).toBeLessThan(count * 5);
    } finally {
      match.mockRestore();
    }
  });

  it('serialize(parse(md)) reproduces the fixture exactly', () => {
    const doc = parseMarkdown(FIXTURE, schema);
    const { markdown, warnings } = serializeMarkdown(doc);
    expect(markdown).toBe(FIXTURE);
    expect(warnings).toEqual([]);
  });

  it('parse(serialize(doc)) rebuilds an equal document', () => {
    const original = docFrom(
      '<h2>Round</h2>' +
        '<p><strong>bold</strong> and <em>italic</em> with <a href="https://x.com/">link</a></p>' +
        '<ul><li><p>a</p></li><li><p>b</p><ul><li><p>c</p></li></ul></li></ul>' +
        '<ol start="2"><li><p>two</p></li></ol>' +
        '<ul data-type="taskList"><li data-type="taskItem" data-checked="true"><p>t</p></li></ul>' +
        '<blockquote><p>q</p></blockquote>' +
        '<pre><code class="language-js">x()</code></pre>' +
        '<table><tr><th>H</th></tr><tr><td>c</td></tr></table>' +
        '<img src="https://e.com/i.png" alt="a">' +
        '<hr>' +
        '<p>end</p>'
    );
    const { markdown, warnings } = serializeMarkdown(original);
    expect(warnings).toEqual([]);
    const rebuilt = parseMarkdown(markdown, schema);
    expect(
      rebuilt.eq(original),
      `md:\n${markdown}\n\nrebuilt: ${JSON.stringify(rebuilt.toJSON())}\n\noriginal: ${JSON.stringify(original.toJSON())}`
    ).toBe(true);
  });

  it('escaped literals survive a full round trip', () => {
    const original = docFrom('<p># not heading, *not bold*, a|b, 1. not list</p>');
    const { markdown } = serializeMarkdown(original);
    expect(parseMarkdown(markdown, schema).eq(original)).toBe(true);
  });

  it.each([
    '- [x] Done\n- [ ] Later\n\n* Note',
    '- Notes\n\n* [ ] Review\n\n+ Follow up',
    '- One\n\n* Two\n\n+ Three',
    '1. First\n\n5) Fifth\n\n1. Restart',
    '- Parent\n  - [x] Done\n  * Note\n  + [ ] Later\n\n* [x] Next',
    '> 1. First\n>\n> 7) Seventh',
    '- First\n\n* Second\n  - Nested item\n\n+ Third',
  ])('preserves adjacent list boundaries, starts and task states in %s', source => {
    const original = parseMarkdown(source, schema);
    expect(original.childCount > 1 || original.firstChild?.childCount === 2).toBe(true);
    for (const tightLists of [true, false]) {
      const { markdown, warnings } = serializeMarkdown(original, { tightLists });
      expect(warnings).toEqual([]);
      expect(parseMarkdown(markdown, schema).eq(original), markdown).toBe(true);
    }
  });

  it.each(['a|b', 'a\\|b', 'a\\\\|b', '\\|x\\|'])('keeps literal pipes and backslashes in a table cell with %s', value => {
    const original = docFrom(
      '<table><tr><th>Text</th><th>Code</th><th>Math</th><th>Last</th></tr>' +
      `<tr><td>${value}</td><td><code>${value}</code></td>` +
      `<td><span data-type="math-inline" data-latex="${value}"></span></td><td>end</td></tr></table>`
    );
    const { markdown, warnings } = serializeMarkdown(original);
    expect(warnings).toEqual([]);
    const rebuilt = parseMarkdown(markdown, schema);
    const row = rebuilt.child(0).child(1);
    expect(row.child(0).textContent).toBe(value);
    expect(row.child(1).textContent).toBe(value);
    expect(row.child(2).child(0).child(0).attrs['latex']).toBe(value);
    expect(rebuilt.eq(original), markdown).toBe(true);
  });

  it.each([
    '<p>1) Introduction</p>',
    '<p>Balance<br>- 250 €</p>',
    '<p>Credit<br>+ 75 €</p>',
    '<p>Age<br>&gt; 18</p>',
    '<p>Invoice<br># 17</p>',
    '<p>Notes<br>===</p>',
    '<p>Notes<br>---</p>',
    '<blockquote><p>Notes<br>1) First</p></blockquote>',
    '<ul><li><p>Notes<br>1. First</p></li></ul>',
  ])('keeps literal line prefixes in %s', (html) => {
    const original = docFrom(html);
    const { markdown, warnings } = serializeMarkdown(original);
    expect(warnings).toEqual([]);
    expect(parseMarkdown(markdown, schema).eq(original), markdown).toBe(true);
  });

  it.each([
    'https://example.org/~me/',
    'https://example.org/a/_ping',
    'https://example.org/?x=$no',
    'https://example.org/a*b',
    'https://example.org/snake_case',
  ])('preserves both label and destination for %s', (href) => {
    const original = docFrom(`<p><a href="${href}">${href}</a></p>`);
    const { markdown, warnings } = serializeMarkdown(original);
    expect(warnings).toEqual([]);
    const rebuilt = parseMarkdown(markdown, schema);
    expect(rebuilt.textContent).toBe(href);
    expect(rebuilt.firstChild?.firstChild?.marks[0]?.attrs['href']).toBe(href);
    expect(rebuilt.eq(original), markdown).toBe(true);
  });
});

describe('Markdown content fidelity', () => {
  it.each([
    ['**', 'bold'],
    ['*', 'italic'],
    ['~~', 'strike'],
  ])('restores %s after an excluding code span', (delimiter, name) => {
    const doc = parseMarkdown(delimiter + 'before `npm` after' + delimiter + ' outside', schema);
    const para = doc.child(0);
    expect(para.child(0).marks.map(mark => mark.type.name)).toEqual([name]);
    expect(para.child(1).marks.map(mark => mark.type.name)).toEqual(['code']);
    expect(para.child(2).marks.map(mark => mark.type.name)).toEqual([name]);
    expect(para.child(3).marks).toEqual([]);
  });

  it('keeps an outer mark active after a nested mark of the same kind', () => {
    const doc = parseMarkdown('**before **nested** after** outside', schema);
    expect(doc.eq(docFrom('<p><strong>before nested after</strong> outside</p>'))).toBe(true);
  });

  it.each(['Title ##', '###', 'C#', 'Title #'])('keeps literal heading text %s', title => {
    const original = docFrom('<h2>' + title + '</h2>');
    expect(parseMarkdown(serializeMarkdown(original).markdown, schema).eq(original)).toBe(true);
  });

  it.each([' a ', '  a  ', '  ', 'one ', ' `two', '`three ', 'four`', '`five`'])('keeps inline code %j', code => {
    const doc = schema.node('doc', null, [
      schema.node('paragraph', null, [schema.text(code, [schema.mark('code')])]),
    ]);
    expect(parseMarkdown(serializeMarkdown(doc).markdown, schema).eq(doc)).toBe(true);
  });

  it.each(['line', 'line\n', 'line\n\n', '\n', ''])('keeps the original line endings in fenced code %j', code => {
    const doc = schema.node('doc', null, [
      schema.node('codeBlock', { language: 'ts' }, code ? schema.text(code) : []),
    ]);
    expect(parseMarkdown(serializeMarkdown(doc).markdown, schema).eq(doc)).toBe(true);
  });

  it('keeps the first ordinal of a zero-based list', () => {
    const doc = docFrom('<ol start="0"><li>Zero</li><li>One</li></ol>');
    expect(parseMarkdown(serializeMarkdown(doc).markdown, schema).eq(doc)).toBe(true);
  });

  it('keeps inline code in image alternative text', () => {
    const doc = parseMarkdown('![Install `npm` **here**](https://example.com/image.png)', schema);
    expect(doc.child(0).attrs['alt']).toBe('Install npm here');
  });

  it('warns once when pipe table headers do not match the document', () => {
    const doc = docFrom('<table><tr><td>A</td><td>B</td></tr><tr><th>C</th><td>D</td></tr></table>');
    const { warnings } = serializeMarkdown(doc);
    expect(warnings).toEqual([expect.objectContaining({ code: 'lossy-structure', nodeType: 'table' })]);
  });
});
