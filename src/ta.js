// Teknik Analiz page (Ali, 9 Dec): order-block reading on 5m bars as in his TRUST / BERA / FIGHT TradingView charts, with
// our own structure / order-block detector (src/structure.js: 5 newest OBs, BOS/CHoCH, major swing high/low).
// Setup: the 2 newest OBs one colour (pullback), the 3 before them the opposite colour (long trend).
//   (a) long line intact: trade the long trend when the short line breaks; stop past the nearest trend-colour OB, TP at
//       the pullback start.  (b) long line broken: trade the new direction; stop past the OB of the breaking move, TP at
//       the oldest of the 5 OBs. Entry = open of the 5m bar forming now.
// The pool (BTC, ETH + the 60 biggest 24h movers with ≥ 50 M USDT volume, crypto perps only) is scanned; every coin is kept;
// the page lists longs on the left and shorts on the right (natural hedge). Mirror = the opposite trade on its own
// structure: its stop sits where the normal TP was and its TP is 1.5 × that risk (Ali 19 Dec: R:R must not break in
// the mirror; a plain stop/TP swap turned a 2R plan into 0.5R). Analysis view only: never touches the wallet or the lab. Output: ta.json on
// gh-pages, rebuilt every 5 minutes by publish().
const bn = require('./binance');
const { Structure, setup, choch } = require('./structure');
const mtf = require('./mtf');
const { draw } = require('./mtf-draw');
const align = require('./align');
const denge = require('./denge');

const BARS = 300, HIST = 999, TOPN = 60, MINQV = 50e6, KEEP = ['BTCUSDT', 'ETHUSDT'];
const rd = (x, d = 6) => (x == null || !isFinite(x) ? null : +x.toPrecision(d));
const num = (k) => [+k[0], +k[1], +k[2], +k[3], +k[4]];

// "En taze 5m dönüşü" (Ali, 20 Ara): 1H ana yapı = 15m = 5m yönü; 5m yapısının (swing 5) ana yöne döndüğü son kapanmış mum
// (o mumdan bu yana 5m tekrar ters dönmemiş). Plan ŞİMDİ market girişe göre: entry = canlı fiyat, SL = mtf.js ile aynı
// (son onaylı 15m dibi/tepesi ∓ 0.2 × ATR14(5m)), TP = 1.5R. SL mesafesi %0.5–%1.5 dışında → ok = false ("SL uygun değil").
// Canlı mumun fitili SL'e ya da TP'ye değdiyse null (listeden çıkar). Yalnız analiz: mtf.js kuralı ve sinyali değişmez.
function fresh(k5, k15, k1h, lv, now, p = mtf.P) {
  const s = mtf.simulate(k5, k15, k1h, p).now, d = s.main;
  if (!d || s.m15 !== d || s.m5 !== d || s.sl == null) return null;
  const s5 = mtf.structure(k5, p.len5);
  let i = s5.length - 1;
  while (i > 0 && s5[i - 1].d === d) i--;
  if (i === 0) return null; // dönüş eldeki mumlardan önce: yaşı bilinmiyor
  const px = lv[4], risk = d * (px - s.sl);
  if (!(risk > 0)) return null;
  const tp = px + d * p.rr * risk;
  if (d > 0 ? lv[3] <= s.sl || lv[2] >= tp : lv[2] >= s.sl || lv[3] <= tp) return null;
  const slPct = (risk / px) * 100, r2 = (x) => Math.round(x * 100) / 100;
  return { dir: d, ageMin: Math.max(0, Math.round((now - (k5[i][0] + 3e5)) / 6e4)), entry: rd(px), stop: rd(s.sl), tp: rd(tp),
    slPct: r2(slPct), tpPct: r2(p.rr * slPct), ok: slPct >= p.minRisk && slPct <= p.maxRisk, at: k5[i][0] + 3e5 };
}

// MTF Trend modu: 15m ve 1H mumları ayrıca çekilir; bar indeksleri grafikteki pencereye kaydırılır
async function addMtf(a, sym, k5) {
  const [k15, k1h] = await Promise.all([bn.klines(sym, '15m', { limit: 499 }), bn.klines(sym, '1h', { limit: 499 })]);
  const closed = (k) => k.slice(0, -1).map(num), all = closed(k5);
  const r = mtf.analyse(all, closed(k15), closed(k1h), +k5[k5.length - 1][4]), pl = r.plan;
  // canlı mumun fitili SL/TP'ye değdiyse sinyal bitmiştir (mum kapanışı beklenmez)
  const lv = num(k5[k5.length - 1]);
  if (pl.dir && (pl.dir > 0 ? lv[3] <= pl.stop || lv[2] >= pl.tp : lv[2] >= pl.stop || lv[3] <= pl.tp)) {
    r.state = 'KAPANDI';
    r.last = (pl.dir > 0 ? lv[3] <= pl.stop : lv[2] >= pl.stop) ? 'SL' : 'TP';
    Object.assign(pl, { dir: 0, score: 0, setup: 'MTF KAPANDI: SL ya da TP canlı mumda görüldü' });
  }
  if (pl.dir) Object.assign(pl, { entry: rd(pl.entry), stop: rd(pl.stop), tp: rd(pl.tp), from: Math.max(0, pl.from - (all.length - a.bars.length)) });
  if (r.zone) r.zone = { top: rd(r.zone.top), bot: rd(r.zone.bot) };
  try { a.fresh = fresh(all, closed(k15), closed(k1h), lv, Date.now()); } catch (e) { a.fresh = null; } // "En taze 5m dönüşü" listesi
  try { // hizalanma girişi (27 Ara): 1H kısa + 15m + 5m son 5 dakikada hizalandı
    const x = align.live(all, closed(k15), closed(k1h), lv), r2 = (v) => Math.round(v * 100) / 100;
    a.align = x && { ...x, entry: rd(x.entry), stop: rd(x.stop), tp: rd(x.tp), rr: r2(x.rr), slPct: r2(x.slPct), tpPct: r2(x.tpPct) };
  } catch (e) { a.align = null; }
  try { // denge kutusu (28 Ara, TradingView v14): coin listesi + grafikteki kırmızı / yeşil kutu
    const x = denge.live(all, lv), sh = all.length - a.bars.length, r2 = (v) => (v == null ? null : Math.round(v * 100) / 100);
    a.denge = x && { ...x, i1: x.i1 - sh, i2: x.i2 - sh, p1: rd(x.p1), p2: rd(x.p2), tp: rd(x.tp), stop: rd(x.stop), entry: rd(x.entry), rr: r2(x.rr), dist: r2(x.dist), slPct: r2(x.slPct), tpPct: r2(x.tpPct) };
  } catch (e) { a.denge = null; }
  // çizim verisi (yalnız görüntü): indeksler grafikteki pencereye kaydırılır; hata olursa eski grafik çizilir
  try {
    const last = (k) => num(k[k.length - 1]), g = draw(all, closed(k15), last(k5), last(k15), last(k1h), closed(k1h)), off = all.length - a.bars.length;
    for (const z of [g.hi, g.lo, g.band, g.supply, g.demand, ...g.legs]) if (z) { z.i -= off; for (const f of ['v', 'top', 'bot']) if (z[f] != null) z[f] = rd(z[f]); }
    for (const e of g.choch) { e.i0 -= off; e.i1 -= off; e.lvl = rd(e.lvl); }
    r.draw = g;
  } catch (e) { r.draw = null; }
  a.mtf = r;
}

function analyse(sym, k5, qv, ch24) {
  const all = k5.slice(0, -1).map(num), live = num(k5[k5.length - 1]);
  if (all.length < 250) return null;
  // the structure runs over the whole history (1000 bars ≈ 3.5 days, so older OBs that are still valid are known); the
  // chart shows the last 300 bars, so every bar index below is shifted by `off`
  const st = new Structure();
  let ch = null; // (c) latest CHoCH entry (Ali 10 Dec): SL farthest wick, TP 2R
  for (const b of all) { st.push(b[0], b[1], b[2], b[3], b[4]); const c = choch(st); if (c) ch = c; else if (ch && (ch.d > 0 ? b[3] <= ch.stop || b[2] >= ch.tp : b[2] >= ch.stop || b[3] <= ch.tp)) ch = null; }
  const e = live[1], v = setup(st, e), A = v.atr, tr = v.trend;
  // the window always reaches back to where the long trend starts (Ali: "uzun trendin başlangıcı görselde görülmeli"):
  // 300 bars, or from 24 bars before the long line's first OB and the oldest of the 5 OBs, whichever is earlier
  const first = Math.min(v.long ? v.long.i0 : Infinity, ...st.shown().map((z) => z.i));
  const off = Math.max(0, Math.min(all.length - BARS, isFinite(first) ? first - 24 : Infinity)), m5 = all.slice(off);
  const prox = (dd, k) => (dd == null || dd < 0 ? 0 : Math.max(0, 1 - dd / k));
  const fix = (d, stop, tp) => (d * (e - stop) > 0.2 * A && d * (tp - e) > 0.2 * A ? [stop, tp] : [e - d * A * 1.5, e + d * A * 2.25]);
  const mk = (d, setup, score, stop, tp, extra = {}) => {
    const [s, t] = fix(d, stop, tp), sc = Math.round(score * 100) / 100;
    return { dir: d, entry: rd(e), stop: rd(s), tp: rd(t), setup, score: sc, ...extra,
      m: { ...mir(d, t), setup: `${setup} → burada ${d > 0 ? 'SHORT' : 'LONG'} aranır`, score: sc } };
  };
  // mirror: opposite side, stop at the normal TP, TP = 1.5 × the mirror's own risk (bt CHM-mx15: n 2989 PF 1.01)
  const mir = (d, tp, en = e) => ({ dir: -d, entry: rd(en), stop: rd(tp), tp: rd(en - d * 1.5 * Math.abs(tp - en)) });
  const none = (why) => ({ dir: 0, setup: why, score: 0, m: { dir: 0, setup: why, score: 0 } });
  const tn = tr > 0 ? 'yükseliş' : 'düşüş';
  // one plan per coin (Ali, 9 Dec: no retail / whale split; longs left, shorts right for a natural hedge)
  let plan;
  if (!v.pullback) plan = none('son 5 OB: 2 yeni + 3 eski zıt renk değil');
  else if (v.rev && !v.rev.ok) plan = none(!v.rev.near ? '(b) uzun çizgi kırıldı ama fiyat çizgiden uzaklaştı: retest beklenir' : !v.rev.slOk ? '(b) uzun çizgi kırıldı ama stop çok uzak' : `(b) uzun çizgi kırıldı ama ödül/risk ${v.rev.rr.toFixed(2)} < 1.5`);
  else if (v.rev) {
    // (b) the long line broke: trade the new direction; stop past the OB of the breaking move, TP at the oldest shown OB
    const R = v.rev.d, age = st.n - 1 - v.rev.at;
    plan = mk(R, `(b) uzun çizgi kırıldı → ${R > 0 ? 'yükseliş' : 'düşüş'} yönüne; stop kırılımı yapan OB, hedef 5 OB'nin ilki`, v.rev.fired ? 3 : 2 * Math.max(0, 1 - age / 36), v.rev.stop, v.rev.tp, { case: 'b' });
  } else if (!v.long) plan = none('uzun trend çizgisi için yeterli OB yok');
  else if (v.fired) plan = mk(tr, `(a) kısa çizgi şimdi kırıldı, ${tn} trendi devam`, 3, v.stop, v.tp, { case: 'a' });
  else if (v.dS != null && v.dS > 0 && v.brk == null) plan = mk(tr, `(a) kısa çizgi kırılımı bekleniyor (${v.dS.toFixed(1)} ATR)`, 2 * prox(v.dS, 6), v.stop, v.tp, { case: 'a', wait: true });
  else if (v.short) plan = mk(tr, `(a) kısa çizgi kırılmış, ${tn} trendi devam`, 1.4 * Math.max(0.2, 1 - (st.n - 1 - v.brk) / 48), v.stop, v.tp, { case: 'a' });
  else plan = none('pullback var ama kısa çizgi çizilemedi');
  // (c) CHoCH, while it is ≤ 1 h old and neither SL nor TP was touched; entry = the CHoCH close (the box starts there)
  if (!plan.dir && ch && st.n - 1 - ch.i1 <= 12) {
    const age = st.n - 1 - ch.i1, R = ch.d;
    plan = { dir: R, entry: rd(ch.entry), stop: rd(ch.stop), tp: rd(ch.tp), case: 'c', from: ch.i1, score: Math.round(2.5 * (1 - age / 13) * 100) / 100,
      setup: `(c) CHoCH ${R > 0 ? 'yukarı' : 'aşağı'} (${age * 5} dk önce): SL en uç fitil, TP 2R`,
      m: { ...mir(R, ch.tp, ch.entry), setup: '(c) CHoCH aynası: stop normal hedefte, TP 1.5R', case: 'c', from: ch.i1, score: Math.round(2.5 * (1 - age / 13) * 100) / 100 } };
  }
  const rrOf = (p) => Math.abs(p.tp - p.entry) / Math.abs(p.entry - p.stop);
  if (plan.dir && plan.case !== 'c') { const rr = rrOf(plan); if (!(rr >= 1.5)) plan = none(`ödül/risk ${rr.toFixed(2)} < 1.5`); }
  // the mirror is shown only with reward ≥ 1.5 × risk too (rounding can push 1.5 just under: 1.49 allowed)
  if (plan.dir && plan.m && plan.m.dir && !(rrOf(plan.m) >= 1.49)) plan.m = { dir: 0, setup: `ayna ödül/risk ${rrOf(plan.m).toFixed(2)} < 1.5`, score: 0 };
  return {
    sym, px: rd(m5[m5.length - 1][4]), ch24: Math.round(ch24 * 100) / 100, qvM: Math.round(qv / 1e6), atr: rd((A / e) * 100, 3),
    trend: tr, pullback: !!v.pullback, fired: !!v.fired,
    // the 5 newest valid OBs (extended right), BOS / CHoCH, major swing high / low
    zones: st.shown().map((z) => ({ d: z.d, i: z.i - off, top: rd(z.top), bot: rd(z.bot) })),
    // every still-valid OB (for the "Tüm OB'ler" switch), newest first
    allZones: st.blocks.slice(5).map((z) => ({ d: z.d, i: z.i - off, top: rd(z.top), bot: rd(z.bot) })),
    events: st.breaks.filter((x) => x.i1 >= off).map((x) => ({ k: x.k, d: x.d, lvl: rd(x.lvl), i0: x.i0 - off, i1: x.i1 - off })),
    hiLo: st.major.hi && st.major.lo ? { top: rd(st.major.hi.v), ti: st.major.hi.i - off, topStrong: st.bias < 0, bot: rd(st.major.lo.v), bi: st.major.lo.i - off, botStrong: st.bias > 0 } : null,
    long: v.long && { i0: v.long.i0 - off, v0: rd(v.long.v0), slope: rd(v.long.slope) },
    short: v.short && { i0: v.short.i0 - off, v0: rd(v.short.v0), slope: rd(v.short.slope) },
    plan: plan.from != null ? { ...plan, from: plan.from - off } : plan, t0: m5[0][0], tf: 3e5, start: v.long ? v.long.i0 - off : null,
    bars: m5.map((b) => [rd(b[1]), rd(b[2]), rd(b[3]), rd(b[4])]), live: [rd(live[1]), rd(live[2]), rd(live[3]), rd(live[4])], liveT: live[0],
  };
}

// Backtests (66 coins, 4 Aug–30 Nov 2026, fees + slippage; pf0 = same trades without fees/slippage).
const BT = {
  note: 'Analiz görünümü, işlem sinyali değil. Filtreli kural 4 ayda 66 coinde yalnız birkaç kez tetiklendi: istatistiksel kenar kanıtlanmadı. Kasa ve gölge işlemleri bu sayfadan etkilenmez.',
  a: { id: '(a) 2+3 OB, filtreli (R:R ≥ 1.5, stop ≤ 5 ATR)', n: 2, pf: 0.69, is: 0, oos: 99, pf0: 0.74 },
  b: { id: '(b) uzun çizgi kırıldı, filtreli', n: 4, pf: 0, is: 0, oos: 0, pf0: 0 },
  c: { id: '(c) CHoCH, SL en uç fitil, TP 2R', n: 3706, pf: 0.85, is: 0.81, oos: 0.93, pf0: 0.93 },
  // mirror (19 Dec): stop at the normal TP, TP 1.5R. (a)/(b) fire too rarely to test (n ≤ 5 with the old swap exit)
  // MTF Trend (Ali's TradingView "MTF Ana Trend Takibi v8", 20 Dec): bt/mtf-bt.js, src/mtf.js unchanged, 15m/1h built from 5m
  mtf: { id: 'MTF Trend (1H yön + 15m/5m dönüş, SL 15m swing, TP 1.5R)', n: 1669, pf: 0.82, is: 0.79, oos: 0.91, pf0: 1.09, net: -236.5, wr: 42.1, coins: 66, range: 'Ağu–Kas 2026', c20: 38, c20pf13: 5, long: 0.69, short: 0.91,
    note: 'Analiz görünümü, işlem sinyali değil. Ücretsiz PF 1.09 ama işlem başına %0.2 maliyet (stop %0.5–1.5) kenarı yiyor: ücret+kayma ile PF 0.82, her ay < 1.',
    noteEn: 'Analysis view, not a trade signal. Fee-free PF 1.09, but 0.2 % cost per trade (stop 0.5–1.5 %) eats the edge: with fees + slippage PF 0.82, below 1 every month.' },
  // "En taze 5m dönüşü" listesi, dönüşYaşı ≤ 15 dk filtresiyle (bt/fresh-bt.js, 20 Dec): giriş 5m kapanış, yalnız UYGUN
  fresh: { id: 'En taze 5m dönüşü, dönüşYaşı ≤ 15 dk', n: 2075, pf: 0.82, is: 0.79, oos: 0.92, pf0: 1.08, long: 0.76, short: 0.86 },
  align: { n: 2264, pf: 1.07, is: 1.07, oos: 1.08, pf0: 1.13, long: 1.17, short: 0.95, wr: 35 }, // bt/align-bt.js: SL ≥ %1.5, RRR ≥ 1.5
  mirror: { a: { id: '(a) ayna (eski çıkış, n çok az)', n: 4, pf: 0.14, is: 0.26, oos: 0, pf0: 0.14 }, b: { id: '(b) ayna (eski çıkış, n çok az)', n: 5, pf: 99, is: 99, oos: 99, pf0: 99 }, c: { id: '(c) ayna, stop normal hedefte, TP 1.5R', n: 2989, pf: 1.01, is: 0.98, oos: 1.07, pf0: 1.09 } },
};

async function build() {
  const [tk, info] = await Promise.all([bn.ticker24h(), bn.exchangeInfo()]);
  // crypto perpetuals only (as the engine): tokenised stock perps (MU, INTC, SAMSUNG …) trade on stock-market hours and gap
  const perp = new Set(info.symbols.filter((x) => x.status === 'TRADING' && x.contractType === 'PERPETUAL' && x.quoteAsset === 'USDT'
    && (!x.underlyingType || x.underlyingType === 'COIN') && !(x.underlyingSubType || []).some((u) => /stock|equity|tradfi/i.test(u))).map((x) => x.symbol));
  const ok = tk.filter((t) => perp.has(t.symbol) && +t.quoteVolume >= MINQV && +t.count > 0);
  const movers = ok.slice().sort((a, b) => Math.abs(+b.priceChangePercent) - Math.abs(+a.priceChangePercent)).slice(0, TOPN).map((t) => t.symbol);
  const syms = [...new Set([...KEEP, ...movers])];
  const by = new Map(tk.map((t) => [t.symbol, t]));
  const coins = [];
  for (const s of syms) {
    try {
      const k5 = await bn.klines(s, '5m', { limit: HIST + 1 });
      const a = analyse(s, k5, +by.get(s).quoteVolume, +by.get(s).priceChangePercent);
      if (a) {
        try { await addMtf(a, s, k5); } catch (e) { a.mtf = null; } // MTF hatası Normal/Mirror'ı bozmasın
        coins.push(a);
      }
    } catch (e) { /* one coin failing must not stop the page */ }
  }
  let alignFwd = null; // kâğıt girişler (src/align-fwd.js), kasadan ayrı
  try { alignFwd = await require('./align-fwd').run(coins); } catch (e) { console.error('align-fwd HATA', e.message); }
  let dengeFwd = null; // denge kutusu kâğıt işlemleri: görünce açar, TP/SL kapanana kadar sabit, coin başına 1
  try { dengeFwd = await require('./align-fwd').run(coins, Date.now(), 'denge', 'dg'); } catch (e) { console.error('denge-fwd HATA', e.message); }
  return { alignFwd, dengeFwd, generated_utc: new Date().toISOString(), tf: '5m', bars: BARS, scanned: syms.length, coins, bt: BT };
}

module.exports = { build, analyse, addMtf, fresh, BT };
