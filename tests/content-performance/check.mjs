import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { performance } from 'node:perf_hooks';
import { CharacterCount } from '../../packages/core/dist/index.js';

const { Schema } = createRequire(new URL('../../packages/core/package.json', import.meta.url))('@domternal/pm/model');
const schema = new Schema({ nodes: { doc: { content: 'paragraph+' }, paragraph: { content: 'text*' }, text: {} } });
const block = index => schema.node('paragraph', null, [
  schema.text(('Paragraph ' + index + ' with several words and punctuation. ').repeat(4)),
]);
const document = schema.node('doc', null, Array.from({ length: 5000 }, (_, i) => block(i)));
const state = { doc: document };
const storage = {};
// Measure the distributed extension without timing browser layout or fixture creation.
CharacterCount.config.onCreate.call({
  editor: { view: { state } }, storage, options: { mode: 'textSize', limit: null, wordLimit: null },
});

function read(doc) {
  state.doc = doc;
  return [storage.words(), storage.characters()];
}
function rescan(doc) {
  return [doc.textBetween(0, doc.content.size, ' ').match(/\S+/gu).length, doc.textContent.length];
}
function timed(reader, inputs, expected) {
  const start = performance.now();
  const results = inputs.map(reader);
  const elapsed = performance.now() - start;
  assert.deepEqual(results, expected);
  return elapsed / inputs.length;
}

const ratios = [];
const timings = [];
for (let round = 0; round < 10; round++) {
  // Share the unchanged blocks, but never reuse the edited block across samples.
  const inputs = Array.from({ length: 6 }, (_, index) => document.copy(
    document.content.replaceChild(2000, block('edit ' + round + ' ' + index + ' ' + 'extra '.repeat(index)))
  ));
  const expected = inputs.map(rescan);
  const pair = round % 2 ? [read, rescan] : [rescan, read];
  const samples = new Map(pair.map(reader => [reader, timed(reader, inputs, expected)]));
  if (round < 3) continue;
  const time = samples.get(read);
  timings.push(time);
  ratios.push(samples.get(rescan) / Math.max(time, 0.001));
}
const median = values => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const ratio = median(ratios);
console.log('[content-performance] 5000 blocks, one edit: ' + median(timings).toFixed(3) +
  ' ms per count pair, ' + ratio.toFixed(1) + 'x vs full text scan');
// A substantial margin below the observed improvement tolerates noisy shared runners.
// A regression to a full scan would be close to 1x even on faster CPUs.
assert.ok(ratio >= 3, 'Repeated word and character counts regressed. Inspect unchanged text block reuse.');
