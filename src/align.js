// "Hizalanma girişi" (Ali, 27 Ara 2026): kısa 1H yapı (swing 5) yönü referans; 15m (swing 10) ve 5m (swing 5) aynı yönde.
//   giriş = üçünün birden hizalandığı 5m mumun kapanışı (bir önceki 5m mumda hizalı değillerdi → olay son 5 dakikada oldu)
//   SL    = son onaylı 15m dibi/tepesi ∓ 0.2 × ATR14(5m) (mtf.js ile aynı)
//   TP    = yön tarafındaki en yakın kırılmamış 1H swing tepesi/dibi; yoksa 1.5R (tgt = false)
//   girilebilir (ok) = SL ≥ %1.5 ve RRR ≥ 1.5. bt/out/align.md (66 coin, Ağu–Kas): n 2264, PF 1.07, her ay > 1; SL %0.5–1.5 ile PF 0.79
//   sıra  = RRR (TP mesafesi / SL mesafesi) büyükten küçüğe
// Yalnız kapanmış mumlar (repaint yok); 15m/1H okuması mtf.simulate ile aynı. Mum: [t, o, h, l, c].
const mtf = require('./mtf');
const P = mtf.P, M15 = 9e5, H1 = 3.6e6, KEEP = 494, MIN_SL = 1.5, MIN_RR = 1.5; // canlıda çekilen 1H geçmişi kadar

// Her kapanmış 5m mum için: { d: hizalı yön | 0, isNew, sl, up: en yakın üst hedef, dn: en yakın alt hedef }
function states(k5, k15, k1h, p = P) {
  const s5 = mtf.structure(k5, p.len5), s15 = mtf.structure(k15, p.len15), sS = mtf.structure(k1h, p.lenShort), atr = mtf.atrSeries(k5, p.atr);
  let i15 = -1, i1 = -1, prev = null, hs = [], ls = [];
  return k5.map(([t, , h, l], i) => {
    const t15 = Math.floor(t / M15) * M15, t1 = Math.floor(t / H1) * H1;
    while (i15 + 1 < k15.length && k15[i15 + 1][0] < t15) i15++;
    while (i1 + 1 < k1h.length && k1h[i1 + 1][0] < t1) {
      i1++;
      const b = k1h[i1], j = i1 - p.lenShort;
      hs = hs.filter((x) => x.v > b[2] && i1 - x.j <= KEEP); ls = ls.filter((x) => x.v < b[3] && i1 - x.j <= KEEP);
      if (mtf.pivot(k1h, j, p.lenShort, true)) hs.push({ j, v: k1h[j][2] });
      if (mtf.pivot(k1h, j, p.lenShort, false)) ls.push({ j, v: k1h[j][3] });
    }
    hs = hs.filter((x) => x.v > h); ls = ls.filter((x) => x.v < l);
    const a = s15[i15], m = sS[i1], d = a && m && m.d && m.d === a.d && m.d === s5[i].d ? m.d : 0;
    const base = d > 0 ? a.lo : d < 0 ? a.hi : null, isNew = d !== 0 && prev !== null && prev !== d;
    prev = d;
    return { d, isNew, sl: base == null || atr[i] == null ? null : base - d * p.slAtr * atr[i],
      up: hs.length ? Math.min(...hs.map((x) => x.v)) : null, dn: ls.length ? Math.max(...ls.map((x) => x.v)) : null };
  });
}

function planOf(s, px, p = P) {
  if (!s.isNew || s.sl == null) return null;
  const risk = s.d * (px - s.sl);
  if (!(risk > 0)) return null;
  const lvl = s.d > 0 ? s.up : s.dn, tgt = lvl != null && s.d * (lvl - px) > 0, tp = tgt ? lvl : px + s.d * p.rr * risk, slPct = (risk / px) * 100;
  return { dir: s.d, entry: px, stop: s.sl, tp, tgt, rr: (s.d * (tp - px)) / risk, slPct, tpPct: ((s.d * (tp - px)) / px) * 100, ok: tp > 0 && slPct >= MIN_SL && (s.d * (tp - px)) / risk >= MIN_RR };
}

// Teknik Analiz sayfası: son kapanmış 5m mumda hizalandıysa plan (giriş = canlı fiyat), yoksa null. lv = oluşan mum.
function live(k5, k15, k1h, lv, p = P) {
  const s = states(k5, k15, k1h, p).pop(), r = planOf(s, lv[4], p);
  if (!r || (r.dir > 0 ? lv[3] <= r.stop || lv[2] >= r.tp : lv[2] >= r.stop || lv[3] <= r.tp)) return null;
  return { ...r, at: k5[k5.length - 1][0] + 3e5 };
}
module.exports = { states, planOf, live };
