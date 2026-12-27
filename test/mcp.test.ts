import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.ts';
import { save, type Database } from '../src/store.ts';
import { answer, mockFetch, page, PAGE, RECIPE, testDatabase } from './helpers.ts';

const LINK = 'https://youtu.be/rs20Q91W6XE';

// A new database for every request: these tests are about extraction, not about saved recipes.
const send = (method: string, params: unknown = {}, token: string | null = 'secret', DB: Database = testDatabase()) => worker.fetch(new Request('https://app.test/mcp', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json', Accept: 'application/json, text/event-stream',
    ...(token === null ? {} : { Authorization: `Bearer ${token}` }),
  },
  body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
}), { OPENROUTER_API_KEY: 'key', ACCESS_TOKEN: 'secret', DB });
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
  assert.equal(hello.serverInfo.icons[0].src, 'https://app.test/icon.png');
  const { tools } = await result(await send('tools/list'));
  assert.deepEqual(tools.map((tool: any) => tool.name), ['extract_recipe', 'list_recipes', 'get_recipe', 'delete_recipe']);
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

test('the assistant deletes one recipe and leaves the others from the same video', async () => {
  const db = testDatabase();
  const call = async (name: string, args = {}) => result(await send('tools/call', { name, arguments: args }, 'secret', db));
  await save(db, 'youtube:x', { schema_version: 1, source: { type: 'url', value: 'https://youtu.be/x' }, status: 'ok',
    recipes: [{ ...RECIPE.recipes[0]!, id: 'x-1', title: 'Рамен' }, { ...RECIPE.recipes[0]!, id: 'x-2' }] as any });
  const deleted = await call('delete_recipe', { id: 'x-1' });
  assert.ok(!deleted.isError);
  assert.equal(deleted.content[0].text, 'Deleted: Рамен');
  assert.equal((await call('list_recipes')).content[0].text, 'x-2 | Торт | - | мука');
  assert.equal((await call('delete_recipe', { id: 'x-1' })).isError, true);
});

test('the assistant reads the saved recipes', async () => {
  const db = testDatabase();
  const call = async (name: string, args = {}) => result(await send('tools/call', { name, arguments: args }, 'secret', db));
  assert.match((await call('list_recipes')).content[0].text, /No recipes/);
  await save(db, 'youtube:x', { schema_version: 1, source: { type: 'url', value: 'https://youtu.be/x' }, status: 'ok',
    recipes: [{ ...RECIPE.recipes[0]!, id: 'x-1', title: 'Торт\nпростой' } as any] });
  assert.equal((await call('list_recipes')).content[0].text, 'x-1 | Торт простой | - | мука');
  await save(db, 'youtube:y', { schema_version: 1, source: { type: 'url', value: 'https://youtu.be/y' }, status: 'ok',
    recipes: [{ ...RECIPE.recipes[0]!, id: 'y-1', meals: ['breakfast', 'dessert'] } as any] });
  assert.match((await call('list_recipes')).content[0].text, /^y-1 \| Торт \| breakfast, dessert \| мука$/m);
  assert.equal(JSON.parse((await call('get_recipe', { id: 'x-1' })).content[0].text).recipe.ingredients[0].amount, 200);
  assert.equal((await call('get_recipe', { id: 'nope' })).isError, true);
});
