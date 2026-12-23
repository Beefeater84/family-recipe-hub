import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractRecipe as extractLink, findVideo } from '../src/extract/index.ts';
import { answer, mockFetch, noCall, page, PAGE, RECIPE, TIKTOK_PAGE } from './helpers.ts';

const URL_ = 'https://youtu.be/rs20Q91W6XE';
const extractRecipe = async (url: string, key: string) => extractLink(await findVideo(url), key);
const engine = (call: { body: any }) => call.body.tools?.[0].parameters.engine ?? 'model';

test('page, then recipe', async t => {
  const calls = mockFetch(t, call => call.url.endsWith('/responses') ? page(PAGE) : answer(RECIPE));
  const { result, cost } = await extractRecipe(URL_, 'key');
  assert.deepEqual(calls.map(engine), ['exa', 'model']);
  assert.equal(calls[1]?.body.messages[1].content, PAGE);
  assert.equal(result.schema_version, 1);
  assert.deepEqual(result.source, { type: 'url', value: 'https://www.youtube.com/watch?v=rs20Q91W6XE' });
  assert.equal(result.recipes[0]?.id, 'rs20Q91W6XE-1');
  assert.ok(Math.abs(cost - 0.003) < 1e-9);
});

test('Exa without content falls back to Firecrawl', async t => {
  const calls = mockFetch(t, call => engine(call) === 'exa' ? page('', 'incomplete') : engine(call) === 'firecrawl' ? page(PAGE) : answer(RECIPE));
  assert.equal((await extractRecipe(URL_, 'key')).result.status, 'ok');
  assert.deepEqual(calls.map(engine), ['exa', 'firecrawl', 'model']);
});

test('TikTok goes straight to Firecrawl; a skipped tool call is repeated', async t => {
  const calls = mockFetch(t, (call, i) => i === 0 ? noCall() : engine(call) === 'firecrawl' ? page(TIKTOK_PAGE) : answer(RECIPE));
  await extractRecipe('https://www.tiktok.com/@a/video/1', 'key');
  assert.deepEqual(calls.map(engine), ['firecrawl', 'firecrawl', 'model']);
});

test('a short TikTok page without speech is read: no recipe, not an error', async t => {
  assert.ok(TIKTOK_PAGE.length < 300);
  const calls = mockFetch(t, call => engine(call) === 'firecrawl' ? page(TIKTOK_PAGE) : answer({ status: 'no_recipe', recipes: [] }));
  const { result } = await extractRecipe('https://www.tiktok.com/@a/video/1', 'key');
  assert.deepEqual([result.status, result.recipes], ['no_recipe', []]);
  assert.deepEqual(calls.map(engine), ['firecrawl', 'model']);
});

test('a long TikTok page without the transcript heading is an error', async t => {
  const calls = mockFetch(t, () => page('Log in to TikTok. '.repeat(50)));
  assert.equal((await extractRecipe('https://www.tiktok.com/@a/video/1', 'key')).result.status, 'error');
  assert.deepEqual(calls.map(engine), ['firecrawl']);
});

test('nothing on the page', async t => {
  mockFetch(t, () => page('short'));
  const { result } = await extractRecipe(URL_, 'key');
  assert.deepEqual([result.status, result.recipes], ['error', []]);
});

test('a timeout, a 502 and a broken answer are retried', async t => {
  for (const bad of [() => { throw new DOMException('timed out', 'TimeoutError'); }, () => new Response('bad gateway', { status: 502 }), () => answer('{"status":')]) {
    const calls = mockFetch(t, (call, i) => engine(call) !== 'model' ? page(PAGE) : i === 1 ? bad() : answer(RECIPE));
    assert.equal((await extractRecipe(URL_, 'key')).result.status, 'ok');
    assert.equal(calls.length, 3);
    t.mock.restoreAll();
  }
});

test('the model gets three attempts', async t => {
  const calls = mockFetch(t, call => engine(call) !== 'model' ? page(PAGE) : answer('nonsense'));
  assert.equal((await extractRecipe(URL_, 'key')).result.status, 'error');
  assert.equal(calls.length, 4);
});

test('a bad key or no credits is not retried', async t => {
  for (const status of [401, 402]) {
    const calls = mockFetch(t, () => Response.json({ error: { message: 'no' } }, { status }));
    const run = await extractRecipe(URL_, 'key');
    assert.equal(run.result.status, 'error');
    assert.match(run.error ?? '', new RegExp(String(status)));
    assert.equal(calls.length, 1);
    t.mock.restoreAll();
  }
});
