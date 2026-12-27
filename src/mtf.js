// MTF ana trend takibi (Ali, 20 Ara 2026) — TradingView "MTF Ana Trend Takibi v8" göstergesinin kuralı.
//   yön   = 1H ana yapı (swing 20): son onaylı swing tepesi/dibi hangi yönde kapanışla kırıldıysa o
//   giriş = 15m (swing 10) ve 5m (swing 5) yapısı ana trende DÖNDÜĞÜ 5m mumun kapanışı (geri çekilme bitişi)
//   SL    = son onaylı 15m dibi/tepesi ∓ 0.2 × ATR14(5m); mesafe %0.5–%1.5 dışındaysa sinyal yok
//   TP    = 1.5R. Girişten sonra SL ve TP DEĞİŞMEZ. Aynı mumda ikisi de görülürse SL sayılır.
// 15m/1H yalnız kapanmış mumdan okunur (repaint yok). Mumlar: [t, o, h, l, c], hepsi kapanmış, eskiden yeniye.
const P = { len5: 5, len15: 10, lenMain: 20, lenShort: 5, rr: 1.5, minRisk: 0.5, maxRisk: 1.5, slAtr: 0.2, atr: 14 };
const M15 = 9e5, H1 = 3.6e6;

// Pine ta.pivothigh/pivotlow: solda eşitlik serbest, sağda değil.
function pivot(b, j, len, hi) {
  if (j < len || j + len >= b.length) return false;
  const f = hi ? 2 : 3, v = b[j][f], s = hi ? 1 : -1;
  for (let q = j - len; q < j; q++) if (s * (b[q][f] - v) > 0) return false;
  for (let q = j + 1; q <= j + len; q++) if (s * (b[q][f] - v) >= 0) return false;
  return true;
}

// Her mum kapanışındaki yapı: { d: 1|-1|0, hi, lo }
function structure(b, len) {
  let hi = null, lo = null, d = 0;
  return b.map((x, i) => {
    const j = i - len;
    if (pivot(b, j, len, true)) hi = b[j][2];
    if (pivot(b, j, len, false)) lo = b[j][3];
    if (hi != null && x[4] > hi) d = 1; else if (lo != null && x[4] < lo) d = -1;
    return { d, hi, lo };
  });
}

// Wilder ATR (Pine ta.atr)
function atrSeries(b, n) {
  const out = []; let sum = 0, a = null;
  b.forEach((x, i) => {
    const tr = i ? Math.max(x[2] - x[3], Math.abs(x[2] - b[i - 1][4]), Math.abs(x[3] - b[i - 1][4])) : x[2] - x[3];
    if (i < n) { sum += tr; if (i === n - 1) a = sum / n; } else a = (a * (n - 1) + tr) / n;
    out.push(a);
  });
  return out;
}

// k5, k15, k1h → açık sinyal, kapanan sinyaller ve son durum
function simulate(k5, k15, k1h, p = P) {
  const s5 = structure(k5, p.len5), s15 = structure(k15, p.len15), sM = structure(k1h, p.lenMain), sS = structure(k1h, p.lenShort);
  const atr = atrSeries(k5, p.atr), none = { d: 0, hi: null, lo: null };
  const trades = []; let pos = null, prev = 0, i15 = -1, i1 = -1, now = null;
  for (let i = 0; i < k5.length; i++) {
    const [t, , h, l, c] = k5[i], t15 = Math.floor(t / M15) * M15, t1 = Math.floor(t / H1) * H1;
    while (i15 + 1 < k15.length && k15[i15 + 1][0] < t15) i15++;
    while (i1 + 1 < k1h.length && k1h[i1 + 1][0] < t1) i1++;
    const a = s15[i15] || none, m = sM[i1] || none, sh = sS[i1] || none, d = m.d;
    const align = d && d === a.d && d === s5[i].d ? d : 0;
    const base = d > 0 ? a.lo : d < 0 ? a.hi : null;
    const sl = base == null || atr[i] == null ? null : base - d * p.slAtr * atr[i];
    const risk = sl == null ? null : d * (c - sl), riskPct = risk == null ? null : (risk / c) * 100;
    const valid = risk > 0 && riskPct >= p.minRisk && riskPct <= p.maxRisk;
    if (pos) {
      const hitSl = pos.d > 0 ? l <= pos.sl : h >= pos.sl, hitTp = pos.d > 0 ? h >= pos.tp : l <= pos.tp;
      if (hitSl || hitTp) { trades.push({ ...pos, i1: i, t1: t + 3e5, win: !hitSl }); pos = null; }
    } else if (align && align !== prev && valid) {
      pos = { d, i0: i, t0: t + 3e5, entry: c, sl, tp: c + d * p.rr * risk, riskPct };
    }
    prev = align;
    now = { main: d, m15: a.d, m5: s5[i].d, short1h: sh.d, align, sl, risk, riskPct, valid };
  }
  return { pos, trades, now };
}

// Teknik Analiz sayfası için: ta.js `plan` ile aynı alanlar + MTF durumu. px = canlı fiyat.
function analyse(k5, k15, k1h, px, p = P) {
  const { pos, trades, now } = simulate(k5, k15, k1h, p);
  const n = k5.length, ad = (d) => (d > 0 ? 'LONG' : 'SHORT');
  const out = { main: now.main, m15: now.m15, m5: now.m5, short1h: now.short1h, state: 'BEKLE', zone: null,
    plan: { dir: 0, setup: '', score: 0, m: { dir: 0, setup: 'MTF modunda ayna yok', score: 0 } },
    last: trades.length ? (trades[trades.length - 1].win ? 'TP' : 'SL') : null };
  // sinyalden sonra canlı fiyat SL/TP'yi geçtiyse artık açık sayma
  const live = pos && pos.d * (px - pos.sl) > 0 && pos.d * (pos.tp - px) > 0;
  if (live) {
    const rrNow = (pos.tp - px) / (px - pos.sl), ok = now.align === pos.d && rrNow >= p.rr - 0.01, age = n - 1 - pos.i0;
    out.state = ok ? 'GİRİLEBİLİR' : 'KAÇTI';
    out.rrNow = Math.round(rrNow * 100) / 100;
    Object.assign(out.plan, { dir: pos.d, entry: pos.entry, stop: pos.sl, tp: pos.tp, case: 'mtf', from: pos.i0, at: pos.t0,
      score: Math.round((ok ? 3 * Math.max(0.2, 1 - age / 48) : 0.1) * 100) / 100,
      setup: `MTF ${ad(pos.d)} · ${out.state} (${age * 5} dk önce): 1H ana trend + 15m + 5m aynı yönde; SL 15m swing, TP ${p.rr}R` });
    return out;
  }
  if (!now.main) out.state = 'YÖN YOK';
  else if (now.risk == null) out.state = 'BEKLE';
  else if (now.main * (px - now.sl) <= 0) out.state = 'BOZULDU';
  else {
    // SL mesafesinin %min–%max sınırına uyduğu fiyat aralığı (turuncu bölge)
    const a = now.sl / (1 - (now.main * p.minRisk) / 100), b = now.sl / (1 - (now.main * p.maxRisk) / 100);
    out.zone = { top: Math.max(a, b), bot: Math.min(a, b) };
  }
  const y = (d) => (d > 0 ? 'yukarı' : d < 0 ? 'aşağı' : 'belirsiz');
  out.plan.setup = `MTF ${out.state}: 1H ana trend ${y(now.main)}, 15m ${y(now.m15)}, 5m ${y(now.m5)}`;
  return out;
}

module.exports = { P, simulate, analyse, structure, pivot, atrSeries };
