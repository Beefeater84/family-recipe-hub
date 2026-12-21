// Check that fetched sources contain the quotes from expected/, split by where the quote comes from.
// Works without an API key. Run from the repo root: node doc/research/tests/scripts/coverage.mjs
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { path, NS, SOURCES } from './lib.mjs';

const norm = s => (s || '').toLowerCase().replace(/ё/g, 'е').replace(/[–—−-]/g, '-').replace(/\s+/g, ' ').trim();
for (const n of NS) {
  const src = JSON.parse(readFileSync(resolve(SOURCES, `${n}.json`), 'utf8'));
  const c = norm(src.content);
  const ing = JSON.parse(readFileSync(path('expected', `${n}.json`), 'utf8')).recipes.flatMap(r => r.ingredients);
  const by = {};
  for (const x of ing) { const k = x.found_in; by[k] ??= [0, 0]; by[k][1]++; if (c.includes(norm(x.quote).slice(0, 30))) by[k][0]++; }
  console.log(n, String(src.log.engine).padEnd(9), Object.entries(by).map(([k, [a, b]]) => `${k} ${a}/${b}`).join('  '));
}
