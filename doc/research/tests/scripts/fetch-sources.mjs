// Step 1: get description + transcript for every test link via OpenRouter web_fetch.
// Writes sources/NN.json. Existing files are kept: delete one to fetch it again.
// Run from the repo root: node --env-file=.env doc/research/tests/scripts/fetch-sources.mjs
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { path, apiKey, readJson, SOURCES } from './lib.mjs';

const KEY = apiKey();
const links = readFileSync(path('recipe-links.md'), 'utf8').match(/https:\S+/g);
mkdirSync(SOURCES, { recursive: true });

async function webFetch(url, engine) {
  const t0 = Date.now();
  const r = await fetch('https://openrouter.ai/api/v1/responses', {
    method: 'POST',
    headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'google/gemini-2.5-flash-lite',
      input: `Call the web fetch tool exactly once on this URL: ${url}\nThen reply only "ok".`,
      tools: [{ type: 'openrouter:web_fetch', parameters: { engine } }],
    }),
  });
  const j = await r.json().catch(() => ({}));
  const item = (j.output || []).find(o => o.type === 'openrouter:web_fetch');
  return { engine, http: r.status, sec: Math.round((Date.now() - t0) / 1000), cost: j.usage?.cost ?? 0,
    status: item?.status ?? 'no_call', error: item?.error ?? j.error?.message ?? null, content: item?.content ?? '' };
}

// Firecrawl needs the full tiktok.com/@…/video/… URL: unwrap vm.tiktok.com redirects.
async function resolveTikTok(url) {
  const r = await fetch(url, { redirect: 'manual', headers: { 'User-Agent': 'Mozilla/5.0' } });
  return (r.headers.get('location') || url).split('?')[0];
}

// The same rule as in src/extract/index.ts: a TikTok page may be short and still complete.
const isRead = (res, isTikTok) => res.status === 'completed' && (isTikTok ? /^## Transcript\b/m.test(res.content) : res.content.length > 300);

const log = [];
for (let i = 0; i < links.length; i++) {
  const n = String(i + 1).padStart(2, '0');
  const out = resolve(SOURCES, `${n}.json`);
  if (existsSync(out)) { log.push(readJson(out).log); continue; }
  const link = links[i];
  const isTikTok = link.includes('tiktok.com');
  const target = isTikTok ? await resolveTikTok(link) : link.split('?')[0];
  const tries = [];
  for (const engine of isTikTok ? ['firecrawl'] : ['exa', 'firecrawl']) {
    let res = await webFetch(target, engine);
    if (res.status === 'no_call' && res.http === 200) res = await webFetch(target, engine); // model skipped the tool: retry once
    tries.push(res);
    if (isRead(res, isTikTok)) break;
  }
  const best = tries.find(t => isRead(t, isTikTok));
  const entry = { n, link, target, engine: best?.engine ?? null, chars: best?.content.length ?? 0,
    hasTranscript: /transcript/i.test(best?.content ?? ''), cost: tries.reduce((s, t) => s + t.cost, 0),
    tries: tries.map(t => `${t.engine}:${t.status}${t.error ? ' (' + t.error + ')' : ''} ${t.sec}s`) };
  writeFileSync(out, JSON.stringify({ log: entry, content: best?.content ?? '' }, null, 1));
  log.push(entry);
  console.log(n, entry.engine ?? 'FAILED', 'chars', entry.chars, 'transcript', entry.hasTranscript, `$${entry.cost.toFixed(4)}`, entry.tries.join(' | '));
}
writeFileSync(resolve(SOURCES, '_log.json'), JSON.stringify(log, null, 1));
console.log('total $', log.reduce((s, e) => s + e.cost, 0).toFixed(4));
