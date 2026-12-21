// Step 2: build recipes from fetched sources with one model, then compare with the expected results.
// Run from the repo root:
//   node --env-file=.env doc/research/tests/scripts/assemble.mjs <model> <outDir> [promptFile]
// Example:
//   node --env-file=.env doc/research/tests/scripts/assemble.mjs deepseek/deepseek-v4.1-flash doc/research/tests/results/run-new
// promptFile defaults to results/openrouter-deepseek-v4/prompt.md. outDir is overwritten.
import { writeFileSync, mkdirSync } from 'node:fs';
import { resolve, relative } from 'node:path';
import { path, apiKey, readJson, readPrompt, NS, SOURCES } from './lib.mjs';
import { compare } from './compare.mjs';

const [model, outArg, promptArg] = process.argv.slice(2);
if (!model || !outArg) { console.error('Usage: assemble.mjs <model> <outDir> [promptFile]'); process.exit(1); }
const KEY = apiKey();
const outDir = resolve(outArg);
const promptFile = promptArg ? resolve(promptArg) : path('results', 'openrouter-deepseek-v4', 'prompt.md');
const SYSTEM = readPrompt(promptFile);
mkdirSync(outDir, { recursive: true });

const videoId = url => {
  const m = url.match(/(?:shorts\/|youtu\.be\/|v=)([\w-]{11})/) || url.match(/video\/(\d+)/);
  return m ? m[1] : null;
};
const isTikTok = src => src.log.target.includes('tiktok.com');
const canonical = src => isTikTok(src) ? src.log.target : `https://www.youtube.com/watch?v=${videoId(src.log.link)}`;

async function one(n) {
  const src = readJson(resolve(SOURCES, `${n}.json`));
  const t0 = Date.now();
  let j = {}, r, attempts = 0;
  for (let attempt = 0; attempt < 3; attempt++) {
    attempts = attempt + 1;
    try {
      // a provider sometimes hangs for minutes: give up after 120 s and try again
      r = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST', signal: AbortSignal.timeout(120000),
        headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, temperature: 0, response_format: { type: 'json_object' },
          messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: src.content }] }),
      });
      j = await r.json().catch(() => ({}));
    } catch (e) { j = { error: { message: String(e) } }; continue; }
    if (r.ok && j.choices?.[0]?.message?.content) break;
  }
  const text = j.choices?.[0]?.message?.content;
  let parsed;
  try { parsed = JSON.parse(text.replace(/^```json\s*|```\s*$/g, '')); }
  catch {
    parsed = { status: 'error', recipes: [] };
    writeFileSync(resolve(outDir, `_raw_${n}.txt`), text ?? JSON.stringify(j));
  }
  if (Array.isArray(parsed)) parsed = parsed.length === 1 && parsed[0].recipes ? parsed[0] : { status: 'ok', recipes: parsed };
  const id = videoId(isTikTok(src) ? src.log.target : src.log.link);
  const result = { schema_version: 1, source: { type: 'url', value: canonical(src) }, status: parsed.status, recipes: (parsed.recipes || []).map((rc, i) => ({ id: `${id}-${i + 1}`, ...rc })) };
  writeFileSync(resolve(outDir, `${n}.json`), JSON.stringify(result, null, 2) + '\n');
  return { n, sec: Math.round((Date.now() - t0) / 1000), cost: j.usage?.cost ?? 0, tokens_in: j.usage?.prompt_tokens,
    tokens_out: j.usage?.completion_tokens, recipes: result.recipes.length, status: result.status, attempts };
}

const items = [];
for (let i = 0; i < NS.length; i += 4) items.push(...await Promise.all(NS.slice(i, i + 4).map(one)));
for (const m of items) console.log(m.n, m.status, 'recipes', m.recipes, `${m.sec}s`, `$${(m.cost ?? 0).toFixed(5)}`);
const run = { model, prompt: relative(outDir, promptFile).replace(/\\/g, '/'),
  total_cost: +items.reduce((s, m) => s + (m.cost ?? 0), 0).toFixed(4), max_sec: Math.max(...items.map(m => m.sec)), items };
writeFileSync(resolve(outDir, '_run.json'), JSON.stringify(run, null, 1) + '\n');
console.log(model, 'total $', run.total_cost, '| max sec', run.max_sec);
console.log(compare(outDir).summary);
