// Hizalanma girişinin kâğıt işlemleri (Ali, 27 Ara: "giriş yapalım"): src/align.js girilebilir sinyallerini RRR sırasıyla açar.
// Kasaya dokunmaz. 6 USDT büyüklük, coin başına 1, en fazla 10 pozisyon; SL/TP değişmez, süre sınırı yok (bt ile aynı).
const bn = require('./binance');
const db = require('./store');
const { _test: E } = require('./engine');
const COST = 0.0005, N = 6, MAX = 10, MIN = 6e4;
const rd = (x, d = 4) => Math.round(x * 10 ** d) / 10 ** d;

async function since(sym, start, now) {
  const out = []; let t = Math.ceil(start / MIN) * MIN;
  while (t < now - MIN) { const b = await bn.klines(sym, '1m', { startTime: t, limit: 1500 }); if (!b.length) break; out.push(...b); t = b[b.length - 1][0] + MIN; if (b.length < 1500) break; }
  return out;
}

async function run(coins, now = Date.now()) {
  const keep = [];
  for (const p of db.read('apos.json', [])) {
    let x = null;
    try { x = E.replay(p, await since(p.symbol, p.checkedTs, now), now); } catch (e) { /* sonraki koşuda tekrar */ }
    if (!x) { keep.push(p); continue; }
    const px = x.price * (1 - p.dir * COST), net = p.qty * (px - p.entry) * p.dir - N * COST - p.qty * px * COST;
    db.append('atrades.jsonl', { symbol: p.symbol, side: p.side, openedAt: p.openedAt, closedAt: x.ts, entry: p.entry, exit: px, sl: p.sl, tp: p.tp, rr: p.rr, net: rd(net), exitReason: x.reason });
  }
  const sig = coins.filter((c) => c.align && c.align.ok).sort((a, b) => b.align.rr - a.align.rr);
  for (const { sym, align: a } of sig) {
    if (keep.length >= MAX) break;
    if (keep.some((p) => p.symbol === sym)) continue;
    const entry = a.entry * (1 + a.dir * COST);
    keep.push({ symbol: sym, side: a.dir > 0 ? 'LONG' : 'SHORT', dir: a.dir, entry, qty: N / entry, sl: a.stop, tp: a.tp, rr: a.rr, liq: a.dir > 0 ? 0 : 1e15,
      openedAt: now, checkedTs: now, maxHoldMs: 1e13, mfe: 0, mae: 0, last: entry });
  }
  db.write('apos.json', keep);
  const t = db.lines('atrades.jsonl'), w = t.filter((x) => x.net > 0).reduce((q, x) => q + x.net, 0), l = -t.filter((x) => x.net <= 0).reduce((q, x) => q + x.net, 0);
  return { n: t.length, net: rd(w - l), pf: l ? rd(w / l, 2) : w ? 99 : 0, open: keep.map((p) => ({ sym: p.symbol, side: p.side, entry: p.entry, sl: p.sl, tp: p.tp, rr: p.rr, openedAt: p.openedAt })), trades: t.slice(-50) };
}
module.exports = { run };
