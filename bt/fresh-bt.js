// "En taze 5m dönüşü" backtest (Ali, 20 Dec 2026): the Teknik Analiz fresh list rule (src/ta.js fresh()) on the archived 5m
// klines of the 66 bt coins, plus the filter dönüşYaşı ≤ 15 dk. At each closed 5m bar j: 1H main = 15m = 5m direction,
// i = the last bar where the 5m structure turned to that direction, age = (j − i) × 5 min ≤ MAXAGE; entry = close of j
// (the live price in the page), SL as src/mtf.js (last confirmed 15m swing ∓ 0.2 × ATR14(5m)), TP 1.5R, only when the SL
// distance is 0.5–1.5 % (state UYGUN). One position per coin, one trade per 5m turn. Exit at SL/TP; same bar = SL.
// Cost per side 0.05 % fee + 0.05 % slippage (as bt/mtf-bt.js). Per-bar state is checked against ta.fresh() on sample
// prefixes (same rule, no look-ahead). Usage: node bt/fresh-bt.js <dataDir> <outDir>
const fs = require('fs');
const path = require('path');
const mtf = require('../src/mtf');
const { fresh } = require('../src/ta');

const [dataDir = 'bt/data', outDir = 'bt/out'] = process.argv.slice(2);
const COST = 2 * (0.0005 + 0.0005), SPLIT = Date.UTC(2026, 10, 1), P = mtf.P, M15 = 9e5, H1 = 3.6e6;
const AGES = [15, 5, 1e9]; // 15 = Ali's filter; 5 and "any age" for context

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
function atrSeries(b, n) { // = src/mtf.js
  const out = []; let sum = 0, a = null;
  b.forEach((x, i) => {
    const tr = i ? Math.max(x[2] - x[3], Math.abs(x[2] - b[i - 1][4]), Math.abs(x[3] - b[i - 1][4])) : x[2] - x[3];
    if (i < n) { sum += tr; if (i === n - 1) a = sum / n; } else a = (a * (n - 1) + tr) / n;
    out.push(a);
  });
  return out;
}
// per-bar state exactly as mtf.simulate() computes it: main, 15m, 5m direction, SL, last 5m turn index
function states(k5, k15, k1h) {
  const s5 = mtf.structure(k5, P.len5), s15 = mtf.structure(k15, P.len15), sM = mtf.structure(k1h, P.lenMain), atr = atrSeries(k5, P.atr);
  const none = { d: 0, hi: null, lo: null }, out = []; let i15 = -1, i1 = -1, turn = -1;
  for (let i = 0; i < k5.length; i++) {
    const t = k5[i][0], t15 = Math.floor(t / M15) * M15, t1 = Math.floor(t / H1) * H1;
    while (i15 + 1 < k15.length && k15[i15 + 1][0] < t15) i15++;
    while (i1 + 1 < k1h.length && k1h[i1 + 1][0] < t1) i1++;
    const a = s15[i15] || none, d = (sM[i1] || none).d, base = d > 0 ? a.lo : d < 0 ? a.hi : null;
    if (i > 0 && s5[i].d !== s5[i - 1].d) turn = i;
    out.push({ d, m15: a.d, m5: s5[i].d, sl: base == null || atr[i] == null ? null : base - d * P.slAtr * atr[i], turn });
  }
  return out;
}
const stat = (rs) => {
  let w = 0, l = 0; for (const r of rs) { if (r > 0) w += r; else l -= r; }
  return { n: rs.length, pf: rs.length ? (l ? Math.round((w / l) * 100) / 100 : 99) : 0, net: Math.round(rs.reduce((a, b) => a + b, 0) * 10000) / 100 };
};

const syms = fs.readFileSync(path.join(__dirname, 'symbols.txt'), 'utf8').split(/\s+/).filter(Boolean);
const rows = { 15: [], 5: [], 1e9: [] }; let range = [Infinity, 0], chk = 0, bad = 0, chkOn = 0, checkMsg = [];
for (const s of syms) {
  const k5 = load(s);
  if (k5.length < 1000) continue;
  range = [Math.min(range[0], k5[0][0]), Math.max(range[1], k5[k5.length - 1][0])];
  const k15 = agg(k5, M15), k1h = agg(k5, H1), st = states(k5, k15, k1h);
  // self-check against ta.fresh() on 40 prefixes per coin (bars up to j closed, bar j+1 = "live")
  for (let q = 1; q <= 40; q++) {
    const j = Math.floor((k5.length - 2) * q / 41), pre = k5.slice(0, j + 1), T = k5[j][0] + 3e5;
    const f = fresh(pre, k15.filter((x) => x[0] + M15 <= T), k1h.filter((x) => x[0] + H1 <= T), [0, 0, k5[j][4], k5[j][4], k5[j][4]], T);
    const x = st[j], al = x.d && x.d === x.m15 && x.d === x.m5 && x.sl != null && x.turn > 0 && x.d * (k5[j][4] - x.sl) > 0;
    const same = al ? f && f.dir === x.d && f.at === k5[x.turn][0] + 3e5 && Math.abs(f.stop - x.sl) <= Math.abs(x.sl) * 1e-5 && f.ageMin === (j - x.turn) * 5 : !f;
    chk++; if (al) chkOn++; if (!same) { bad++; if (checkMsg.length < 5) checkMsg.push(`${s} j=${j} bt=${JSON.stringify(al ? { d: x.d, turn: x.turn, sl: x.sl } : null)} fresh=${JSON.stringify(f)}`); }
  }
  for (const A of AGES) {
    let pos = null, used = -1;
    for (let j = 1; j < k5.length; j++) {
      const [t, , h, l, c] = k5[j];
      if (pos) {
        const hitSl = pos.d > 0 ? l <= pos.sl : h >= pos.sl, hitTp = pos.d > 0 ? h >= pos.tp : l <= pos.tp;
        if (hitSl || hitTp) { const ex = hitSl ? pos.sl : pos.tp, g = (pos.d * (ex - pos.entry)) / pos.entry; rows[A].push({ s, d: pos.d, t0: pos.t0, g, r: g - COST, win: !hitSl }); pos = null; }
        continue;
      }
      const x = st[j], d = x.d;
      if (!d || x.m15 !== d || x.m5 !== d || x.sl == null || x.turn <= 0 || x.turn === used || (j - x.turn) * 5 > A) continue;
      const risk = d * (c - x.sl), pct = (risk / c) * 100;
      if (!(risk > 0) || pct < P.minRisk || pct > P.maxRisk) continue;
      pos = { d, t0: t + 3e5, entry: c, sl: x.sl, tp: c + d * P.rr * risk }; used = x.turn;
    }
  }
}
const R = (all, f) => stat(all.filter(f).map((x) => x.r));
const sum = (all) => ({ ...R(all, () => true), pf0: stat(all.map((x) => x.g)).pf, wr: Math.round((all.filter((x) => x.win).length / Math.max(1, all.length)) * 1000) / 10,
  is: R(all, (x) => x.t0 < SPLIT), oos: R(all, (x) => x.t0 >= SPLIT), long: R(all, (x) => x.d > 0), short: R(all, (x) => x.d < 0),
  months: [...new Set(all.map((x) => new Date(x.t0).toISOString().slice(0, 7)))].sort().map((m) => ({ m, ...R(all, (x) => new Date(x.t0).toISOString().slice(0, 7) === m) })) });
const res = { range: range.map((t) => new Date(t).toISOString().slice(0, 10)), check: { prefixes: chk, listed: chkOn, mismatch: bad, examples: checkMsg }, age15: sum(rows[15]), age5: sum(rows[5]), any: sum(rows[1e9]) };
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'fresh.json'), JSON.stringify(res, null, 1));
const row = (k, x) => `| ${k} | ${x.n} | ${x.pf} | ${x.is.pf} (${x.is.n}) | ${x.oos.pf} (${x.oos.n}) | ${x.pf0} | ${x.wr} | ${x.long.pf} | ${x.short.pf} | ${x.net} |`;
const md = [`# En taze 5m dönüşü backtest ${res.range[0]} – ${res.range[1]}`, '',
  `66 coin listesi, maliyet yön başına %0.05 ücret + %0.05 kayma, giriş = 5m kapanış, SL/TP mtf.js gibi, TP 1.5R, yalnız UYGUN (SL %0.5–1.5). IS < 2026-11-01 ≤ OOS.`,
  `Öz-kontrol (bt durumu = ta.fresh() aynı veriyle): ${chk} kesitte (${chkOn} tanesinde coin listede) ${bad} fark${checkMsg.length ? '\n' + checkMsg.join('\n') : ''}`, '',
  '| dönüşYaşı | n | PF | IS PF (n) | OOS PF (n) | PF0 | isabet % | long PF | short PF | net % |', '|---|---|---|---|---|---|---|---|---|---|',
  row('≤ 15 dk', res.age15), row('≤ 5 dk', res.age5), row('yaş sınırı yok', res.any), '',
  '≤ 15 dk aylık:', '', '| ay | n | PF | net % |', '|---|---|---|---|', ...res.age15.months.map((x) => `| ${x.m} | ${x.n} | ${x.pf} | ${x.net} |`)].join('\n');
fs.writeFileSync(path.join(outDir, 'fresh.md'), md + '\n');
console.log(md);
