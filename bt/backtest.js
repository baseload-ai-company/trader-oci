// Offline lab backtest: replays the live scanner on archived Binance klines and scores every strategy with the live code
// (engine indicators + extra.js fields, strategies.matches/exitFor, same fees/slippage/leverage). Usage:
//   node bt/backtest.js <dataDir> <outDir>
// Approximations vs live (stated in the report): 5-min scan on 5m closes (live: 5-min scan on the ticker), exits replayed
// on 5m bars (live: 1m; same-bar SL+TP = SL in both), funding = 0 and the fund filter sees 0, mover list = top 10 by |ch24|
// inside bt/symbols.txt (live: all USDT perps), 24h quote volume from klines.
const fs = require('fs');
const path = require('path');
process.env.TRADER_DATA = process.env.TRADER_DATA || fs.mkdtempSync(path.join(require('os').tmpdir(), 'bt-'));
const { _test } = require('../src/engine');
const { ALL_STRATEGIES, matches, exitFor, noiseOk } = require('../src/strategies');
const { CANDIDATES } = require('./candidates');
const { twoLine, agg15 } = require('../src/twoline');
const { obSig } = require('../src/ob');
const { Structure, signal: obSignal, choch } = require('../src/structure');

const [dataDir = 'bt/data', outDir = 'bt/out'] = process.argv.slice(2);
const FEE = 0.0005, SLIP = 0.0005, NOTIONAL = 6, TOPN = 10, MINQV = 50e6, H = 3.6e6, M5 = 3e5;
const SPLIT = Date.UTC(2026, 10, 1); // in-sample < 1 Nov 2026 <= out-of-sample

function load(sym, iv) {
  const rows = new Map();
  for (const f of fs.readdirSync(dataDir).filter((x) => x.startsWith(`${sym}-${iv}-`)).sort()) {
    for (const ln of fs.readFileSync(path.join(dataDir, f), 'utf8').split('\n')) {
      const c = ln.split(',');
      if (c.length < 8 || !/^\d+$/.test(c[0])) continue;
      const t = +c[0];
      rows.set(t > 1e14 ? Math.floor(t / 1000) : t, [t > 1e14 ? Math.floor(t / 1000) : t, c[1], c[2], c[3], c[4], c[5], 0, c[7]]);
    }
  }
  return [...rows.values()].sort((a, b) => a[0] - b[0]);
}

const syms = fs.readFileSync(path.join(__dirname, 'symbols.txt'), 'utf8').split(/\s+/).filter(Boolean);
const D = {};
const CHDIAG = [];
for (const s of syms) {
  const h1 = load(s, '1h'), m5 = load(s, '5m');
  if (h1.length < 80 || m5.length < 300) continue;
  D[s] = { h1, m5, hIdx: new Map(h1.map((k, i) => [k[0], i])), mIdx: new Map(m5.map((k, i) => [k[0], i])) };
  const num = (k) => [k[0], +k[1], +k[2], +k[3], +k[4]];
  D[s].h1n = h1.map(num); D[s].m5n = m5.map(num);
  // own structure / OB detector (src/structure.js) is stateful and causal: one pass over the whole 5m series, signals kept
  // per bar index. ox = Ali's 2 + 3 OB rule, oxl = the earlier oldest-vs-newest colour rule.
  const st = new Structure(); D[s].ox = new Map();
  { const cl = D[s].h1n.map((k) => k[4]), em = (n) => { const a = 2 / (n + 1), r = []; cl.forEach((v, q) => r.push(q ? a * v + (1 - a) * r[q - 1] : v)); return r; };
    D[s].ema50 = em(50); D[s].ema200 = em(200);
    D[s].atr1h = D[s].h1n.map((k, q, A) => { if (q < 14) return Infinity; let tr = 0; for (let z = q - 13; z <= q; z++) tr += Math.max(A[z][2] - A[z][3], Math.abs(A[z][2] - A[z - 1][4]), Math.abs(A[z][3] - A[z - 1][4])); return (tr / 14 / k[4]) * 100; }); }
  for (let i = 0; i < m5.length; i++) {
    const b = D[s].m5n[i]; st.push(b[0], b[1], b[2], b[3], b[4]);
    if (i < 300) continue;
    const g = { ox: obSignal(st), oxl: obSignal(st, true), oxb: obSignal(st, false, true), oxlb: obSignal(st, true, true) };
    // (c) CHoCH entry, SL at the farthest wick, TP 2R (ch: no cap, chc: stop ≤ 3 ATR)
    for (const [k, cap] of [['ch', Infinity], ['chc', 3]]) { const c = choch(st, cap); g[k] = c ? { d: c.d, sl: c.slPct, tp: 2 * c.slPct } : { d: 0 }; }
    // CHoCH variants (10 Dec, "neden başarısız?"): t1 = 1h EMA50 trend agrees, t4 = 1h EMA200 (≈ 4h EMA50) agrees,
    // s = the leg extreme swept the previous opposite swing (liquidity sweep), o = the leg extreme sits inside a same-colour
    // OB, w = stop ≥ 1 × ATR(14) 1h; combinations with w
    const c = choch(st, Infinity), cv = {};
    if (c) {
      const hi = D[s].hIdx.get(Math.floor((b[0] + M5) / H) * H - H), dd = c.d;
      const t1 = hi != null && dd * (D[s].h1n[hi][4] - D[s].ema50[hi]) > 0, t4 = hi != null && dd * (D[s].h1n[hi][4] - D[s].ema200[hi]) > 0;
      const ev = dd > 0 ? st.l[c.ext] : st.h[c.ext];
      let pv = null;
      for (let q = st.piv.length - 1; q >= 0; q--) { const p = st.piv[q]; if (p.d === -dd && p.k <= c.ext && p.i < c.ext) { pv = p; break; } }
      const sw = !!pv && dd * (pv.v - ev) > 0;
      const ob = st.blocks.some((x) => x.d === dd && x.at <= c.ext && ev <= x.top && ev >= x.bot);
      const w = hi != null && c.slPct >= D[s].atr1h[hi];
      Object.assign(cv, { cht1: t1, cht4: t4, chs: sw, cho: ob, chw: w, cht1w: t1 && w, chsw: sw && w, chow: ob && w, cht14: t1 && t4 });
      CHDIAG.push({ sl: c.slPct, atr: hi != null ? c.slPct / D[s].atr1h[hi] : null });
    }
    for (const k of ['cht1', 'cht4', 'chs', 'cho', 'chw', 'cht1w', 'chsw', 'chow', 'cht14']) g[k] = c && cv[k] ? g.ch : { d: 0 };
    if (Object.values(g).some((x) => x.d)) { const r = {}; for (const [k, x] of Object.entries(g)) Object.assign(r, { [k]: x.d, [k + 'Sl']: x.sl, [k + 'Tp']: x.tp }); D[s].ox.set(i, r); }
  }
}
const live = Object.keys(D);
console.log(`symbols with data: ${live.length}/${syms.length}`);
if (!D.BTCUSDT) throw new Error('BTCUSDT data missing');

const rd = (x, d = 2) => Math.round(x * 10 ** d) / 10 ** d;
// Snapshot of one symbol at scan time t (t = open time of the 5m bar that just closed + 5 min).
function snap(s, t, full = true) {
  const d = D[s];
  const hourOpen = Math.floor(t / H) * H; // forming hour
  const hi = d.hIdx.get(hourOpen - H); // last completed hour
  if (hi == null || hi < 60) return null;
  const done = d.h1.slice(hi - 59, hi + 1);
  const mi = d.mIdx.get(t - M5);
  if (mi == null) return null;
  const last = +d.m5[mi][4];
  const back = d.mIdx.get(t - 24 * H - M5);
  if (back == null) return null;
  let qvRoll = 0;
  for (let j = Math.max(0, mi - 287); j <= mi; j++) qvRoll += +d.m5[j][7];
  const ch24 = rd((last / +d.m5[back][4] - 1) * 100);
  if (!full) return { s, ch24, qv24: qvRoll };
  const cl = done.map((x) => +x[4]), n = cl.length;
  let tr = 0;
  for (let i = n - 14; i < n; i++) { const h = +done[i][2], l = +done[i][3], pc = +done[i - 1][4]; tr += Math.max(h - l, Math.abs(h - pc), Math.abs(l - pc)) / pc; }
  const qv = done.map((x) => +x[7]);
  const qv24 = qv.slice(-25, -1), avgQv = qv24.reduce((a, b) => a + b, 0) / qv24.length;
  let hi24 = -Infinity, lo24 = Infinity;
  for (let j = Math.max(0, mi - 287); j <= mi; j++) { hi24 = Math.max(hi24, +d.m5[j][2]); lo24 = Math.min(lo24, +d.m5[j][3]); }
  return {
    s, px: last, mark: last, ch24, ch4h: rd((last / cl[n - 4] - 1) * 100), ch1h: rd((last / cl[n - 1] - 1) * 100),
    atr1h: rd((tr / 14) * 100), vr: rd(qv[n - 1] / avgQv), rng: rd(hi24 > lo24 ? (last - lo24) / (hi24 - lo24) : 0.5), fund: 0, qv24: qvRoll,
    ..._test.indicators(done, last), mi, ...tl2(d, t, hi, mi), ...(d.ox.get(mi) || { ox: 0, oxl: 0, oxb: 0, oxlb: 0, ch: 0, chc: 0, cht1: 0, cht4: 0, chs: 0, cho: 0, chw: 0, cht1w: 0, chsw: 0, chow: 0, cht14: 0 }),
  };
}


// Two-line fields (src/twoline.js), only on scans that fall right after a 15m close (entry = open of the new 15m bar).
const TL2_ZERO = { lt: 0, opp: 0, r2brk: 0, r2bnc: 0, w2swp: 0, w2fake: 0, ob: 0, obS: 0, obL: 0 };
function tl2(d, t, hi, mi) {
  if (t % (3 * M5) !== 0 || hi < 119 || mi < 287) return TL2_ZERO;
  const h1 = d.h1n.slice(hi - 119, hi + 1), m15 = agg15(d.m5n.slice(mi - 287, mi + 1));
  const r = twoLine(h1, m15), o = obSig(h1, m15);
  return { ...(r ? { lt: r.lt, opp: r.opp, r2brk: r.r2brk, r2bnc: r.r2bnc, w2swp: r.w2swp, w2fake: r.w2fake } : TL2_ZERO), ob: o.ob, obS: o.obS, obL: o.obL };
}


function exitTrade(s, dir, entry, slPct, tpPct, holdH, mi0, t0, ex = {}) {
  const m = D[s].m5, tp = entry * (1 + (dir * tpPct) / 100);
  let sl = entry * (1 - (dir * slPct) / 100), mfe = 0, trailed = false;
  for (let j = mi0 + 1; j < m.length; j++) {
    const ot = m[j][0], o = +m[j][1], h = +m[j][2], l = +m[j][3];
    if (ot - t0 >= holdH * H) return { px: o, why: 'SÜRE', t: ot };
    if (dir === 1 ? l <= sl : h >= sl) return { px: (dir === 1 ? o <= sl : o >= sl) ? o : sl, why: trailed ? 'İZ STOP' : 'STOP', t: ot };
    if (dir === 1 ? h >= tp : l <= tp) return { px: (dir === 1 ? o >= tp : o <= tp) ? o : tp, why: 'TP', t: ot };
    mfe = Math.max(mfe, (dir * ((dir === 1 ? h : l) - entry) / entry) * 100);
    if (ex.trail_act && mfe >= ex.trail_act) { // same trailing rule as engine.replay(), on 5m bars
      const nsl = entry * (1 + (dir * (mfe - ex.trail_dist)) / 100);
      if (dir === 1 ? nsl > sl : nsl < sl) { sl = nsl; trailed = true; }
    }
  }
  return null; // still open at data end: dropped
}

const strategies = [...ALL_STRATEGIES.map((x) => ({ ...x, base: true })), ...CANDIDATES];
const trades = Object.fromEntries(strategies.map((x) => [x.id, []]));
const lastEntry = {}, openUntil = {};
const btcM = D.BTCUSDT.m5;
const t0 = btcM[0][0] + 26 * H + 60 * H, tEnd = btcM[btcM.length - 1][0];
let scans = 0;
for (let t = Math.ceil(t0 / M5) * M5; t <= tEnd; t += M5) {
  const btc = snap('BTCUSDT', t);
  if (!btc) continue;
  const market = [];
  for (const s of live) { if (s === 'BTCUSDT') continue; const x = snap(s, t, false); if (x && x.qv24 >= MINQV) market.push(x); }
  market.sort((a, b) => Math.abs(b.ch24) - Math.abs(a.ch24));
  scans++;
  for (const m of market.slice(0, TOPN).map((x) => snap(x.s, t)).filter(Boolean)) {
    for (const st of strategies) {
      const side = matches(st.long, m, btc) ? 1 : matches(st.short, m, btc) ? -1 : 0;
      if (!side) continue;
      const k = `${st.id}|${m.s}`;
      if (lastEntry[k] && t - lastEntry[k] < Math.max(st.cooldownH || 0, 1) * H) continue;
      if (openUntil[k] && openUntil[k] > t) continue;
      // structural exits (order-block setup): stop/TP from the chart structure, in % from entry; 'm' = mirror (stop at the
      // pullback start, TP at the OB edge); 'r' = structural stop, TP 1.5 × stop
      const sx = st.exit.struct, f = st.exit.f || 'ox', S = m[f + 'Sl'], T = m[f + 'Tp'], mh = st.exit.max_hold_h;
      const ex = !sx ? exitFor(st.exit, m.atr1h)
        : sx === 'n' ? { sl_pct: S, tp_pct: T, max_hold_h: mh }
        : sx === 'm' ? { sl_pct: T, tp_pct: S, max_hold_h: mh }
        : sx === 'r' ? { sl_pct: S, tp_pct: 1.5 * S, max_hold_h: mh }
        : { sl_pct: T, tp_pct: 1.5 * T, max_hold_h: mh };
      if (!noiseOk(ex, m.atr1h)) continue;
      const entry = m.mark * (1 + side * SLIP);
      const x = exitTrade(m.s, side, entry, ex.sl_pct, ex.tp_pct, ex.max_hold_h, m.mi, t, ex);
      lastEntry[k] = t;
      if (!x) continue;
      openUntil[k] = x.t;
      const px = x.px * (1 - side * SLIP), qty = NOTIONAL / entry;
      const net = qty * (px - entry) * side - NOTIONAL * FEE - qty * px * FEE;
      const gross = (NOTIONAL * side * (x.px - m.mark)) / m.mark; // fee- and slippage-free result of the same trade (edge of the signal itself)
      trades[st.id].push({ s: m.s, side, t, closed: x.t, why: x.why, net, gross, sl: ex.sl_pct, atr: m.atr1h });
    }
  }
}
console.log(`scans: ${scans}`);

function stats(ts, k = 'net') {
  if (k !== 'net') ts = ts.map((x) => ({ ...x, net: x[k] }));
  const w = ts.filter((x) => x.net > 0).reduce((a, x) => a + x.net, 0), l = -ts.filter((x) => x.net <= 0).reduce((a, x) => a + x.net, 0);
  return { n: ts.length, pf: l > 0 ? rd(w / l) : w > 0 ? 99 : 0, net: rd(w - l, 3), wr: ts.length ? rd(ts.filter((x) => x.net > 0).length / ts.length) : 0, ev: ts.length ? rd((w - l) / ts.length, 4) : 0 };
}
const rows = strategies.map((st) => {
  const ts = trades[st.id];
  return { id: st.id, family: st.family || (st.base ? 'lab' : 'sweep'), all: stats(ts), is: stats(ts.filter((x) => x.t < SPLIT)), oos: stats(ts.filter((x) => x.t >= SPLIT)),
    g: { all: stats(ts, 'gross'), is: stats(ts.filter((x) => x.t < SPLIT), 'gross'), oos: stats(ts.filter((x) => x.t >= SPLIT), 'gross') }, desc: st.desc };
});
fs.mkdirSync(outDir, { recursive: true });
const range = `${new Date(t0).toISOString().slice(0, 10)} – ${new Date(tEnd).toISOString().slice(0, 10)}`;
fs.writeFileSync(path.join(outDir, 'results.json'), JSON.stringify({ range, symbols: live.length, scans, rows }, null, 1));
const fmt = (x) => `${x.n} | ${x.pf} | ${x.net}`;
const md = [`# Lab backtest ${range}`, '', `Semboller: ${live.length}, tarama: ${scans} (5 dk). IS < 2026-11-01 ≤ OOS. Net USDT, 6 USDT notional, ücret + kayma dahil. PF0 = aynı işlemler ücretsiz ve kaymasız.`, '',
  '| id | aile | tümü n | PF | net | IS n | PF | net | OOS n | PF | net | PF0 tümü | PF0 IS | PF0 OOS |', '|---|---|---|---|---|---|---|---|---|---|---|---|---|---|',
  ...rows.sort((a, b) => (a.family > b.family ? -1 : a.family < b.family ? 1 : b.all.pf - a.all.pf)).map((r) => `| ${r.id} | ${r.family} | ${fmt(r.all)} | ${fmt(r.is)} | ${fmt(r.oos)} | ${r.g.all.pf} | ${r.g.is.pf} | ${r.g.oos.pf} |`)].join('\n');
// CHoCH diagnosis: why does the 2R rule lose? win rate, exit mix, stop width, cost (fee + slippage round trip) as a share of R
const med = (a) => { const v = a.filter((x) => x != null && isFinite(x)).sort((x, y) => x - y); return v.length ? v[v.length >> 1] : null; };
const cost = 2 * (FEE + SLIP) * 100;
const diag = ['', `## CHoCH teşhisi`, '', `Tüm CHoCH sinyalleri (filtresiz, ${CHDIAG.length}): medyan stop ${rd(med(CHDIAG.map((x) => x.sl)))} %, medyan stop/ATR1h ${rd(med(CHDIAG.map((x) => x.atr)))}. Gidiş-dönüş maliyet ${rd(cost)} %.`, '',
  '| id | n | kazanma | TP | STOP | SÜRE | medyan stop % | medyan stop/ATR1h | maliyet / R | PF | PF0 |', '|---|---|---|---|---|---|---|---|---|---|---|',
  ...rows.filter((r) => /^CH/.test(r.id)).map((r) => { const ts = trades[r.id], n = ts.length || 1, ms = med(ts.map((x) => x.sl)), fr = (w) => rd(ts.filter((x) => x.why === w).length / n);
    return `| ${r.id} | ${ts.length} | ${r.all.wr} | ${fr('TP')} | ${fr('STOP')} | ${fr('SÜRE')} | ${rd(ms)} | ${rd(med(ts.map((x) => x.sl / x.atr)))} | ${ms ? rd(cost / ms) : '–'} | ${r.all.pf} | ${r.g.all.pf} |`; })].join('\n');
fs.writeFileSync(path.join(outDir, 'results.md'), md + '\n' + diag + '\n');
console.log(diag);
console.log(md);
