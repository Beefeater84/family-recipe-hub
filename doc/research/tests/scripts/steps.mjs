// Compare recipe steps with expected/: are the stated times and temperatures kept, are there invented ones,
// is every expected step covered and is the order kept. Works without an API key.
// Run from the repo root: node doc/research/tests/scripts/steps.mjs <outDir> [--detail]
// Coverage and order are matched by shared words, so the script only flags places to look at by hand.
import { readFileSync } from 'node:fs';
import { resolve, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { path, SOURCES } from './lib.mjs';
import { toks, norm, matchIngr } from './compare.mjs';

// time and temperature: "180°", "25–30 минут", "1 час", "10 min", "200 degrees"
const MEASURE = /(\d+(?:[.,]\d+)?(?:\s*-\s*\d+(?:[.,]\d+)?)?)\s*(°|градус|мин|час(?:а|ов)?(?![а-я])|сек|min|hour|hr|sec|degree)/gi;
const UNIT = u => /°|градус|degree/i.test(u) ? '°' : /мин|min/i.test(u) ? 'min' : /час|hour|hr/i.test(u) ? 'h' : 's';
const measures = text => [...norm(text).matchAll(MEASURE)].map(m => `${m[1].replace(/\s+/g, '').replace(',', '.')} ${UNIT(m[2])}`);

const stepSim = (a, b) => { const A = new Set(toks(a)), B = new Set(toks(b)); if (!A.size || !B.size) return 0;
  let k = 0; for (const x of A) if (B.has(x)) k++; return k / A.size; };

export function steps(dir, detail = false, sources = SOURCES) {
  const T = { measExp: 0, measKept: 0, measInvented: 0, stepsExp: 0, stepsCovered: 0, orderBroken: 0, recipes: 0 };
  const details = [];
  for (let i = 1; i <= 19; i++) {
    const n = String(i).padStart(2, '0');
    const e = JSON.parse(readFileSync(path('expected', `${n}.json`), 'utf8'));
    const srcText = JSON.parse(readFileSync(resolve(sources, `${n}.json`), "utf8")).content;
    const srcMeasures = new Set(measures(srcText));
    const srcNums = new Set(norm(srcText).match(/\d+(?:[.,]\d+)?/g)?.map(x => x.replace(",", ".")) ?? []);
    let o; try { o = JSON.parse(readFileSync(resolve(dir, `${n}.json`), 'utf8')); } catch { o = { recipes: [] }; }
    const ER = e.recipes, OR = o.recipes || [];
    // pair recipes the same way compare.mjs does: by matched ingredients
    const rp = []; for (let a = 0; a < ER.length; a++) for (let b = 0; b < OR.length; b++) rp.push([matchIngr(ER[a].ingredients, OR[b].ingredients || []).m.length, a, b]);
    rp.sort((x, y) => y[0] - x[0]);
    const ua = new Set(), ub = new Set(), pairs = [];
    for (const [, a, b] of rp) if (!ua.has(a) && !ub.has(b)) { ua.add(a); ub.add(b); pairs.push([a, b]); }
    for (let a = 0; a < ER.length; a++) {
      T.recipes++;
      const pb = pairs.find(p => p[0] === a);
      const ES = ER[a].steps || [], OS = pb ? (OR[pb[1]].steps || []) : [];
      const outText = OS.join(' ');
      const outMeasures = measures(outText);
      const lost = [], invented = [], uncovered = [];
      for (const m of new Set(ES.flatMap(measures))) { T.measExp++; if (outMeasures.includes(m)) T.measKept++; else lost.push(m); }
      for (const m of new Set(outMeasures)) if (!srcMeasures.has(m) && !m.split(" ")[0].split("-").every(x => srcNums.has(x))) { T.measInvented++; invented.push(m); }
      // each expected step -> best output step; covered if most of its words are there; order = indices never go back
      let last = -1, broken = false;
      for (const s of ES) {
        T.stepsExp++;
        let best = -1, bs = 0;
        OS.forEach((x, j) => { const v = stepSim(s, x); if (v > bs) { bs = v; best = j; } });
        if (bs >= 0.4) { T.stepsCovered++; if (best < last) broken = true; last = Math.max(last, best); }
        else uncovered.push(s);
      }
      if (broken) T.orderBroken++;
      if (detail && (lost.length || invented.length || uncovered.length || broken)) details.push(`${n} R${a + 1} steps ${OS.length}/${ES.length}` +
        (lost.length ? `\n   lost: ${lost.join(' ; ')}` : '') + (invented.length ? `\n   not in source: ${invented.join(' ; ')}` : '') +
        (uncovered.length ? `\n   uncovered: ${uncovered.join(' | ')}` : '') + (broken ? '\n   order differs' : ''));
    }
  }
  const summary = `${basename(dir).padEnd(22)} steps covered ${T.stepsCovered}/${T.stepsExp} | order differs in ${T.orderBroken}/${T.recipes} recipes | time/temp kept ${T.measKept}/${T.measExp} | time/temp not in source ${T.measInvented}`;
  return { summary, details, totals: T };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [dir, flag] = process.argv.slice(2);
  if (!dir) { console.error('Usage: steps.mjs <outDir> [--detail]'); process.exit(1); }
  const r = steps(resolve(dir), flag === '--detail');
  console.log(r.summary);
  for (const d of r.details) console.log(d);
}
