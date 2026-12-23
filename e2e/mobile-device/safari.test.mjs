import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { checkSafari, driverPort } from './safari.mjs';

const page = await readFile(new URL('./page.html', import.meta.url), 'utf8');
const uuid = 'element-6066-11e4-a52e-4f735466cecf';

// An in-memory W3C transport. No browser, port, or device is needed for these tests.
function fakeDriver(extra = {}, fail = '') {
  const calls = [];
  const request = async (url, options) => {
    const endpoint = 'http://127.0.0.1:4444/session';
    assert.ok(url === endpoint || url.startsWith(endpoint + '/test-id'));
    assert.equal(options.redirect, 'error');
    const path = url.slice(endpoint.length);
    const body = options.body ? JSON.parse(options.body) : undefined;
    calls.push({ path, method: options.method, body });
    if (path === '') {
      return Response.json({ value: {
        sessionId: 'test-id',
        capabilities: { platformName: 'iOS', browserName: 'Safari', browserVersion: '18', ...extra },
      } });
    }
    if (path === fail) return Response.json({ value: { error: 'element not interactable' } }, { status: 400 });
    if (path === '/test-id/element') {
      return Response.json({ value: { [uuid]: body.value.split(' ').pop().slice(1) } });
    }
    return Response.json({ value: path.endsWith('/execute/sync') ? true : null });
  };
  return { calls, request };
}

test('the only input is an explicit decimal loopback port', async () => {
  assert.equal(driverPort(['--port', '4444']), 4444);
  for (const value of ['', '0', '-1', '65536', '1e3', 'http://remote', '80@host', '4444/path']) {
    assert.throws(() => driverPort(['--port', value]), /Usage/u);
  }
  assert.throws(() => driverPort([]), /Usage/u);
  assert.throws(() => driverPort(['--port', '80', '--device', 'mac']), /Usage/u);
  const { request, calls } = fakeDriver();
  await assert.rejects(checkSafari('80@host', page, request), /Usage/u);
  await assert.rejects(checkSafari(4444, '<p>External fixture</p>', request), /offline Domternal/u);
  assert.equal(calls.length, 0);
});

test('requests only physical iPhone Safari and exercises native WebDriver editing commands', async () => {
  const { request, calls } = fakeDriver();
  assert.deepEqual(await checkSafari(4444, page, request), { platform: 'iOS', browser: 'Safari', version: '18' });
  assert.deepEqual(calls[0].body.capabilities.alwaysMatch, {
    browserName: 'Safari', platformName: 'iOS', 'safari:deviceType': 'iPhone', 'safari:useSimulator': false,
  });
  assert.deepEqual(calls[1].body, { url: 'about:blank' });
  assert.deepEqual(calls[2].body.args, [page]);
  const actions = calls.filter(({ path }) => path.endsWith('/click') || path.endsWith('/value'));
  assert.deepEqual(actions.map(({ path }) => path), [
    '/test-id/element/ProseMirror/click',
    '/test-id/element/ProseMirror/value',
    '/test-id/element/undo/click',
    '/test-id/element/redo/click',
  ]);
  assert.deepEqual(actions[1].body, { text: ' world' });
  const checks = calls.filter(({ body }) => body?.args?.length === 2);
  assert.deepEqual(checks.map(({ body }) => body.args), [
    ['Hello', 1], ['Hello world', 2], ['Hello', 1], ['Hello world', 2],
  ]);
  assert.deepEqual(calls.at(-1), { path: '/test-id', method: 'DELETE', body: undefined });
});

test('refuses a mismatched session before sending the fixture and always closes it', async () => {
  for (const caps of [
    { browserName: 'Chrome' }, { platformName: 'macOS' }, { 'safari:useSimulator': true }, { 'safari:deviceType': 'iPad' },
  ]) {
    const { request, calls } = fakeDriver(caps);
    await assert.rejects(checkSafari(4444, page, request), /physical iPhone/u);
    assert.deepEqual(calls.map(call => call.method), ['POST', 'DELETE']);
  }
});

test('reports WebDriver failures and cleans up the session without retrying a partial edit', async () => {
  const { request, calls } = fakeDriver({}, '/test-id/element/ProseMirror/value');
  await assert.rejects(checkSafari(4444, page, request), /element not interactable/u);
  assert.equal(calls.filter(({ path }) => path.endsWith('/value')).length, 1);
  assert.equal(calls.at(-1).method, 'DELETE');
});
