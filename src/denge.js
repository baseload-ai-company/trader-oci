// Denge kutusu (Ali, 28 Ara 2026) — TradingView "MTF Ana Trend Takibi v12" göstergesindeki kutu kuralının aynısı.
//   denge = son 200 mumun (tepe + dip) / 2'si. Kapanış üstündeyse son yükselen, altındaysa son düşen bacak (swing 20) seçilir.
//   kırmızı kutu = bacağın uçları, yeşil kutu = 1:1 devamı. TP = yeşilin ucu, SL = denge.
//   yapı bozuk = bacaktan sonraki son dip (short: son tepe) kapanışla kırıldı, hedef zaten görüldü ya da denge bacağın dışında.
//   geri çekilme (bacaktan sonraki zıt swing) onaylanmadan bacak bitmiş sayılmaz: uzayabilir, kırılım aranmaz.
//   15m kapanışı bacağın ucunu aşınca kutu, TP ve SL sabitlenir; SL ya da TP görülünce bacak biter.
//   kilitliyken aynı yönde daha yeni, geri çekilmesi onaylı ve geçerli bir bacak oluşursa kutu ona geçer.
// Yalnız kapanmış 5m mumlar. Mum: [t, o, h, l, c]. Yalnız analiz: kasa ve laboratuvar etkilenmez.
const { pivot } = require('./mtf');
const WIN = 200, LEG = 20, M15 = 9e5, MIN_RR = 1.5; // MIN_RR: kırılımdan sonra canlı R:R bunun altındaysa KAÇTI (align.js ile aynı sınır)

function walk(k5) {
  let pts = [], dead = [], s = null, lock = false;
  k5.forEach(([t, , h, l, c], i) => {
    for (const d of [1, -1]) {
      const j = i - LEG;
      if (!pivot(k5, j, LEG, d > 0)) continue;
      const p = { i: j, v: k5[j][d > 0 ? 2 : 3], d }, q = pts[pts.length - 1];
      if (!q || q.d !== d) pts.push(p); else if (d * (p.v - q.v) > 0) pts[pts.length - 1] = p;
      if (pts.length > 10) pts.shift();
    }
    if (lock && (s.dir > 0 ? l <= s.sl || h >= s.tp : h >= s.sl || l <= s.tp)) { dead.push(s.i2); lock = false; }
    if (i < WIN - 1) return;
    let hi = -Infinity, lo = Infinity;
    for (let q = i - WIN + 1; q <= i; q++) { hi = Math.max(hi, k5[q][2]); lo = Math.min(lo, k5[q][3]); }
    const mid = +((hi + lo) / 2).toPrecision(12), dir = Math.sign(c - mid);
    if (lock) {
      let y = -1; pts.forEach((p, k) => { if (k && p.d === s.dir) y = k; });
      if (y < 1 || y >= pts.length - 1 || pts[y].i <= s.i2) return;
      const a = pts[y - 1].v, b = pts[y].v, tp = +(2 * b - a).toPrecision(12);
      if (!(mid > Math.min(a, b) && mid < Math.max(a, b) && s.dir * (c - tp) < 0 && tp > 0)) return;
      lock = false;
    }
    s = null;
    let e = -1; pts.forEach((p, k) => { if (k && p.d === dir) e = k; });
    if (!dir || e < 1) return;
    const a = pts[e - 1], b = pts[e], n = pts[e + 1], tp = +(2 * b.v - a.v).toPrecision(12);
    if ((dir * (c - tp) >= 0 || (n && dir * (c - n.v) < 0)) && !dead.includes(b.i)) dead.push(b.i);
    if (dead.length > 30) dead.shift();
    const bad = dead.includes(b.i) || !(mid > Math.min(a.v, b.v) && mid < Math.max(a.v, b.v)) || tp <= 0;
    s = { dir, i1: a.i, p1: a.v, i2: b.i, p2: b.v, tp, sl: mid, bad, pb: !!n };
    if (!bad && n && (t + 3e5) % M15 === 0 && dir * (c - b.v) > 0) { lock = true; s.at = t + 3e5; }
  });
  return s && { ...s, lock };
}

// Sayfa için: durum + canlı fiyata göre mesafe ve R:R. lv = oluşan mum.
function live(k5, lv) {
  const s = walk(k5); if (!s) return null;
  const px = lv[4], d = s.dir, hit = d > 0 ? lv[3] <= s.sl || lv[2] >= s.tp : lv[2] >= s.sl || lv[3] <= s.tp;
  const entry = s.lock ? px : s.p2, rr = (d * (s.tp - entry)) / (d * (entry - s.sl));
  const state = s.bad || hit ? 'BOZUK' : !s.lock ? 'BEKLE' : rr >= MIN_RR ? 'KIRILDI' : 'KAÇTI';
  return { dir: d, state, pb: s.pb, i1: s.i1, p1: s.p1, i2: s.i2, p2: s.p2, tp: s.tp, sl: s.sl, at: s.at || null, entry,
    rr: hit ? null : rr, dist: ((d * (s.p2 - px)) / px) * 100, slPct: (Math.abs(entry - s.sl) / entry) * 100, tpPct: (Math.abs(s.tp - entry) / entry) * 100 };
}
module.exports = { walk, live };
