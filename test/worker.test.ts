import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.ts';
import { answer, mockFetch, page, PAGE, RECIPE, testDatabase } from './helpers.ts';

const env = { OPENROUTER_API_KEY: 'key', ACCESS_TOKEN: 'secret', DB: testDatabase() };
const send = (body: unknown, token: string | null = 'secret', settings = env) => worker.fetch(new Request('https://app.test/extract', {
  method: 'POST', body: JSON.stringify(body), headers: token === null ? {} : { Authorization: `Bearer ${token}` },
}), settings);

test('link in, recipe out', async t => {
  t.mock.method(console, 'log', () => {});
  mockFetch(t, call => call.url.endsWith('/responses') ? page(PAGE) : answer(RECIPE));
  const response = await send({ url: 'https://youtu.be/rs20Q91W6XE' });
  assert.equal(response.status, 200);
  assert.equal(((await response.json()) as any).recipes[0].title, 'Торт');
});

test('no request leaves without the right token', async t => {
  const calls = mockFetch(t, () => page(PAGE));
  for (const token of [null, 'wrong', 'secret2']) assert.equal((await send({ url: 'https://youtu.be/rs20Q91W6XE' }, token)).status, 401);
  assert.equal((await send({}, '', { ...env, ACCESS_TOKEN: '' })).status, 500);
  assert.equal(calls.length, 0);
});

test('bad requests', async () => {
  assert.equal((await send({})).status, 400);
  assert.equal((await send(null)).status, 400);
  assert.equal((await send({ url: 'https://example.com' })).status, 400);
  assert.equal((await worker.fetch(new Request('https://app.test/extract'), env)).status, 405);
  assert.equal((await worker.fetch(new Request('https://app.test/'), env)).status, 404);
});
