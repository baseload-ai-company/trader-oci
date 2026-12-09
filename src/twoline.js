// Two-line setup (Ali, 9 Dec: "en az 2 çizgi: biri uzun trend, biri mevcut durum; zıt olmalılar ki pozisyon çıksın").
// LONG line = trend on 1h bars (last 120 h = 5 days, swing pivots ±5 bars): rising support (+1) or falling resistance (-1).
// SHORT line = current move on 15m bars (last 96 = 24 h, pivots ±3): the counter line — falling resistance inside an
// uptrend (pullback) or rising support inside a downtrend (bounce). No position unless the two slopes are opposite.
// Bars: [openTime, o, h, l, c] numbers. Lines are functions of time (ms) so the 1h line can be read on the 15m chart.
// Signals on the last completed 15m bar x (entry = open of the next bar):
//   r2brk  ±1 retail: close broke the short counter line in the long-trend direction (pullback over → trend resumes)
//   r2bnc  ±1 retail: bar touched the long line (within tol) and closed back in the trend direction
//   w2swp  ±1 whale: wick pierced the long line (stops under the trend line taken), close back on the trend side → trend side
//   w2fake ±1 whale: previous bar broke the short line in trend direction (retail entered), this bar closed back → against trend
const H = 3.6e6, M15 = 9e5;

function pivots(arr, hiSide, K, last) {
  const out = [];
  for (let i = K; i <= last - K; i++) {
    let ok = true;
    for (let j = i - K; j <= i + K && ok; j++) if (j !== i && (hiSide ? arr[j] > arr[i] : arr[j] < arr[i])) ok = false;
    if (ok && (!out.length || i - out[out.length - 1] > K)) out.push(i);
  }
  return out;
}

// Line through the last two pivots; valid while no close crossed it after the 2nd pivot up to bar `upto`.
function line(bars, hiSide, K, upto, half) {
  const v = bars.map((b) => (hiSide ? b[2] : b[3])), c = bars.map((b) => b[4]);
  const p = pivots(v, hiSide, K, bars.length - 1);
  if (p.length < 2) return null;
  const [a, b] = p.slice(-2), ta = bars[a][0] + half, tb = bars[b][0] + half, sl = (v[b] - v[a]) / (tb - ta);
  const at = (t) => v[b] + sl * (t - tb);
  for (let i = b + 1; i <= upto; i++) if (hiSide ? c[i] > at(bars[i][0] + half) : c[i] < at(bars[i][0] + half)) return null;
  return { ta, va: v[a], tb, vb: v[b], slope: sl, at, hiSide };
}

function twoLine(h1, m15) {
  const n = m15.length, x = n - 1;
  if (h1.length < 40 || n < 40) return null;
  const o = m15.map((b) => b[1]), h = m15.map((b) => b[2]), l = m15.map((b) => b[3]), c = m15.map((b) => b[4]);
  let tr = 0;
  for (let i = n - 14; i < n; i++) tr += Math.max(h[i] - l[i], Math.abs(h[i] - c[i - 1]), Math.abs(l[i] - c[i - 1])) / c[i - 1];
  const atr = tr / 14, tol = 0.25 * atr;
  // long line: rising support or falling resistance on 1h (valid up to the last completed hour; the 15m bars test it now)
  const sup = line(h1, false, 5, h1.length - 1, H / 2), res = line(h1, true, 5, h1.length - 1, H / 2);
  const up = sup && sup.slope > 0 ? sup : null, dn = res && res.slope < 0 ? res : null;
  let L = up && dn ? (up.tb >= dn.tb ? up : dn) : up || dn, lt = L ? (L === up ? 1 : -1) : 0;
  // short counter line on 15m: falling resistance in an uptrend, rising support in a downtrend; valid through bar x-2
  const S0 = lt === 1 ? line(m15, true, 3, x - 2, M15 / 2) : lt === -1 ? line(m15, false, 3, x - 2, M15 / 2) : null;
  const S = S0 && Math.sign(S0.slope) === -lt ? S0 : null;
  const t = (i) => m15[i][0] + M15 / 2;
  const out = { lt, opp: S ? 1 : 0, r2brk: 0, r2bnc: 0, w2swp: 0, w2fake: 0, atr, L, S, dS: null, dL: null };
  if (!S) return out;
  const Lx = L.at(t(x)), Sx = S.at(t(x)), Sp = S.at(t(x - 1));
  const past = (v, ref) => lt * (v - ref) > 0; // beyond the short line in the trend direction
  if (past(c[x], Sx) && !past(c[x - 1], Sp)) out.r2brk = lt;
  if (past(c[x - 1], Sp) && !past(c[x], Sx)) out.w2fake = -lt;
  const ext = lt === 1 ? l[x] : h[x]; // the bar's extreme toward the long line
  if (lt * (ext - Lx) < 0 && lt * (c[x] - Lx) > 0) out.w2swp = lt;
  else if (lt * (ext - Lx) <= tol * Lx && lt * (c[x] - Lx) > 0 && lt * (c[x] - o[x]) > 0) out.r2bnc = lt;
  out.dS = (lt * (Sx - c[x])) / (atr * c[x]); // ATRs left to break the short line
  out.dL = (lt * (c[x] - Lx)) / (atr * c[x]); // ATRs above the long line (uptrend) / below it (downtrend)
  return out;
}

// 15m bars from 5m bars (aligned so the last group ends with the last 5m bar).
function agg15(m5) {
  const out = [];
  for (let e = m5.length; e - 3 >= 0; e -= 3) {
    const g = m5.slice(e - 3, e);
    out.unshift([g[0][0], g[0][1], Math.max(...g.map((b) => b[2])), Math.min(...g.map((b) => b[3])), g[2][4]]);
  }
  return out;
}

module.exports = { twoLine, agg15, line };
