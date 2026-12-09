// Extra indicators for the strategy lab (completed 1h bars only): MACD(12,26,9), RSI(14), EMA50 side, Supertrend(10,3),
// price action (engulfing, pin bar, 24h breakout, inside bar, liquidity sweep, trendlines) and multi-timeframe 4h trend built from the same 1h bars.
const ema = (xs, n) => { const k = 2 / (n + 1); const o = [xs[0]]; for (let i = 1; i < xs.length; i++) o.push(xs[i] * k + o[i - 1] * (1 - k)); return o; };
const r2 = (x) => Math.round(x * 100) / 100;

function rsi(cl, n = 14) {
  let g = 0, l = 0;
  for (let i = 1; i <= n; i++) { const d = cl[i] - cl[i - 1]; if (d > 0) g += d; else l -= d; }
  g /= n; l /= n;
  for (let i = n + 1; i < cl.length; i++) { const d = cl[i] - cl[i - 1]; g = (g * (n - 1) + Math.max(d, 0)) / n; l = (l * (n - 1) + Math.max(-d, 0)) / n; }
  return l === 0 ? 100 : 100 - 100 / (1 + g / l);
}

function supertrend(done, n = 10, m = 3) {
  const h = done.map((x) => +x[2]), l = done.map((x) => +x[3]), c = done.map((x) => +x[4]);
  let atr = 0, up = 0, dn = 0, dir = 1, prevDir = 1;
  for (let i = 1; i < c.length; i++) {
    const tr = Math.max(h[i] - l[i], Math.abs(h[i] - c[i - 1]), Math.abs(l[i] - c[i - 1]));
    atr = i <= n ? (atr * (i - 1) + tr) / i : (atr * (n - 1) + tr) / n;
    const mid = (h[i] + l[i]) / 2, bu = mid + m * atr, bd = mid - m * atr;
    const nu = i === 1 || bu < up || c[i - 1] > up ? bu : up;
    const nd = i === 1 || bd > dn || c[i - 1] < dn ? bd : dn;
    prevDir = dir;
    dir = dir === 1 ? (c[i] < nd ? -1 : 1) : (c[i] > nu ? 1 : -1);
    up = nu; dn = nd;
  }
  return { stDir: dir, stFlip: dir !== prevDir ? dir : 0 };
}

// Price action on the last completed 1h bar.
function priceAction(done) {
  const b = (i) => ({ o: +done[i][1], h: +done[i][2], l: +done[i][3], c: +done[i][4] });
  const n = done.length, x = b(n - 1), p = b(n - 2);
  const body = Math.abs(x.c - x.o), rng = x.h - x.l || 1e-12;
  const upW = x.h - Math.max(x.o, x.c), loW = Math.min(x.o, x.c) - x.l;
  const engulf = x.c > x.o && p.c < p.o && x.c >= p.o && x.o <= p.c ? 1 : x.c < x.o && p.c > p.o && x.c <= p.o && x.o >= p.c ? -1 : 0;
  const pin = loW >= 2 * body && loW >= 0.6 * rng ? 1 : upW >= 2 * body && upW >= 0.6 * rng ? -1 : 0;
  const prev = done.slice(n - 25, n - 1);
  const hi = Math.max(...prev.map((k) => +k[2])), lo = Math.min(...prev.map((k) => +k[3]));
  const brk = x.c > hi ? 1 : x.c < lo ? -1 : 0;
  const inside = x.h <= p.h && x.l >= p.l ? 1 : 0;
  return { engulf, pin, brk, inside };
}

// Liquidity sweep on the last completed 1h bar: the wick takes out the high/low of the previous N bars (stops resting
// there) but the close comes back inside the level. +1 = sell-side sweep (low taken, close above it: long setup),
// -1 = buy-side sweep (high taken, close below it: short setup); both sides swept = 0. swD = wick depth beyond the level (%),
// swW = rejection wick share of the bar range (0–1), swC = confirmed sweep: previous bar swept N = 24 and this bar closed
// beyond the sweep bar's other extreme (SMC-style shift after the sweep).
function sweep(done) {
  const n = done.length;
  const lvl = (end, N) => { const w = done.slice(end - N, end); return { hi: Math.max(...w.map((k) => +k[2])), lo: Math.min(...w.map((k) => +k[3])) }; };
  const side = (i, N) => {
    const o = +done[i][1], h = +done[i][2], l = +done[i][3], c = +done[i][4], { hi, lo } = lvl(i, N);
    const bull = l < lo && c > lo, bear = h > hi && c < hi;
    if (bull === bear) return { d: 0 };
    const r = h - l || 1e-12;
    return bull ? { d: 1, dep: ((lo - l) / lo) * 100, w: (Math.min(o, c) - l) / r } : { d: -1, dep: ((h - hi) / hi) * 100, w: (h - Math.max(o, c)) / r };
  };
  const s24 = side(n - 1, 24), s12 = side(n - 1, 12), p24 = side(n - 2, 24);
  const x = s24.d ? s24 : s12;
  const ph = +done[n - 2][2], pl = +done[n - 2][3], c = +done[n - 1][4];
  return {
    sw24: s24.d, sw12: s12.d, swD: x.d ? r2(x.dep) : 0, swW: x.d ? r2(x.w) : 0,
    swC: p24.d === 1 && c > ph ? 1 : p24.d === -1 && c < pl ? -1 : 0,
  };
}

// Trendlines as a chart reader draws them (retail vs whale lab, 9 Dec): swing pivots = bar high/low that is the extreme of
// ±K bars (K = 3, pivots end before the last 2 bars so they are confirmed). Resistance = line through the last two swing
// highs, support = line through the last two swing lows, projected to the last completed bar. A line counts only while
// no close crossed it after its second pivot (fresh, untouched line everyone sees). tol = 0.25 × ATR14 (fraction of price).
//   tlBrk  ±1 retail breakout: last close crossed the line (prev close inside)            → +1 above resistance, -1 below support
//   tlBnc  ±1 retail bounce: last bar touched the line within tol, closed back on the right side in its own direction
//   tlSwp  ±1 whale stop sweep: last wick pierced the line (stops just beyond it), close back inside → +1 at support, -1 at resistance
//   tlFake ±1 whale fade: previous bar closed beyond the line (retail breakout), last bar closed back inside → trade the reversal
//   tlSl   slope of the line used, % per bar (sign tells rising/falling)
function trendline(done) {
  const n = done.length, K = 3;
  const h = done.map((x) => +x[2]), l = done.map((x) => +x[3]), o = done.map((x) => +x[1]), c = done.map((x) => +x[4]);
  let tr = 0;
  for (let i = n - 14; i < n; i++) tr += Math.max(h[i] - l[i], Math.abs(h[i] - c[i - 1]), Math.abs(l[i] - c[i - 1])) / c[i - 1];
  const tol = 0.25 * (tr / 14);
  const piv = (arr, hiSide) => {
    const out = [];
    for (let i = K; i <= n - 3 - K; i++) {
      let ok = true;
      for (let j = i - K; j <= i + K && ok; j++) if (j !== i && (hiSide ? arr[j] > arr[i] : arr[j] < arr[i])) ok = false;
      if (ok && (!out.length || i - out[out.length - 1] > K)) out.push(i);
    }
    return out;
  };
  // line through the last two pivots; valid while no close crossed it from p2+1 up to `upto` (inclusive)
  const line = (arr, hiSide, upto) => {
    const p = piv(arr, hiSide);
    if (p.length < 2) return null;
    const [a, b] = p.slice(-2), sl = (arr[b] - arr[a]) / (b - a), at = (i) => arr[b] + sl * (i - b);
    for (let i = b + 1; i <= upto; i++) if (hiSide ? c[i] > at(i) : c[i] < at(i)) return null;
    return { at, sl: (sl / arr[b]) * 100 };
  };
  const x = n - 1, out = { tlBrk: 0, tlBnc: 0, tlSwp: 0, tlFake: 0, tlSl: 0 };
  const rA = line(h, true, x - 1), sA = line(l, false, x - 1); // untouched through the previous bar
  const rB = line(h, true, x - 2), sB = line(l, false, x - 2); // untouched through two bars ago (for the fake-out)
  const up = [], dn = [];
  if (rA) {
    const L = rA.at(x);
    if (c[x] > L) up.push(['tlBrk', rA]);
    else if (h[x] > L) dn.push(['tlSwp', rA]);
    else if (h[x] >= L * (1 - tol) && c[x] < o[x]) dn.push(['tlBnc', rA]);
  }
  if (sA) {
    const L = sA.at(x);
    if (c[x] < L) dn.push(['tlBrk', sA]);
    else if (l[x] < L) up.push(['tlSwp', sA]);
    else if (l[x] <= L * (1 + tol) && c[x] > o[x]) up.push(['tlBnc', sA]);
  }
  if (rB && c[x - 1] > rB.at(x - 1) && c[x] < rB.at(x)) dn.push(['tlFake', rB]);
  if (sB && c[x - 1] < sB.at(x - 1) && c[x] > sB.at(x)) up.push(['tlFake', sB]);
  for (const [k, ln] of up) if (!dn.some((d) => d[0] === k)) { out[k] = 1; out.tlSl = r2(ln.sl); }
  for (const [k, ln] of dn) if (!up.some((u) => u[0] === k)) { out[k] = -1; out.tlSl = r2(ln.sl); }
  return out;
}

// 4h bars aggregated from the 1h bars (aligned to the latest bar); trend = 4h close vs EMA9 of 4h closes, plus 4h change.
function mtf(done) {
  const n = done.length, k4 = [];
  for (let e = n; e - 4 >= 0; e -= 4) k4.unshift(+done[e - 1][4]);
  if (k4.length < 10) return {};
  const e9 = ema(k4, 9);
  const m = k4.length;
  return { tf4h: k4[m - 1] > e9[m - 1] ? 1 : -1, ch4hb: r2((k4[m - 1] / k4[m - 2] - 1) * 100), tf4hUp: k4[m - 1] > k4[m - 2] && k4[m - 2] > k4[m - 3] ? 1 : k4[m - 1] < k4[m - 2] && k4[m - 2] < k4[m - 3] ? -1 : 0 };
}

module.exports = function extra(done, last) {
  const cl = done.map((x) => +x[4]);
  const n = cl.length;
  if (n < 52) return {};
  const e12 = ema(cl, 12), e26 = ema(cl, 26);
  const macd = cl.map((_, i) => e12[i] - e26[i]);
  const sig = ema(macd, 9);
  const hist = macd[n - 1] - sig[n - 1], histPrev = macd[n - 2] - sig[n - 2];
  const e50 = ema(cl, 50)[n - 1];
  return {
    macdH: r2((hist / last) * 1e4), // histogram in bp of price
    macdX: hist > 0 && histPrev <= 0 ? 1 : hist < 0 && histPrev >= 0 ? -1 : 0,
    rsi: r2(rsi(cl)),
    ema50: last > e50 ? 1 : -1,
    ...supertrend(done),
    ...priceAction(done),
    ...mtf(done),
    ...sweep(done),
    ...trendline(done),
  };
};
