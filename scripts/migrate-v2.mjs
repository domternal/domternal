#!/usr/bin/env node
import { lstatSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const oldPackage = '@domternal/extension-block-controls';
const moved = new Set([
  'createFloatingMenuPlugin', 'floatingMenuPluginKey', 'FloatingMenuOptions',
  'CreateFloatingMenuPluginOptions', 'FloatingMenuKeymap',
]);

/** Edit only named ESM declarations. Preserve the rest of the source verbatim. */
export function migrateImports(source, file = 'input.ts') {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  if (tree.parseDiagnostics.length) throw new Error(file + ': fix syntax errors before migrating');
  // Namespace references can escape the current module. Do not silently
  // report success when the named ESM transform cannot establish their uses.
  function inspect(node) {
    if (ts.isStringLiteralLike(node) && node.text === oldPackage) {
      const parent = node.parent;
      if ((ts.isImportDeclaration(parent) && parent.importClause?.namedBindings
          && ts.isNamespaceImport(parent.importClause.namedBindings))
          || (ts.isExportDeclaration(parent) && (!parent.exportClause || ts.isNamespaceExport(parent.exportClause)))
          || ts.isExternalModuleReference(parent)
          || (ts.isLiteralTypeNode(parent) && ts.isImportTypeNode(parent.parent))
          || (ts.isCallExpression(parent) && (parent.expression.kind === ts.SyntaxKind.ImportKeyword
            || (ts.isIdentifier(parent.expression) && parent.expression.text === 'require')))) {
        const { line } = tree.getLineAndCharacterOfPosition(node.getStart(tree));
        throw new Error(file + ':' + (line + 1) + ': review indirect block-controls imports manually');
      }
    }
    ts.forEachChild(node, inspect);
  }
  inspect(tree);
  const edits = [];
  const newline = source.includes('\r\n') ? '\r\n' : '\n';
  for (const statement of tree.statements) {
    const input = ts.isImportDeclaration(statement);
    if (!input && !ts.isExportDeclaration(statement)) continue;
    const spec = statement.moduleSpecifier;
    if (!spec || !ts.isStringLiteral(spec) || spec.text !== oldPackage) continue;
    const clause = input ? statement.importClause : statement;
    const bindings = input ? clause?.namedBindings : statement.exportClause;
    if (!bindings || !(ts.isNamedImports(bindings) || ts.isNamedExports(bindings))) continue;
    const core = [], keep = [];
    for (const item of bindings.elements) {
      (moved.has((item.propertyName ?? item.name).text) ? core : keep).push(item.getText(tree));
    }
    if (!core.length) continue;
    const quote = spec.getText(tree)[0];
    const target = quote + '@domternal/core' + quote;
    if (!keep.length && !(input && clause.name)) {
      edits.push([spec.getStart(tree), spec.end, target]);
      continue;
    }
    // A reconstructed list must not discard inline comments or import attributes.
    if (statement.attributes || (input && clause.name) || /\/\*|\/\//u.test(bindings.getText(tree))) {
      throw new Error(file + ': split the annotated block-controls declaration manually');
    }
    const keyword = input ? 'import' : 'export';
    const allTypes = clause.isTypeOnly || core.every(name => /^type\s/u.test(name));
    const prefix = keyword + (allTypes ? ' type' : '');
    if (allTypes && !clause.isTypeOnly) {
      for (let i = 0; i < core.length; i++) core[i] = core[i].replace(/^type\s+/u, '');
    }
    const next = prefix + ' { ' + core.join(', ') + ' } from ' + target + ';';
    const rest = '{ ' + keep.join(', ') + ' }';
    edits.push([bindings.getStart(tree), bindings.end, rest]);
    edits.push([statement.end, statement.end, newline + next]);
  }
  for (const [from, to, replacement] of edits.reverse()) {
    source = source.slice(0, from) + replacement + source.slice(to);
  }
  return source;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const write = args.includes('--write');
  const paths = [...new Set(args.filter(arg => arg !== '--write'))];
  if (!paths.length) throw new Error('Usage: node scripts/migrate-v2.mjs [--write] <files...>');
  // Validate all inputs before changing any file.
  const changes = new Map();
  for (const file of paths) {
    if (!/\.[cm]?[jt]sx?$/iu.test(file) || !lstatSync(file).isFile()) {
      throw new Error('Expected a regular JS or TS file: ' + file);
    }
    const source = readFileSync(file, 'utf8');
    const next = migrateImports(source, file);
    if (next !== source) changes.set(file, next);
  }
  for (const [file, next] of changes) {
    if (write) writeFileSync(file, next);
    console.log(write ? 'Updated' : 'Would update', file);
  }
  console.log(changes.size + ' file(s) ' + (write ? 'updated' : 'would change'));
}
