import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RECIPE_PROMPT } from '../src/extract/prompt.ts';

test('the prompt in the code is the tested one', () => {
  const md = readFileSync(new URL('../doc/research/tests/results/openrouter-deepseek-v4/prompt.md', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  assert.equal(RECIPE_PROMPT, md.match(/```text\n([\s\S]*?)\n```/)?.[1]);
});
