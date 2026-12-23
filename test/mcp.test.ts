import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.ts';
import { answer, mockFetch, page, PAGE, RECIPE, testDatabase } from './helpers.ts';

const LINK = 'https://youtu.be/rs20Q91W6XE';

// A new database for every request: these tests are about extraction, not about saved recipes.
const send = (method: string, params: unknown = {}, token: string | null = 'secret') => worker.fetch(new Request('https://app.test/mcp', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json', Accept: 'application/json, text/event-stream',
    ...(token === null ? {} : { Authorization: `Bearer ${token}` }),
  },
  body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
}), { OPENROUTER_API_KEY: 'key', ACCESS_TOKEN: 'secret', DB: testDatabase() });
const callTool = (url: string, token?: string | null) => send('tools/call', { name: 'extract_recipe', arguments: { url } }, token);

/** The answer comes as a stream of events; the result is in the "data:" line. */
async function result(response: Response): Promise<any> {
  assert.equal(response.status, 200);
  const data = (await response.text()).split('\n').find(line => line.startsWith('data: {'));
  assert.ok(data, 'no message in the stream');
  return JSON.parse(data.slice(6)).result;
}

test('a client connects and sees the tool', async () => {
  const hello = await result(await send('initialize',
    { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } }));
  assert.equal(hello.serverInfo.name, 'family-recipe-hub');
  const { tools } = await result(await send('tools/list'));
  assert.deepEqual(tools.map((tool: any) => tool.name), ['extract_recipe']);
  assert.deepEqual(tools[0].inputSchema.required, ['url']);
});

test('link in, recipe out', async t => {
  t.mock.method(console, 'log', () => {});
  mockFetch(t, call => call.url.endsWith('/responses') ? page(PAGE) : answer(RECIPE));
  const { content, isError } = await result(await callTool(LINK));
  assert.ok(!isError);
  assert.equal(JSON.parse(content[0].text).recipes[0].title, 'Торт');
});

test('nothing works without the right token', async t => {
  const calls = mockFetch(t, () => page(PAGE));
  for (const token of [null, '', 'wrong']) {
    assert.equal((await callTool(LINK, token)).status, 401);
    assert.equal((await send('tools/list', {}, token)).status, 401);
    assert.equal((await send('initialize', {}, token)).status, 401);
  }
  assert.equal(calls.length, 0);
});

test('failures reach the assistant as tool errors', async t => {
  t.mock.method(console, 'log', () => {});
  const calls = mockFetch(t, () => new Response('no credits', { status: 402 }));
  const unsupported = await result(await callTool('https://example.com'));
  assert.equal(unsupported.isError, true);
  assert.match(unsupported.content[0].text, /Only YouTube and TikTok/);
  assert.equal(calls.length, 0);
  assert.equal((await result(await callTool(LINK))).isError, true);
});

test('the stream opens before the recipe is ready', async t => {
  t.mock.method(console, 'log', () => {});
  let release = () => {};
  const wait = new Promise<void>(resolve => { release = resolve; });
  mockFetch(t, async call => { await wait; return call.url.endsWith('/responses') ? page(PAGE) : answer(RECIPE); });
  const response = await callTool(LINK); // would hang here if the answer waited for the recipe
  assert.match(response.headers.get('content-type') ?? '', /text\/event-stream/);
  release();
  assert.ok(!(await result(response)).isError);
});
