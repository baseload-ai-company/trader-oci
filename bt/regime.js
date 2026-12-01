// Regime study: which lab strategy (incl. retired) works in which BTC regime, and does a regime → strategy map beat the
// single best strategy out of sample? Reads bt/out/trades.json.gz (written by bt/backtest.js). Usage:
//   node bt/regime.js <outDir>
// Walk-forward, expanding window: train on all months before the test month, test on that month (Sep, Oct, Nov).
// Arm = strategy × side. Cell = BTC regime at entry. Selector: per cell, the arm with the best train PF among arms with
// train n ≥ MIN_N and PF ≥ MIN_PF; no such arm → NO TRADE in that cell. Selection bias check: same selector on train data
// whose regime labels are shuffled (keeps each arm's overall edge, destroys the regime link), SHUF runs.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const outDir = process.argv[2] || 'bt/out';
const MIN_N = +(process.env.MIN_N || 30), MIN_PF = +(process.env.MIN_PF || 1.3), SHUF = 200;
const raw = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(outDir, 'trades.json.gz'))));
const T = raw.filter((x) => x[6] && x[6].adx4h != null)
  .map(([id, side, t, closed, net, s, rg, c]) => ({ id, side, arm: `${id}:${side > 0 ? 'L' : 'S'}`, t, closed, net, s, rg, c, m: new Date(t).toISOString().slice(0, 7) }));
const months = [...new Set(T.map((x) => x.m))].sort();

// Regime definitions. Fixed thresholds are named up front (no tuning on test data); the volatility split is the train median.
const dir = (r) => (r.ch24 > 1.5 ? 'UP' : r.ch24 < -1.5 ? 'DN' : 'FLAT');
const htf = (r) => (r.adx4h >= 25 ? 'TRND' : 'RANG');
const DEFS = {
  primary: { desc: 'BTC 24s yön (±1,5 %) × 4s ADX14 (≥25 trend) × BTC ATR1h (train medyanı)', cell: (r, v) => `${dir(r)}/${htf(r)}/${r.atr1h >= v ? 'HV' : 'LV'}` },
  dir_htf: { desc: 'BTC 24s yön × 4s ADX', cell: (r) => `${dir(r)}/${htf(r)}` },
  dir: { desc: 'Yalnız BTC 24s yön', cell: (r) => dir(r) },
  er72: { desc: 'BTC 72s yön (±3 %) × 48s verim oranı (≥0,3 trend)', cell: (r) => `${r.ch72 > 3 ? 'UP' : r.ch72 < -3 ? 'DN' : 'FLAT'}/${r.er48 >= 0.3 ? 'TRND' : 'RANG'}` },
};

const rd = (x, d = 2) => Math.round(x * 10 ** d) / 10 ** d;
function st(ts) {
  let w = 0, l = 0;
  for (const x of ts) if (x.net > 0) w += x.net; else l -= x.net;
  return { n: ts.length, pf: l > 0 ? rd(w / l) : w > 0 ? 99 : 0, net: rd(w - l, 3) };
}
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : 0; };
function group(ts, key) { const g = new Map(); for (const x of ts) { const k = key(x); if (!g.has(k)) g.set(k, []); g.get(k).push(x); } return g; }

// Selector: cell → best arm (or none). cellOf(trade) gives the train label (real or shuffled).
function fit(train, cellOf) {
  const map = {};
  for (const [cell, ts] of group(train, cellOf)) {
    let best = null;
    for (const [arm, a] of group(ts, (x) => x.arm)) {
      const s = st(a);
      if (s.n >= MIN_N && s.pf >= MIN_PF && (!best || s.pf > best.pf)) best = { arm, ...s };
    }
    map[cell] = best || { arm: null, n: ts.length };
  }
  return map;
}
const pick = (map, test, cellOf) => test.filter((x) => { const m = map[cellOf(x)]; return m && m.arm === x.arm; });
function bestArm(train, key) {
  let best = null;
  for (const [k, a] of group(train, key)) { const s = st(a); if (s.n >= MIN_N && (!best || s.pf > best.pf)) best = { k, ...s }; }
  return best;
}
function rng(seed) { return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32); }

const folds = months.slice(1).map((m) => ({ test: m, train: months.filter((x) => x < m) }));
const out = { range: `${months[0]} – ${months[months.length - 1]}`, trades: T.length, MIN_N, MIN_PF, folds: [], defs: {} };
const L = [`# Rejim seçici (walk-forward) ${out.range}`, '',
  `İşlem: ${T.length} (tüm lab + emekli stratejiler, ${new Set(T.map((x) => x.id)).size} strateji, kol = strateji × yön). Seçim: hücrede train n ≥ ${MIN_N} ve PF ≥ ${MIN_PF} olan en yüksek PF'li kol; yoksa İŞLEM YOK.`,
  `Katlar: ${folds.map((f) => `${f.train.join('+')} → ${f.test}`).join(', ')}. Test = hiç görülmemiş ay.`, ''];

// Baselines (same folds): best single arm / best single strategy by train PF, plus the two fixed names (hindsight picks).
const base = { 'en iyi tek kol': [], 'en iyi tek strateji': [], 'L-sweeptr (sabit)': [], 'L-st (sabit)': [], 'tüm lab ort.': [] };
const baseNote = [];
for (const f of folds) {
  const tr = T.filter((x) => f.train.includes(x.m)), te = T.filter((x) => x.m === f.test);
  const ba = bestArm(tr, (x) => x.arm), bs = bestArm(tr, (x) => x.id);
  base['en iyi tek kol'].push(...te.filter((x) => ba && x.arm === ba.k));
  base['en iyi tek strateji'].push(...te.filter((x) => bs && x.id === bs.k));
  base['L-sweeptr (sabit)'].push(...te.filter((x) => x.id === 'L-sweeptr'));
  base['L-st (sabit)'].push(...te.filter((x) => x.id === 'L-st'));
  base['tüm lab ort.'].push(...te);
  baseNote.push(`${f.test}: kol ${ba ? `${ba.k} (train PF ${ba.pf}, n ${ba.n})` : '-'}, strateji ${bs ? `${bs.k} (train PF ${bs.pf})` : '-'}`);
}

const R = {};
for (const [name, def] of Object.entries(DEFS)) {
  const sel = [], shufPF = [], perFold = [];
  for (const f of folds) {
    const tr = T.filter((x) => f.train.includes(x.m)), te = T.filter((x) => x.m === f.test);
    const v = median(tr.map((x) => x.rg.atr1h));
    const cellOf = (x) => def.cell(x.rg, v);
    const map = fit(tr, cellOf);
    const p = pick(map, te, cellOf);
    sel.push(...p);
    const cellsTe = group(te, cellOf);
    const skipped = [...cellsTe.keys()].filter((c) => !map[c] || !map[c].arm);
    perFold.push({ test: f.test, ...st(p), cells: Object.keys(map).length, active: Object.values(map).filter((m) => m.arm).length, unseen: skipped.length });
  }
  // shuffle test: permute regime labels among train trades of each fold, then select and score on the real test labels
  const R0 = rng(42);
  for (let k = 0; k < SHUF; k++) {
    const p = [];
    for (const f of folds) {
      const tr = T.filter((x) => f.train.includes(x.m)), te = T.filter((x) => x.m === f.test);
      const v = median(tr.map((x) => x.rg.atr1h));
      const lab = tr.map((x) => def.cell(x.rg, v));
      for (let i = lab.length - 1; i > 0; i--) { const j = Math.floor(R0() * (i + 1)); [lab[i], lab[j]] = [lab[j], lab[i]]; }
      const idx = new Map(tr.map((x, i) => [x, lab[i]]));
      const map = fit(tr, (x) => idx.get(x));
      p.push(...pick(map, te, (x) => def.cell(x.rg, v)));
    }
    shufPF.push(st(p).pf);
  }
  shufPF.sort((a, b) => a - b);
  const s = st(sel);
  R[name] = { ...s, perFold, shufMed: shufPF[SHUF >> 1], shufP90: shufPF[Math.floor(SHUF * 0.9)], pBeat: rd(shufPF.filter((x) => x >= s.pf).length / SHUF, 3) };
}

const baseRows = Object.entries(base).map(([k, ts]) => ({ k, ...st(ts) }));
const bestBase = Math.max(...baseRows.filter((r) => !r.k.includes('sabit') && !r.k.includes('ort')).map((r) => r.pf));
L.push('## Test sonuçları (Eyl+Eki+Kas birleşik, hepsi örneklem dışı)', '',
  '| yöntem | n | PF | net | Eyl | Eki | Kas | karıştırılmış etiket PF medyan / p90 | p (şans) |', '|---|---|---|---|---|---|---|---|---|');
for (const [name, r] of Object.entries(R))
  L.push(`| rejim: ${name} | ${r.n} | ${r.pf} | ${r.net} | ${r.perFold.map((f) => `${f.n}/${f.pf}`).join(' | ')} | ${r.shufMed} / ${r.shufP90} | ${r.pBeat} |`);
for (const r of baseRows) {
  const pf = folds.map((f) => st(base[r.k].filter((x) => x.m === f.test)));
  L.push(`| ${r.k} | ${r.n} | ${r.pf} | ${r.net} | ${pf.map((x) => `${x.n}/${x.pf}`).join(' | ')} | | |`);
}
L.push('', 'Ay hücreleri: n/PF. "p (şans)": rejim etiketleri rastgele karıştırılınca seçicinin bu PF\'ye ulaşma oranı; 0,1 üstü = rejim bilgisi şanstan ayırt edilemiyor.',
  '"sabit" satırları geriye bakarak seçildi (bu stratejileri 4 aylık sonuca bakıp biliyoruz): adil kıyas değil, üst sınır.', '', '### Baz seçimler', '', ...baseNote.map((x) => `- ${x}`), '');
for (const [name, def] of Object.entries(DEFS)) L.push(`- **${name}**: ${def.desc}; katlar: ${R[name].perFold.map((f) => `${f.test} hücre ${f.cells}, aktif ${f.active}, testte görülmemiş/boş ${f.unseen}`).join('; ')}`);

// Final map on all months (what a live selector would use today) — in-sample, shown for transparency.
const vAll = rd(median(T.map((x) => x.rg.atr1h)));
const mapAll = fit(T, (x) => DEFS.primary.cell(x.rg, vAll));
L.push('', `## Tüm veriyle harita (primary, ATR medyanı ${vAll} %) — örneklem İÇİ, canlı karar için değil`, '', '| hücre | seçilen kol | n | PF | net | hücredeki işlem |', '|---|---|---|---|---|---|');
const cellN = group(T, (x) => DEFS.primary.cell(x.rg, vAll));
for (const c of [...cellN.keys()].sort()) { const m = mapAll[c]; L.push(`| ${c} | ${m.arm || 'İŞLEM YOK'} | ${m.arm ? m.n : ''} | ${m.arm ? m.pf : ''} | ${m.arm ? m.net : ''} | ${cellN.get(c).length} |`); }

// Per-cell top arms (n ≥ MIN_N), all months, to read "which strategy works where".
L.push('', '## Hücre başına ilk 3 kol (tüm veri, n ≥ MIN_N)', '');
for (const c of [...cellN.keys()].sort()) {
  const arms = [...group(cellN.get(c), (x) => x.arm)].map(([a, ts]) => ({ a, ...st(ts) })).filter((x) => x.n >= MIN_N).sort((a, b) => b.pf - a.pf).slice(0, 3);
  L.push(`- ${c}: ${arms.map((x) => `${x.a} ${x.pf} (n ${x.n})`).join(', ') || '—'}`);
}
out.results = R; out.baselines = baseRows; out.bestBaselinePF = bestBase; out.mapAll = mapAll; out.atrMedian = vAll;
fs.writeFileSync(path.join(outDir, 'regime.json'), JSON.stringify(out, null, 1));
fs.writeFileSync(path.join(outDir, 'regime.md'), L.join('\n') + '\n');
console.log(L.join('\n'));
