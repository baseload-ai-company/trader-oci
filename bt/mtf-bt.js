// MTF Trend backtest (Ali, 20 Dec 2026): src/mtf.js simulate() unchanged on archived 5m klines of the 66 bt coins;
// 15m and 1h bars are built from the 5m bars. Cost per side: 0.05 % fee + 0.05 % slippage. Exit at the SL/TP level
// (as simulate() reports it; same-bar SL+TP = SL). Trades still open at the end are dropped. Usage:
//   node bt/mtf-bt.js <dataDir> <outDir>
const fs = require('fs');
const path = require('path');
const mtf = require('../src/mtf');

const [dataDir = 'bt/data', outDir = 'bt/out'] = process.argv.slice(2);
const COST = 2 * (0.0005 + 0.0005), SPLIT = Date.UTC(2026, 10, 1);

function load(sym) {
  const rows = new Map();
  for (const f of fs.readdirSync(dataDir).filter((x) => x.startsWith(`${sym}-5m-`)).sort()) {
    for (const ln of fs.readFileSync(path.join(dataDir, f), 'utf8').split('\n')) {
      const c = ln.split(',');
      if (c.length < 8 || !/^\d+$/.test(c[0])) continue;
      const t = +c[0] > 1e14 ? Math.floor(+c[0] / 1000) : +c[0];
      rows.set(t, [t, +c[1], +c[2], +c[3], +c[4]]);
    }
  }
  return [...rows.values()].sort((a, b) => a[0] - b[0]);
}
// complete higher-timeframe bars only (every 5m bar of the period present)
function agg(k5, ms) {
  const out = [], need = ms / 3e5; let cur = null, cnt = 0;
  const flush = () => { if (cur && cnt === need) out.push(cur); };
  for (const [t, o, h, l, c] of k5) {
    const T = Math.floor(t / ms) * ms;
    if (!cur || cur[0] !== T) { flush(); cur = [T, o, h, l, c]; cnt = 1; } else { cur[2] = Math.max(cur[2], h); cur[3] = Math.min(cur[3], l); cur[4] = c; cnt++; }
  }
  flush();
  return out;
}
const stat = (rs) => {
  let w = 0, l = 0; for (const r of rs) { if (r > 0) w += r; else l -= r; }
  return { n: rs.length, pf: rs.length ? (l ? Math.round((w / l) * 100) / 100 : 99) : 0, net: Math.round(rs.reduce((a, b) => a + b, 0) * 10000) / 100 };
};

const syms = fs.readFileSync(path.join(__dirname, 'symbols.txt'), 'utf8').split(/\s+/).filter(Boolean);
const all = [], per = []; let range = [Infinity, 0];
for (const s of syms) {
  const k5 = load(s);
  if (k5.length < 1000) continue;
  range = [Math.min(range[0], k5[0][0]), Math.max(range[1], k5[k5.length - 1][0])];
  const { trades } = mtf.simulate(k5, agg(k5, 9e5), agg(k5, 3.6e6));
  const rows = trades.map((x) => {
    const ex = x.win ? x.tp : x.sl, g = (x.d * (ex - x.entry)) / x.entry;
    return { s, d: x.d, t0: x.t0, g, r: g - COST, win: x.win };
  });
  all.push(...rows);
  per.push({ s, ...stat(rows.map((x) => x.r)), pf0: stat(rows.map((x) => x.g)).pf });
}
const R = (f) => stat(all.filter(f).map((x) => x.r));
const res = {
  range: range.map((t) => new Date(t).toISOString().slice(0, 10)), symbols: per.length,
  all: { ...R(() => true), pf0: stat(all.map((x) => x.g)).pf, wr: Math.round((all.filter((x) => x.win).length / Math.max(1, all.length)) * 1000) / 10 },
  is: R((x) => x.t0 < SPLIT), oos: R((x) => x.t0 >= SPLIT), long: R((x) => x.d > 0), short: R((x) => x.d < 0),
  months: [...new Set(all.map((x) => new Date(x.t0).toISOString().slice(0, 7)))].sort().map((m) => ({ m, ...R((x) => new Date(x.t0).toISOString().slice(0, 7) === m) })),
  coins20: per.filter((x) => x.n >= 20).length, coins20pf13: per.filter((x) => x.n >= 20 && x.pf >= 1.3).length,
  coins20pf1: per.filter((x) => x.n >= 20 && x.pf >= 1).length, per: per.sort((a, b) => b.pf - a.pf),
};
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'mtf.json'), JSON.stringify(res, null, 1));
const row = (k, x) => `| ${k} | ${x.n} | ${x.pf} | ${x.net} |`;
const md = [`# MTF Trend backtest ${res.range[0]} – ${res.range[1]}`, '',
  `Semboller: ${res.symbols}. Maliyet yön başına %0.05 ücret + %0.05 kayma. Net = işlem başına % getirilerin toplamı (eşit notional). IS < 2026-11-01 ≤ OOS.`, '',
  '| kesit | n | PF | net % |', '|---|---|---|---|', row('tümü', res.all), row('IS', res.is), row('OOS', res.oos), row('long', res.long), row('short', res.short),
  ...res.months.map((x) => row(x.m, x)), '', `PF0 (ücretsiz) ${res.all.pf0} · isabet %${res.all.wr}`,
  `≥20 işlemli coin: ${res.coins20}; PF ≥ 1.3: ${res.coins20pf13}; PF ≥ 1: ${res.coins20pf1}`, '',
  '| coin | n | PF | net % | PF0 |', '|---|---|---|---|---|', ...res.per.map((x) => `| ${x.s} | ${x.n} | ${x.pf} | ${x.net} | ${x.pf0} |`)].join('\n');
fs.writeFileSync(path.join(outDir, 'mtf.md'), md + '\n');
console.log(md.split('\n').slice(0, 20).join('\n'));
