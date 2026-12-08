// Hourly whole-market breadth series rebuilt from 1h klines: at each hour boundary T, 24 h change of every symbol
// (close of the candle ending at T vs the one ending at T-24h). Output: [{t, n, up, med, nL, upL, medL, btc}]. up = % up.
const fs = require('fs'), path = require('path');
const dir = process.argv[2], out = process.argv[3];
const H = 3.6e6, close = new Map(), qv = new Map();
for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.csv'))) {
  const sym = f.split('-')[0];
  if (!close.has(sym)) { close.set(sym, new Map()); qv.set(sym, new Map()); }
  for (const line of fs.readFileSync(path.join(dir, f), 'utf8').split('\n')) {
    const c = line.split(','); if (!/^\d+$/.test(c[0])) continue;
    const ct = +c[0] + H; close.get(sym).set(ct, +c[4]); qv.get(sym).set(ct, +c[7]);
  }
}
const ts = [...new Set([...close.values()].flatMap((m) => [...m.keys()]))].sort((a, b) => a - b);
const r = (x, d = 2) => Math.round(x * 10 ** d) / 10 ** d;
const agg = (a) => { a.sort((x, y) => x - y); return a.length ? { n: a.length, up: r((a.filter((x) => x > 0).length / a.length) * 100, 1), med: r(a[Math.floor(a.length / 2)]) } : { n: 0 }; };
const rows = [];
for (const t of ts) {
  const all = [], liq = []; let btc = null;
  for (const [s, m] of close) {
    const a = m.get(t), b = m.get(t - 24 * H); if (!a || !b) continue;
    const ch = (a / b - 1) * 100; all.push(ch);
    let v = 0; for (let k = 0; k < 24; k++) v += qv.get(s).get(t - k * H) || 0;
    if (v >= 50e6) liq.push(ch);
    if (s === 'BTCUSDT') btc = r(ch);
  }
  if (all.length < 50) continue;
  const A = agg(all), L = agg(liq);
  rows.push({ t, n: A.n, up: A.up, med: A.med, nL: L.n, upL: L.up, medL: L.med, btc });
}
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify(rows));
console.log(rows.length, 'hours', new Date(rows[0].t).toISOString(), new Date(rows.at(-1).t).toISOString());
