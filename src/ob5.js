// Order-block pullback setup on 5m bars, built from Ali's two reference charts (9 Dec 2026, LuxAlgo SMC, 5m):
//   TRUSTUSDT: oldest OBs blue → rising long line through blue OB lows; latest OB red = pullback from the 12:30 high;
//              falling short line from that high; LONG when a 5m close breaks the short line; stop under the nearest blue
//              OB below (0.0672), TP at the pullback's starting high (~0.0868).
//   BERAUSDT:  mirror — oldest OBs red, falling long line; pullback up from the 09:50 low; rising short line; SHORT on the
//              break; stop above the nearest red OB (0.0645), TP at the pullback's starting low (0.0627).
//   FIGHTUSDT: like TRUST — rising line from the 01:00 blue OB lows, falling line from the 12:45 red OB high; LONG after the
//              break; stop under the blue OB (0.0237), TP at the 12:45 OB top (0.0295).
// Rule (own SMC detection, src/ob.js orderBlocks, pivots ±5 on 5m, last 300 bars = 25 h):
//   trend = colour of the oldest OB (needs ≥ 2 OBs of that colour: the long line runs through the two oldest);
//   pullback = the latest OB has the opposite colour; P = the first OB of that counter-colour run (pullback start);
//   short line = from P, the steepest line that no later high (bull) / low (bear) crossed up to the previous bar;
//   o5 = trend when this 5m close broke the short line and is still on the trend side of the long line.
//   stop = far edge of the nearest trend-colour OB on the losing side (fallback: long line ∓ 0.25 ATR); TP = P.
// Mirror (own structure): opposite side, stop at P, TP at that OB edge.
const { orderBlocks } = require('./ob');

function ob5(bars, K = 5) {
  const n = bars.length, x = n - 1, z = { o5: 0 };
  if (n < 120) return z;
  const h = bars.map((b) => b[2]), l = bars.map((b) => b[3]), c = bars.map((b) => b[4]);
  const obs = orderBlocks(bars, K);
  if (obs.length < 3) return z;
  const trend = obs[0].d, same = obs.filter((o) => o.d === trend), last = obs[obs.length - 1];
  if (same.length < 2 || last.d !== -trend) return z;
  const [a, b] = same.slice(0, 2), va = trend > 0 ? a.bot : a.top, vb = trend > 0 ? b.bot : b.top;
  const longAt = (i) => vb + ((vb - va) / (b.i - a.i || 1)) * (i - b.i);
  // pullback start = the first counter-colour OB of the latest counter run (TRUST 12:30, BERA 09:50, FIGHT 12:45);
  // its candle's extreme is where the short line starts and where the TP sits
  let k = obs.length - 1;
  while (k > 0 && obs[k - 1].d === -trend) k--;
  const first = obs[k], P = first.i;
  if (x - P < 6) return z;
  // short line from P: bull → highest slope through later highs (all highs stay under it), must be falling
  let sl = null;
  for (let j = P + 3; j <= x - 1; j++) {
    const s = trend > 0 ? (h[j] - first.top) / (j - P) : (l[j] - first.bot) / (j - P);
    if (sl == null || (trend > 0 ? s > sl : s < sl)) sl = s;
  }
  if (sl == null || Math.sign(sl) !== -trend) return z;
  const ext = trend > 0 ? first.top : first.bot, shortAt = (i) => ext + sl * (i - P);
  if (!(trend * (c[x] - shortAt(x)) > 0 && trend * (c[x] - longAt(x)) > 0)) return z;
  let tr = 0;
  for (let i = n - 14; i < n; i++) tr += Math.max(h[i] - l[i], Math.abs(h[i] - c[i - 1]), Math.abs(l[i] - c[i - 1]));
  const atr = tr / 14, e = c[x];
  const cands = same.filter((o) => (trend > 0 ? o.top < e : o.bot > e)).map((o) => (trend > 0 ? o.bot : o.top));
  const stop = cands.length ? (trend > 0 ? Math.max(...cands) : Math.min(...cands)) - trend * 0.0005 * e : longAt(x) - trend * 0.25 * atr;
  const slPct = (trend * (e - stop) / e) * 100, tpPct = (trend * (ext - e) / e) * 100;
  if (!(slPct > 0.15 && tpPct > 0.15 && slPct <= 8)) return z;
  const r2 = (v) => Math.round(v * 100) / 100;
  return { o5: trend, o5Sl: r2(slPct), o5Tp: r2(tpPct), P, ext, stop, line: { long: [a.i, va, b.i, vb], short: [P, ext, sl] } };
}

// Page view of the same structure (Teknik Analiz): everything ob5 draws, also before the break. bars = completed 5m bars,
// e = entry price (open of the 5m bar forming now). Returns the OB zones, both lines, the pullback state and the trade plan.
function obView(bars, e, K = 5) {
  const n = bars.length, x = n - 1;
  const h = bars.map((b) => b[2]), l = bars.map((b) => b[3]), c = bars.map((b) => b[4]);
  const obs = orderBlocks(bars, K);
  let tr = 0;
  for (let i = n - 14; i < n; i++) tr += Math.max(h[i] - l[i], Math.abs(h[i] - c[i - 1]), Math.abs(l[i] - c[i - 1]));
  const atr = tr / 14;
  // a zone stays on the chart until a close goes through its far side (mitigated), like the SMC indicator's active OBs
  const zones = obs.map((o) => {
    let end = n;
    for (let i = o.at + 1; i < n; i++) if (o.d > 0 ? c[i] < o.bot : c[i] > o.top) { end = i; break; }
    return { d: o.d, i: o.i, end, top: o.top, bot: o.bot };
  });
  const out = { zones, trend: 0, atr };
  if (obs.length < 2) return out;
  const trend = obs[0].d, same = obs.filter((o) => o.d === trend), last = obs[obs.length - 1];
  out.trend = trend;
  if (same.length < 2) return out;
  const [a, b] = same.slice(0, 2), va = trend > 0 ? a.bot : a.top, vb = trend > 0 ? b.bot : b.top;
  out.long = { i0: a.i, v0: va, i1: b.i, v1: vb };
  const longAt = (i) => vb + ((vb - va) / (b.i - a.i || 1)) * (i - b.i);
  out.pullback = last.d === -trend;
  if (!out.pullback) return out;
  let k = obs.length - 1;
  while (k > 0 && obs[k - 1].d === -trend) k--;
  const first = obs[k], P = first.i, ext = trend > 0 ? first.top : first.bot;
  let sl = null;
  for (let j = P + 3; j <= x; j++) {
    const s = trend > 0 ? (h[j] - ext) / (j - P) : (l[j] - ext) / (j - P);
    if (sl == null || (trend > 0 ? s > sl : s < sl)) sl = s;
  }
  if (sl != null && Math.sign(sl) === -trend) out.short = { i0: P, v0: ext, slope: sl };
  const shortAt = (i) => ext + (sl || 0) * (i - P);
  const cands = same.filter((o) => (trend > 0 ? o.top < e : o.bot > e)).map((o) => (trend > 0 ? o.bot : o.top));
  out.stop = cands.length ? (trend > 0 ? Math.max(...cands) : Math.min(...cands)) - trend * 0.0005 * e : longAt(x + 1) - trend * 0.25 * atr * e / c[x];
  out.tp = ext;
  out.fired = ob5(bars, K).o5 === trend; // the last completed bar broke the short line (the bt signal)
  out.dS = out.short ? (trend * (shortAt(x + 1) - e)) / atr : null; // price distance to the short line, in ATR (≤ 0 = broken)
  out.dL = (trend * (e - longAt(x + 1))) / atr; // distance above (bull) / below (bear) the long line, in ATR
  return out;
}

module.exports = { ob5, obView };
