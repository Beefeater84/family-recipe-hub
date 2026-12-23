// Runs the real extraction module (src/extract) on all test links with a fresh fetch, then compares
// the answers with expected/. Writes <outDir>/sources and <outDir>/answers, as in repeat/.
// Run from the repo root:
//   node --env-file=.env doc/research/tests/scripts/run-module.mjs doc/research/tests/repeat/<name>
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { path, apiKey } from './lib.mjs';
import { compare } from './compare.mjs';
import { readPage, buildRecipe } from '../../../../src/extract/index.ts';
import { resolveLink } from '../../../../src/extract/link.ts';

const PARALLEL = 8;
const outArg = process.argv[2];
if (!outArg) { console.error('Usage: run-module.mjs <outDir>'); process.exit(1); }
const sources = resolve(outArg, 'sources'), answers = resolve(outArg, 'answers');
if (existsSync(answers)) { console.error(`${answers} already exists: runs are kept, choose another folder`); process.exit(1); }
const KEY = apiKey();
mkdirSync(sources, { recursive: true });
mkdirSync(answers, { recursive: true });
const save = (file, value) => writeFileSync(file, JSON.stringify(value, null, 2) + '\n');

async function one(url, n) {
  const t0 = Date.now(), sec = () => Math.round((Date.now() - t0) / 1000);
  let status = 'error', recipes = [], cost = 0, fetchSec = null, chars = 0, error, value = url;
  try {
    const link = await resolveLink(url);
    value = link.canonical;
    const page = await readPage(link, KEY);
    fetchSec = sec(); chars = page.value.length; cost += page.cost;
    save(resolve(sources, `${n}.json`), { log: { n, link: url, target: link.target, chars, cost: page.cost }, content: page.value });
    const built = await buildRecipe(page.value, link.id, KEY);
    cost += built.cost;
    if (built.value) ({ status, recipes } = built.value);
  } catch (e) { error = String(e); }
  if (!fetchSec) save(resolve(sources, `${n}.json`), { log: { n, link: url, error }, content: '' });
  save(resolve(answers, `${n}.json`), { schema_version: 1, source: { type: 'url', value }, status, recipes });
  const item = { n, status, recipes: recipes.length, sec: sec(), fetch_sec: fetchSec, chars, cost, ...(error ? { error } : {}) };
  console.log(JSON.stringify(item));
  return item;
}

const queue = readFileSync(path('recipe-links.md'), 'utf8').match(/https:\S+/g).map((url, i) => [url, String(i + 1).padStart(2, '0')]);
const items = [];
await Promise.all(Array.from({ length: PARALLEL }, async () => {
  for (let job; (job = queue.shift());) items.push(await one(...job));
}));
items.sort((a, b) => a.n.localeCompare(b.n));
const total_cost = +items.reduce((sum, item) => sum + item.cost, 0).toFixed(4);
save(resolve(answers, '_run.json'), { total_cost, max_sec: Math.max(...items.map(item => item.sec)), items });
console.log('total $', total_cost);
const report = compare(answers, true, sources);
console.log(report.summary);
for (const line of report.details) console.log(line);
