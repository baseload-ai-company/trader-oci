// Teknik Analiz page (Ali, 9 Dec): trendlines on 15m bars (intraday entry timeframe) for the most active USDT perps,
// ranked twice — how RETAIL reads the same chart (breakout / bounce, obvious stop just beyond the line) and how a WHALE
// reads it (the liquidity resting beyond the line: sweep it, fade the breakout). Analysis view only: never touches the
// wallet or the lab. bt (PR #19, 1h lines, 66 coins Aug–Nov): every retail and whale variant PF < 1 — the page says so.
// Output: ta.json on gh-pages, rebuilt every 15 minutes by publish().
const bn = require('./binance');

const TF = '15m', BARS = 96, K = 4, TOPN = 14, MINQV = 50e6, KEEP = ['BTCUSDT', 'ETHUSDT'];
const rd = (x, d = 6) => (x == null || !isFinite(x) ? null : +x.toPrecision(d));
const ema = (xs, n) => { const k = 2 / (n + 1); const o = [xs[0]]; for (let i = 1; i < xs.length; i++) o.push(xs[i] * k + o[i - 1] * (1 - k)); return o; };

// Lines through the last two swing pivots (±K bars). hiSide: resistance through highs, else support through lows.
function lineOf(h, l, c, hiSide, atr) {
  const n = c.length, arr = hiSide ? h : l, piv = [];
  for (let i = K; i <= n - 1 - K; i++) {
    let ok = true;
    for (let j = i - K; j <= i + K && ok; j++) if (j !== i && (hiSide ? arr[j] > arr[i] : arr[j] < arr[i])) ok = false;
    if (ok && (!piv.length || i - piv[piv.length - 1] > K)) piv.push(i);
  }
  if (piv.length < 2) return null;
  const [a, b] = piv.slice(-2), sl = (arr[b] - arr[a]) / (b - a), at = (i) => arr[b] + sl * (i - b);
  for (let i = b + 1; i <= n - 3; i++) if (hiSide ? c[i] > at(i) : c[i] < at(i)) return null; // already broken: stale, nobody trades it
  let touches = 0;
  for (let i = a; i < n; i++) if (Math.abs(arr[i] - at(i)) <= 0.25 * atr * c[i]) touches++;
  return { a, b, va: arr[a], vb: arr[b], at, touches: Math.max(2, touches), slope: (sl / arr[b]) * 100 };
}

// One line → what retail does and what the whale does. side: +1 resistance, -1 support. Returns both readings.
function readLine(ln, side, x, h, l, o, c, atr, vr, trend) {
  const L = ln.at(x), Lp = ln.at(x - 1), A = atr * c[x];
  const beyond = (v, ref) => (side === 1 ? v > ref : v < ref); // past the line (above res / below sup)
  const d = side === 1 ? (L - c[x]) / A : (c[x] - L) / A; // ATRs from the line, on the inside
  let st;
  if (beyond(c[x - 1], Lp) && !beyond(c[x], L)) st = 'fake';
  else if (beyond(c[x], L) && !beyond(c[x - 1], Lp)) st = 'brk';
  else if (beyond(c[x], L)) st = 'brk2';
  else if (beyond(side === 1 ? h[x] : l[x], L)) st = 'swp';
  else if (d <= 0.5) st = 'touch';
  else if (d <= 3) st = 'near';
  else return null;
  const out = side; // breakout direction
  const tF = Math.min(2, 1 + 0.3 * (ln.touches - 2)), prox = st === 'near' ? Math.max(0, 1 - d / 3) : 1;
  const tr = (dir) => (trend === dir ? 1.25 : 1);
  const lvl = (k) => L + side * k * A; // k ATRs beyond the line (k < 0 = inside)
  const nm = side === 1 ? 'direnç' : 'destek', dat = side === 1 ? 'dirence' : 'desteğe', abl = side === 1 ? 'dirençten' : 'destekten', acc = side === 1 ? 'direnci' : 'desteği';
  const bounceCandle = side === 1 ? c[x] < o[x] : c[x] > o[x];
  // RETAIL: textbook — buy the breakout / sell the rejection, stop just past the line.
  let r;
  if (st === 'brk' || st === 'brk2') r = { dir: out, setup: `${nm} kırılımı`, score: (st === 'brk' ? 3 : 2) * (1 + Math.min(vr, 3) / 6), entry: c[x], stop: lvl(-0.5) };
  else if (st === 'touch') r = bounceCandle ? { dir: -out, setup: `${abl} dönüş`, score: 2.2, entry: c[x], stop: lvl(0.5) } : { dir: out, setup: `${nm} kırılımı bekliyor`, score: 1.4, entry: lvl(0.1), stop: lvl(-0.5) };
  else if (st === 'near') r = { dir: -out, setup: `${dat} yaklaşıyor, dönüş bekliyor`, score: 1.2 * prox, entry: L, stop: lvl(0.5) };
  else r = { dir: -out, setup: st === 'fake' ? `kırılım geri döndü (kafası karışık)` : `iğne ${acc} deldi (kafası karışık)`, score: 0.6, entry: c[x], stop: lvl(0.5) };
  r.score *= tF * tr(r.dir);
  // WHALE: the liquidity sits where retail's stops and breakout orders are (just past the line). Sweep it, then go the other way.
  let w;
  if (st === 'swp' || st === 'fake') w = { dir: -out, setup: st === 'swp' ? `${nm} ötesindeki stoplar alındı, ters yöne` : `sahte kırılım, retail tuzakta, ters yöne`, score: 3, entry: c[x], stop: (side === 1 ? Math.max(h[x], h[x - 1]) : Math.min(l[x], l[x - 1])) + side * 0.3 * A };
  else if (st === 'brk' || st === 'brk2') w = { dir: -out, setup: `retail kırılıma girdi, geri dönüşü bekle`, score: st === 'brk' ? 1.6 : 1.2, entry: lvl(0), stop: (side === 1 ? h[x] : l[x]) + side * 0.5 * A };
  else w = { dir: -out, setup: `${nm} ötesindeki stopları süpür, sonra ters yöne`, score: (st === 'touch' ? 1.8 : 1.3) * prox, entry: lvl(0.5), stop: lvl(1.5) };
  w.score *= tF * tr(w.dir);
  w.hunt = lvl(0.5); // where retail stops cluster
  return { st, L, retail: r, whale: w };
}

function analyse(sym, k, qv, ch24) {
  const done = k.slice(0, -1).slice(-BARS), live = k[k.length - 1]; // live = the 15m bar forming now
  const now = +live[1]; // Ali, 9 Dec: entry is the open of the bar forming now, the chart shows us entering right now
  const n = done.length;
  if (n < 60) return null;
  const o = done.map((x) => +x[1]), h = done.map((x) => +x[2]), l = done.map((x) => +x[3]), c = done.map((x) => +x[4]), v = done.map((x) => +x[7]);
  let tr = 0;
  for (let i = n - 14; i < n; i++) tr += Math.max(h[i] - l[i], Math.abs(h[i] - c[i - 1]), Math.abs(l[i] - c[i - 1])) / c[i - 1];
  const atr = tr / 14, x = n - 1;
  const vr = v[x] / (v.slice(-21, -1).reduce((a, b) => a + b, 0) / 20 || 1);
  const trend = c[x] > ema(c, 50)[x] ? 1 : -1;
  const res = lineOf(h, l, c, true, atr), sup = lineOf(h, l, c, false, atr);
  const reads = [];
  if (res) { const r = readLine(res, 1, x, h, l, o, c, atr, vr, trend); if (r) reads.push({ ...r, line: 'res' }); }
  if (sup) { const r = readLine(sup, -1, x, h, l, o, c, atr, vr, trend); if (r) reads.push({ ...r, line: 'sup' }); }
  const liq = 1 + Math.log10(Math.max(1, qv / MINQV)) * 0.5; // whales go where the size is
  // Own structure for a trade in direction d entered at the live open: stop just past the nearest structure on the
  // losing side (the line on that side, or the extreme of the last 4 bars), at least 0.3 ATR away; TP = 1.5 × risk.
  const A = atr * now;
  const structStop = (d) => {
    const lvls = [d > 0 ? Math.min(...l.slice(-4)) : Math.max(...h.slice(-4))];
    for (const z of [res, sup]) if (z) lvls.push(z.at(x + 1));
    const ok = lvls.filter((v) => d * (now - v) >= 0.3 * A).sort((a, b) => d * (b - a)); // nearest on the losing side first
    return ok.length ? ok[0] - d * 0.25 * A : now - d * A;
  };
  const trade = (d, stop) => ({ dir: d, entry: rd(now), stop: rd(stop), tp: rd(now + d * 1.5 * Math.abs(now - stop)) });
  const pick = (who) => {
    const best = reads.map((r) => ({ ...r[who], line: r.line, st: r.st })).sort((a, b) => b.score - a.score)[0];
    if (!best) return { dir: 0, setup: 'yakında çizgi yok, ilgilenmiyor', score: 0, m: { dir: 0, setup: 'yakında çizgi yok', score: 0 } };
    const s = Math.round((who === 'whale' ? best.score * liq : best.score) * 100) / 100;
    // setup's own stop level; if the live open is already past it, the nearest structure instead
    const stop = best.dir * (now - best.stop) >= 0.3 * A ? best.stop : structStop(best.dir);
    // Mirror (Ali, 9 Dec: "long aradığın yerde short aramak"): same place, opposite search, built on its own structure —
    // a stop that sat below the entry for the long now sits above it, past the structure the short must not break.
    const md = -best.dir;
    return { ...trade(best.dir, stop), setup: best.setup, line: best.line, st: best.st, score: s, ...(best.hunt ? { hunt: rd(best.hunt) } : {}),
      m: { ...trade(md, structStop(md)), setup: `${best.setup} → burada ${md > 0 ? 'LONG' : 'SHORT'} aranır`, line: best.line, st: best.st, score: s } };
  };
  const ln = (z) => z && { a: z.a, b: z.b, va: rd(z.va), vb: rd(z.vb), touches: z.touches, slope: Math.round(z.slope * 1000) / 1000 };
  return {
    sym, px: rd(c[x]), ch24: Math.round(ch24 * 100) / 100, qvM: Math.round(qv / 1e6), atr: Math.round(atr * 1e4) / 100, vr: Math.round(vr * 100) / 100, trend,
    lines: { res: ln(res), sup: ln(sup) }, retail: pick('retail'), whale: pick('whale'),
    t0: +done[0][0], bars: done.map((b) => [rd(+b[1]), rd(+b[2]), rd(+b[3]), rd(+b[4])]),
    live: [rd(+live[1]), rd(+live[2]), rd(+live[3]), rd(+live[4])], liveT: +live[0],
  };
}

async function build() {
  const tk = await bn.ticker24h();
  const ok = tk.filter((t) => t.symbol.endsWith('USDT') && +t.quoteVolume >= MINQV && +t.count > 0);
  const movers = ok.slice().sort((a, b) => Math.abs(+b.priceChangePercent) - Math.abs(+a.priceChangePercent)).slice(0, TOPN).map((t) => t.symbol);
  const syms = [...new Set([...KEEP, ...movers])];
  const by = new Map(tk.map((t) => [t.symbol, t]));
  const coins = [];
  for (const s of syms) {
    try {
      const k = await bn.klines(s, TF, { limit: BARS + 1 });
      const a = analyse(s, k, +by.get(s).quoteVolume, +by.get(s).priceChangePercent);
      if (a) coins.push(a);
    } catch (e) { /* one coin failing must not stop the page */ }
  }
  return {
    generated_utc: new Date().toISOString(), tf: TF, bars: BARS, coins,
    bt: { // PR #19 backtest (1h lines, 66 coins, 4 Aug–30 Nov 2026, fees + slippage): best variant per side, net PF
      note: 'Analiz görünümü, işlem sinyali değil. Kasa ve gölge işlemleri bu sayfadan etkilenmez.',
      retail: { id: 'TL-rBnc-near', n: 512, pf: 0.97, is: 0.94, oos: 1.12 },
      whale: { id: 'TL-wFakeTr-atr15', n: 255, pf: 0.95, is: 1.0, oos: 0.85 },
      mirror: { // same signals, opposite side (bt 9 Dec): best of 25 per side, net PF; none reaches the lab bar 1.3
        retail: { id: 'TLM-rBrk-cap6', n: 1470, pf: 0.94, is: 0.95, oos: 0.9 },
        whale: { id: 'TLM-wSwpVr-std', n: 405, pf: 1.11, is: 1.07, oos: 1.37 },
      },
    },
  };
}

module.exports = { build, analyse };
