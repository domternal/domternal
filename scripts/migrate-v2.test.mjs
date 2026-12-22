import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { migrateImports } from './migrate-v2.mjs';

const pkg = '@domternal/extension-block-controls';
const mixed = "import { FloatingMenu, type FloatingMenuOptions as Menu, floatingMenuPluginKey } from '" + pkg + "';";
const expected = "import { FloatingMenu } from '" + pkg + "';\nimport { type FloatingMenuOptions as Menu, floatingMenuPluginKey } from '@domternal/core';";

test('moves the plugin declarations while preserving aliases and the extension', () => {
  assert.equal(migrateImports(mixed), expected);
  assert.equal(migrateImports(expected), expected);
  const line = 'export type { FloatingMenuKeymap as Keys } from "' + pkg + '";';
  assert.equal(migrateImports(line), line.replace(pkg, '@domternal/core'));
  const all = "import { /* used */ createFloatingMenuPlugin } from '" + pkg + "';";
  assert.equal(migrateImports(all), all.replace(pkg, '@domternal/core'));
  assert.equal(migrateImports('// ' + mixed), '// ' + mixed);
  assert.equal(migrateImports(mixed + '\r\n'), (expected + '\n').replaceAll('\n', '\r\n'));
});

test('refuses to drop comments and refuses invalid syntax', () => {
  assert.throws(() => migrateImports(mixed.replace('type', '/* note */ type')), /manually/u);
  assert.throws(() => migrateImports('import {'), /syntax/u);
});

test('dry run is the default and failed validation does not partially update files', t => {
  const dir = mkdtempSync(join(tmpdir(), 'domternal-migrate-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'editor.ts');
  writeFileSync(file, mixed);
  const run = (...args) => spawnSync(process.execPath, [join(import.meta.dirname, 'migrate-v2.mjs'), file, ...args]);
  assert.equal(run().status, 0);
  assert.equal(readFileSync(file, 'utf8'), mixed);
  assert.notEqual(run('--write', join(dir, 'missing.vue')).status, 0);
  assert.equal(readFileSync(file, 'utf8'), mixed);
  assert.equal(run('--write').status, 0);
  assert.equal(readFileSync(file, 'utf8'), expected);
});

test('does not silently skip indirect imports, namespace uses or re-exports', () => {
  for (const line of [
    "import * as Blocks from '" + pkg + "';",
    "export * from '" + pkg + "';",
    "const { floatingMenuPluginKey } = require('" + pkg + "');",
    "type Keys = import('" + pkg + "').FloatingMenuKeymap;",
    "const menu = await import('" + pkg + "');",
  ]) assert.throws(() => migrateImports(line), /review indirect/u);
});

test('split type-only options do not create an empty runtime import', () => {
  const input = "import { FloatingMenu, type FloatingMenuOptions } from '" + pkg + "';";
  assert.match(migrateImports(input), /import type \{ FloatingMenuOptions \}/u);
});
