import { readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

const fixture = new URL('../../tmp/domternal-mobile.html', import.meta.url);
const elementKey = 'element-6066-11e4-a52e-4f735466cecf';
const usage = 'Usage: node e2e/mobile-device/safari.mjs --port <local safaridriver port>';

export function driverPort(args) {
  if (args.length !== 2 || args[0] !== '--port' || !/^[1-9]\d{0,4}$/u.test(args[1]) || Number(args[1]) > 65535) {
    throw new Error(usage);
  }
  return Number(args[1]);
}

export async function checkSafari(port, html, request = fetch) {
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error(usage);
  if (!/<meta\s+http-equiv=["']Content-Security-Policy["'][^>]*default-src 'none'/iu.test(html)) {
    throw new Error('Expected the offline Domternal fixture with its restrictive content policy.');
  }
  const endpoint = 'http://127.0.0.1:' + String(port) + '/session';
  async function send(path, body) {
    const response = await request(endpoint + path, {
      method: body === undefined ? 'DELETE' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(30000),
    });
    const { value } = await response.json();
    if (!response.ok || value?.error) {
      throw new Error('Safari WebDriver ' + (value?.error ?? response.status) + ': ' + (value?.message ?? 'Command failed'));
    }
    return value;
  }

  const session = await send('', {
    capabilities: {
      alwaysMatch: {
        browserName: 'Safari',
        platformName: 'iOS',
        'safari:deviceType': 'iPhone',
        'safari:useSimulator': false,
      },
    },
  });
  const id = session?.sessionId;
  if (typeof id !== 'string' || !/^[\w-]+$/u.test(id)) throw new Error('Invalid Safari WebDriver session ID.');
  const base = '/' + id;
  const execute = (script, ...args) => send(base + '/execute/sync', { script, args });
  const element = async (selector) => {
    const result = await send(base + '/element', { using: 'css selector', value: selector });
    const key = result?.[elementKey];
    if (!key) throw new Error('Missing element ' + selector);
    return base + '/element/' + encodeURIComponent(key);
  };

  async function verify(text, words) {
    const deadline = Date.now() + 5000;
    do {
      const match = await execute(`
        const editor = document.querySelector('#editor .ProseMirror');
        return editor?.isContentEditable === true &&
          editor.textContent === arguments[0] &&
          document.querySelector('#count')?.textContent.trim() === String(arguments[1]);
      `, text, words);
      if (match === true) return;
      await delay(100);
    } while (Date.now() < deadline);
    throw new Error('Expected editor text "' + text + '" with a word count of ' + String(words));
  }

  try {
    const caps = session.capabilities;
    if (caps?.browserName?.toLowerCase() !== 'safari' || caps.platformName?.toLowerCase() !== 'ios' ||
        (caps['safari:deviceType'] ?? 'iPhone').toLowerCase() !== 'iphone' ||
        (caps['safari:useSimulator'] ?? false) !== false) {
      throw new Error('A physical iPhone Safari session is required.');
    }
    await send(base + '/url', { url: 'about:blank' });
    await execute(`
      if (location.href !== 'about:blank') throw new Error('Expected a blank tab');
      const html = arguments[0];
      setTimeout(() => {
        document.open();
        document.write(html);
        document.close();
      }, 0);
    `, html);
    await verify('Hello', 1);
    const editor = await element('#editor .ProseMirror');
    await send(editor + '/click', {});
    // A native click may land in the middle of the first word. Only position
    // the caret in script. All editing actions go through WebDriver.
    await execute(`
      const editor = document.querySelector('#editor .ProseMirror');
      if (document.activeElement !== editor || document.querySelector('#status')?.textContent !== 'Editing') {
        throw new Error('The editor did not receive focus');
      }
      const range = document.createRange();
      range.selectNodeContents(editor.querySelector('p') || editor);
      range.collapse(false);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
    `);
    await send(editor + '/value', { text: ' world' });
    await verify('Hello world', 2);
    await send(await element('#undo') + '/click', {});
    await verify('Hello', 1);
    await send(await element('#redo') + '/click', {});
    await verify('Hello world', 2);
    return { platform: caps.platformName, browser: caps.browserName, version: caps.browserVersion };
  } finally {
    await send(base);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  if (!args.length || (args.length === 1 && args[0] === '--help')) {
    console.log(usage);
  } else {
    try {
      const port = driverPort(args);
      const result = await checkSafari(port, await readFile(fixture, 'utf8'));
      console.log('Passed iPhone Safari typing, word count, Undo and Redo.', result);
    } catch (error) {
      console.error(error.message);
      process.exitCode = 1;
    }
  }
}
