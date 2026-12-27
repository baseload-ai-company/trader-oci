// Hizalanma girişi backtest (src/align.js). Girişte 5m kapanışı, SL/TP seviyesinden çıkış, aynı mumda ikisi = SL. Coin başına tek
// pozisyon. Maliyet yön başına %0.05 ücret + %0.05 kayma. Kullanım: node bt/align-bt.js <dataDir> <outDir>
const fs = require('fs'), path = require('path');
const { states, planOf } = require('../src/align');
const [dataDir = 'bt/data', outDir = 'bt/out'] = process.argv.slice(2);
const COST = 0.002, SPLIT = Date.UTC(2026, 10, 1);
function load(sym) {
  const m = new Map();
  for (const f of fs.readdirSync(dataDir).filter((x) => x.startsWith(`${sym}-5m-`)).sort()) for (const ln of fs.readFileSync(path.join(dataDir, f), 'utf8').split('\n')) {
    const c = ln.split(','); if (c.length < 8 || !/^\d+$/.test(c[0])) continue;
    const t = +c[0] > 1e14 ? Math.floor(+c[0] / 1000) : +c[0]; m.set(t, [t, +c[1], +c[2], +c[3], +c[4]]);
  }
  return [...m.values()].sort((a, b) => a[0] - b[0]);
}
function agg(k5, ms) {
  const g = new Map(); for (const b of k5) { const T = Math.floor(b[0] / ms) * ms; (g.get(T) || g.set(T, []).get(T)).push(b); }
  return [...g].filter(([, x]) => x.length === ms / 3e5).map(([T, x]) => [T, x[0][1], Math.max(...x.map((b) => b[2])), Math.min(...x.map((b) => b[3])), x[x.length - 1][4]]);
}
const all = [];
function run(k5, sts, s, book, keep) {
  let until = -1;
  for (let i = 300; i < k5.length - 1; i++) {
    if (i <= until) continue;
    const p = planOf(sts[i], k5[i][4]); if (!p || !keep(p)) continue;
    let j = i + 1, win = null;
    for (; j < k5.length; j++) { const [, , h, l] = k5[j]; if (p.dir > 0 ? l <= p.stop : h >= p.stop) { win = false; break; } if (p.dir > 0 ? h >= p.tp : l <= p.tp) { win = true; break; } }
    if (win == null) break;
    const g = (p.dir * ((win ? p.tp : p.stop) - p.entry)) / p.entry;
    all.push({ book, s, t: k5[i][0] + 3e5, x: k5[j][0], d: p.dir, rr: p.rr, g, r: g - COST, win }); until = j;
  }
}
const syms = fs.readFileSync(path.join(__dirname, 'symbols.txt'), 'utf8').split(/\s+/).filter(Boolean);
const T = (p) => p.slPct >= 0.5 && p.slPct <= 1.5; // dar stop
const BOOKS = { 'tümü (SL %0.5–1.5)': (p) => T(p), 'RRR ≥ 1': (p) => T(p) && p.rr >= 1, 'RRR ≥ 1.5': (p) => T(p) && p.rr >= 1.5, 'RRR ≥ 2': (p) => T(p) && p.rr >= 2, 'RRR ≥ 3': (p) => T(p) && p.rr >= 3,
  'SL ≥ %1.5, RRR ≥ 1.5': (p) => p.slPct >= 1.5 && p.rr >= 1.5, 'SL sınırsız': () => true };
let used = 0;
for (const s of syms) { const k5 = load(s); if (k5.length < 1000) continue; used++; const st = states(k5, agg(k5, 9e5), agg(k5, 36e5)); for (const [n, f] of Object.entries(BOOKS)) run(k5, st, s, n, f); }
// RRR önceliği: her 5m anında yalnız en yüksek RRR'li sinyal, aynı anda en fazla 1 / 10 pozisyon
for (const max of [1, 10]) { const c = all.filter((x) => x.book === 'RRR ≥ 1.5').sort((a, b) => a.t - b.t || b.rr - a.rr); let open = [], last = 0;
  for (const x of c) { open = open.filter((o) => o.x >= x.t); if (x.t === last || open.length >= max) continue; last = x.t; open.push(x); all.push({ ...x, book: `RRR sıralı ilk sinyal, en fazla ${max} pozisyon` }); } }
const pf = (a, k) => { let w = 0, l = 0; for (const x of a) if (x[k] > 0) w += x[k]; else l -= x[k]; return l ? +(w / l).toFixed(2) : a.length ? 99 : 0; };
const out = [...new Set(all.map((x) => x.book))].map((b) => { const a = all.filter((x) => x.book === b), P = (f) => pf(a.filter(f), 'r');
  return { b, n: a.length, pf: pf(a, 'r'), pf0: pf(a, 'g'), is: P((x) => x.t < SPLIT), oos: P((x) => x.t >= SPLIT), long: P((x) => x.d > 0), short: P((x) => x.d < 0), wr: +((a.filter((x) => x.win).length / a.length) * 100).toFixed(1), net: +(a.reduce((q, x) => q + x.r, 0) * 100).toFixed(1),
    months: [7, 8, 9, 10].map((m) => P((x) => new Date(x.t).getUTCMonth() === m)) }; });
fs.writeFileSync(path.join(outDir, 'align.json'), JSON.stringify({ symbols: used, books: out }, null, 1));
fs.writeFileSync(path.join(outDir, 'align.md'), ['# Hizalanma girişi backtest (1H kısa + 15m + 5m, Ağu–Kas 2026)', '', `Coin: ${used}. Maliyet dahil PF; PF0 maliyetsiz. IS < 1 Kas ≤ OOS.`, '', '| kesit | n | PF | PF0 | IS | OOS | long | short | isabet % | net % | Ağu/Eyl/Eki/Kas |', '|---|---|---|---|---|---|---|---|---|---|---|',
  ...out.map((o) => `| ${o.b} | ${o.n} | ${o.pf} | ${o.pf0} | ${o.is} | ${o.oos} | ${o.long} | ${o.short} | ${o.wr} | ${o.net} | ${o.months.join(' / ')} |`)].join('\n') + '\n');
