// Compare several full runs of the test with each other: per run totals, and per link what changed between runs.
// Each run is a folder with sources/ (step 1) and answers/ (step 2), or a pair <sourcesDir>,<answersDir>. Works without an API key.
// Run from the repo root: node doc/research/tests/scripts/stability.mjs <runDir> <runDir> ...
// Example: node doc/research/tests/scripts/stability.mjs doc/research/tests/sources,doc/research/tests/results/openrouter-deepseek doc/research/tests/repeat/run-2
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { NS } from './lib.mjs';
import { compare } from './compare.mjs';
import { steps } from './steps.mjs';

const runs = process.argv.slice(2).map(a => a.includes(',') ? a.split(',').map(x => resolve(x)) : [resolve(a, 'sources'), resolve(a, 'answers')]);
if (!runs.length) { console.error('Usage: stability.mjs <runDir> <runDir> ...'); process.exit(1); }

const data = runs.map(([src, ans], k) => {
  const c = compare(ans, false, src), s = steps(ans, false, src);
  const log = JSON.parse(readFileSync(resolve(src, '_log.json'), 'utf8'));
  let run = {}; try { run = JSON.parse(readFileSync(resolve(ans, '_run.json'), 'utf8')); } catch {}
  const fetchCost = log.reduce((x, e) => x + e.cost, 0);
  return { name: `run-${k + 1}`, c, s, log, run, fetchCost };
});

console.log('## Totals\n');
for (const d of data) {
  console.log(`${d.name}: fetch $${d.fetchCost.toFixed(3)} + assemble $${(d.run.total_cost ?? 0).toFixed(3)}, max ${d.run.max_sec ?? '?'} s`);
  console.log(`   ${d.c.summary.replace(/^\S+\s+/, '')}`);
  console.log(`   ${d.s.summary.replace(/^\S+\s+/, '')}`);
}

console.log('\n## Links that differ between runs\n');
for (const [i, n] of NS.entries()) {
  if (data.some(d => !d.c.lines[i])) continue; // an older run did not have this link
  const row = data.map(d => {
    const l = d.c.lines[i], f = d.log.find(e => e.n === n);
    return { fetch: `${f.engine ?? 'FAILED'}${f.hasTranscript ? '' : ' no-transcript'}`, rec: l.rec, status: l.status, found: `${l.found}/${l.exp}`,
      wrong: l.wrong.length, dup: l.dup.length, missed: l.missed.join(', ') };
  });
  const same = k => row.every(r => r[k] === row[0][k]);
  if (['fetch', 'status', 'rec', 'found', 'wrong', 'dup'].every(same)) continue;
  console.log(`${n}`);
  row.forEach((r, j) => console.log(`   ${data[j].name}: fetch ${r.fetch} | ${r.status} | recipes ${r.rec} | found ${r.found} | wrong amt ${r.wrong} | dups ${r.dup}${r.missed ? ' | missed: ' + r.missed : ''}`));
}
