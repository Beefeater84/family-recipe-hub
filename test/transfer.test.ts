import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.ts';
import { findSaved, save, type Database } from '../src/store.ts';
import type { Recipe } from '../src/recipe.ts';
import { testDatabase } from './helpers.ts';

const call = (DB: Database, path: string, body?: string, token = 'secret') => worker.fetch(
  new Request(`https://app.test${path}`, { method: body === undefined ? 'GET' : 'POST', body, headers: { Authorization: `Bearer ${token}` } }),
  { OPENROUTER_API_KEY: 'key', ACCESS_TOKEN: 'secret', DB });
const recipe = (id: string, title: string): Recipe => ({
  id, language: 'ru', title, servings: 2.5, time_minutes: null, steps: ['Смешать "всё"\nи ждать'],
  ingredients: [{ name: 'мука', amount: 0.1, unit: null, note: null, optional: false, quote: 'мука ½' }],
});
const add = (db: Database, id: string, ...recipes: Recipe[]) =>
  save(db, `youtube:${id}`, { schema_version: 1, source: { type: 'url', value: `https://www.youtube.com/watch?v=${id}` }, status: 'ok', recipes });
const rows = (db: ReturnType<typeof testDatabase>) => db.sqlite.prepare('SELECT * FROM recipes ORDER BY id').all();

test('an exported collection is restored exactly in an empty copy', async () => {
  const from = testDatabase(), to = testDatabase();
  await add(from, 'a', recipe('a-1', 'Торт'), recipe('a-2', 'Крем'));
  await add(from, 'b', recipe('b-1', 'Суп'));
  const response = await call(from, '/export');
  assert.match(response.headers.get('content-disposition') ?? '', /recipes-\d{4}-\d\d-\d\d\.json/);
  const file = await response.text();
  assert.equal(JSON.parse(file).recipes.length, 3);
  assert.deepEqual(await (await call(to, '/import', file)).json(), { added: 3, skipped: 0 });
  assert.deepEqual(rows(to), rows(from));
  // A repeated link is still recognised, so it is not paid for again.
  assert.equal((await findSaved(to, 'youtube:a'))?.recipes.length, 2);
});

test('an import adds only new recipes and never overwrites', async () => {
  const from = testDatabase(), to = testDatabase();
  await add(from, 'a', recipe('a-1', 'Из файла'));
  await add(from, 'b', recipe('b-1', 'Суп'));
  await add(to, 'a', recipe('a-1', 'Свой'));
  const file = await (await call(from, '/export')).text();
  assert.deepEqual(await (await call(to, '/import', file)).json(), { added: 1, skipped: 1 });
  assert.deepEqual(rows(to).map(row => row.title), ['Свой', 'Суп']);
  assert.deepEqual(await (await call(to, '/import', file)).json(), { added: 0, skipped: 2 });
});

test('an empty collection and a large one', async () => {
  const db = testDatabase();
  const empty = await (await call(db, '/export')).text();
  assert.deepEqual(JSON.parse(empty).recipes, []);
  assert.deepEqual(await (await call(db, '/import', empty)).json(), { added: 0, skipped: 0 });
  const recipes = Array.from({ length: 250 }, (_, i) => ({ schema_version: 1, source: { type: 'text', value: 'x' },
    created_at: '2026-12-23T10:00:00.000Z', recipe: recipe(`t-${i}`, 'Торт') }));
  assert.deepEqual(await (await call(db, '/import', JSON.stringify({ format: 'family-recipe-hub', recipes }))).json(), { added: 250, skipped: 0 });
});

test('unknown fields survive', async () => {
  const db = testDatabase();
  await add(db, 'a', { ...recipe('a-1', 'Торт'), rating: 5 } as Recipe);
  const file = await (await call(db, '/export')).text();
  const to = testDatabase();
  await call(to, '/import', file);
  assert.equal(((await (await call(to, '/recipes/a-1')).json()) as any).recipe.rating, 5);
});

test('a file with a mistake changes nothing and says where the mistake is', async () => {
  const from = testDatabase(), to = testDatabase();
  await add(from, 'a', recipe('a-1', 'Торт'));
  await add(from, 'b', recipe('b-1', 'Суп'));
  const file = await (await call(from, '/export')).text();
  const broken = (change: (data: any) => void) => { const data = JSON.parse(file); change(data); return JSON.stringify(data); };
  for (const [body, where] of [
    ['not json', /file/], ['[]', /file/], ['{}', /format/],
    [broken(data => { delete data.recipes[1].recipe.title; }), /recipes\.1\.recipe\.title/],
    [broken(data => { data.recipes[1].recipe.id = 'a/b'; }), /recipes\.1\.recipe\.id/],
    [broken(data => { data.recipes[1].source.value = 'javascript:alert(1)'; }), /recipes\.1\.source/],
    [broken(data => { data.recipes[1].schema_version = 2; }), /schema_version/],
  ] as const) {
    const response = await call(to, '/import', body);
    assert.equal(response.status, 400, body.slice(0, 40));
    assert.match(((await response.json()) as any).error, where);
  }
  assert.deepEqual((await (await call(to, '/recipes')).json()), { recipes: [] });
});

test('export and import need the token and the right method', async () => {
  const db = testDatabase();
  assert.equal((await call(db, '/export', undefined, 'wrong')).status, 401);
  assert.equal((await call(db, '/import', '{}', 'wrong')).status, 401);
  assert.equal((await call(db, '/export', '{}')).status, 405);
  assert.equal((await call(db, '/import')).status, 405);
});
