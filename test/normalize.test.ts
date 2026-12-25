import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { normalizeAnswer } from '../src/extract/normalize.ts';
import { RECIPE } from './helpers.ts';

const one = (ingredient: object) =>
  normalizeAnswer(JSON.stringify({ status: 'ok', recipes: [{ ...RECIPE.recipes[0], ingredients: [ingredient] }] }), 'v')?.recipes[0]?.ingredients[0];

test('ids are given by code', () => {
  const two = { status: 'ok', recipes: [{ ...RECIPE.recipes[0], id: 'from-model' }, RECIPE.recipes[0]] };
  assert.deepEqual(normalizeAnswer(JSON.stringify(two), 'v')?.recipes.map(r => r.id), ['v-1', 'v-2']);
});

test('markdown fences and list wrappers are accepted', () => {
  const json = JSON.stringify(RECIPE);
  for (const text of ['```json\n' + json + '\n```', `[${json}]`, JSON.stringify(RECIPE.recipes)])
    assert.equal(normalizeAnswer(text, 'v')?.recipes.length, 1, text.slice(0, 20));
});

test('unusable answers ask for a retry', () => {
  for (const text of ['', 'sorry', '{"status":"ok","recipes":[{"title":', '{"status":"ok","recipes":[]}', '[]', 'null'])
    assert.equal(normalizeAnswer(text, 'v'), null, text);
});

test('no recipe', () => {
  assert.deepEqual(normalizeAnswer('{"status":"no_recipe","recipes":[]}', 'v'), { status: 'no_recipe', recipes: [] });
});

test('missing fields become null, unknown ones are dropped', () => {
  assert.deepEqual(one({ name: 'соль', found_in: 'guess', extra: 1 }), { name: 'соль', amount: null, unit: null, note: null, optional: false });
});

test('amounts written as text', () => {
  assert.equal(one({ name: 'мука', amount: '1,5', unit: 'кг' })?.amount, 1.5);
  const range = one({ name: 'яйца', amount: '4–5', unit: 'шт', note: 'крупные' });
  assert.deepEqual([range?.amount, range?.unit, range?.note], [null, null, '4–5 шт, крупные']);
});

test('only known meals are kept, in one order', () => {
  const meals = (value: unknown) => normalizeAnswer(JSON.stringify({ status: 'ok', recipes: [{ ...RECIPE.recipes[0], meals: value }] }), 'v')?.recipes[0];
  assert.deepEqual(meals(['dinner', 'brunch', 'lunch', 'dinner'])?.meals, ['lunch', 'dinner']);
  for (const value of [undefined, null, [], 'lunch', ['обед']]) assert.ok(!('meals' in meals(value)!), String(value));
});

test('recorded model answers pass through unchanged', () => {
  const dir = new URL('../doc/research/tests/results/openrouter-deepseek-v4/', import.meta.url);
  for (const file of readdirSync(dir).filter(name => /^\d\d\.json$/.test(name))) {
    const { status, recipes } = JSON.parse(readFileSync(new URL(file, dir), 'utf8'));
    const id = recipes[0].id.replace(/-\d+$/, '');
    assert.deepEqual(normalizeAnswer(JSON.stringify({ status, recipes }), id), { status, recipes }, file);
  }
});
