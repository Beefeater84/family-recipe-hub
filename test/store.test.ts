import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.ts';
import { findSaved, save } from '../src/store.ts';
import type { Extraction, Recipe } from '../src/recipe.ts';
import { answer, mockFetch, page, PAGE, RECIPE, testDatabase } from './helpers.ts';

const recipe = (id: string, title: string): Recipe =>
  ({ id, language: 'ru', title, servings: null, time_minutes: null, ingredients: [], steps: ['Смешать'] });
const extraction = (...recipes: Recipe[]): Extraction =>
  ({ schema_version: 1, source: { type: 'url', value: 'https://www.youtube.com/watch?v=x' }, status: 'ok', recipes });

const send = (DB: any, url: string) => worker.fetch(new Request('https://app.test/extract', {
  method: 'POST', body: JSON.stringify({ url }), headers: { Authorization: 'Bearer secret' },
}), { OPENROUTER_API_KEY: 'key', ACCESS_TOKEN: 'secret', DB }).then(response => response.json() as Promise<any>);
const count = (db: ReturnType<typeof testDatabase>) => db.sqlite.prepare('SELECT COUNT(*) AS n FROM recipes').get()?.n;

test('all recipes of one source come back whole and in order', async () => {
  const db = testDatabase();
  const recipes = Array.from({ length: 11 }, (_, i) => recipe(`x-${i + 1}`, `Торт "${i + 1}"`));
  assert.equal(await findSaved(db, 'youtube:x'), null);
  await save(db, 'youtube:x', extraction(...recipes));
  assert.deepEqual(await findSaved(db, 'youtube:x'), { ...extraction(...recipes), saved: true });
  assert.equal(await findSaved(db, 'youtube:y'), null);
});

test('a second save of the same source does not mix with the first', async t => {
  const db = testDatabase();
  t.mock.timers.enable({ apis: ['Date'], now: 1000 });
  await save(db, 'youtube:x', extraction(recipe('x-1', 'Первый')));
  t.mock.timers.tick(5);
  await save(db, 'youtube:x', extraction(recipe('x-1', 'Другой'), recipe('x-2', 'Лишний')));
  assert.deepEqual((await findSaved(db, 'youtube:x'))?.recipes.map(item => item.title), ['Первый']);
});

test('the schema is applied once, also when another request was faster', async () => {
  const db = testDatabase();
  const batch = db.batch;
  let raced = false;
  db.batch = async statements => {
    if (!raced) { raced = true; await batch(statements); }
    return batch(statements); // now fails: the table already exists
  };
  assert.equal(await findSaved(db, 'youtube:x'), null);
  assert.ok(raced);
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM schema_migrations').get()?.n, 1);
});

test('the same video under another address is not paid for twice', async t => {
  t.mock.method(console, 'log', () => {});
  const db = testDatabase();
  const calls = mockFetch(t, call => call.url.endsWith('/responses') ? page(PAGE) : answer(RECIPE));
  const first = await send(db, 'https://youtu.be/rs20Q91W6XE?si=abc');
  assert.equal(first.saved, true);
  assert.equal(calls.length, 2);
  assert.deepEqual(await send(db, 'https://youtube.com/shorts/rs20Q91W6XE'), first);
  assert.equal(calls.length, 2);
});

test('a link without a recipe and a failure are not saved', async t => {
  t.mock.method(console, 'log', () => {});
  const db = testDatabase();
  for (const reply of [() => answer({ status: 'no_recipe', recipes: [] }), () => new Response('no credits', { status: 402 })]) {
    mockFetch(t, call => call.url.endsWith('/responses') ? page(PAGE) : reply());
    const result = await send(db, 'https://youtu.be/rs20Q91W6XE');
    assert.notEqual(result.status, 'ok');
    assert.ok(!('saved' in result));
    assert.equal(count(db), 0);
    t.mock.reset();
    t.mock.method(console, 'log', () => {});
  }
});

test('a broken database does not cost the recipe', async t => {
  t.mock.method(console, 'log', () => {});
  const errors = t.mock.method(console, 'error', () => {});
  mockFetch(t, call => call.url.endsWith('/responses') ? page(PAGE) : answer(RECIPE));
  const down = { prepare() { throw new Error('D1 is down'); }, batch() { throw new Error('D1 is down'); } };
  for (const db of [down, undefined]) {
    const result = await send(db, 'https://youtu.be/rs20Q91W6XE');
    assert.equal(result.recipes[0].title, 'Торт');
    assert.equal(result.saved, false);
  }
  assert.equal(errors.mock.callCount(), 4);
});
