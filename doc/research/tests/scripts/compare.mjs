// Compare model answers with expected/: status, recipe count, ingredients found/missed, amounts, duplicates,
// ranges written as a number, quotes found in the source. Works without an API key.
// Run from the repo root: node doc/research/tests/scripts/compare.mjs <outDir> [--detail]
// The script undercounts: it does not recognise some names in another case or in English.
// Use it to compare runs with each other, not as an absolute score.
import { readFileSync } from 'node:fs';
import { resolve, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { path, linksOf, SOURCES } from './lib.mjs';

const EN = { rice: 'рис', egg: 'яйц', eggs: 'яйц', avocado: 'авокад', mayonnaise: 'майонез', teriyaki: 'терияк', nori: 'нори',
  chicken: 'кур', fillet: 'филе', breast: 'грудк', onion: 'лук', gherkins: 'корнишон', gherkin: 'корнишон', pickles: 'корнишон', beans: 'фасол', bean: 'фасол',
  yogurt: 'йогурт', mustard: 'горчиц', salt: 'сол', water: 'вод', pepper: 'перец', paprika: 'паприк', noodles: 'фунчоз', glass: 'фунчоз',
  vegetables: 'овощ', frozen: 'заморож', sauce: 'соус', tuna: 'тунец', boiled: 'варен', red: 'красн', greek: 'греческ', oil: 'масл', garlic: 'чеснок' };
const STOP = new Set(['для', 'по', 'и', 'или', 'с', 'в', 'на', 'из', 'of', 'the', 'a', 'for', 'and', 'to', 'вкусу', 'taste', 'шт', 'г', 'мл', 'готов', 'some', 'little', 'whole', 'grain', 'ready', 'made']);
// Russian case endings first ("белого"/"белый" → "бел", "хлопьев"/"хлопья" → "хлоп"), then the fleeting
// vowel in "-ец" ("перец"/"перца" → "перц"), then any trailing vowels.
const ENDING = /(ого|его|ому|ему|ыми|ими|ых|их|ый|ий|ой|ая|яя|ое|ее|ые|ие|ую|юю|ов|ев|ью|ья|ье|ьи|ам|ям|ах|ях)$/;
const stem = w => { if (EN[w]) w = EN[w]; if (w.startsWith('луковиц')) w = 'лук';
  if (w.length > 4) w = w.replace(ENDING, '');
  w = w.replace(/ец$/, 'ц').replace(/[аеиоуыяюйьэ]+$/, ''); return w.slice(0, 5); };
export const toks = s => (s || '').toLowerCase().replace(/ё/g, 'е').replace(/[^a-zа-я0-9 ]/g, ' ').split(/\s+/)
  .filter(w => w.length > 1 && !STOP.has(w)).map(stem).filter(w => w.length > 1 && !STOP.has(w));
const sim = (a, b) => { const A = new Set(toks(a)), B = new Set(toks(b)); if (!A.size || !B.size) return 0;
  let k = 0; for (const x of A) if (B.has(x)) k++; return k / Math.min(A.size, B.size) * (k / Math.max(A.size, B.size)) ** 0.25; };
const num = x => (x === null || x === undefined || x === '') ? null : Number(String(x).replace(',', '.'));
export const norm = s => (s || '').toLowerCase().replace(/ё/g, 'е').replace(/[–—−]/g, '-').replace(/\s+/g, ' ').trim();
const RANGE = /\d\s*[-–—]\s*\d/;

export function matchIngr(E, O) {
  const pairs = [];
  for (let i = 0; i < E.length; i++) for (let j = 0; j < O.length; j++) { const s = sim(E[i].name, O[j].name);
    // two items with the same name (butter for dough and butter for filling): pair the ones with the same amount
    if (s >= 0.5) pairs.push([s + (num(E[i].amount) === num(O[j].amount) ? 0.001 : 0), i, j]); }
  pairs.sort((a, b) => b[0] - a[0]);
  const ue = new Set(), uo = new Set(), m = [];
  for (const [, i, j] of pairs) if (!ue.has(i) && !uo.has(j)) { ue.add(i); uo.add(j); m.push([i, j]); }
  // unmatched outputs that resemble an already matched expected item = duplicates
  const dup = O.filter((_, j) => !uo.has(j) && E.some((e, i) => ue.has(i) && sim(e.name, O[j].name) >= 0.5));
  const extra = O.filter((o, j) => !uo.has(j) && !dup.includes(o));
  return { m, missed: E.filter((_, i) => !ue.has(i)), extra, dup };
}

export function compare(dir, detail = false, sources = SOURCES) {
  const T = { recipesExp: 0, ingExp: 0, found: 0, amtExp: 0, amtOk: 0, amtWrong: 0, amtInvented: 0, range: 0, dup: 0, extra: 0, quotes: 0, quotesInSrc: 0 };
  const lines = [];
  for (const n of linksOf(dir)) {
    const e = JSON.parse(readFileSync(path('expected', `${n}.json`), 'utf8'));
    const src = norm(JSON.parse(readFileSync(resolve(sources, `${n}.json`), 'utf8')).content);
    let o; try { o = JSON.parse(readFileSync(resolve(dir, `${n}.json`), 'utf8')); } catch { o = { status: 'missing', recipes: [] }; }
    const ER = e.recipes, OR = o.recipes || [];
    T.recipesExp += ER.length;
    // pair expected and output recipes by the number of matched ingredients
    const rp = []; for (let a = 0; a < ER.length; a++) for (let b = 0; b < OR.length; b++) rp.push([matchIngr(ER[a].ingredients, OR[b].ingredients || []).m.length, a, b]);
    rp.sort((x, y) => y[0] - x[0]);
    const ua = new Set(), ub = new Set(), pairs = [];
    for (const [, a, b] of rp) if (!ua.has(a) && !ub.has(b)) { ua.add(a); ub.add(b); pairs.push([a, b]); }
    const L = { n, rec: `${OR.length}/${ER.length}`, status: o.status, ok: o.status === e.status && OR.length === ER.length, expStatus: e.status, found: 0, exp: 0, missed: [], wrong: [], invented: [], range: [], dup: [], extra: [], badQuotes: [] };
    for (let a = 0; a < ER.length; a++) {
      const pb = pairs.find(p => p[0] === a);
      const E = ER[a].ingredients, O = pb ? (OR[pb[1]].ingredients || []) : [];
      const r = matchIngr(E, O);
      L.exp += E.length; L.found += r.m.length;
      for (const [x, y] of r.m) {
        const ea = num(E[x].amount), oa = num(O[y].amount);
        if (ea !== null) { T.amtExp++; if (oa === ea) T.amtOk++; else L.wrong.push(`${E[x].name}: ${ea}${E[x].unit ? ' ' + E[x].unit : ''} → ${oa}${O[y].unit ? ' ' + O[y].unit : ''}`); }
        else if (oa !== null) {
          if (RANGE.test(O[y].quote || '') || RANGE.test(E[x].note || '')) L.range.push(`${O[y].name}: ${oa} «${O[y].quote}»`);
          else if (!src.includes(String(oa).replace('.', ',')) && !src.includes(String(oa))) L.invented.push(`${O[y].name}: ${oa} ${O[y].unit ?? ''} «${O[y].quote}»`);
        }
      }
      L.missed.push(...r.missed.map(x => `R${a + 1} ${x.name}`));
      L.dup.push(...r.dup.map(x => `R${a + 1} ${x.name}`));
      L.extra.push(...r.extra.map(x => `R${a + 1} ${x.name} ${x.amount ?? ''} ${x.unit ?? ''} «${(x.quote || '').slice(0, 50)}»`));
    }
    for (let b = 0; b < OR.length; b++) if (!pairs.some(p => p[1] === b)) L.extra.push(...(OR[b].ingredients || []).map(x => `UNPAIRED ${x.name}`));
    for (const rc of OR) for (const g of rc.ingredients || []) { T.quotes++; if (src.includes(norm(g.quote))) T.quotesInSrc++; else L.badQuotes.push(g.quote); }
    T.ingExp += L.exp; T.found += L.found; T.amtWrong += L.wrong.length; T.amtInvented += L.invented.length; T.range += L.range.length; T.dup += L.dup.length; T.extra += L.extra.length;
    lines.push(L);
  }
  const linksOk = lines.filter(l => l.ok).length;
  const summary = `${basename(dir).padEnd(22)} recipes ${linksOk}/${lines.length} links ok | found ${T.found}/${T.ingExp} | amounts ok ${T.amtOk}/${T.amtExp} wrong ${T.amtWrong} | range→number ${T.range} | invented amt ${T.amtInvented} | dups ${T.dup} | extra ${T.extra} | quotes in source ${T.quotesInSrc}/${T.quotes}`;
  const details = [];
  if (detail) for (const l of lines) {
    const parts = ['missed', 'wrong', 'invented', 'range', 'dup', 'extra'].filter(k => l[k].length).map(k => `   ${k}: ${l[k].join(' ; ')}`);
    if (l.status !== l.expStatus) parts.unshift(`   status: ${l.status}, expected ${l.expStatus}`);
    if (parts.length || !l.ok) details.push(`${l.n} recipes ${l.rec} found ${l.found}/${l.exp}\n${parts.join('\n')}`);
  }
  return { summary, details, totals: { ...T, linksOk }, lines };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [dir, flag] = process.argv.slice(2);
  if (!dir) { console.error('Usage: compare.mjs <outDir> [--detail]'); process.exit(1); }
  const r = compare(resolve(dir), flag === '--detail');
  console.log(r.summary);
  for (const d of r.details) console.log(d);
}
