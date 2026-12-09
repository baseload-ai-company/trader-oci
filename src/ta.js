// Teknik Analiz page (Ali, 9 Dec): two trendlines per coin — the LONG trend line on 1h bars (5 days) and the CURRENT
// counter line on 15m bars (24 h). A position only exists when they point opposite ways (src/twoline.js). Each coin is
// ranked twice: how RETAIL reads it (pullback over → trend resumes, bounce on the trend line) and how a WHALE reads it
// (sweep the stops past the trend line, trap the breakout of the short line). Entry = open of the 15m bar forming now.
// Mirror = the opposite trade at the same place, built on its own structure. Analysis view only: never touches the
// wallet or the lab. Output: ta.json on gh-pages, rebuilt every 15 minutes by publish().
const bn = require('./binance');
const { twoLine } = require('./twoline');

const BARS = 96, H1 = 120, TOPN = 14, MINQV = 50e6, KEEP = ['BTCUSDT', 'ETHUSDT'];
const rd = (x, d = 6) => (x == null || !isFinite(x) ? null : +x.toPrecision(d));
const num = (k) => [+k[0], +k[1], +k[2], +k[3], +k[4]];

function analyse(sym, k15, k1h, qv, ch24) {
  const m15 = k15.slice(0, -1).slice(-BARS).map(num), h1 = k1h.slice(0, -1).slice(-H1).map(num), live = num(k15[k15.length - 1]);
  if (m15.length < 60 || h1.length < 60) return null;
  const r = twoLine(h1, m15);
  if (!r) return null;
  const now = live[1], A = r.atr * now, x = m15.length - 1, lt = r.lt;
  const h = m15.map((b) => b[2]), l = m15.map((b) => b[3]);
  const L = r.L, S = r.S, tNow = live[0] + 4.5e5;
  // stop just past the nearest structure on the losing side (either line, or the last 4 bars' extreme), ≥ 0.3 ATR away
  const structStop = (d) => {
    const lv = [d > 0 ? Math.min(...l.slice(-4)) : Math.max(...h.slice(-4))];
    for (const z of [L, S]) if (z) lv.push(z.at(tNow));
    const ok = lv.filter((v) => d * (now - v) >= 0.3 * A).sort((a, b) => d * (b - a));
    return ok.length ? ok[0] - d * 0.25 * A : now - d * A;
  };
  const trade = (d) => { const stop = structStop(d); return { dir: d, entry: rd(now), stop: rd(stop), tp: rd(now + d * 1.5 * Math.abs(now - stop)) }; };
  const prox = (dd, k) => (dd == null || dd < 0 ? 0 : Math.max(0, 1 - dd / k));
  const trendNm = lt === 1 ? 'yükselen trend' : 'düşen trend', shortNm = lt === 1 ? 'kısa düşüş çizgisi' : 'kısa yükseliş çizgisi';
  const liq = 1 + Math.log10(Math.max(1, qv / MINQV)) * 0.5;
  const none = (why) => ({ dir: 0, setup: why, score: 0, m: { dir: 0, setup: why, score: 0 } });
  const mk = (d, setup, score, extra = {}) => ({ ...trade(d), setup, score: Math.round(score * 100) / 100, ...extra,
    m: { ...trade(-d), setup: `${setup} → burada ${d > 0 ? 'SHORT' : 'LONG'} aranır`, score: Math.round(score * 100) / 100 } });
  let retail, whale;
  if (!lt) retail = whale = none('uzun trend çizgisi yok, pozisyon yok');
  else if (!r.opp) retail = whale = none(`${trendNm} var ama mevcut çizgi zıt yönde değil, pozisyon yok`);
  else {
    // RETAIL: wants the pullback to end and the trend to resume
    const rs = [];
    if (r.r2brk) rs.push([lt, `${shortNm} kırıldı, ${trendNm} yönüne`, 3]);
    if (r.r2bnc) rs.push([lt, 'uzun trend çizgisinden dönüş', 2.6]);
    rs.push([lt, `${shortNm} kırılımı bekleniyor (${r.dS != null ? r.dS.toFixed(1) : '–'} ATR)`, 1.6 * prox(r.dS, 3)]);
    rs.push([lt, `uzun trend çizgisine geri çekiliyor (${r.dL != null ? r.dL.toFixed(1) : '–'} ATR)`, 1.3 * prox(r.dL, 3)]);
    const rb = rs.sort((a, b) => b[2] - a[2])[0];
    retail = rb[2] > 0 ? mk(rb[0], rb[1], rb[2]) : none('çizgiler zıt ama fiyat ikisinden de uzak');
    // WHALE: the liquidity is the stops just past the trend line and the breakout orders on the short line
    const ws = [];
    if (r.w2swp) ws.push([lt, `uzun çizginin ötesindeki stoplar alındı, ${trendNm} yönüne`, 3]);
    if (r.w2fake) ws.push([-lt, `${shortNm} kırılımı geri döndü, retail tuzakta: geri çekilme sürer`, 3]);
    if (r.r2brk) ws.push([-lt, 'retail kırılıma girdi, geri dönüşü bekle', 1.5]);
    ws.push([lt, `uzun çizginin ötesini süpür, sonra ${trendNm} yönüne`, 1.8 * prox(r.dL, 3)]);
    const wb = ws.sort((a, b) => b[2] - a[2])[0];
    const hunt = L.at(tNow) - lt * 0.5 * A; // where the trend-line stops sit
    whale = wb[2] > 0 ? mk(wb[0], wb[1], wb[2] * liq, { hunt: rd(hunt) }) : none('çizgiler zıt ama yakında likidite yok');
  }
  const ln = (z) => z && { ta: z.ta, va: rd(z.va), tb: z.tb, vb: rd(z.vb) };
  return {
    sym, px: rd(m15[x][4]), ch24: Math.round(ch24 * 100) / 100, qvM: Math.round(qv / 1e6), atr: Math.round(r.atr * 1e4) / 100,
    lt, opp: r.opp, lines: { L: ln(L), S: ln(S) }, retail, whale,
    t0: m15[0][0], bars: m15.map((b) => [rd(b[1]), rd(b[2]), rd(b[3]), rd(b[4])]), live: [rd(live[1]), rd(live[2]), rd(live[3]), rd(live[4])], liveT: live[0],
  };
}

// Backtests (66 coins, 4 Aug–30 Nov 2026, fees + slippage; pf0 = same trades without fees/slippage). Filled from bt runs.
const BT = {
  note: 'Analiz görünümü, işlem sinyali değil. Kasa ve gölge işlemleri bu sayfadan etkilenmez.',
  retail: { id: 'T2-r2brk-cap6', n: 1134, pf: 0.96, is: 0.95, oos: 0.99, pf0: 1.07 },
  whale: { id: 'T2-w2fake-cap6', n: 272, pf: 0.97, is: 0.86, oos: 1.2, pf0: 1.09 },
  mirror: { // bt 9 Dec: the mirror of the retail bounce on the long trend line is the only two-line setup above the lab bar
    retail: { id: 'T2M-r2bnc-atr15', n: 157, pf: 1.56, is: 1.54, oos: 1.62, pf0: 1.71 },
    whale: { id: 'T2M-w2swp-atr15', n: 331, pf: 1.1, is: 1.17, oos: 0.97, pf0: 1.22 },
  },
};

async function build() {
  const tk = await bn.ticker24h();
  const ok = tk.filter((t) => t.symbol.endsWith('USDT') && +t.quoteVolume >= MINQV && +t.count > 0);
  const movers = ok.slice().sort((a, b) => Math.abs(+b.priceChangePercent) - Math.abs(+a.priceChangePercent)).slice(0, TOPN).map((t) => t.symbol);
  const syms = [...new Set([...KEEP, ...movers])];
  const by = new Map(tk.map((t) => [t.symbol, t]));
  const coins = [];
  for (const s of syms) {
    try {
      const [k15, k1h] = await Promise.all([bn.klines(s, '15m', { limit: BARS + 1 }), bn.klines(s, '1h', { limit: H1 + 1 })]);
      const a = analyse(s, k15, k1h, +by.get(s).quoteVolume, +by.get(s).priceChangePercent);
      if (a) coins.push(a);
    } catch (e) { /* one coin failing must not stop the page */ }
  }
  return { generated_utc: new Date().toISOString(), tf: '15m', bars: BARS, coins, bt: BT };
}

module.exports = { build, analyse, BT };
