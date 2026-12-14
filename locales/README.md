# Maintained UI translations

Edit [`locales/de.ts`](de.ts) to change the German UI translations for Domternal Free. The build generates the package copies. Domternal Pro maintains its translations in its own repository.

Each exported function groups the messages for one owning package. Its `deMessages` map covers that package's English definitions exactly. Its `deSearchAliases` map contains optional discovery terms for searchable messages. Keep technical command aliases, document text, names and other caller-provided values unchanged.

## Add a language

1. Create `locales/fr.ts`, using `de.ts` as the structural template. Keep the owner function names, type imports and message IDs.
2. Rename `deMessages` to `frMessages` and `deSearchAliases` to `frSearchAliases` throughout the new file. Translate the UI wording, aliases, plural forms and other language-specific callbacks. Each package needs a complete message map. Alias maps may be empty.
3. [Build and validate](#build-and-validation) the new language. The build discovers the file and generates each package's locale module and exports. Building a single package updates only its own files.
4. Review the wording and check the UI in the browser. The generator checks structure but cannot assess translation quality. Commit the central source, generated modules and updated package manifests together.

Use canonical, case-sensitive language tags such as `fr`, `pt-BR` or `zh-Hant-TW`. The corresponding symbols are `frMessages`, `ptBRMessages` and `zhHantTWMessages`, with matching `SearchAliases` symbols. Keep Unicode extensions and private-use tags out of filenames. Use runtime locale options for formatting preferences.

## Build and validation

From the repository root, use `pnpm locales:generate` to update generated modules and package exports without building. Use `pnpm locales:check` to detect missing, stale or invalid output without changing files. CI checks the committed output before building.

After adding a language, verify the catalogs, public exports, package contents and consumer types.

```sh
pnpm build
pnpm test:i18n
pnpm test:api-surface
pnpm test:package-artifacts
pnpm test:types-consumer
```

English definitions remain with their owning features because they specify public message IDs, parameter types, translator context and fallback behavior. When adding an English message, update every maintained language in this repository. TypeScript and locale tests check callback parameters and runtime behavior as well as structural completeness.

## Troubleshooting

- If generation fails, check the central source for missing, extra, duplicate or misplaced keys, invalid aliases and runtime imports. The generator refuses to overwrite handwritten files.
- If `pnpm pack` reports stale translations, missing artifacts or a missing build receipt, rerun `pnpm build` without compiler overrides. Custom builds do not create the receipt.
- If a new catalog exceeds its size budget, review the data with `pnpm test:bundle-size` and `pnpm test:package-artifacts`.

## Try a translation

Import `deMessages` and `deSearchAliases` from each selected package's `/locales/de` entry and combine the maps in your editor configuration. The maps and alias arrays are frozen, so apply overrides to a new object. Setting `locale: 'de'` selects German formatting and grammar without loading translations or changing authored content. See the [Core example](../packages/core/README.md#localization).
