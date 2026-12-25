import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.ts';
import { save, type Database } from '../src/store.ts';
import type { Recipe } from '../src/recipe.ts';
import { testDatabase } from './helpers.ts';

const get = (path: string, DB: Database, { token = 'secret', method = 'GET' } = {}) => worker.fetch(
  new Request(`https://app.test${path}`, { method, headers: { Authorization: `Bearer ${token}` } }),
  { OPENROUTER_API_KEY: 'key', ACCESS_TOKEN: 'secret', DB });
const recipe = (id: string, title: string, ...names: string[]): Recipe => ({
  id, language: 'ru', title, servings: null, time_minutes: null, steps: ['Смешать'],
  ingredients: names.map(name => ({ name, amount: 1, unit: 'шт', note: null, optional: false })),
});
const source = (value: string) => ({ type: 'url' as const, value });

test('the list shows all recipes, newest first', async t => {
  const db = testDatabase();
  assert.deepEqual(await (await get('/recipes', db)).json(), { recipes: [] });
  t.mock.timers.enable({ apis: ['Date'], now: 0 });
  await save(db, 'youtube:a', { schema_version: 1, source: source('https://a'), status: 'ok', recipes: [recipe('a-1', 'Старый', 'мука', 'яйцо "С1"')] });
  t.mock.timers.tick(1000);
  await save(db, 'youtube:b', { schema_version: 1, source: source('https://b'), status: 'ok', recipes: [recipe('b-1', 'Новый 1'), recipe('b-2', 'Новый 2')] });
  const { recipes } = await (await get('/recipes', db)).json() as any;
  assert.deepEqual(recipes.map((item: any) => item.id), ['b-1', 'b-2', 'a-1']);
  assert.deepEqual(recipes[0].ingredients, []);
  assert.deepEqual(recipes[2], { id: 'a-1', title: 'Старый', language: 'ru', meals: [], ingredients: ['мука', 'яйцо "С1"'],
    source: source('https://a'), created_at: '1970-01-01T00:00:00.000Z' });
});

test('the list shows meals, whatever an imported file has there', async () => {
  const db = testDatabase();
  const recipes = [['lunch', 'dinner'], [], null, 'lunch', ['brunch', 1]].map((meals, i) => ({ ...recipe(`a-${i}`, 'Суп'), meals }) as Recipe);
  await save(db, 'youtube:a', { schema_version: 1, source: source('https://a'), status: 'ok', recipes });
  const body = await (await get('/recipes', db)).json() as any;
  assert.deepEqual(body.recipes.map((item: any) => item.meals), [['lunch', 'dinner'], [], [], ['lunch'], ['brunch']]);
});

test('one recipe comes back whole', async () => {
  const db = testDatabase();
  const cake = recipe('-NhS_Q5lUl4-1', 'Торт', 'мука');
  await save(db, 'youtube:-NhS_Q5lUl4', { schema_version: 1, source: source('https://a'), status: 'ok', recipes: [cake] });
  const { created_at, ...rest } = await (await get('/recipes/-NhS_Q5lUl4-1', db)).json() as any;
  assert.ok(Date.parse(created_at));
  assert.deepEqual(rest, { schema_version: 1, source: source('https://a'), recipe: cake });
  assert.equal((await get('/recipes/other', db)).status, 404);
  assert.equal((await get('/recipes/a/b', db)).status, 404);
});

test('reading needs the token and GET', async () => {
  const db = testDatabase();
  for (const path of ['/recipes', '/recipes/a-1']) {
    assert.equal((await get(path, db, { token: 'wrong' })).status, 401);
    assert.equal((await get(path, db, { method: 'DELETE' })).status, 405);
  }
});

test('a broken database is an error, not an empty list', async t => {
  t.mock.method(console, 'error', () => {});
  const down = { prepare() { throw new Error('D1 is down'); }, batch() { throw new Error('D1 is down'); } };
  for (const path of ['/recipes', '/recipes/a-1']) assert.equal((await get(path, down)).status, 502);
});
