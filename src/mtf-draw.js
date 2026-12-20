// MTF Trend çizim verisi: TradingView "MTF Ana Trend Takibi v8" ekranındaki çizgiler. Sinyale etkisi yok, mtf.js değişmez.
// i = k5 indeksi (son kapanmış mum = k5.length - 1, canlı mum = k5.length). live = [t, o, h, l, c]
const { pivot } = require('./mtf');
const D = { win: 200, band: 60, bandPct: 1.2, leg: 20, choch: 5, swing15: 10, panel: 16, zoneAtr: 1.5 };

// son onaylı swing tepe/dip (mum indeksiyle) ve yön değişimleri
function walk(b, len) {
  let hi = null, lo = null, d = 0; const flips = [];
  b.forEach((x, i) => {
    const j = i - len;
    if (pivot(b, j, len, true)) hi = { i: j, v: b[j][2] };
    if (pivot(b, j, len, false)) lo = { i: j, v: b[j][3] };
    const nd = hi && x[4] > hi.v ? 1 : lo && x[4] < lo.v ? -1 : d;
    if (nd !== d && d) { const p = nd > 0 ? hi : lo; flips.push({ d: nd, lvl: p.v, i0: p.i, i1: i }); }
    d = nd;
  });
  return { hi, lo, flips };
}

function draw(k5, k15, live, live15, live1h, k1h) {
  const n = k5.length, all = [...k5, live], px = live[4], from = (k) => Math.max(0, all.length - k);
  let hi = null, lo = null;
  for (let i = from(D.win); i < all.length; i++) { if (!hi || all[i][2] >= hi.v) hi = { i, v: all[i][2] }; if (!lo || all[i][3] <= lo.v) lo = { i, v: all[i][3] }; }
  let top = -Infinity, bot = Infinity;
  for (let i = from(D.band); i < all.length; i++) { top = Math.max(top, all[i][2]); bot = Math.min(bot, all[i][3]); }
  const band = ((top - bot) / px) * 100 <= D.bandPct ? { top, bot, i: from(D.band) } : null;
  // ATR14 (Wilder) → bölge kalınlığı
  let a = 0; k5.forEach((x, i) => { const tr = i ? Math.max(x[2] - x[3], Math.abs(x[2] - k5[i - 1][4]), Math.abs(x[3] - k5[i - 1][4])) : x[2] - x[3]; a = i < 14 ? a + tr / 14 : (a * 13 + tr) / 14; });
  // 15m arz / talep: son onaylı 15m tepesi / dibi. Son 15m mumu sinyaldeki gibi bir mum geç okunur.
  const t15 = Math.floor(k5[n - 1][0] / 9e5) * 9e5, w15 = walk(k15.filter((x) => x[0] < t15), D.swing15), at = (p) => Math.round((k15[p.i][0] - k5[0][0]) / 3e5), th = D.zoneAtr * a;
  const supply = w15.hi && px < w15.hi.v ? { top: w15.hi.v, bot: w15.hi.v - th, i: at(w15.hi) } : null;
  const demand = w15.lo && px > w15.lo.v ? { top: w15.lo.v + th, bot: w15.lo.v, i: at(w15.lo) } : null;
  // bacaklar: 20 mumluk swing'ler, aynı tipte art arda gelirse daha uç olan kalır
  const legs = [];
  for (let j = 0; j < n; j++) for (const s of [1, -1]) {
    if (!pivot(k5, j, D.leg, s > 0)) continue;
    const p = { i: j, v: k5[j][s > 0 ? 2 : 3], s }, q = legs[legs.length - 1];
    if (!q || q.s !== s) legs.push(p); else if (s * (p.v - q.v) > 0) legs[legs.length - 1] = p;
  }
  const last = (k, l) => [...k.slice(-(D.panel - 1)), l].map((x) => x.slice(1, 5));
  return { hi, lo, band, supply, demand, legs: legs.slice(-10).map(({ i, v }) => ({ i, v })), choch: walk(k5, D.choch).flips.slice(-6), m15: last(k15, live15), h1: last(k1h, live1h) };
}

module.exports = { draw };
