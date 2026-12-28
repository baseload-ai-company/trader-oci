// Denge kutusu (Ali, 28 Ara 2026) — TradingView "MTF Ana Trend Takibi v13" göstergesindeki kutu kuralının aynısı.
//   denge = son 200 mumun (tepe + dip) / 2'si. Kapanış üstündeyse son yükselen, altındaysa son düşen TAMAMLANMIŞ bacak (swing 20,
//   sonrasındaki geri çekilme swing'i onaylı). kırmızı kutu = bacağın uçları, yeşil = 1:1 devamı. TP = yeşilin ucu, SL = o anki denge.
//   yapı bozuk = bacaktan sonraki dip (short: tepe) kapanışla kırıldı, hedef görüldü ya da denge bacağın dışında.
// Burada KİLİT YOK: Ali girişte anın resmini alır. Kâğıt işlem (align-fwd.js) ise açıldığı andaki TP/SL'yi kapanana kadar korur.
// Yapı yalnız kapanmış 5m mumlardan. Mum: [t, o, h, l, c]. Kasa ve laboratuvar etkilenmez.
const { pivot } = require('./mtf');
const WIN = 200, LEG = 20, MIN_RR = 1.5, MIN_SL = 1.5; // canlı R:R ve SL mesafesi (%) alt sınırı: align.js ile aynı

const mid = (b) => +((Math.max(...b.map((x) => x[2])) + Math.min(...b.map((x) => x[3]))) / 2).toPrecision(12);

function walk(k5) {
  const pts = [], dead = []; let s = null;
  k5.forEach(([, , h, l, c], i) => {
    for (const d of [1, -1]) {
      const j = i - LEG;
      if (!pivot(k5, j, LEG, d > 0)) continue;
      const p = { i: j, v: k5[j][d > 0 ? 2 : 3], d }, q = pts[pts.length - 1];
      if (!q || q.d !== d) pts.push(p); else if (d * (p.v - q.v) > 0) pts[pts.length - 1] = p;
      if (pts.length > 10) pts.shift();
    }
    s = null;
    if (i < WIN - 1) return;
    const m = mid(k5.slice(i - WIN + 1, i + 1)), dir = Math.sign(c - m);
    let e = -1; for (let k = 1; k < pts.length - 1; k++) if (pts[k].d === dir) e = k;
    if (!dir || e < 1) return;
    const a = pts[e - 1], b = pts[e], n = pts[e + 1], tp = +(2 * b.v - a.v).toPrecision(12);
    if (((dir > 0 ? h >= tp : l <= tp) || dir * (c - n.v) < 0) && !dead.includes(b.i)) dead.push(b.i);
    if (dead.length > 30) dead.shift();
    s = { dir, i1: a.i, p1: a.v, i2: b.i, p2: b.v, tp, sl: m, bad: dead.includes(b.i) || m <= Math.min(a.v, b.v) || m >= Math.max(a.v, b.v) || tp <= 0 };
  });
  return s;
}

// Sayfa ve kâğıt işlem: giriş = canlı fiyat, SL = oluşan mum dahil denge. brk = fiyat bacağın ucunu geçti mi.
function live(k5, lv) {
  const s = walk(k5); if (!s) return null;
  const px = lv[4], d = s.dir, sl = mid([...k5.slice(1 - WIN), lv]), risk = d * (px - sl), hit = d > 0 ? lv[2] >= s.tp : lv[3] <= s.tp;
  const rr = risk > 0 ? (d * (s.tp - px)) / risk : null, slPct = (Math.abs(px - sl) / px) * 100, bad = s.bad || hit || !(risk > 0);
  const state = bad ? 'BOZUK' : rr < MIN_RR ? 'KAÇTI' : slPct < MIN_SL ? 'SL DAR' : 'GİRİLEBİLİR';
  return { dir: d, state, ok: state === 'GİRİLEBİLİR', brk: d * (px - s.p2) > 0, i1: s.i1, p1: s.p1, i2: s.i2, p2: s.p2, entry: px, stop: sl, tp: s.tp,
    rr, dist: ((d * (s.p2 - px)) / px) * 100, slPct, tpPct: (Math.abs(s.tp - px) / px) * 100 };
}
module.exports = { walk, live };
