// Forward test (Ali, 14 Dec: "al."): the two-line retail MIRROR setup T2M-r2bnc-atr15 runs out-of-sample on live data as a
// separate shadow book. bt (Aug–Nov, 66 coins): n 157, PF 1.56 (IS 1.54 / OOS 1.62), PF0 1.71 — the best line setup so far.
// Since 27 Dec it also owns the wallet (engine CFG.walletFwd): every forward entry is mirrored into pos.json by openWallet()
// and from there the engine runs exits, funding and the wallet kill rule (30 / PF 1.1). The forward book itself is unchanged.
// It is not a lab strategy. Its own kill: 50 closed trades with PF < 1.2 → no new entries (open ones run out).
// Paper only, like everything here.
//
// Same rules as bt/backtest.js so live and bt stay comparable:
//   universe   = top 10 USDT perps by |ch24| with ≥ 50 M quote volume (the engine's mover list, market.json)
//   signal     = src/twoline.js on 120 completed 1h bars + 96 completed 15m bars, checked only on the first run after a
//                15m close; r2bnc = bar touched the long 1h trend line and closed back in the trend direction → trade the
//                OPPOSITE side (mirror)
//   exit       = EXITS.atr15: SL 1.5 × ATR1h (1.5–15 %), TP 1.5 × SL, max 8 h; noise gate; 4 h cooldown per coin
//   size/costs = 6 USDT notional, 0.05 % fee + 0.05 % slippage per side, funding 0 (as in bt)
// Exits are replayed on 1m candles with the engine's replay() (same-candle SL+TP = SL).
const bn = require('./binance');
const db = require('./store');
const { exitFor, noiseOk } = require('./strategies');
const { twoLine } = require('./twoline');
const { _test: E, notionalFor, CFG: EC } = require('./engine');

const ID = 'T2M-r2bnc-atr15';
const DESC = 'AYNA · iki çizgi: 15 dk mum 1s uzun trend çizgisine değip trend yönünde kapandı (retail bounce) → ters yöne gir; çıkış atr15';
const EXIT = { sl_atr_k: 1.5, sl_min: 1.5, sl_max: 15, tp_mult: 1.5, max_hold_h: 8 }; // = bt/candidates.js EXITS.atr15
const CFG = { fee: 0.0005, slip: 0.0005, notional: 6, cooldownH: 4, killN: 50, killPF: 1.2, mmr: 0.005, liqBuffer: 0.002, maxLev: 20 };
const BT = { n: 157, pf: 1.56, isPf: 1.54, oosPf: 1.62, pf0: 1.71, range: 'Ağu–Kas 2026, 66 coin' };
const H = 3.6e6, MIN = 6e4;
const rd = (x, d = 4) => (x == null || !isFinite(x) ? x : Math.round(x * 10 ** d) / 10 ** d);
const num = (k) => [k[0], +k[1], +k[2], +k[3], +k[4]];

function stats(ts) {
  const w = ts.filter((t) => t.net > 0).reduce((a, t) => a + t.net, 0), l = -ts.filter((t) => t.net <= 0).reduce((a, t) => a + t.net, 0);
  return { n: ts.length, net: rd(w - l), pf: l > 0 ? rd(w / l, 2) : w > 0 ? 99 : 0, wr: ts.length ? rd(ts.filter((t) => t.net > 0).length / ts.length, 2) : 0, ev: ts.length ? rd((w - l) / ts.length) : 0 };
}

function settle(p, x) {
  const px = x.price * (1 - p.dir * CFG.slip);
  const feeOut = p.qty * px * CFG.fee;
  const liq = x.reason === 'LİKİDASYON';
  const net = liq ? -p.notional / p.lev - p.feeIn : p.qty * (px - p.entry) * p.dir - p.feeIn - feeOut;
  const t = { id: p.id, strategy: ID, symbol: p.symbol, side: p.side, lev: p.lev, openedAt: p.openedAt, closedAt: x.ts, holdMin: Math.round((x.ts - p.openedAt) / MIN),
    entry: rd(p.entry, 8), exit: rd(px, 8), sl: rd(p.sl, 8), tp: rd(p.tp, 8), sl_pct: p.sl_pct, tp_pct: p.tp_pct, notional: p.notional,
    net: rd(net), exitReason: x.reason, mfe: rd(p.mfe, 2), mae: rd(p.mae, 2), sig: p.sig, fwd: true };
  db.append('ftrades.jsonl', t);
  return t;
}

async function klinesSince(sym, start, now) {
  const out = [];
  let t = Math.ceil(start / MIN) * MIN;
  while (t < now - MIN) {
    const b = await bn.klines(sym, '1m', { startTime: t, limit: 1500 });
    if (!b.length) break;
    out.push(...b);
    t = b[b.length - 1][0] + MIN;
    if (b.length < 1500) break;
  }
  return out;
}

// Wallet copy of a forward entry: engine sizing (base notional, loss cap), max positions and one position per coin.
function openWallet(p) {
  const s = db.read('state.json', null), pos = db.read('pos.json', []);
  if (!s || s.active !== ID || pos.length >= EC.maxOpen || pos.some((x) => x.symbol === p.symbol)) return null;
  const equity = s.wallet + pos.reduce((a, x) => a + x.qty * (x.last - x.entry) * x.dir, 0);
  const notional = Math.min(notionalFor(s, equity), EC.maxLossUsd / (p.sl_pct / 100 + 2 * (EC.fee + EC.slip)));
  const w = { ...p, id: `W${p.id}`, notional, qty: notional / p.entry, margin: notional / p.lev, feeIn: notional * EC.fee, funding: 0,
    fundingCheckedTs: p.openedAt, supports: [ID], reason: `${ID}: ${DESC} · ATR1h ${p.sig.atr1h} %` };
  db.write('pos.json', [...pos, w]);
  s.lastRealOpen = p.openedAt;
  db.write('state.json', s);
  db.append('runs.jsonl', { t: new Date(p.openedAt).toISOString(), active: ID, wallet: rd(s.wallet), closed: [], opened: [`${p.symbol} ${p.side} ${p.lev}x SL ${p.sl_pct}% TP ${p.tp_pct}%`],
    open: pos.length + 1, shadowOpen: db.read('spos.json', []).length, movers: (db.read('market.json', {}).market || []).length, full: false, changed: true });
  return w;
}

async function run(now = Date.now()) {
  const st = db.read('fstate.json', null) || { id: ID, start: now, status: 'çalışıyor' };
  const out = { closed: [], opened: [], checked: 0 };
  // 1) exits on 1m candles
  const keep = [];
  for (const p of db.read('fpos.json', [])) {
    let x = null;
    try { x = E.replay(p, await klinesSince(p.symbol, p.checkedTs, now), now); } catch (e) { out.err = e.message; }
    if (x) out.closed.push(settle(p, x)); else keep.push(p);
  }
  // 2) own kill rule on the closed forward record
  const all = db.lines('ftrades.jsonl');
  const s = stats(all);
  if (st.status === 'çalışıyor' && s.n >= CFG.killN && s.pf < CFG.killPF) Object.assign(st, { status: 'durdu', killedAt: now, why: `${s.n} ileri test işleminde PF ${s.pf} < ${CFG.killPF}` });
  // 3) entries: only on the first 5-min run after a 15m close (bt checks right after the close; entry ≈ open of the new bar)
  if (st.status === 'çalışıyor' && new Date(now).getUTCMinutes() % 15 < 5) {
    const cd = db.read('fcooldown.json', {});
    const movers = (db.read('market.json', {}).market || []).map((m) => m.s);
    for (const sym of movers) {
      if (keep.some((p) => p.symbol === sym) || (cd[sym] && now - cd[sym] < CFG.cooldownH * H)) continue;
      try {
        const [k1, k15] = await Promise.all([bn.klines(sym, '1h', { limit: 121 }), bn.klines(sym, '15m', { limit: 97 })]);
        const h1 = k1.slice(0, -1).map(num), m15 = k15.slice(0, -1).map(num);
        out.checked++;
        if (h1.length < 120 || m15.length < 96) continue;
        const r = twoLine(h1, m15);
        if (!r || !r.r2bnc) continue;
        const dir = -r.r2bnc; // mirror: trade against the retail bounce
        let tr = 0;
        for (let i = h1.length - 14; i < h1.length; i++) tr += Math.max(h1[i][2] - h1[i][3], Math.abs(h1[i][2] - h1[i - 1][4]), Math.abs(h1[i][3] - h1[i - 1][4])) / h1[i - 1][4];
        const atr1h = rd((tr / 14) * 100, 2), ex = exitFor(EXIT, atr1h);
        if (!noiseOk(ex, atr1h)) continue;
        const last = +k15[k15.length - 1][4], entry = last * (1 + dir * CFG.slip);
        const lev = Math.max(1, Math.min(CFG.maxLev, Math.floor(1 / (ex.sl_pct / 100 + CFG.mmr + CFG.liqBuffer))));
        st.seq = (st.seq || 0) + 1;
        const p = { id: `F${new Date(now).toISOString().slice(0, 13)}_${st.seq}`, strategy: ID, symbol: sym, side: dir === 1 ? 'LONG' : 'SHORT', dir, lev,
          entry, qty: CFG.notional / entry, notional: CFG.notional, feeIn: CFG.notional * CFG.fee, sl_pct: ex.sl_pct, tp_pct: ex.tp_pct,
          sl: entry * (1 - (dir * ex.sl_pct) / 100), tp: entry * (1 + (dir * ex.tp_pct) / 100), liq: entry * (1 - dir * (1 / lev - CFG.mmr)),
          openedAt: now, checkedTs: now, maxHoldMs: ex.max_hold_h * H, mfe: 0, mae: 0, last: entry,
          sig: { lt: r.lt, dL: rd(r.dL, 2), dS: rd(r.dS, 2), atr1h } };
        keep.push(p); out.opened.push(`${sym} ${p.side} SL ${ex.sl_pct}% TP ${ex.tp_pct}%`);
        cd[sym] = now;
        if (openWallet(p)) out.wallet = (out.wallet || 0) + 1;
      } catch (e) { out.err = `${sym}: ${e.message}`; }
    }
    db.write('fcooldown.json', cd);
  }
  db.write('fpos.json', keep);
  db.write('fstate.json', st);
  if (out.closed.length || out.opened.length) db.append('fruns.jsonl', { t: new Date(now).toISOString(), opened: out.opened, closed: out.closed.map((t) => `${t.symbol} ${t.side} ${t.exitReason} ${t.net}`) });
  return { ...out, closed: out.closed.length, open: keep.length, status: st.status };
}

// Dashboard block (data.json `fwd`).
function summary(now = Date.now()) {
  const st = db.read('fstate.json', null);
  if (!st) return null;
  const tr = db.lines('ftrades.jsonl').sort((a, b) => a.closedAt - b.closedAt);
  const side = (sd) => stats(tr.filter((t) => t.side === sd));
  return { id: ID, desc: DESC, start: st.start, status: st.status, killedAt: st.killedAt || null, why: st.why || null,
    kill: { n: CFG.killN, pf: CFG.killPF }, bt: BT, stats: stats(tr), long: side('LONG'), short: side('SHORT'),
    open: db.read('fpos.json', []).map((p) => ({ id: p.id, sym: p.symbol, side: p.side, entry: rd(p.entry, 8), last: rd(p.last, 8), sl: rd(p.sl, 8), tp: rd(p.tp, 8),
      sl_pct: p.sl_pct, tp_pct: p.tp_pct, openedAt: p.openedAt, upnl: rd(p.qty * (p.last - p.entry) * p.dir - p.feeIn), age_h: rd((now - p.openedAt) / H, 1) })),
    trades: tr.slice(-200) };
}

module.exports = { run, summary, ID, CFG, BT };
