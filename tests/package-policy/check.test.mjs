/**
 * Fixture tests for the manifest policy gate and the publish transform it runs.
 *
 * The transform is the only code between a working tree and npm, and npm is a
 * place nothing can be taken back from: a wrong compatibility range or a dangling export
 * condition is public the moment it lands. So its behaviour is pinned here on
 * hand-written manifests rather than only on the real workspace manifests, which all
 * happen to be correct and would therefore prove nothing about the failures.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import semver from 'semver';
import {
  STYLE_IMPORT,
  discoverPublishablePackages,
  installedVersion,
  lockstepViolations,
  packageFailures,
  peerRangeFailures,
  proReferenceFailures,
  publicMetadataFailures,
  publicContext7Failures,
  publicReadmeFailures,
  requiredNodeFloor,
} from './check.mjs';
import {
  exportTargets,
  preparePublishManifest,
  publishBlockers,
  runtimeDependencyRange,
  versionRange,
} from '../../scripts/prepare-publish-manifest.mjs';

/** A throwaway packages/ directory built from `{ dirName: manifest }`. */
function packagesFixture(entries) {
  const root = mkdtempSync(join(tmpdir(), 'domternal-policy-'));
  for (const [name, manifest] of Object.entries(entries)) {
    mkdirSync(join(root, name));
    writeFileSync(join(root, name, 'package.json'), JSON.stringify(manifest, null, 2));
  }
  return root;
}

test('discovery refuses a publishable package outside the scope', () => {
  /* The whole point of discovering rather than listing. A filter here would
     drop the stray package from every check and still print OK. */
  const root = packagesFixture({ stray: { name: 'domternal-core', version: '0.15.0' } });
  assert.throws(() => discoverPublishablePackages(root), /must be named @domternal\//);
  rmSync(root, { recursive: true, force: true });
});

test('discovery skips private packages and anything that is not a directory', () => {
  const root = packagesFixture({
    core: { name: '@domternal/core', version: '0.15.0' },
    fixture: { name: 'internal-fixture', version: '0.0.0', private: true },
  });
  writeFileSync(join(root, '.DS_Store'), 'not a package');
  const found = discoverPublishablePackages(root).map(({ manifest }) => manifest.name);
  assert.deepEqual(found, ['@domternal/core']);
  rmSync(root, { recursive: true, force: true });
});

test('discovery refuses two directories claiming the same package name', () => {
  const root = packagesFixture({
    core: { name: '@domternal/core', version: '0.15.0' },
    'core-copy': { name: '@domternal/core', version: '0.15.0' },
  });
  assert.throws(() => discoverPublishablePackages(root), /duplicate publishable package/);
  rmSync(root, { recursive: true, force: true });
});

test('lockstep reports the buckets, not just that they exist', () => {
  assert.deepEqual(lockstepViolations([{ name: 'a', version: '1.0.0' }]), []);
  assert.deepEqual(
    lockstepViolations([
      { name: '@domternal/core', version: '0.15.0' },
      { name: '@domternal/pm', version: '0.15.0' },
      { name: '@domternal/extension-toc', version: '0.16.0' },
    ]),
    ['0.15.0: @domternal/core, @domternal/pm', '0.16.0: @domternal/extension-toc']
  );
});

test('public npm metadata is searchable without assigning another framework to a wrapper', () => {
  const base = {
    name: '@domternal/react',
    description: 'MIT-licensed React components for the Domternal rich text editor',
    keywords: ['react', 'prosemirror', 'editor', 'rich-text-editor', 'typescript', 'domternal'],
  };
  assert.deepEqual(publicMetadataFailures(base), []);
  assert.match(
    publicMetadataFailures({
      ...base,
      keywords: base.keywords.filter((word) => word !== 'react'),
    })[0],
    /missing its own framework/
  );
  assert.match(
    publicMetadataFailures({ ...base, keywords: [...base.keywords, 'angular'] }).find((failure) =>
      failure.includes('another wrapper')
    ),
    /"angular"/
  );
  assert.match(
    publicMetadataFailures({ ...base, description: 'React bindings' }).find((failure) =>
      failure.includes('description')
    ),
    /rich text editor/
  );

  /* Extensions are searched for on their own, so their descriptions name the
     product as well, not the bare "Domternal editor" they once carried. */
  const extension = {
    name: '@domternal/extension-emoji',
    description:
      'MIT-licensed emoji picker and :shortcode: autocomplete for the Domternal rich text editor',
    keywords: ['emoji', 'prosemirror', 'rich-text-editor', 'typescript', 'domternal'],
  };
  assert.deepEqual(publicMetadataFailures(extension), []);
  assert.match(
    publicMetadataFailures({
      ...extension,
      description: 'Emoji extension for Domternal editor',
    }).find((failure) => failure.includes('description')),
    /rich text editor/
  );
});

test('the math package describes its optional KaTeX adapter', () => {
  const math = {
    name: '@domternal/extension-math',
    keywords: ['domternal', 'prosemirror', 'rich-text-editor', 'typescript'],
    description: 'LaTeX for the Domternal rich text editor with an optional KaTeX adapter',
  };
  assert.deepEqual(publicMetadataFailures(math), []);
  const incorrect = {
    ...math,
    description: 'LaTeX for the Domternal rich text editor (KaTeX by default)',
  };
  assert.deepEqual(publicMetadataFailures(incorrect), [
    '@domternal/extension-math: description must identify the KaTeX adapter as optional',
  ]);
});

test('Pro issue forms and package summaries link to current terms without repeating thresholds', () => {
  const links =
    '[agreement](https://domternal.dev/license/) and [guide](https://domternal.dev/license-explained/)';
  const check = (text) => proReferenceFailures('pro_bug_report.yml', text);
  assert.deepEqual(check('Reduce the reproduction to synthetic content. ' + links), []);
  for (const claim of [
    'From Pro 1.9.0, production use is free for organizations with fewer than 100 people.',
    'At 50 employees, contact sales.',
    'Production use of Pro 1.x is free for everyone.',
    'Under €1 million in annual revenue.',
    'Free for fewer than 50\n  people.',
  ]) {
    assert.match(check(links + ' ' + claim)[0], /repeating thresholds/);
  }
  for (const slug of ['license', 'license-explained']) {
    assert.match(check(links.replace('/' + slug + '/', '/obsolete/'))[0], /missing link/);
  }
});

test('the public README inventory follows discovered packages and distinguishes JavaScript from CSS', () => {
  const packages = [
    { manifest: { name: '@domternal/core' } },
    { manifest: { name: '@domternal/react' } },
    { manifest: { name: '@domternal/extension-table' } },
  ];
  const readme = `
JavaScript exports are tree-shakeable; the optional theme ships as one complete CSS stylesheet.

**70+ extensions across core and 1 extension packages**
**17,000+ automated test executions**
**150+ CSS custom properties**

[Explore Pro](#domternal-pro)

## Packages

| Package | Description |
|---|---|
| [\`@domternal/core\`](url) | Core |
| [\`@domternal/react\`](url) | React |
| [\`@domternal/extension-table\`](url) | Table |

The table above lists all 3 current MIT packages.

## Domternal Pro

| Organization | MIT packages | Pro 1.x from 1.9.0 |
| --- | --- | --- |
| Organizations with fewer than 50 people and under €1 million in annual revenue | Free | Free, production use included |
| Organizations with 50 or more people or at least €1 million in annual revenue | Free | Free evaluation. Production requires Team or Enterprise unless a transition period, grace period or written exception applies. |

Your application can serve any number of end users. Affiliated companies count together.
If the client determines what the application does or you build it solely for them, assess the client's group.
Earlier releases keep the terms they shipped with. Future major versions may have different terms.
[Agreement](https://domternal.dev/license/) · [Guide](https://domternal.dev/license-explained/#headcount) · [Client work](https://domternal.dev/license/#section-3-e) · [Calculator](https://domternal.dev/pricing/#eligibility)
`;
  assert.deepEqual(publicReadmeFailures(readme, packages), []);
  assert.match(
    publicReadmeFailures(readme.replace('all 3 current', 'all 4 current'), packages).find(
      (failure) => failure.includes('package count')
    ),
    /expected 3/
  );
  assert.match(
    publicReadmeFailures(
      readme.replace('| [`@domternal/react`](url) | React |\n', ''),
      packages
    ).find((failure) => failure.includes('not listed')),
    /@domternal\/react/
  );
  assert.match(
    publicReadmeFailures(
      readme.replace('JavaScript exports are', 'Every package is'),
      packages
    ).find((failure) => failure.includes('theme stylesheet')),
    /theme stylesheet/
  );
  for (const claim of [
    '70+ extensions',
    '17,000+ automated test executions',
    '150+ CSS custom properties',
  ]) {
    assert.match(
      publicReadmeFailures(readme.replace(claim, 'outdated claim'), packages).find((failure) =>
        failure.includes('threshold')
      ),
      /no longer states/
    );
  }
  for (const [original, incorrect] of [
    ['Future major versions may have different terms.', ''],
    ['#domternal-pro', '#wrong-section'],
    ["assess the client's group", "assess the agency's group"],
    ['| Organizations with fewer than 50', '| Organizations with 50 or fewer'],
    ['50 or more', 'more than 50'],
    ['and under €1 million', 'or under €1 million'],
    ['under €1 million', 'at most €1 million'],
    ['or at least €1 million', 'and at least €1 million'],
    ['at least €1 million', 'over €1 million'],
    ['any number of end users', 'up to 100 end users'],
    [
      'Production requires Team or Enterprise unless a transition period, grace period or written exception applies.',
      'Production always requires a subscription.',
    ],
    ['grace period or written exception', 'grace period'],
    ['https://domternal.dev/license/)', 'https://domternal.dev/terms/)'],
    ['license-explained/#headcount', 'license-explained/#wrong-section'],
    ['#section-3-e', '#section-3-b'],
    ['#eligibility', '#request'],
    ['1.9.0', '1.8.0'],
  ]) {
    assert.ok(
      publicReadmeFailures(readme.replace(original, incorrect), packages).length > 0,
      incorrect
    );
  }
  assert.deepEqual(
    publicReadmeFailures(readme.replace(' Affiliated companies count together.', ''), packages),
    ['README: Pro eligibility rule no longer states "Affiliated companies count together."']
  );
});

test('Context7 keeps framework, package, source, licensing and deployment facts precise', () => {
  const packages = Array.from({ length: 17 }, (_, index) => ({
    manifest: { name: `@domternal/package-${String(index)}` },
  }));
  const migration =
    'When all Pro editor packages, including core, are 1.9.0 or later in the 1.x line, the editor needs no license key. The compatibility APIs configureProLicense, setLicenseKey, getLicenseStatus and assertProProductionLicense can set or report legacy status. They do not control feature access or add license markings. For older packages follow the licensing and migration instructions for that version.';
  const config = {
    description:
      'Framework-agnostic editor with Angular, React, Vue and Vanilla packages. MIT licensed.',
    rules: [
      'JavaScript extension exports are tree-shakeable.',
      'Domternal Free is the current set of 17 MIT-licensed @domternal packages. Domternal Pro is a separate suite distributed through public npm with a private source repository. It is not open source. Pro 1.x from 1.9.0 is free for organizations with fewer than 50 people and under €1 million in annual revenue. Earlier releases keep the terms they shipped with. Future major versions may have different terms.',
      'Organizations with 50 or more people or at least €1 million in annual revenue may evaluate Pro for free. Production requires Team or Enterprise unless a transition period, grace period or written exception applies.',
      'Your application can serve any number of end users.',
      'Affiliated companies count together.',
      "If the client determines what the application does or you build it solely for them, assess the client's group. See https://domternal.dev/license/#section-3-e.",
      'See https://domternal.dev/license/#1-definitions and https://domternal.dev/license/#3-crossing-the-threshold.',
      'The separate @domternal-pro/extension-export-fonts package uses OFL-1.1.',
      migration,
      'Pro licensing sends no activation requests, license telemetry or usage metrics to Domternal.',
      'In the public Domternal playground, running an AI command can send your instruction and document content through a Domternal-operated proxy.',
      'Domternal Pro requires no Domternal-operated editor cloud. See https://domternal.dev/free-vs-pro/ and https://domternal.dev/license-explained/.',
    ],
  };
  assert.deepEqual(publicContext7Failures(config, packages), []);
  assert.match(
    publicContext7Failures(
      { ...config, rules: config.rules.filter((rule) => !rule.includes('no license key')) },
      packages
    )[0],
    /needs no license key/
  );
  for (const [original, incorrect] of [
    [
      'all Pro editor packages, including core, are 1.9.0 or later in the 1.x line',
      'one Pro package is 1.9.0 or later in the 1.x line',
    ],
    ['setLicenseKey', ''],
    ['set or report legacy status', 'have no effect'],
    ['do not control feature access or add license markings', 'control access'],
    ['follow the licensing and migration instructions for that version', 'skip all setup'],
  ]) {
    const rules = config.rules.map((rule) => rule.replace(original, incorrect));
    assert.ok(
      publicContext7Failures({ ...config, rules }, packages).some((failure) =>
        failure.includes('migration rule')
      ),
      incorrect
    );
  }
  for (const phrase of ['The APIs have no effect.', 'Never generate license key setup.']) {
    const rules = config.rules.map((rule) => (rule === migration ? rule + ' ' + phrase : rule));
    assert.ok(
      publicContext7Failures({ ...config, rules }, packages).some((failure) =>
        failure.includes('overstates')
      )
    );
  }
  for (const [original, incorrect] of [
    ['fewer than 50', '50 or fewer'],
    ['Pro 1.x from 1.9.0', 'every release'],
    ['Future major versions may have different terms.', ''],
    ['50 or more', 'more than 50'],
    ['and under €1 million', 'or under €1 million'],
    ['under €1 million', 'at most €1 million'],
    ['or at least €1 million', 'and at least €1 million'],
    ['at least €1 million', 'over €1 million'],
    ['OFL-1.1', 'Domternal Pro License Agreement'],
    ['Affiliated companies count together.', 'Affiliated companies count separately.'],
    ["assess the client's group", "assess the agency's group"],
    ['#1-definitions', '#other-section'],
    ['#3-crossing-the-threshold', '#other-section'],
    ['#section-3-e', '#section-3-b'],
    ['grace period or written exception', 'grace period'],
    [
      'Pro licensing sends no activation requests, license telemetry or usage metrics to Domternal.',
      'It sends nothing to Domternal.',
    ],
    [
      'In the public Domternal playground, running an AI command can send your instruction and document content through a Domternal-operated proxy.',
      'The public AI demo processes document content entirely in the browser.',
    ],
    ['any number of end users', 'up to 100 end users'],
  ]) {
    const rules = config.rules.map((rule) => rule.replace(original, incorrect));
    assert.ok(publicContext7Failures({ ...config, rules }, packages).length > 0, incorrect);
  }
  /* The key model must not come back next to the new facts: assistants would
     go on generating license setup for packages that need none. */
  for (const retired of [
    'Domternal Pro is a commercially licensed suite.',
    'Production use requires a Commercial Key.',
  ]) {
    assert.match(
      publicContext7Failures({ ...config, rules: [...config.rules, retired] }, packages).find(
        (failure) => failure.includes('retired')
      ),
      /retired Pro key model/
    );
  }
  assert.match(
    publicContext7Failures(
      {
        ...config,
        rules: config.rules.map((rule) => rule.replace('17 MIT-licensed', '18 MIT-licensed')),
      },
      packages
    )[0],
    /package inventory/
  );
  assert.match(
    publicContext7Failures(
      {
        ...config,
        rules: [...config.rules, 'Extensions are tree-shakeable: the bundler strips the rest'],
      },
      packages
    ).find((failure) => failure.includes('tree-shaking')),
    /JavaScript export boundary/
  );
});

test('the compatibility range keeps the minor floor and excludes the next major', () => {
  assert.equal(versionRange('0.15.0'), '>=0.15.0 <1.0.0');
  /* A patch keeps the floor where its minor put it, while the upper bound
     prevents a future breaking major from satisfying an old package. */
  assert.equal(versionRange('0.12.1'), '>=0.12.0 <1.0.0');
  assert.equal(versionRange('1.4.17'), '>=1.4.0 <2.0.0');
  assert.equal(versionRange('2.3.4'), '>=2.3.0 <3.0.0');
  assert.throws(() => versionRange('next'), /not a plain MAJOR\.MINOR\.PATCH/);
});

test('runtime dependency ranges require the coordinated patch while excluding the next major', () => {
  assert.equal(runtimeDependencyRange('0.15.0'), '>=0.15.0 <1.0.0');
  assert.equal(runtimeDependencyRange('0.12.1'), '>=0.12.1 <1.0.0');
  assert.equal(runtimeDependencyRange('1.4.17'), '>=1.4.17 <2.0.0');
  assert.equal(runtimeDependencyRange('2.3.4'), '>=2.3.4 <3.0.0');
  assert.throws(() => runtimeDependencyRange('next'), /not a plain MAJOR\.MINOR\.PATCH/);
});

test('a prerelease is refused rather than reduced to its release part', () => {
  /* `1.0.0-rc.1` would otherwise derive `>=1.0.0 <2.0.0`, and semver ranges exclude
     prereleases: the whole workspace would publish at 1.0.0-rc.1 declaring a
     range that 1.0.0-rc.1 does not satisfy, so installing the rc would fail
     with ETARGET until a stable 1.0.0 existed. Both gates would stay green
     while that happened, which is why it is refused here. */
  assert.throws(() => versionRange('1.0.0-rc.1'), /decided by hand/);
  assert.throws(() => versionRange('2.0.0-0'), /decided by hand/);
  assert.throws(() => versionRange('0.16.0+build.5'), /decided by hand/);
  for (const version of ['0.0.0-stage', '1.0.0-rc.1', '2.0.0-0', '0.16.0+build.5']) {
    assert.throws(() => runtimeDependencyRange(version), /decided by hand/);
    assert.throws(
      () =>
        preparePublishManifest({
          name: '@domternal/core',
          version,
          dependencies: { '@domternal/pm': 'workspace:*' },
        }),
      /decided by hand/
    );
  }
});

test('the transform drops devDependencies and pins only the workspace protocol', () => {
  const { prepared, changes } = preparePublishManifest({
    name: '@domternal/core',
    version: '0.15.0',
    dependencies: { '@domternal/pm': 'workspace:*', linkifyjs: '^4.3.2' },
    devDependencies: { typescript: '~5.9.3' },
  });
  assert.equal(prepared.devDependencies, undefined);
  assert.deepEqual(prepared.dependencies, {
    '@domternal/pm': '>=0.15.0 <1.0.0',
    linkifyjs: '^4.3.2',
  });
  assert.deepEqual(changes, ['dropped devDependencies', 'pinned @domternal/pm to >=0.15.0 <1.0.0']);
});

test('a core patch cannot retain an older PM release while peer compatibility keeps its minor floor', () => {
  const source = {
    name: '@domternal/core',
    version: '1.3.1',
    dependencies: { '@domternal/pm': 'workspace:*', linkifyjs: '^4.3.2' },
  };
  const { prepared } = preparePublishManifest(source);
  const range = prepared.dependencies['@domternal/pm'];
  assert.equal(range, '>=1.3.1 <2.0.0');
  assert.equal(semver.satisfies('1.3.0', range), false);
  assert.equal(semver.satisfies('1.3.1', range), true);
  assert.equal(semver.satisfies('1.4.0', range), true);
  assert.equal(semver.satisfies('2.0.0', range), false);
  assert.equal(prepared.dependencies.linkifyjs, '^4.3.2');
  assert.equal(source.dependencies['@domternal/pm'], 'workspace:*');
  assert.deepEqual(preparePublishManifest(prepared), { prepared, changes: [] });

  const peer = preparePublishManifest({
    name: '@domternal/extension-image',
    version: '1.3.1',
    peerDependencies: {
      '@domternal/core': versionRange('1.3.1'),
      '@domternal/pm': versionRange('1.3.1'),
    },
  }).prepared;
  assert.deepEqual(peer.peerDependencies, {
    '@domternal/core': '>=1.3.0 <2.0.0',
    '@domternal/pm': '>=1.3.0 <2.0.0',
  });
});

test('the transform strips the dev-source condition wherever it sits', () => {
  const { prepared } = preparePublishManifest({
    name: '@domternal/core',
    version: '0.15.0',
    exports: {
      '.': {
        '@domternal/source': './src/index.ts',
        import: { types: './dist/index.d.ts', default: './dist/index.js' },
      },
      './nested': { browser: { '@domternal/source': './src/nested.ts', default: './dist/n.js' } },
    },
  });
  assert.deepEqual(prepared.exports, {
    '.': { import: { types: './dist/index.d.ts', default: './dist/index.js' } },
    './nested': { browser: { default: './dist/n.js' } },
  });
});

test('the transform leaves a manifest it has already prepared alone', () => {
  /* postpublish restores the file with git, but a publish that dies between the
     two leaves a prepared manifest on disk. Running it again must not turn
     ">=0.15.0 <1.0.0" into something else or report changes it did not make. */
  const source = {
    name: '@domternal/core',
    version: '0.15.0',
    dependencies: { '@domternal/pm': 'workspace:*' },
    exports: { '.': { '@domternal/source': './src/index.ts', default: './dist/index.js' } },
  };
  const once = preparePublishManifest(source).prepared;
  const twice = preparePublishManifest(once);
  assert.deepEqual(twice.prepared, once);
  assert.deepEqual(twice.changes, []);
});

test('every exports target is found, at any depth and under any condition', () => {
  assert.deepEqual(
    exportTargets({
      '.': { import: { types: './a.d.ts', default: './a.js' }, require: './a.cjs' },
      './css': './dist/theme.css',
    }),
    ['./a.d.ts', './a.js', './a.cjs', './dist/theme.css']
  );
});

test('a surviving workspace specifier blocks the publish', () => {
  /* workspace:^ is not rewritten, deliberately: only the form this repo uses is
     understood, and an unfamiliar one must stop the publish rather than reach
     npm as a literal no consumer can resolve. */
  const blockers = publishBlockers({
    name: '@domternal/probe',
    version: '0.15.0',
    dependencies: { '@domternal/core': 'workspace:^' },
  });
  assert.equal(blockers.length, 1);
  assert.match(blockers[0], /workspace protocol/);
});

test('an exports target that is missing, or that files does not ship, blocks the publish', () => {
  const root = mkdtempSync(join(tmpdir(), 'domternal-blockers-'));
  mkdirSync(join(root, 'dist'));
  writeFileSync(join(root, 'dist', 'index.js'), '');
  mkdirSync(join(root, 'src'));
  writeFileSync(join(root, 'src', 'index.ts'), '');

  const manifest = {
    name: '@domternal/probe',
    version: '0.15.0',
    files: ['dist'],
    exports: {
      '.': { default: './dist/index.js' },
      './source': './src/index.ts',
      './gone': './dist/missing.js',
    },
  };
  const blockers = publishBlockers(manifest, root);
  assert.deepEqual(blockers.sort(), [
    'the manifest points at ./dist/missing.js, which does not exist',
    'the manifest points at ./src/index.ts, which "files" does not ship',
  ]);

  /* The legacy fields are judged too. Nothing here uses `main` today, but a
     resolver that has not implemented exports reads it, and a dangling one
     fails exactly as hard. */
  assert.deepEqual(
    publishBlockers({ ...manifest, exports: undefined, main: './dist/gone.js' }, root),
    ['the manifest points at ./dist/gone.js, which does not exist']
  );

  /* The shipped case: src/index.ts exists here, so only "files" separates a
     working consumer from ERR_MODULE_NOT_FOUND. That distinction is the whole
     reason this check reads both. */
  assert.deepEqual(publishBlockers({ ...manifest, exports: { '.': './dist/index.js' } }, root), []);
  rmSync(root, { recursive: true, force: true });
});

test('a package whose compatibility range did not move with its version is reported', () => {
  const root = mkdtempSync(join(tmpdir(), 'domternal-failures-'));
  writeFileSync(join(root, 'LICENSE'), 'MIT');
  const failures = packageFailures(
    {
      directory: root,
      name: 'extension-toc',
      manifest: {
        name: '@domternal/extension-toc',
        version: '0.16.0',
        license: 'MIT',
        description: 'd',
        author: 'a',
        homepage: 'h',
        bugs: { url: 'u' },
        keywords: ['k'],
        sideEffects: false,
        files: ['LICENSE'],
        repository: { directory: 'packages/extension-toc' },
        peerDependencies: { '@domternal/core': '>=0.15.0 <1.0.0' },
        scripts: { prepublishOnly: 'x', postpublish: 'y' },
      },
    },
    new Set(['@domternal/core']),
    'MIT'
  );
  assert.ok(
    failures.some((failure) =>
      /peerDependencies\.@domternal\/core is ">=0\.15\.0 <1\.0\.0"/.test(failure)
    ),
    failures.join('\n')
  );
  rmSync(root, { recursive: true, force: true });
});

test('the Node floor is read from .nvmrc, not written into the gate', () => {
  assert.equal(requiredNodeFloor('22\n'), '>=22');
  assert.equal(requiredNodeFloor('v24'), '>=24');
  assert.equal(requiredNodeFloor('  20.11.0  '), '>=20');
  assert.throws(() => requiredNodeFloor('lts/*'), /does not name a Node major/);
});

test('a package whose engines.node disagrees with .nvmrc is reported', () => {
  /* The exact drift this closes: twelve packages said >=20 while everything was
     tested on 22, and six said nothing at all. Both shapes must fail. */
  const root = mkdtempSync(join(tmpdir(), 'domternal-engines-'));
  writeFileSync(join(root, 'LICENSE'), 'MIT');
  const base = {
    name: '@domternal/probe',
    version: '0.15.0',
    license: 'MIT',
    description: 'd',
    author: 'a',
    homepage: 'h',
    bugs: { url: 'u' },
    keywords: ['k'],
    sideEffects: false,
    files: ['LICENSE'],
    repository: { directory: 'packages/probe' },
    scripts: {
      prepublishOnly: 'node ../../scripts/prepare-publish-manifest.mjs',
      postpublish: 'git checkout package.json',
    },
  };
  const run = (engines) =>
    packageFailures(
      { directory: root, name: 'probe', manifest: { ...base, ...(engines ? { engines } : {}) } },
      new Set(),
      'MIT',
      '>=22'
    ).filter((failure) => failure.includes('engines.node'));

  assert.deepEqual(run({ node: '>=22' }), []);
  assert.match(run({ node: '>=20' })[0], /is ">=20", expected ">=22"/);
  assert.match(run(undefined)[0], /is undefined, expected ">=22"/);
  /* A range that merely overlaps is still a mismatch: the point is that the
     declaration and the tested version are the same statement. */
  assert.equal(run({ node: '^22.12.0 || >=24' }).length, 1);
  rmSync(root, { recursive: true, force: true });
});

test('Angular peers require the output() API even when the installed compiler satisfies the range', () => {
  const root = mkdtempSync(join(tmpdir(), 'domternal-angular-peers-'));
  try {
    const peers = ['@angular/core', '@angular/forms', '@angular/platform-browser'];
    const versions = (version) => Object.fromEntries(peers.map(name => [name, version]));
    for (const name of peers) {
      const directory = join(root, 'node_modules', name);
      mkdirSync(directory, { recursive: true });
      writeFileSync(join(directory, 'package.json'), JSON.stringify({ name, version: '21.2.20' }));
    }
    const manifest = {
      name: '@domternal/angular',
      peerDependencies: versions('>=17.3.0'),
      devDependencies: versions('^21.2.20'),
    };
    const check = () => peerRangeFailures({ directory: root, manifest });
    assert.deepEqual(check(), []);
    for (const name of peers) {
      manifest.peerDependencies[name] = '>=17.2.0';
      assert.match(check()[0], /output\(\).*17\.3\.0/);
      manifest.peerDependencies[name] = '>=17.3.0';
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a peer range that excludes the version this repository tests is reported', () => {
  const root = mkdtempSync(join(tmpdir(), 'domternal-peers-'));
  mkdirSync(join(root, 'node_modules', 'katex'), { recursive: true });
  writeFileSync(
    join(root, 'node_modules', 'katex', 'package.json'),
    JSON.stringify({ name: 'katex', version: '0.17.0' })
  );
  const entry = (peer, dev) => ({
    directory: root,
    manifest: {
      name: '@domternal/extension-math',
      peerDependencies: { '@domternal/core': '>=0.15.0 <1.0.0', katex: peer },
      devDependencies: dev === null ? {} : { katex: dev },
    },
  });

  assert.deepEqual(peerRangeFailures(entry('^0.16.0 || ^0.17.0', '^0.17.0')), []);
  assert.match(
    peerRangeFailures(entry('^0.16.0', '^0.17.0'))[0],
    /is "\^0\.16\.0", which excludes the 0\.17\.0 this repository builds and tests against/
  );
  assert.match(peerRangeFailures(entry('^0.17.0', null))[0], /not in devDependencies/);
  /* An in-scope peer is judged by the compatibility-range rule instead, not here, so it must
     not be double-reported. */
  assert.equal(
    peerRangeFailures(entry('^0.17.0', '^0.17.0')).filter((f) => f.includes('@domternal/core'))
      .length,
    0
  );
  rmSync(root, { recursive: true, force: true });
});

test('an installed version is found even when the package hides its own manifest', () => {
  /* lowlight restricts its exports map, so require.resolve throws
     ERR_PACKAGE_PATH_NOT_EXPORTED for its package.json and the peer would read
     as "not installed" while sitting right there in node_modules. */
  const root = mkdtempSync(join(tmpdir(), 'domternal-installed-'));
  const nested = join(root, 'packages', 'probe');
  mkdirSync(nested, { recursive: true });
  mkdirSync(join(root, 'node_modules', '@scope', 'pkg'), { recursive: true });
  writeFileSync(
    join(root, 'node_modules', '@scope', 'pkg', 'package.json'),
    JSON.stringify({ name: '@scope/pkg', version: '2.3.4', exports: { '.': './index.js' } })
  );
  /* Found by walking up from the package, the way pnpm's per-package trees
     require, and a scoped name is split into its two path segments. */
  assert.equal(installedVersion(nested, '@scope/pkg'), '2.3.4');
  assert.equal(installedVersion(nested, 'absent'), null);
  rmSync(root, { recursive: true, force: true });
});

test('a stylesheet import is recognised, and an ordinary import is not', () => {
  assert.equal(STYLE_IMPORT.exec("import './styles.css';")?.[1], './styles.css');
  assert.equal(STYLE_IMPORT.exec('import styles from "./a.scss";')?.[1], './a.scss');
  assert.equal(STYLE_IMPORT.exec("import { Editor } from './Editor.js';"), null);
  /* A path that merely mentions a stylesheet extension inside a longer name is
     not an import of one. */
  assert.equal(STYLE_IMPORT.exec("import './cssHelpers.js';"), null);
});
