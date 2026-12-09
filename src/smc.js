// Smart Money Concepts structure + internal order blocks: a JavaScript port of "Smart Money Concepts [LuxAlgo]" (Pine v5).
// Original © LuxAlgo, licensed CC BY-NC-SA 4.0 (https://creativecommons.org/licenses/by-nc-sa/4.0/). This file is a
// derivative work under the same licence (attribution: LuxAlgo; non-commercial; share-alike) and is used only for the
// paper-trading analysis page and offline backtests of this repository.
// Ported parts, same order and rules as the Pine script (settings from Ali's chart: internal size 5, swing length 200,
// 5 internal OBs shown, ATR(200) filter, High/Low mitigation, confluence filter off):
//   leg(size): a bar `size` bars back that is higher (lower) than the `size` bars after it starts a bearish (bullish) leg;
//   a leg change stores a pivot (high/low) for the swing (size 200) and internal (size 5) structure;
//   close crossing over (under) the internal high (low) pivot = bullish (bearish) BOS, or CHoCH when the internal trend
//   was the other way; the internal break is skipped when the internal pivot equals the swing pivot;
//   each break stores an order block: the bar with the highest parsed high (bearish) / lowest parsed low (bullish)
//   from the pivot bar up to the bar before the break; on a bar whose range is >= 2 × ATR(200) high and low swap;
//   a bearish (bullish) OB is removed once a high (low) goes above its top (below its bottom);
//   the chart shows the 5 newest remaining internal OBs, extended to the right;
//   trailing top/bottom from the swing structure = Strong/Weak High/Low.
// Not ported (not used here): swing OBs (off on Ali's chart), equal highs/lows, fair value gaps, MTF levels, zones, alerts.
const BULL = 1, BEAR = -1;

class SMC {
  constructor({ swingLen = 200, internalLen = 5, showOB = 5 } = {}) {
    Object.assign(this, { swingLen, internalLen, showOB });
    this.h = []; this.l = []; this.c = []; this.t = []; this.ph = []; this.pl = [];
    this.atr = null; this.trSum = 0; this.n = 0;
    const pv = () => ({ cur: null, last: null, crossed: false, t: null, i: null });
    this.sH = pv(); this.sL = pv(); this.iH = pv(); this.iL = pv();
    this.sLeg = 0; this.iLeg = 0; this.sLegPrev = null; this.iLegPrev = null;
    this.sTrend = 0; this.iTrend = 0;
    this.trail = { top: null, bot: null, topT: null, botT: null, topI: null, botI: null };
    this.piv = []; // internal pivots: { i: pivot bar, v, d: 1 high / -1 low, k: bar where it was confirmed }
    this.obs = []; // internal order blocks, newest first: { top, bot, t, i, d }
    this.events = []; // internal + swing BOS/CHoCH: { k: 'BOS'|'CHoCH', d, lvl, i0, i1, internal }
    this.prev = { ih: null, il: null, sh: null, sl: null }; // crossover memory per call site: [close, level]
  }

  // one confirmed bar: t (open time), o, h, l, c
  step(t, o, h, l, c) {
    const i = this.n++, H = this.h, L = this.l;
    H.push(h); L.push(l); this.c.push(c); this.t.push(t);
    const tr = i === 0 ? h - l : Math.max(h - l, Math.abs(h - this.c[i - 1]), Math.abs(l - this.c[i - 1]));
    // ta.atr(200) = RMA of true range, seeded by the simple mean of the first 200 values
    if (i < 199) this.trSum += tr;
    else if (i === 199) this.atr = (this.trSum + tr) / 200;
    else this.atr = (this.atr * 199 + tr) / 200;
    const hv = this.atr != null && h - l >= 2 * this.atr;
    this.ph.push(hv ? l : h); this.pl.push(hv ? h : l);

    // updateTrailingExtremes (math.max with na stays na until a swing pivot sets it)
    const T = this.trail;
    if (T.top != null) { if (h >= T.top) { T.top = h; T.topT = t; T.topI = i; } }
    if (T.bot != null) { if (l <= T.bot) { T.bot = l; T.botT = t; T.botI = i; } }

    this._structure(this.swingLen, false);
    this._structure(this.internalLen, true);
    this._display(true);
    this._display(false);
    this._mitigate(h, l);
  }

  _leg(size, internal) {
    const i = this.n - 1, k = internal ? 'iLeg' : 'sLeg';
    if (i < size) return this[k];
    let hh = -Infinity, ll = Infinity;
    for (let j = i - size + 1; j <= i; j++) { if (this.h[j] > hh) hh = this.h[j]; if (this.l[j] < ll) ll = this.l[j]; }
    if (this.h[i - size] > hh) this[k] = 0; // BEARISH_LEG
    else if (this.l[i - size] < ll) this[k] = 1; // BULLISH_LEG
    return this[k];
  }

  _structure(size, internal) {
    const i = this.n - 1, leg = this._leg(size, internal), pk = internal ? 'iLegPrev' : 'sLegPrev', prev = this[pk];
    this[pk] = leg;
    if (prev == null || leg === prev) return;
    const at = i - size;
    if (internal) { this.piv.push({ i: at, v: leg - prev === 1 ? this.l[at] : this.h[at], d: leg - prev === 1 ? -1 : 1, k: i }); if (this.piv.length > 600) this.piv.splice(0, 300); }
    if (leg - prev === 1) { // pivot low
      const p = internal ? this.iL : this.sL;
      p.last = p.cur; p.cur = this.l[at]; p.crossed = false; p.t = this.t[at]; p.i = at;
      if (!internal) Object.assign(this.trail, { bot: p.cur, botT: p.t, botI: at });
    } else { // pivot high
      const p = internal ? this.iH : this.sH;
      p.last = p.cur; p.cur = this.h[at]; p.crossed = false; p.t = this.t[at]; p.i = at;
      if (!internal) Object.assign(this.trail, { top: p.cur, topT: p.t, topI: at });
    }
  }

  _cross(key, c, lvl, over) {
    const p = this.prev[key];
    this.prev[key] = [c, lvl];
    if (lvl == null || !p || p[1] == null) return false;
    return over ? c > lvl && p[0] <= p[1] : c < lvl && p[0] >= p[1];
  }

  _display(internal) {
    const i = this.n - 1, c = this.c[i];
    const hiP = internal ? this.iH : this.sH, loP = internal ? this.iL : this.sL, tk = internal ? 'iTrend' : 'sTrend';
    const upX = this._cross(internal ? 'ih' : 'sh', c, hiP.cur, true);
    if (upX && !hiP.crossed && (!internal || hiP.cur !== this.sH.cur)) {
      this.events.push({ k: this[tk] === BEAR ? 'CHoCH' : 'BOS', d: BULL, lvl: hiP.cur, i0: hiP.i, i1: i, internal });
      hiP.crossed = true; this[tk] = BULL;
      if (internal) this._store(hiP, BULL);
    }
    const dnX = this._cross(internal ? 'il' : 'sl', c, loP.cur, false);
    if (dnX && !loP.crossed && (!internal || loP.cur !== this.sL.cur)) {
      this.events.push({ k: this[tk] === BULL ? 'CHoCH' : 'BOS', d: BEAR, lvl: loP.cur, i0: loP.i, i1: i, internal });
      loP.crossed = true; this[tk] = BEAR;
      if (internal) this._store(loP, BEAR);
    }
    if (this.events.length > 400) this.events.splice(0, 200);
  }

  _store(p, d) {
    const i = this.n - 1;
    if (p.i == null || p.i >= i) return;
    let k = p.i;
    for (let j = p.i + 1; j < i; j++) if (d === BEAR ? this.ph[j] > this.ph[k] : this.pl[j] < this.pl[k]) k = j;
    if (this.obs.length >= 100) this.obs.pop();
    this.obs.unshift({ top: this.ph[k], bot: this.pl[k], t: this.t[k], i: k, d, at: i });
  }

  _mitigate(h, l) {
    const a = this.obs;
    // Pine `for [index, ob] in array` with array.remove inside: the element after a removed one is skipped this bar
    for (let j = 0; j < a.length; j++) {
      const o = a[j];
      if ((o.d === BEAR && h > o.top) || (o.d === BULL && l < o.bot)) a.splice(j, 1);
    }
  }

  shown() { return this.obs.slice(0, this.showOB); }
}

// Ali's reading on top of the LuxAlgo structure (TRUST / BERA / FIGHT 5m charts, 9 Dec 2026; checked on TRUST: the port
// gives the same 5 OBs as his chart, 12:25 / 14:30 red, 09:00 / 05:30 / 01:20 blue, Weak High 0.08768):
//   long trend = colour of the OLDEST of the shown OBs, short trend = colour of the NEWEST; same colour = no pullback,
//   no trade. Pullback start F = the oldest OB of the newest run of counter-colour OBs (TRUST 12:25).
//   Long line = through the far edges of the two newest trend-colour OBs before F (TRUST 05:30 → 09:00 lows), extended.
//   Short line = from F's extreme, the steepest line that no later high (bull) / low (bear) crossed (TRUST from the 12:25
//   high) through the confirmed internal pivots, must point against the trend; frozen at the break. Signal when a close breaks the short line on the trend side of the long line.
//   Stop = past the nearest trend-colour OB on the losing side, together with any trend OB overlapping it (TRUST 0.0672);
//   fallback long line ∓ 0.25 ATR(14). TP = F's extreme.
function setup(s, e) {
  const i = s.n - 1, ob = s.shown(), H = s.h, L = s.l, C = s.c;
  const out = { trend: 0, pullback: false, fired: false };
  if (ob.length < 2 || i < 30) return out;
  const T = ob[ob.length - 1].d, tops = (o) => Math.max(o.top, o.bot), bots = (o) => Math.min(o.top, o.bot);
  const far = (o) => (T > 0 ? bots(o) : tops(o));
  out.trend = T;
  let k = 0;
  while (k + 1 < ob.length && ob[k + 1].d === -T) k++;
  out.pullback = ob[0].d === -T;
  const F = out.pullback ? ob[k] : null;
  const tr2 = ob.slice(out.pullback ? k + 1 : 0).filter((o) => o.d === T).slice(0, 2).sort((a, b) => a.i - b.i);
  const A = tr2[0].i, va = far(tr2[0]);
  let ls = 0;
  if (tr2.length === 2 && tr2[1].i > A) ls = (far(tr2[1]) - va) / (tr2[1].i - A);
  else { // one trend OB: line along the lows (bull) / highs (bear) after it that nothing crossed
    let b = null;
    for (let j = A + 2; j <= (F ? F.i : i); j++) { const v = (T > 0 ? L[j] - va : H[j] - va) / (j - A); if (b == null || (T > 0 ? v < b : v > b)) b = v; }
    if (b != null) ls = b;
  }
  out.long = { i0: A, v0: va, slope: ls };
  const longAt = (x) => va + ls * (x - A);
  let tr = 0;
  for (let j = i - 13; j <= i; j++) tr += Math.max(H[j] - L[j], Math.abs(H[j] - C[j - 1]), Math.abs(L[j] - C[j - 1]));
  out.atr = tr / 14;
  if (!F) return out;
  const P = F.i, ext = T > 0 ? tops(F) : bots(F);
  out.tp = ext; out.P = P;
  // short line = from F's extreme over the confirmed internal pivot highs (bull) / lows (bear) after it, the steepest line
  // none of them crosses (TRUST: 12:25 → 14:30 highs); it is frozen at the break. A break needs at least two confirmed
  // pivots under the line (a line with one touch is too young: TRUST 13:50 no, 17:10 yes).
  const pv = s.piv.filter((q) => q.d === T && q.i > P + 2 && q.i <= i);
  let sl = null, brk = null, q = 0;
  for (let x = P + 4; x <= i; x++) {
    while (q < pv.length && pv[q].k <= x - 1) { const v = (pv[q].v - ext) / (pv[q].i - P); if (sl == null || (T > 0 ? v > sl : v < sl)) sl = v; q++; }
    if (sl != null && Math.sign(sl) === -T && T * (C[x] - (ext + sl * (x - P))) > 0 && q >= 2) { brk = x; break; }
  }
  if (sl == null || Math.sign(sl) !== -T) return out;
  out.brk = brk;
  out.short = { i0: P, v0: ext, slope: sl };
  const shortAt = (x) => ext + sl * (x - P);
  const px = e == null ? C[i] : e;
  const same = ob.filter((o) => o.d === T), below = same.filter((o) => (T > 0 ? tops(o) < px : bots(o) > px));
  if (below.length) {
    let z = below.reduce((a, o) => (T > 0 ? (tops(o) > tops(a) ? o : a) : (bots(o) < bots(a) ? o : a))), lo = bots(z), hi = tops(z), grew = true;
    while (grew) { grew = false; for (const o of same) if (bots(o) <= hi && tops(o) >= lo && (bots(o) < lo || tops(o) > hi)) { lo = Math.min(lo, bots(o)); hi = Math.max(hi, tops(o)); grew = true; } }
    out.stop = (T > 0 ? lo : hi) - T * 0.0005 * px;
  } else out.stop = longAt(i + 1) - T * 0.25 * out.atr;
  out.fired = brk === i && T * (C[i] - longAt(i)) > 0; // this close is the first one through the short line
  out.dS = (T * (shortAt(i + 1) - px)) / out.atr; // ATR to the short line (≤ 0 = broken)
  out.dL = (T * (px - longAt(i + 1))) / out.atr;
  return out;
}

// bt signal at the close of the last stepped bar: { lx: ±1, lxSl, lxTp } (percent from that close) or { lx: 0 }
function signal(s) {
  const o = setup(s), e = s.c[s.n - 1];
  if (!o.fired) return { lx: 0 };
  const T = o.trend, slPct = (T * (e - o.stop) / e) * 100, tpPct = (T * (o.tp - e) / e) * 100;
  if (!(slPct > 0.15 && tpPct > 0.15 && slPct <= 15)) return { lx: 0 };
  return { lx: T, lxSl: Math.round(slPct * 100) / 100, lxTp: Math.round(tpPct * 100) / 100, stop: o.stop, tp: o.tp };
}

module.exports = { SMC, setup, signal };
