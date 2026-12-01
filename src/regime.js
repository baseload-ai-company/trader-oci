// BTC market regime features from completed 1h klines (oldest first, ≥ 200 bars). Used by the offline regime study
// (bt/regime.js) and, if it passes, by the live selector. Fields:
//   ch24 ch72 (% BTC move), er48 (Kaufman efficiency ratio over 48 h: |net move| / path length, 0 = chop, 1 = straight line),
//   adx4h (ADX14 on 4h bars built from the 1h bars), atr1h (% BTC ATR14 on 1h).
function adx(bars, n = 14) {
  if (bars.length < 2 * n + 2) return null;
  let tr = 0, pdm = 0, mdm = 0, dx = [], a = null;
  for (let i = 1; i < bars.length; i++) {
    const [h, l] = bars[i], [ph, pl, pc] = bars[i - 1];
    const t = Math.max(h - l, Math.abs(h - pc), Math.abs(l - pc));
    const up = h - ph, dn = pl - l;
    const p = up > dn && up > 0 ? up : 0, m = dn > up && dn > 0 ? dn : 0;
    if (i <= n) { tr += t; pdm += p; mdm += m; if (i < n) continue; }
    else { tr = tr - tr / n + t; pdm = pdm - pdm / n + p; mdm = mdm - mdm / n + m; }
    const pdi = (100 * pdm) / tr, mdi = (100 * mdm) / tr;
    dx.push(pdi + mdi ? (100 * Math.abs(pdi - mdi)) / (pdi + mdi) : 0);
    if (dx.length === n) a = dx.reduce((x, y) => x + y, 0) / n;
    else if (dx.length > n) a = (a * (n - 1) + dx[dx.length - 1]) / n;
  }
  return a;
}

function features(k1h) {
  const n = k1h.length;
  if (n < 200) return null;
  const c = k1h.map((x) => +x[4]);
  const r = (x) => Math.round(x * 100) / 100;
  let path = 0;
  for (let i = n - 48; i < n; i++) path += Math.abs(c[i] - c[i - 1]);
  let tr = 0;
  for (let i = n - 14; i < n; i++) { const h = +k1h[i][2], l = +k1h[i][3], pc = c[i - 1]; tr += Math.max(h - l, Math.abs(h - pc), Math.abs(l - pc)) / pc; }
  // 4h bars aligned to UTC 00/04/08…: [high, low, close]
  const b4 = [];
  for (let i = 0; i < n; i++) {
    if (new Date(+k1h[i][0]).getUTCHours() % 4 !== 0 || i + 4 > n) continue;
    const s = k1h.slice(i, i + 4);
    b4.push([Math.max(...s.map((x) => +x[2])), Math.min(...s.map((x) => +x[3])), +s[3][4]]);
  }
  const a = adx(b4);
  return {
    ch24: r((c[n - 1] / c[n - 25] - 1) * 100), ch72: r((c[n - 1] / c[n - 73] - 1) * 100),
    er48: r(path ? Math.abs(c[n - 1] - c[n - 49]) / path : 0), adx4h: a == null ? null : r(a), atr1h: r((tr / 14) * 100),
  };
}

module.exports = { features, adx };
