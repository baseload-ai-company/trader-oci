// Market structure + order blocks on 5m bars — our own detector, written from the general Smart Money Concepts ideas
// (fractal swing points, break of structure, last opposite candle before the break). No third-party indicator code.
//
// Structure
//   swing high / low = fractal: the bar's high (low) is the strict extreme of the K bars on each side (K = 5); it is known
//   K bars later. Major swings use K = 20 (for the "Strong / Weak High / Low" lines).
//   A close above the latest unbroken swing high = bullish break (BOS when the structure was already bullish, CHoCH when it
//   flips); a close below the latest unbroken swing low = bearish break. Each swing can be broken once.
// Order blocks
//   bullish break → the candle with the lowest low between the broken swing high and the break (the demand candle the
//   move came from); zone = that candle's low … high. Bearish break → the highest-high candle, mirrored. A candle whose
//   range is ≥ 2 × ATR(50) is a spike, not a zone: the next candle is used instead. (Calibrated on Ali's INTC / TRUST
//   TradingView screenshots, 9 Dec.)
//   An OB is invalid once price trades through its far side (bull: low < bottom, bear: high > top).
//   The chart shows the 5 newest valid OBs.
const K = 5, KM = 20, SHOW = 5, MIN_RR = 1.5, MAX_SL_ATR = 5;

class Structure {
  constructor() {
    this.o = []; this.h = []; this.l = []; this.c = []; this.t = []; this.n = 0;
    this.piv = []; // confirmed swings { i, v, d: 1 high / -1 low, k: bar where confirmed }
    this.hiS = null; this.loS = null; // latest unbroken swing high / low
    this.lastLo = null; this.lastHi = null; // latest swing low / high (broken or not): start of the move
    this.bias = 0;
    this.blocks = []; // valid OBs, newest first { d, top, bot, i, at }
    this.breaks = []; // { k: 'BOS'|'CHoCH', d, lvl, i0, i1 }
    this.major = { hi: null, lo: null }; // K = 20 swings
  }

  push(t, o, h, l, c) {
    const i = this.n++;
    this.t.push(t); this.o.push(o); this.h.push(h); this.l.push(l); this.c.push(c);
    this._swings(i);
    this._breaks(i);
    this._invalidate(i);
  }

  _isPivot(j, k, hi) {
    if (j - k < 0 || j + k >= this.n) return false;
    const a = hi ? this.h : this.l, v = a[j];
    for (let q = j - k; q <= j + k; q++) if (q !== j && (hi ? a[q] >= v : a[q] <= v)) return false;
    return true;
  }

  _swings(i) {
    const j = i - K;
    if (this._isPivot(j, K, true)) { const p = { i: j, v: this.h[j], d: 1, k: i }; this.piv.push(p); this.hiS = p; this.lastHi = p; }
    if (this._isPivot(j, K, false)) { const p = { i: j, v: this.l[j], d: -1, k: i }; this.piv.push(p); this.loS = p; this.lastLo = p; }
    if (this.piv.length > 800) this.piv.splice(0, 400);
    const m = i - KM;
    if (this._isPivot(m, KM, true)) this.major.hi = { i: m, v: this.h[m] };
    if (this._isPivot(m, KM, false)) this.major.lo = { i: m, v: this.l[m] };
  }

  _breaks(i) {
    const c = this.c[i];
    if (this.hiS && c > this.hiS.v) {
      this._record(1, this.hiS, i);
      this._block(1, this.hiS.i, i);
      this.hiS = null;
    }
    if (this.loS && c < this.loS.v) {
      this._record(-1, this.loS, i);
      this._block(-1, this.loS.i, i);
      this.loS = null;
    }
  }

  _record(d, p, i) {
    this.breaks.push({ k: this.bias === d ? 'BOS' : 'CHoCH', d, lvl: p.v, i0: p.i, i1: i });
    if (this.breaks.length > 400) this.breaks.splice(0, 200);
    this.bias = d;
  }

  _block(d, from, i) {
    let tr = 0, m = 0;
    for (let q = Math.max(1, i - 50); q <= i; q++, m++) tr += Math.max(this.h[q] - this.l[q], Math.abs(this.h[q] - this.c[q - 1]), Math.abs(this.l[q] - this.c[q - 1]));
    const atr = m ? tr / m : Infinity, spike = (q) => this.h[q] - this.l[q] >= 2 * atr;
    let j = -1;
    for (let q = Math.max(0, from); q < i; q++) {
      if (spike(q)) continue;
      if (j < 0 || (d > 0 ? this.l[q] < this.l[j] : this.h[q] > this.h[j])) j = q;
    }
    if (j < 0) return;
    const nb = { d, top: this.h[j], bot: this.l[j], i: j, at: i };
    // a new OB that overlaps a valid same-colour OB by more than half of the smaller one is the same zone: keep one
    const dup = this.blocks.findIndex((b) => b.d === d && Math.min(b.top, nb.top) - Math.max(b.bot, nb.bot) > 0.5 * Math.min(b.top - b.bot, nb.top - nb.bot));
    if (dup >= 0) this.blocks.splice(dup, 1);
    this.blocks.unshift(nb);
    if (this.blocks.length > 60) this.blocks.pop();
  }

  _invalidate(i) {
    const h = this.h[i], l = this.l[i];
    this.blocks = this.blocks.filter((b) => b.at === i || (b.d > 0 ? l >= b.bot : h <= b.top));
  }

  shown() { return this.blocks.slice(0, SHOW); }
}

// Ali's reading (9 Dec 2026): look at the 5 newest OBs. The 2 newest share one colour (the pullback), the 3 before them
// share the opposite colour (the long trend). Anything else = no setup.
//   Long line = through the far edges of the two newest trend-colour OBs, extended.
//   Short line = from the extreme of the older pullback OB, the steepest line over the confirmed swing highs (bull) / lows
//   (bear) after it that none of them crosses; frozen at the break. A break = a close through it once it has ≥ 2 swings.
//   Signal = that break, with the close still on the trend side of the long line.
//   Stop = past the nearest trend-colour OB on the losing side, merged with any trend OB overlapping it (fallback: long
//   line ∓ 0.25 ATR(14)). TP = the pullback's starting extreme.
// loose = the earlier reading (oldest shown colour vs newest colour), kept for comparison in the backtest.
function setup(s, e, loose = false) {
  const i = s.n - 1, ob = s.shown(), H = s.h, L = s.l, C = s.c;
  const out = { trend: 0, pullback: false, fired: false };
  if (i < 30) return out;
  let T, k;
  if (!loose) {
    if (ob.length < 5) return out;
    const c = ob[0].d;
    out.pullback = ob[1].d === c && ob[2].d === -c && ob[3].d === -c && ob[4].d === -c;
    if (!out.pullback) return out;
    T = -c; k = 1;
  } else {
    if (ob.length < 2) return out;
    T = ob[ob.length - 1].d; k = 0;
    while (k + 1 < ob.length && ob[k + 1].d === -T) k++;
    out.pullback = ob[0].d === -T;
  }
  out.trend = T;
  const top = (o) => Math.max(o.top, o.bot), bot = (o) => Math.min(o.top, o.bot), far = (o) => (T > 0 ? bot(o) : top(o));
  let tr = 0;
  for (let j = i - 13; j <= i; j++) tr += Math.max(H[j] - L[j], Math.abs(H[j] - C[j - 1]), Math.abs(L[j] - C[j - 1]));
  out.atr = tr / 14;
  const trendOb = ob.slice(out.pullback ? k + 1 : 0).filter((o) => o.d === T).slice(0, 2).sort((a, b) => a.i - b.i);
  if (!trendOb.length) return out;
  const A = trendOb[0].i, va = far(trendOb[0]);
  const ls = trendOb.length === 2 && trendOb[1].i > A ? (far(trendOb[1]) - va) / (trendOb[1].i - A) : 0;
  out.long = { i0: A, v0: va, slope: ls };
  const longAt = (x) => va + ls * (x - A);
  // (b) long line broken (Ali, 9 Dec, BERA type): a close through the long line against the trend → trade the new
  // direction. Stop = past the newest counter-colour OB on the stop side (the OB of the move that broke the line); TP = the
  // near edge of the oldest of the 5 shown OBs (where price is expected to come back to first).
  const lastTrend = trendOb[trendOb.length - 1].i, pxr = e == null ? C[i] : e;
  out.lbroken = i > lastTrend + 1 && T * (C[i] - longAt(i)) < 0;
  if (out.lbroken) {
    let x0 = i;
    while (x0 - 1 > lastTrend && T * (C[x0 - 1] - longAt(x0 - 1)) < 0) x0--;
    const R = -T, guard = ob.filter((o) => o.d === R && (R > 0 ? top(o) < pxr : bot(o) > pxr));
    const tgt = ob[ob.length - 1];
    let tp = R > 0 ? bot(tgt) : top(tgt);
    for (const o of ob) { const v = R > 0 ? bot(o) : top(o); if (o.d === -R && R * (v - pxr) > 0 && R * (v - tp) < 0) tp = v; }
    if (guard.length && R * (tp - pxr) > 0) {
      // the OB where the breaking leg started (SAMSUNG 9 Dec: the 15:00 OB at 137.9, not the nearest one at 139.4):
      // of the new-colour OBs formed after the last trend OB, the one farthest from price
      const leg = guard.filter((o) => o.i > lastTrend), pool = leg.length ? leg : guard.slice(0, 1);
      const g = pool.reduce((a, o) => (R > 0 ? (bot(o) < bot(a) ? o : a) : (top(o) > top(a) ? o : a)));
      const stop = (R > 0 ? bot(g) : top(g)) - R * 0.0005 * pxr, rr = (R * (tp - pxr)) / (R * (pxr - stop));
      // only near the broken line (≤ 1.5 ATR, entry on the break or a retest) and with reward ≥ 1.5 × risk: after a run-away
      // impulse the stop sits far behind and the target is close (MU 9 Dec: SL −8.9 %, TP +2.75 %)
      const near = Math.abs(pxr - longAt(i + (e == null ? 0 : 1))) <= 1.5 * out.atr;
      const slOk = R * (pxr - stop) <= MAX_SL_ATR * out.atr;
      out.rev = { d: R, stop, tp, at: x0, fired: x0 === i && near && rr >= MIN_RR && slOk, ob: g.i, rr, near, slOk, ok: near && rr >= MIN_RR && slOk };
    }
  }
  if (!out.pullback) return out;
  const F = ob[k], P = F.i, ext = T > 0 ? top(F) : bot(F);
  out.tp = ext; out.P = P;
  const sw = s.piv.filter((q) => q.d === T && q.i > P + 2 && q.i <= i);
  let sl = null, brk = null, q = 0;
  for (let x = P + 4; x <= i; x++) {
    while (q < sw.length && sw[q].k <= x - 1) { const v = (sw[q].v - ext) / (sw[q].i - P); if (sl == null || (T > 0 ? v > sl : v < sl)) sl = v; q++; }
    if (sl != null && q >= 2 && Math.sign(sl) === -T && T * (C[x] - (ext + sl * (x - P))) > 0) { brk = x; break; }
  }
  if (sl == null || Math.sign(sl) !== -T) return out;
  out.brk = brk;
  out.short = { i0: P, v0: ext, slope: sl };
  const shortAt = (x) => ext + sl * (x - P), px = e == null ? C[i] : e;
  const same = ob.filter((o) => o.d === T), side = same.filter((o) => (T > 0 ? top(o) < px : bot(o) > px));
  if (side.length) {
    const z = side.reduce((a, o) => (T > 0 ? (top(o) > top(a) ? o : a) : (bot(o) < bot(a) ? o : a)));
    let lo = bot(z), hi = top(z), grew = true;
    while (grew) { grew = false; for (const o of same) if (bot(o) <= hi && top(o) >= lo && (bot(o) < lo || top(o) > hi)) { lo = Math.min(lo, bot(o)); hi = Math.max(hi, top(o)); grew = true; } }
    out.stop = (T > 0 ? lo : hi) - T * 0.0005 * px;
  } else out.stop = longAt(i + 1) - T * 0.25 * out.atr;
  // sanity (Ali 9 Dec, PORTAL: SL −28 %, TP +0.45 %): the pullback must be real (≥ 2 ATR deep and the short line falls
  // ≥ 1 ATR over its length), stop ≤ MAX_SL_ATR × ATR from entry, reward ≥ MIN_RR × risk
  let deep = 0;
  for (let j = P + 1; j <= i; j++) deep = Math.max(deep, T > 0 ? ext - L[j] : H[j] - ext);
  // the target stops at the first opposite-colour OB in the way (INTC 9 Dec: the red OB at 56.8–57.1 above entry)
  for (const o of ob) if (o.d === -T && T * ((T > 0 ? bot(o) : top(o)) - px) > 0 && T * ((T > 0 ? bot(o) : top(o)) - out.tp) < 0) out.tp = T > 0 ? bot(o) : top(o);
  const risk = T * (px - out.stop), reward = T * (out.tp - px);
  out.rr = risk > 0 ? reward / risk : 0;
  out.sane = deep >= 2 * out.atr && Math.abs(sl) * (i - P) >= out.atr && risk > 0 && risk <= MAX_SL_ATR * out.atr && out.rr >= MIN_RR;
  out.fired = brk === i && T * (C[i] - longAt(i)) > 0 && out.sane;
  out.dS = (T * (shortAt(i + 1) - px)) / out.atr;
  out.dL = (T * (px - longAt(i + 1))) / out.atr;
  return out;
}

// bt signal at the close of the last pushed bar: { d: ±1, sl, tp } in % from that close, or { d: 0 }.
// rev = case (b): the long line broke, trade the new direction.
function signal(s, loose = false, rev = false) {
  const o = setup(s, null, loose), e = s.c[s.n - 1];
  const r = rev ? (o.rev && o.rev.fired ? o.rev : null) : o.fired ? { d: o.trend, stop: o.stop, tp: o.tp } : null;
  if (!r) return { d: 0 };
  const T = r.d, sl = (T * (e - r.stop) / e) * 100, tp = (T * (r.tp - e) / e) * 100;
  if (!(sl > 0.15 && tp > 0.15 && sl <= 15)) return { d: 0 };
  return { d: T, sl: Math.round(sl * 100) / 100, tp: Math.round(tp * 100) / 100, stop: r.stop, tpPx: r.tp };
}

// (c) CHoCH entry (Ali, 10 Dec, ALLO 5m): when a close breaks structure against the current bias (CHoCH), enter in the
// new direction at that close. SL = the farthest wick between the swing the CHoCH line starts from and the break (long:
// lowest low, short: highest high); TP = 2R. ALLO example: CHoCH ~0.1311, SL 0.1292, TP 0.1347.
// Returns the CHoCH of the last pushed bar, or null. maxAtr: optional cap on the stop distance in ATR(14).
function choch(s, maxAtr = Infinity) {
  const i = s.n - 1, b = s.breaks[s.breaks.length - 1];
  if (!b || b.i1 !== i || b.k !== 'CHoCH' || i < 20) return null;
  const d = b.d, e = s.c[i];
  let sl = d > 0 ? Infinity : -Infinity;
  for (let j = b.i0; j <= i; j++) sl = d > 0 ? Math.min(sl, s.l[j]) : Math.max(sl, s.h[j]);
  const risk = d * (e - sl);
  let tr = 0;
  for (let j = i - 13; j <= i; j++) tr += Math.max(s.h[j] - s.l[j], Math.abs(s.h[j] - s.c[j - 1]), Math.abs(s.l[j] - s.c[j - 1]));
  const atr = tr / 14;
  if (!(risk > 0.0015 * e) || risk > maxAtr * atr) return null;
  // bx: the CHoCH bar's own extreme on the far side (long: its high, short: its low), the mirror trade's own stop level
  const bx = d > 0 ? s.h[i] : s.l[i];
  return { d, entry: e, stop: sl, tp: e + d * 2 * risk, lvl: b.lvl, i0: b.i0, i1: i, slPct: Math.round((risk / e) * 1e4) / 100, bx, bxPct: Math.round((Math.abs(bx - e) / e) * 1e4) / 100 };
}

module.exports = { Structure, setup, signal, choch };
