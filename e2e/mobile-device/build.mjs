import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

export async function mobilePage() {
  const result = await build({
    entryPoints: [resolve(import.meta.dirname, 'editor.mjs')],
    bundle: true,
    format: 'iife',
    define: { 'import.meta.url': 'location.href' },
    platform: 'browser',
    target: 'safari16',
    legalComments: 'inline',
    minify: true,
    write: false,
  });
  const html = await readFile(new URL('./page.html', import.meta.url), 'utf8');
  return html.replace('<!-- editor -->', () => '<script>' + result.outputFiles[0].text + '</script>');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === '--stdout') {
    process.stdout.write(await mobilePage());
  } else {
    const folder = new URL('../../tmp/', import.meta.url);
    await mkdir(folder, { recursive: true });
    const target = new URL('domternal-mobile.html', folder);
    await writeFile(target, await mobilePage());
    console.log(fileURLToPath(target));
  }
}
