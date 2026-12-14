#!/usr/bin/env node
// What must be true of every publishable package before it is published. This
// repository has no release automation.

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import semver from 'semver';
import {
  preparePublishManifest,
  publishBlockers,
  runtimeDependencyRange,
  versionRange,
} from '../../scripts/prepare-publish-manifest.mjs';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const packagesDir = join(repoRoot, 'packages');
const SCOPE = '@domternal/';
const PUBLISH_HOOK = 'node ../../scripts/prepare-publish-manifest.mjs';
const RESTORE_HOOK = 'git checkout package.json';

const WRAPPER_KEYWORDS = new Map([
  ['@domternal/angular', 'angular'],
  ['@domternal/react', 'react'],
  ['@domternal/vue', 'vue'],
  ['@domternal/vanilla', 'vanilla'],
]);
const FRAMEWORK_KEYWORDS = new Set(['angular', 'react', 'vue', 'vue3', 'vanilla']);

// The one package that must declare side effects: it is a stylesheet, and a
// bundler told it is side-effect free is entitled to drop it entirely.
const STYLESHEET_PACKAGE = '@domternal/theme';

/** A source file importing a stylesheet for its effect. */
export const STYLE_IMPORT =
  /(?:^|\n)\s*import\s+(?:[^'"\n]*\s+from\s+)?['"]([^'"]+\.(?:css|scss|sass))['"]/;

/**
 * Every publishable package, discovered rather than listed.
 *
 * It THROWS on a non-private package whose name is outside the scope instead of
 * filtering it out. A filter would drop such a package from every check below
 * and still print OK, which is worse than not checking at all.
 */
export function discoverPublishablePackages(directory = packagesDir) {
  const packages = [];
  const seen = new Set();
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    // packages/ picks up a .DS_Store on macOS, so directory-ness is checked
    // rather than assumed.
    if (!entry.isDirectory()) continue;
    const packageDirectory = join(directory, entry.name);
    const manifestPath = join(packageDirectory, 'package.json');
    if (!existsSync(manifestPath)) continue;
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    if (manifest.private === true) continue;
    if (typeof manifest.name !== 'string' || !manifest.name.startsWith(SCOPE)) {
      throw new Error(`${manifestPath}: every publishable package must be named ${SCOPE}*`);
    }
    if (seen.has(manifest.name)) throw new Error(`duplicate publishable package ${manifest.name}`);
    seen.add(manifest.name);
    packages.push({ directory: packageDirectory, name: entry.name, manifest });
  }
  return packages.sort((a, b) => a.manifest.name.localeCompare(b.manifest.name));
}

/** Empty while every manifest shares one version, otherwise the buckets it split into. */
export function lockstepViolations(manifests) {
  const buckets = new Map();
  for (const manifest of manifests) {
    const names = buckets.get(manifest.version) ?? [];
    names.push(manifest.name);
    buckets.set(manifest.version, names);
  }
  if (buckets.size <= 1) return [];
  return [...buckets]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([version, names]) => `${version}: ${names.sort().join(', ')}`);
}

/** Public npm metadata that keeps search results precise without mislabeling a wrapper. */
export function publicMetadataFailures(manifest) {
  const failures = [];
  const label = manifest.name;
  const keywords = new Set(manifest.keywords ?? []);

  for (const keyword of ['domternal', 'prosemirror']) {
    if (!keywords.has(keyword)) failures.push(`${label}: keywords is missing "${keyword}"`);
  }

  if (label !== '@domternal/pm' && !keywords.has('rich-text-editor')) {
    failures.push(`${label}: keywords is missing "rich-text-editor"`);
  }

  if (label !== '@domternal/pm' && label !== '@domternal/theme' && !keywords.has('typescript')) {
    failures.push(`${label}: keywords is missing "typescript"`);
  }

  if (
    label === '@domternal/extension-math' &&
    !/optional KaTeX adapter/i.test(manifest.description)
  ) {
    failures.push(`${label}: description must identify the KaTeX adapter as optional`);
  }

  const ownFramework = WRAPPER_KEYWORDS.get(label);
  if (ownFramework !== undefined) {
    if (!keywords.has(ownFramework)) {
      failures.push(`${label}: keywords is missing its own framework, "${ownFramework}"`);
    }
    for (const keyword of FRAMEWORK_KEYWORDS) {
      if (keyword === ownFramework || (ownFramework === 'vue' && keyword === 'vue3')) continue;
      if (keywords.has(keyword)) {
        failures.push(`${label}: keywords includes another wrapper's framework, "${keyword}"`);
      }
    }
  }

  if (
    (label === '@domternal/core' ||
      ownFramework !== undefined ||
      label === '@domternal/theme' ||
      label.startsWith('@domternal/extension-')) &&
    !String(manifest.description).toLowerCase().includes('rich text editor')
  ) {
    failures.push(`${label}: description does not identify it as part of a rich text editor`);
  }

  return failures;
}

const freeAssessment =
  'Free use without a paid Order requires no registration, routine reports, financial statements or 24-month headcount history.';
const endUserScope = 'Your application can serve any number of end users.';
const smallGroup = 'fewer than 50 people and under €1 million in annual revenue';
const largeGroup = '50 or more people or at least €1 million in annual revenue';
const paidUse =
  'Production requires Team or Enterprise unless a transition period, grace period or written exception applies.';
const eligibilityPath = 'docs/pro-eligibility.md';
const transferRules = [
  'at or above either limit when it first uses Pro under License 2.0 gets no initial transition',
  'Exclude sales in both directions with the buyer’s current group, even before transfer.',
  'Use the predecessor’s functional currency or, if none, its books’ currency.',
  'Convert non-euro revenue once at the historical average rate for the pre-transfer portion included, even before the buyer existed.',
  'Once a Section 16(b) assignment takes effect, a successor already Large on first use',
  'may continue the same covered production use only for the predecessor’s remaining transition, including any valid extension for a timely request.',
  'Earlier Section 3(d) deadlines still apply. The assignment neither restarts the period nor covers unrelated use.',
];

/** Keep the rules in the checked guide instead of copying them into issue forms and npm. */
export function proReferenceFailures(path, source) {
  const failures = [];
  if (
    /\b\d+\+?\s+(?:people|employees|staff|workers)\b|\b(?:headcount|annual revenue)\b|[€$]\s*\d|\bproduction use (?:of Pro .*? )?is free\b/i.test(
      source.replace(/\s+/g, ' ')
    )
  ) {
    failures.push(
      `${path}: link to Pro eligibility instead of repeating thresholds or production rules`
    );
  }
  for (const url of [
    'https://domternal.dev/license/',
    'https://domternal.dev/license-explained/',
  ]) {
    if (!source.includes(`](${url})`)) failures.push(`${path}: missing link to ${url}`);
  }
  return failures;
}

/** README package inventory and durable product statements checked against the workspace. */
export function publicReadmeFailures(readme, packages) {
  const failures = [];
  const names = packages.map(({ manifest }) => manifest.name).sort();
  const section = /## Packages\s+([\s\S]*?)\s+## Domternal Pro/.exec(readme)?.[1];
  if (section === undefined) {
    return ['README: Packages section is missing or no longer ends before Domternal Pro'];
  }

  const listed = [...section.matchAll(/\[`(@domternal\/[a-z0-9-]+)`\]/g)].map((match) => match[1]);
  const uniqueListed = [...new Set(listed)].sort();
  const missing = names.filter((name) => !uniqueListed.includes(name));
  const stale = uniqueListed.filter((name) => !names.includes(name));
  const duplicates = uniqueListed.filter(
    (name) => listed.filter((entry) => entry === name).length > 1
  );
  if (missing.length > 0)
    failures.push(`README: current packages not listed: ${missing.join(', ')}`);
  if (stale.length > 0)
    failures.push(`README: listed packages not in the workspace: ${stale.join(', ')}`);
  if (duplicates.length > 0)
    failures.push(`README: packages listed more than once: ${duplicates.join(', ')}`);

  const currentCount = /table above lists all (\d+) current MIT packages/i.exec(readme)?.[1];
  if (currentCount === undefined || Number(currentCount) !== names.length) {
    failures.push(
      `README: current MIT package count is ${currentCount ?? 'missing'}, expected ${String(names.length)}`
    );
  }

  const extensionCount = /extensions across core and (\d+) extension packages/i.exec(readme)?.[1];
  const actualExtensionCount = names.filter((name) =>
    name.startsWith('@domternal/extension-')
  ).length;
  if (extensionCount === undefined || Number(extensionCount) !== actualExtensionCount) {
    failures.push(
      `README: extension package count is ${extensionCount ?? 'missing'}, expected ${String(actualExtensionCount)}`
    );
  }

  for (const [claim, label] of [
    ['70+ extensions', 'extension threshold'],
    ['17,000+ automated test executions', 'automated test threshold'],
    ['150+ CSS custom properties', 'theme token threshold'],
  ]) {
    if (!readme.includes(claim)) failures.push(`README: ${label} no longer states "${claim}"`);
  }

  const introduction = readme.split(/^## /m)[0].replace(/\s+/g, ' ');
  if (
    !introduction.includes(
      `1.x packages from 1.9.0 are free for production use by organizations with ${smallGroup}`
    )
  ) {
    failures.push(
      'README: the introduction must explain which organizations can use Pro free in production'
    );
  }
  const pro = readme.split('## Domternal Pro')[1].split(/^## /m)[0];
  const table = pro.split('\n').map((line) => line.replace(/\s+/g, ' ').trim());
  const tierRows = [
    `| Organizations with ${smallGroup} | Free | Free, production use included |`,
    `| Organizations with ${largeGroup} | Free | Free evaluation. ${paidUse} |`,
  ];
  if (tierRows.some((row) => !table.includes(row))) {
    failures.push(
      'README: the Pro table must require both free limits and apply the subscription rules at either limit'
    );
  }

  for (const claim of [
    'Earlier releases keep the terms they shipped with.',
    'Future major versions may have different terms.',
    'Affiliated companies count together.',
    endUserScope,
    `](${eligibilityPath})`,
    '](https://domternal.dev/license/#section-3-e)',
    '](https://domternal.dev/pricing/#eligibility)',
  ]) {
    if (!pro.includes(claim))
      failures.push(`README: Pro eligibility rule no longer states "${claim}"`);
  }

  if (/every package is tree-shakeable/i.test(readme)) {
    failures.push('README: tree-shaking claim includes the complete theme stylesheet');
  }
  if (!readme.includes('JavaScript exports are tree-shakeable')) {
    failures.push('README: tree-shaking statement no longer names JavaScript exports');
  }
  if (!readme.includes('the optional theme ships as one complete CSS stylesheet')) {
    failures.push(
      'README: tree-shaking statement no longer explains the complete theme stylesheet'
    );
  }
  return failures;
}

/** The detailed rules live alongside the README and stay under the same release checks. */
export function eligibilityGuideFailures(markdown) {
  const failures = [];
  const guide = markdown.replace(/\s+/g, ' ');
  for (const claim of [
    'Pro 1.x from 1.9.0',
    smallGroup,
    'Exactly 50 people or exactly €1 million reaches the paid threshold.',
    'https://domternal.dev/license/#section-3-e',
    'contractors engaged for 20 hours a week or more',
    ...transferRules,
    'Reaching the other limit does not restart the transition.',
    'at least 180 consecutive days below both limits immediately before crossing again.',
    'This staffing rule excludes personnel who independently deliver a defined application under the provider’s direction.',
    'Invoicing through a company alone changes nothing.',
    'or who worked at least 260 hours for the group in the past three months',
    'Use euros for annual revenue even when paying in USD.',
    'the only completed year had fewer than 90 days',
    'on the first UTC day after each calendar quarter and on material changes',
    'the earliest transition started in the preceding 180 days',
    freeAssessment,
    'concrete grounds to suspect production use outside the license',
  ]) {
    if (!guide.includes(claim))
      failures.push(`${eligibilityPath}: Pro eligibility rule no longer states "${claim}"`);
  }
  if (/\bmainly for\b/i.test(guide)) {
    failures.push(
      `${eligibilityPath}: Pro headcount rule still counts contractors who work "mainly for" the organization`
    );
  }

  return failures;
}

/** Public Context7 facts that must describe the same product as the README and npm. */
export function publicContext7Failures(config, packages) {
  const failures = [];
  const description = String(config.description ?? '');
  const rules = Array.isArray(config.rules) ? config.rules.map(String) : [];
  const joinedRules = rules.join('\n');

  for (const fact of ['Framework-agnostic', 'Angular', 'React', 'Vue', 'Vanilla', 'MIT licensed']) {
    if (!description.includes(fact)) {
      failures.push(`context7.json: description is missing "${fact}"`);
    }
  }

  const packageClaim = `Domternal Free is the current set of ${String(packages.length)} MIT-licensed`;
  if (!joinedRules.includes(packageClaim)) {
    failures.push(`context7.json: package inventory no longer states "${packageClaim}"`);
  }
  for (const fact of [
    'private source repository',
    'not open source',
    `Pro 1.x from 1.9.0 is free for organizations with ${smallGroup}`,
    'Earlier releases keep the terms they shipped with.',
    'Future major versions may have different terms.',
    endUserScope,
    `Organizations with ${largeGroup} may evaluate Pro for free. ${paidUse}`,
    'The separate @domternal-pro/extension-export-fonts package uses OFL-1.1.',
    ...transferRules,
    freeAssessment,
    'concrete grounds to suspect unlicensed production use',
    'needs no license key',
    'requires no Domternal-operated editor cloud',
    'Pro licensing sends no activation requests, license telemetry or usage metrics to Domternal.',
    'In the public Domternal playground, running an AI command can send your instruction and document content through a Domternal-operated proxy.',
    'https://domternal.dev/free-vs-pro/',
    'https://domternal.dev/license-explained/',
  ]) {
    if (!joinedRules.includes(fact)) failures.push(`context7.json: rules are missing "${fact}"`);
  }
  // Pro needs no license key from 1.9.0. Wording of the old key model would
  // teach assistants to generate license setup code that no longer exists.
  for (const retired of ['commercially licensed', 'Commercial Key']) {
    if (joinedRules.toLowerCase().includes(retired.toLowerCase())) {
      failures.push(`context7.json: rules still describe the retired Pro key model ("${retired}")`);
    }
  }
  const migrationRule = rules.find((rule) => rule.includes('configureProLicense')) ?? '';
  for (const fact of [
    'all Pro editor packages, including core, are 1.9.0 or later in the 1.x line',
    'setLicenseKey',
    'getLicenseStatus',
    'assertProProductionLicense',
    'set or report legacy status',
    'do not control feature access or add license markings',
    'follow the licensing and migration instructions for that version',
  ]) {
    if (!migrationRule.includes(fact)) {
      failures.push(`context7.json: the Pro migration rule is missing "${fact}"`);
    }
  }
  if (/never generate license key setup|(?:have|has) no effect/i.test(migrationRule)) {
    failures.push(
      'context7.json: the Pro migration rule overstates the behavior of the compatibility APIs'
    );
  }
  if (joinedRules.includes('the bundler strips the rest')) {
    failures.push(
      'context7.json: tree-shaking claim is broader than the JavaScript export boundary'
    );
  }

  return failures;
}

/** Every source file under `directory`, so a stylesheet import cannot hide in a subfolder. */
export function sourceFiles(directory) {
  const found = [];
  const walk = (current) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/.test(entry.name)) found.push(full);
    }
  };
  if (existsSync(directory) && statSync(directory).isDirectory()) walk(directory);
  return found;
}

/**
 * The Node floor every package must declare, read from `.nvmrc` rather than
 * written here.
 *
 * The two had drifted: twelve packages said `>=20` while the repository tested
 * only on 22, and six said nothing at all. A floor nobody runs is not support,
 * it is a guess with a version number on it, and the drift was possible only
 * because nothing compared the two files. Node 20 reached end of life in April
 * 2026, so the guess had also stopped being defensible.
 *
 * Deliberately exact rather than "compatible with": if the day comes for the
 * ecosystem's `^22.12.0 || >=24` spelling, that is a decision to make here on
 * purpose, not one to slip past because a range happened to overlap.
 */
export function requiredNodeFloor(nvmrc) {
  const major = /^\s*v?(\d+)/.exec(nvmrc);
  if (major === null)
    throw new Error(`.nvmrc does not name a Node major: ${JSON.stringify(nvmrc)}`);
  return `>=${major[1]}`;
}

/**
 * The version of `dependency` this workspace actually has installed for
 * `directory`, or null when it is not installed there.
 *
 * Resolved through the package's own node_modules rather than the root, because
 * pnpm keeps a separate tree per package and the root would answer for a
 * different copy, or for none.
 */
export function installedVersion(directory, dependency) {
  // Walked by hand rather than through require.resolve, because a package with
  // a restricted `exports` map does not expose its own package.json, and
  // lowlight is exactly that: resolving it throws ERR_PACKAGE_PATH_NOT_EXPORTED
  // and the peer would read as "not installed" while sitting right there.
  let current = directory;
  for (;;) {
    const manifest = join(current, 'node_modules', ...dependency.split('/'), 'package.json');
    if (existsSync(manifest)) {
      try {
        return JSON.parse(readFileSync(manifest, 'utf8')).version ?? null;
      } catch {
        return null;
      }
    }
    const parent = dirname(current);
    if (parent === current) return null;
    current = parent;
  }
}

/**
 * Peer ranges on packages outside this workspace, judged against what is
 * installed here.
 *
 * These are the ranges nothing was checking: `react >=18`, `katex ^0.16.0 ||
 * ^0.17.0`, the three `@angular/*` at `>=17.1.0`. A range is a promise about
 * versions nobody here runs, so the only thing that can honestly be asserted is
 * the half that is testable: the range must admit the version this repository
 * develops and tests against, and that version must be declared as a
 * devDependency so it is visible rather than incidental. A peer range that
 * excludes the version we test is a promise contradicted by our own CI.
 */
export function peerRangeFailures({ directory, manifest }) {
  const failures = [];
  const label = manifest.name;
  for (const [dependency, range] of Object.entries(manifest.peerDependencies ?? {})) {
    if (dependency.startsWith(SCOPE)) continue;
    const declared = manifest.devDependencies?.[dependency];
    if (declared === undefined) {
      failures.push(
        `${label}: peerDependencies.${dependency} is not in devDependencies, so nothing here ever ` +
          'builds against the peer it promises to support'
      );
      continue;
    }
    const installed = installedVersion(directory, dependency);
    if (installed === null) {
      failures.push(
        `${label}: peerDependencies.${dependency} is declared but not installed, so the range is untested`
      );
      continue;
    }
    if (!semver.satisfies(installed, range, { includePrerelease: true })) {
      failures.push(
        `${label}: peerDependencies.${dependency} is "${range}", which excludes the ${installed} ` +
          'this repository builds and tests against'
      );
    }
  }
  return failures;
}

/** Everything wrong with one package, as sentences a maintainer can act on. */
export function packageFailures({ directory, name, manifest }, names, rootLicense, nodeFloor) {
  const failures = [];
  const label = manifest.name;
  const compatibilityRange = versionRange(manifest.version);

  // The ranges a consumer resolves against. The lower bound stays at the minor
  // floor across patch releases, while the upper bound keeps a future breaking
  // major out: 1.4.17 declares `>=1.4.0 <2.0.0`.
  for (const [dependency, range] of Object.entries(manifest.peerDependencies ?? {})) {
    if (!dependency.startsWith(SCOPE)) continue;
    if (range !== compatibilityRange) {
      failures.push(
        `${label}: peerDependencies.${dependency} is "${range}", expected "${compatibilityRange}" for version ${manifest.version}`
      );
    }
    if (!names.has(dependency)) {
      failures.push(`${label}: peerDependencies.${dependency} is not a package in this workspace`);
    }
  }

  // A runtime dependency on a sibling is always workspace:*, and the publish
  // transform gives it the full release version as its floor, including the
  // patch, so updating core cannot retain a PM release missing its fixes. Anything else here is
  // either a mistake or the residue of a publish that died before postpublish restored the file.
  for (const [dependency, range] of Object.entries(manifest.dependencies ?? {})) {
    if (!dependency.startsWith(SCOPE)) continue;
    if (range !== 'workspace:*') {
      failures.push(
        `${label}: dependencies.${dependency} is "${range}", expected "workspace:*". ` +
          'A published range here means postpublish did not restore this file: git checkout packages/*/package.json'
      );
    }
    if (!names.has(dependency)) {
      failures.push(`${label}: dependencies.${dependency} is not a package in this workspace`);
    }
  }

  const scripts = manifest.scripts ?? {};
  const expectedPublish =
    typeof scripts.build === 'string' ? `pnpm build && ${PUBLISH_HOOK}` : PUBLISH_HOOK;
  if (scripts.prepublishOnly !== expectedPublish) {
    failures.push(
      `${label}: prepublishOnly must be "${expectedPublish}", got ${JSON.stringify(scripts.prepublishOnly)}`
    );
  }
  if (scripts.postpublish !== RESTORE_HOOK) {
    failures.push(
      `${label}: postpublish must be "${RESTORE_HOOK}", or a failed publish leaves the manifest rewritten`
    );
  }

  // The publish artifact itself, judged by the code that produces it. This is
  // what refuses a dangling exports target or a surviving workspace protocol.
  const { prepared } = preparePublishManifest(manifest);
  for (const blocker of publishBlockers(prepared, directory)) failures.push(`${label}: ${blocker}`);

  if (manifest.license !== 'MIT') {
    failures.push(`${label}: license is ${JSON.stringify(manifest.license)}, expected "MIT"`);
  }
  const licensePath = join(directory, 'LICENSE');
  if (!existsSync(licensePath)) {
    failures.push(`${label}: no LICENSE file, so the tarball ships without one`);
  } else if (readFileSync(licensePath, 'utf8') !== rootLicense) {
    failures.push(`${label}: LICENSE differs from the repository LICENSE; the copies must match`);
  }

  if (!Array.isArray(manifest.files) || manifest.files.length === 0) {
    failures.push(`${label}: "files" is missing or empty, so npm decides what ships`);
  } else {
    for (const entry of manifest.files) {
      if (existsSync(join(directory, entry))) continue;
      const hint = entry === 'dist' ? ' (run pnpm build first)' : '';
      failures.push(`${label}: "files" lists ${entry}, which does not exist${hint}`);
    }
  }

  if (manifest.repository?.directory !== `packages/${name}`) {
    failures.push(
      `${label}: repository.directory is ${JSON.stringify(manifest.repository?.directory)}, expected "packages/${name}"`
    );
  }
  for (const field of ['description', 'author', 'homepage']) {
    if (typeof manifest[field] !== 'string' || manifest[field].length === 0) {
      failures.push(`${label}: ${field} is missing`);
    }
  }
  if (typeof manifest.bugs?.url !== 'string') failures.push(`${label}: bugs.url is missing`);
  if (!Array.isArray(manifest.keywords) || manifest.keywords.length === 0) {
    failures.push(`${label}: keywords is missing or empty, so npm search cannot place it`);
  }

  if (nodeFloor !== undefined && manifest.engines?.node !== nodeFloor) {
    failures.push(
      `${label}: engines.node is ${JSON.stringify(manifest.engines?.node)}, expected "${nodeFloor}" to match .nvmrc`
    );
  }

  const expectedSideEffects = label === STYLESHEET_PACKAGE;
  if (manifest.sideEffects !== expectedSideEffects) {
    failures.push(
      `${label}: sideEffects is ${JSON.stringify(manifest.sideEffects)}, expected ${String(expectedSideEffects)}`
    );
  }

  // sideEffects: false is a promise, not a formality. It holds only while no
  // source file imports a stylesheet for its effect, because a bundler that
  // believes the promise drops such an import and the consumer loses the styles
  // with nothing in the console. No package does this today; this keeps it so.
  if (manifest.sideEffects === false) {
    for (const file of sourceFiles(join(directory, 'src'))) {
      const match = STYLE_IMPORT.exec(readFileSync(file, 'utf8'));
      if (match === null) continue;
      failures.push(
        `${label}: ${file.slice(repoRoot.length + 1)} imports ${match[1]} while the package ` +
          'declares sideEffects: false, so a bundler may drop the stylesheet'
      );
    }
  }

  return failures;
}

function main() {
  const packages = discoverPublishablePackages();
  const manifests = packages.map(({ manifest }) => manifest);
  const names = new Set(manifests.map((manifest) => manifest.name));
  const rootLicense = readFileSync(join(repoRoot, 'LICENSE'), 'utf8');
  const nodeFloor = requiredNodeFloor(readFileSync(join(repoRoot, '.nvmrc'), 'utf8'));

  const failures = [];
  const rootManifest = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8'));
  if (rootManifest.engines?.node !== nodeFloor) {
    failures.push(
      `the repository itself declares engines.node ${JSON.stringify(rootManifest.engines?.node)}, expected "${nodeFloor}"`
    );
  }
  const buckets = lockstepViolations(manifests);
  if (buckets.length > 0) {
    failures.push(
      `packages are not in lockstep:\n    ${buckets.join('\n    ')}\n` +
        '    A release moves every package together. Bring the stragglers to the release version.'
    );
  }
  for (const entry of packages) {
    failures.push(...packageFailures(entry, names, rootLicense, nodeFloor));
    failures.push(...peerRangeFailures(entry));
    failures.push(...publicMetadataFailures(entry.manifest));
    const readme = readFileSync(join(entry.directory, 'README.md'), 'utf8');
    if (/\bPro\b/.test(readme)) {
      failures.push(...proReferenceFailures(`${entry.manifest.name} README`, readme));
    }
  }
  const proIssue = '.github/ISSUE_TEMPLATE/pro_bug_report.yml';
  failures.push(
    ...publicReadmeFailures(readFileSync(join(repoRoot, 'README.md'), 'utf8'), packages),
    ...eligibilityGuideFailures(readFileSync(join(repoRoot, eligibilityPath), 'utf8')),
    ...proReferenceFailures(proIssue, readFileSync(join(repoRoot, proIssue), 'utf8'))
  );
  failures.push(
    ...publicContext7Failures(
      JSON.parse(readFileSync(join(repoRoot, 'context7.json'), 'utf8')),
      packages
    )
  );

  if (failures.length > 0) {
    console.error('[package-policy] FAILED:');
    for (const failure of failures) console.error(`  - ${failure}`);
    process.exit(1);
  }

  const version = manifests[0]?.version ?? 'unknown';
  console.log(
    `[package-policy] OK - ${String(packages.length)} packages at ${version}, peer ranges at ${versionRange(version)}, ` +
      `runtime ranges at ${runtimeDependencyRange(version)}, ` +
      `node ${nodeFloor}, manifests publishable`
  );
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  main();
}
