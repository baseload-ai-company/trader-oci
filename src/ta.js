// Teknik Analiz page (Ali, 9 Dec): order-block reading on 5m bars as in his TRUST / BERA / FIGHT TradingView charts
// (src/ob5.js obView): OB zones, the LONG line through the oldest trend-colour OBs, the SHORT line from the OB that started
// the pullback, and a trade plan (entry = open of the 5m bar forming now, stop past the nearest trend-colour OB, TP at the
// pullback start). No pullback (latest OB same colour as the oldest) = no trade. Ranked twice: RETAIL (break of the short
// line, trend resumes) and WHALE (retail's stops past the OB are the liquidity: sweep them / fade the fresh break).
// Mirror = the opposite trade on its own structure (stop and TP swap places). Analysis view only: never touches the wallet
// or the lab. Output: ta.json on gh-pages, rebuilt every 15 minutes by publish().
const bn = require('./binance');
const { obView } = require('./ob5');

const BARS = 300, TOPN = 14, MINQV = 50e6, KEEP = ['BTCUSDT', 'ETHUSDT'];
const rd = (x, d = 6) => (x == null || !isFinite(x) ? null : +x.toPrecision(d));
const num = (k) => [+k[0], +k[1], +k[2], +k[3], +k[4]];

function analyse(sym, k5, qv, ch24) {
  const m5 = k5.slice(0, -1).slice(-BARS).map(num), live = num(k5[k5.length - 1]);
  if (m5.length < 150) return null;
  const e = live[1], v = obView(m5, e), A = v.atr, tr = v.trend;
  const prox = (dd, k) => (dd == null || dd < 0 ? 0 : Math.max(0, 1 - dd / k));
  const fix = (d, stop, tp) => (d * (e - stop) > 0.2 * A && d * (tp - e) > 0.2 * A ? [stop, tp] : [e - d * A * 1.5, e + d * A * 2.25]);
  const mk = (d, setup, score, stop, tp, extra = {}) => {
    const [s, t] = fix(d, stop, tp), sc = Math.round(score * 100) / 100;
    return { dir: d, entry: rd(e), stop: rd(s), tp: rd(t), setup, score: sc, ...extra,
      m: { dir: -d, entry: rd(e), stop: rd(t), tp: rd(s), setup: `${setup} → burada ${d > 0 ? 'SHORT' : 'LONG'} aranır`, score: sc } };
  };
  const none = (why) => ({ dir: 0, setup: why, score: 0, m: { dir: 0, setup: why, score: 0 } });
  const tn = tr > 0 ? 'yükseliş' : 'düşüş', liq = 1 + Math.log10(Math.max(1, qv / MINQV)) * 0.5;
  let retail, whale;
  if (!tr || !v.long) retail = whale = none('uzun trend çizgisi için yeterli OB yok');
  else if (!v.pullback) retail = whale = none(`en eski ve en yeni OB aynı renk (${tn}): pullback yok, işlem yok`);
  else {
    // RETAIL: Ali's chart reading — the pullback ends when the short line breaks, trade the long trend
    if (v.fired) retail = mk(tr, `kısa çizgi kırıldı, ${tn} trendi devam`, 3, v.stop, v.tp);
    else if (v.dS != null && v.dS > 0) retail = mk(tr, `kısa çizgi kırılımı bekleniyor (${v.dS.toFixed(1)} ATR)`, 2 * prox(v.dS, 6), v.stop, v.tp);
    else if (v.short) retail = mk(tr, `kısa çizgi kırılmış, ${tn} trendi devam`, 1.4, v.stop, v.tp);
    else retail = none('pullback var ama kısa çizgi çizilemedi');
    // WHALE: retail stops sit just past the stop OB — sweep them, or fade a fresh break back into them
    const hunt = v.stop;
    if (v.fired) {
      const h = m5.slice(-4).map((b) => (tr > 0 ? b[2] : b[3])), ext = tr > 0 ? Math.max(...h) : Math.min(...h);
      whale = mk(-tr, 'retail kırılıma girdi: kırılımı sat, hedef retail stopları', 2.4 * liq, ext + tr * 0.3 * A, hunt, { hunt: rd(hunt) });
    } else if (retail.dir) whale = mk(tr, `OB ötesindeki retail stoplarını süpür, sonra ${tn} yönüne`, 1.8 * prox(v.dL, 8) * liq, hunt - tr * 0.6 * A, v.tp, { hunt: rd(hunt) });
    else whale = none('yakında likidite yok');
  }
  return {
    sym, px: rd(m5[m5.length - 1][4]), ch24: Math.round(ch24 * 100) / 100, qvM: Math.round(qv / 1e6), atr: rd((A / e) * 100, 3),
    trend: tr, pullback: !!v.pullback, fired: !!v.fired,
    zones: v.zones.map((z) => ({ d: z.d, i: z.i, end: z.end, top: rd(z.top), bot: rd(z.bot) })),
    long: v.long && { i0: v.long.i0, v0: rd(v.long.v0), i1: v.long.i1, v1: rd(v.long.v1) },
    short: v.short && { i0: v.short.i0, v0: rd(v.short.v0), slope: rd(v.short.slope) },
    retail, whale, t0: m5[0][0], tf: 3e5,
    bars: m5.map((b) => [rd(b[1]), rd(b[2]), rd(b[3]), rd(b[4])]), live: [rd(live[1]), rd(live[2]), rd(live[3]), rd(live[4])], liveT: live[0],
  };
}

// Backtests (66 coins, 4 Aug–30 Nov 2026, fees + slippage; pf0 = same trades without fees/slippage).
const BT = {
  note: 'Analiz görünümü, işlem sinyali değil. Kasa ve gölge işlemleri bu sayfadan etkilenmez.',
  retail: { id: 'O5-yapi (OB 5dk, grafikteki stop/TP)', n: 1194, pf: 0.82, is: 0.74, oos: 1.08, pf0: 0.99 },
  whale: null,
  mirror: { retail: { id: 'O5M-yapi (ayna, kendi yapısı)', n: 1064, pf: 0.87, is: 0.89, oos: 0.81, pf0: 1.02 }, whale: null },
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
      const a = analyse(s, await bn.klines(s, '5m', { limit: BARS + 1 }), +by.get(s).quoteVolume, +by.get(s).priceChangePercent);
      if (a) coins.push(a);
    } catch (e) { /* one coin failing must not stop the page */ }
  }
  return { generated_utc: new Date().toISOString(), tf: '5m', bars: BARS, coins, bt: BT };
}

module.exports = { build, analyse, BT };
