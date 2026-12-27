// Paper trade engine: positions behave as if opened with real money on Binance USDT-M isolated margin.
// Units: prices USDT, amounts USDT, percentages %. Real book = active strategy (touches wallet); shadow book = every lab
// strategy (never touches the wallet) so strategies can be compared on the same hours.
const bn = require('./binance');
const db = require('./store');
const { STRATEGIES, matches, exitFor, noiseOk } = require('./strategies');

const CFG = {
  fee: 0.0005, // 0.05 % taker per side
  slip: 0.0005, // 0.05 % adverse fill per side
  mmr: 0.005, // maintenance margin rate (public API has no bracket data; conservative default)
  liqBuffer: 0.002, // SL sits at least 0.2 % inside the liquidation distance
  maxLev: 20,
  startWallet: 10,
  baseNotional: 6,
  maxOpen: 10, // Ali: up to 10 parallel positions (21 Nov). 3 sent 24 v2 signals (PF 1.64) to shadow only (27 Nov review)
  minQv: 50e6,
  topN: 10,
  switchMinN: 50, switchPF: 1.3, switchEdge: 0.3, // stable in (4 Dec): a candidate needs 50 shadow trades, EV > 0 all-time AND in both halves
  exitStreak: 3, exitCheckN: 5, exitEvRatio: 0.5, benchH: 24, // fast out: 3 losses in a row, or real EV < 0.5 x shadow EV after 5 trades
  evWindow: 20, evEdge: 0.02, // EV switch rule: last 20 shadow trades, candidate EV must beat active by 0.02 USDT/trade
  evalEveryTrades: 10, // evaluate after every 10 closed trades (real + lab), not on a clock
  backupGapH: 3, backupMinN: 20, backupPF: 1.3, // idle fill (Ali, 2 Dec: "işlemsiz boş geçmesin"): no real entry for 3 h => top lab backup may trade
  killN: 30, killPF: 1.1, // kill rule (Ali, 2 Dec: "trader kendisi yargılasın"): 30 trades with PF < 1.1 => retired for good
  regime: { id: 'L-engup', btcCh24: 1.5 }, // regime slot (Ali, 8 Dec: "dönemsel kârı cebe atıp dönemsel olmayan için ayrı strateji")
  maxLossUsd: 0.5, // loss cap (Ali, 9 Dec: "yap"): notional shrinks so a stop-out costs at most ~0.5 USDT incl. fees/slip.
  // Replay on 141 wallet trades: PF 1.02 -> 1.03, net +0.48 -> +0.60, worst trade -1.21 -> -0.55; 1000 shadow trades PF 1.18 -> 1.21.
  // Wallet gate (19 Dec, Ali: "find the one, make the profit"): off-regime, the wallet (active, switch, kill hand-over,
  // fast exit, idle fill) may only trade a strategy with a 4-month offline-bt edge. bt 4 Aug–30 Nov, 66 coins, 42
  // strategies: only L-sweeptr is PF > 1 in every month on both sides (n 184, PF 1.61; Aug 1.14 / Sep 1.42 / Oct 1.76 /
  // Nov 2.41; long 1.46, short 1.77). Re-run on today's code (bt/out/results.md, 19 Dec): n 158, PF 1.48, IS 1.32, OOS 2.29. The engulf family that held the wallet is PF < 0.9 in bt (L-engvr 0.86, L-engwide
  // 0.89, L-engatr 0.88; shorts 0.58–0.66): its live shadow PF 1.3–2 was luck + selection, and the wallet lost −1.77 USDT
  // 24 Nov–18 Dec (L-engwide alone −3.23, PF 0.47). The regime slot (L-engup, own walk-forward evidence) is unchanged.
  proven: { 'L-sweeptr': { btN: 158, btPF: 1.48 } },
  // A proven strategy is judged on a longer record: lab housekeeping (7 losers, PF < 1) retired L-sweeptr live at shadow
  // n 17 (PF 0.96; a 17-trade bt window is that bad 27 % of the time) and fires in 52 % of random bt starts within 60
  // trades. Kill for proven ids: >= 50 trades, PF < 0.9 (bt: good strategy killed 27 %, losers caught 78 % within 120).
  provenKillN: 50, provenKillPF: 0.9, // revival of retired proven ids: retire.js REVIVED
  // Wallet owner (27 Dec, Ali: "zarardasın"): the forward-tested T2M mirror setup (src/fwd.js) holds the wallet. bt n 157,
  // PF 1.56 (IS 1.54 / OOS 1.62); live forward n 20, PF 1.57, +1.98 USDT. L-sweeptr live: wallet n 5, PF 0.40; shadow n 23,
  // PF 0.77. While set, no lab strategy trades the wallet off-regime. Killed at 30 wallet trades with PF < 1.1 => FLAT. null = old rules.
  walletFwd: 'T2M-r2bnc-atr15',
  lockN: 100, // lock (Ali, 8 Dec: "uygula"): the active strategy stays until 100 wallet trades; only the kill rule removes it earlier
};
// Regime slot: while BTC is up > CFG.regime.btcCh24 % over 24 h, the wallet trades only the regime strategy (L-engatr
// entry, LONG only); otherwise the engine's active strategy trades. bt 4 months walk-forward (Sep/Oct/Nov unseen):
// L-engatr long in that regime PF 2.10 (3.18 / 1.35 / 1.91), short side PF 0.58 overall; self equity-curve gates failed.
// The active is chosen, judged for switches and fast exit on its shadow trades OUTSIDE the regime (trades without btc24,
// from before this rule, count as unknown and stay in). The regime strategy is never active, backup or switch target;
// the kill rule judges it on its shadow book like any lab strategy.
const isRegime = (id) => id === CFG.regime.id;
const isProven = (id) => Object.prototype.hasOwnProperty.call(CFG.proven, id);
const walletOk = (id) => !CFG.walletFwd && isProven(id) && STRATEGIES.some((x) => x.id === id);
const { isRet } = require('./retire'); // retired.json, minus revived proven ids (entries before their revival date)
const inRegime = (btc) => !!btc && btc.ch24 > CFG.regime.btcCh24;
const offRegime = (sh) => sh.filter((t) => !(t.btc24 > CFG.regime.btcCh24));
const FLAT = 'FLAT'; // no active strategy: the wallet stands aside until a lab candidate passes the EV switch rule
const MIN = 60_000;
const rd = (x, d = 4) => (x == null || !isFinite(x) ? x : Math.round(x * 10 ** d) / 10 ** d);

// ---------- state ----------
function getState() {
  return db.read('state.json', null) || {
    wallet: CFG.startWallet, startWallet: CFG.startWallet, active: 'v1', activeSince: Date.now(),
    switchMinN: CFG.switchMinN, probation: null, seq: 0, createdAt: Date.now(), history: [], closedSinceEval: 0,
  };
}

const leverageFor = (slPct) => Math.max(1, Math.min(CFG.maxLev, Math.floor(1 / (slPct / 100 + CFG.mmr + CFG.liqBuffer))));
const notionalFor = (s, equity) => Math.max(CFG.baseNotional, Math.floor((CFG.baseNotional * equity) / s.startWallet));

// ---------- indicators (1h completed bars) ----------
function emaSeries(xs, n) { const k = 2 / (n + 1); const out = [xs[0]]; for (let i = 1; i < xs.length; i++) out.push(xs[i] * k + out[i - 1] * (1 - k)); return out; }
function smmaSeries(xs, n) { const out = []; let v = xs.slice(0, n).reduce((a, b) => a + b, 0) / n; for (let i = 0; i < xs.length; i++) { if (i >= n) v = (v * (n - 1) + xs[i]) / n; out.push(i >= n - 1 ? v : null); } return out; }
function indicators(done, last) {
  const cl = done.map((x) => +x[4]);
  const n = cl.length;
  if (n < 30) return {};
  const e9 = emaSeries(cl, 9), e21 = emaSeries(cl, 21);
  const up = e9[n - 1] > e21[n - 1], upPrev = e9[n - 2] > e21[n - 2];
  const med = done.map((x) => (+x[2] + +x[3]) / 2);
  const jaw = smmaSeries(med, 13)[n - 1 - 8], teeth = smmaSeries(med, 8)[n - 1 - 5], lips = smmaSeries(med, 5)[n - 1 - 3];
  const w = cl.slice(-20), mid = w.reduce((a, b) => a + b, 0) / 20;
  const sd = Math.sqrt(w.reduce((a, b) => a + (b - mid) ** 2, 0) / 20);
  return {
    emaX: up && !upPrev ? 1 : !up && upPrev ? -1 : 0,
    emaT: up ? 1 : -1,
    allig: lips > teeth && teeth > jaw ? 1 : lips < teeth && teeth < jaw ? -1 : 0,
    bbp: sd ? rd((last - (mid - 2 * sd)) / (4 * sd), 2) : 0.5,
    bbw: rd(((4 * sd) / mid) * 100, 2),
    ...require('./extra')(done, last),
  };
}

// ---------- market snapshot: BTC + top N movers ----------
async function snapshot() {
  const [tk, pr, info] = await Promise.all([bn.ticker24h(), bn.premiumAll(), bn.exchangeInfo()]);
  const perp = new Set(info.symbols.filter((x) => x.status === 'TRADING' && x.contractType === 'PERPETUAL' && x.quoteAsset === 'USDT').map((x) => x.symbol));
  const prem = new Map(pr.map((p) => [p.symbol, p]));
  const cands = tk
    .filter((t) => perp.has(t.symbol) && prem.has(t.symbol) && +t.quoteVolume >= CFG.minQv)
    .sort((a, b) => Math.abs(+b.priceChangePercent) - Math.abs(+a.priceChangePercent))
    .slice(0, CFG.topN);
  const bySym = new Map(tk.map((t) => [t.symbol, t]));
  const syms = ['BTCUSDT', ...cands.map((c) => c.symbol).filter((x) => x !== 'BTCUSDT')];
  const out = [];
  for (const sym of syms) {
    const k = await bn.klines(sym, '1h', { limit: 61 });
    const done = k.slice(0, -1);
    const cl = done.map((x) => +x[4]);
    const n = cl.length;
    if (n < 30) continue;
    const last = +k[k.length - 1][4];
    let tr = 0;
    for (let i = n - 14; i < n; i++) {
      const h = +done[i][2], l = +done[i][3], pc = +done[i - 1][4];
      tr += Math.max(h - l, Math.abs(h - pc), Math.abs(l - pc)) / pc;
    }
    const qv = done.map((x) => +x[7]);
    const qv24 = qv.slice(-25, -1);
    const avgQv = qv24.reduce((a, b) => a + b, 0) / qv24.length;
    const t = bySym.get(sym);
    const hi = +t.highPrice, lo = +t.lowPrice;
    const p = prem.get(sym);
    out.push({
      s: sym, px: last, mark: +p.markPrice,
      ch24: rd(+t.priceChangePercent, 2),
      ch4h: rd((last / cl[n - 4] - 1) * 100, 2),
      ch1h: rd((last / cl[n - 1] - 1) * 100, 2),
      atr1h: rd((tr / 14) * 100, 2),
      vr: rd(qv[n - 1] / avgQv, 2),
      rng: rd(hi > lo ? (last - lo) / (hi - lo) : 0.5, 2),
      fund: rd(+p.lastFundingRate * 100, 4),
      qvM: rd(+t.quoteVolume / 1e6, 0),
      ...indicators(done, last),
    });
  }
  out.breadth = breadthOf(tk, perp, prem);
  return out;
}

// Whole-market breadth (logging only, no trading effect; Ali 8 Dec: "tüm market nereye gidiyor"): every USDT perp from the
// same 24 h ticker call, plus the liquid subset (quoteVolume >= minQv). up = % of coins up over 24 h, med/avg = 24 h change %,
// fund = mean last funding rate %, fundPos = % of coins with positive funding.
function breadthOf(tk, perp, prem) {
  const agg = (rows) => {
    const ch = rows.map((t) => +t.priceChangePercent).filter(Number.isFinite).sort((a, b) => a - b);
    const fr = rows.map((t) => prem.get(t.symbol)).filter(Boolean).map((p) => +p.lastFundingRate * 100).filter(Number.isFinite);
    if (!ch.length) return null;
    return {
      n: ch.length, up: rd((ch.filter((x) => x > 0).length / ch.length) * 100, 1), med: rd(ch[Math.floor(ch.length / 2)], 2),
      avg: rd(ch.reduce((a, b) => a + b, 0) / ch.length, 2),
      fund: fr.length ? rd(fr.reduce((a, b) => a + b, 0) / fr.length, 4) : null,
      fundPos: fr.length ? rd((fr.filter((x) => x > 0).length / fr.length) * 100, 1) : null,
    };
  };
  const all = tk.filter((t) => perp.has(t.symbol));
  return { all: agg(all), liq: agg(all.filter((t) => +t.quoteVolume >= CFG.minQv)) };
}

// ---------- 1m replay: same-candle SL+TP => SL (conservative) ----------
function replay(pos, kl, now) {
  const d = pos.dir;
  for (const k of kl) {
    const ot = k[0], o = +k[1], h = +k[2], l = +k[3], c = +k[4], ct = k[6];
    if (ct >= now) break;
    if (ot < pos.checkedTs) continue;
    if (ot - pos.openedAt >= pos.maxHoldMs) return { price: o, reason: 'SÜRE', ts: ot };
    const adverse = d === 1 ? l : h, favorable = d === 1 ? h : l;
    pos.mfe = Math.max(pos.mfe, (d * (favorable - pos.entry) / pos.entry) * 100);
    pos.mae = Math.min(pos.mae, (d * (adverse - pos.entry) / pos.entry) * 100);
    const hitSL = d === 1 ? l <= pos.sl : h >= pos.sl;
    const hitTP = d === 1 ? h >= pos.tp : l <= pos.tp;
    if (hitSL) {
      const gap = d === 1 ? o <= pos.sl : o >= pos.sl;
      const px = gap ? o : pos.sl;
      const beyondLiq = d === 1 ? px <= pos.liq : px >= pos.liq;
      return { price: px, reason: beyondLiq ? 'LİKİDASYON' : pos.trailed ? 'İZ STOP' : 'STOP', ts: ot };
    }
    if (hitTP) return { price: (d === 1 ? o >= pos.tp : o <= pos.tp) ? o : pos.tp, reason: 'TP', ts: ot };
    if (pos.trailAct && pos.mfe >= pos.trailAct) { // trailing stop: after +trailAct % the stop follows the best price at trailDist %
      const sl = pos.entry * (1 + (d * (pos.mfe - pos.trailDist)) / 100);
      if (d === 1 ? sl > pos.sl : sl < pos.sl) { pos.sl = sl; pos.trailed = true; } // checked from the next 1m candle on
    }
    pos.checkedTs = ct + 1;
    pos.last = c;
  }
  return null;
}

async function klinesSince(symbol, start, now) {
  const out = [];
  let t = Math.ceil(start / MIN) * MIN;
  while (t < now - MIN) {
    const batch = await bn.klines(symbol, '1m', { startTime: t, limit: 1500 });
    if (!batch.length) break;
    out.push(...batch);
    t = batch[batch.length - 1][0] + MIN;
    if (batch.length < 1500) break;
  }
  return out;
}

async function applyFunding(pos, endTs) {
  if (endTs <= pos.fundingCheckedTs) return;
  const fr = await bn.fundingRate(pos.symbol, pos.fundingCheckedTs + 1, endTs);
  for (const f of fr) {
    if (f.fundingTime <= pos.fundingCheckedTs || f.fundingTime > endTs) continue;
    pos.funding -= pos.dir * pos.qty * +f.markPrice * +f.fundingRate; // longs pay positive funding
  }
  pos.fundingCheckedTs = endTs;
}

function buildPos(sid, side, snap, s, equity, btc, br) {
  const st = STRATEGIES.find((x) => x.id === sid);
  const ex = exitFor(st.exit, snap.atr1h);
  const notional = Math.min(notionalFor(s, equity), CFG.maxLossUsd / (ex.sl_pct / 100 + 2 * (CFG.fee + CFG.slip)));
  const lev = leverageFor(ex.sl_pct);
  const dir = side === 'LONG' ? 1 : -1;
  const entry = snap.mark * (1 + dir * CFG.slip);
  const now = Date.now();
  s.seq += 1;
  return {
    id: `${new Date(now).toISOString().slice(0, 13)}_${s.seq}`, strategy: sid, symbol: snap.s, side, dir, lev,
    entry, qty: notional / entry, notional, margin: notional / lev, feeIn: notional * CFG.fee, funding: 0,
    sl_pct: ex.sl_pct, tp_pct: ex.tp_pct,
    sl: entry * (1 - (dir * ex.sl_pct) / 100), tp: entry * (1 + (dir * ex.tp_pct) / 100),
    liq: entry * (1 - dir * (1 / lev - CFG.mmr)),
    openedAt: now, checkedTs: now, fundingCheckedTs: now, maxHoldMs: ex.max_hold_h * 3.6e6,
    ...(ex.trail_act ? { trailAct: ex.trail_act, trailDist: ex.trail_dist } : {}),
    mfe: 0, mae: 0, last: entry, snap, btc24: btc ? btc.ch24 : null, ...(br ? { br } : {}),
    reason: `${sid}: ${st.desc} · ch24 ${snap.ch24} % · ch1h ${snap.ch1h} % · vr ${snap.vr}x · ATR1h ${snap.atr1h} %`,
    supports: [sid],
  };
}

function settle(pos, exit, s, real) {
  const liq = exit.reason === 'LİKİDASYON';
  const px = liq ? pos.liq : exit.price * (1 - pos.dir * CFG.slip);
  let gross = pos.qty * (px - pos.entry) * pos.dir;
  let feeOut = pos.qty * px * CFG.fee;
  if (liq) { gross = -pos.margin; feeOut = 0; }
  const net = gross - pos.feeIn - feeOut + pos.funding;
  if (real) s.wallet += net;
  const t = {
    id: pos.id, strategy: pos.strategy, symbol: pos.symbol, side: pos.side, lev: pos.lev,
    openedAt: pos.openedAt, closedAt: exit.ts, holdMin: Math.round((exit.ts - pos.openedAt) / MIN),
    entry: rd(pos.entry, 8), exit: rd(px, 8), sl_pct: pos.sl_pct, tp_pct: pos.tp_pct, notional: rd(pos.notional, 2),
    margin: rd(pos.margin, 4), net: rd(net, 4), roiMarginPct: rd((net / pos.margin) * 100, 1),
    sl: rd(pos.sl, 8), tp: rd(pos.tp, 8), feeIn: rd(pos.feeIn, 6), feeOut: rd(feeOut, 6), funding: rd(pos.funding, 6),
    reason: pos.reason, supports: [pos.strategy], lab: !real, version: pos.strategy, ...(pos.backup ? { backup: true } : {}), ...(pos.regime ? { regime: true } : {}),
    mfe: rd(pos.mfe, 2), mae: rd(pos.mae, 2), exitReason: exit.reason, real: !!real, ...(pos.btc24 != null ? { btc24: pos.btc24 } : {}), ...(pos.br ? { br: pos.br } : {}),
    ...(real ? { walletAfter: rd(s.wallet, 4) } : {}),
  };
  db.append(real ? 'trades.jsonl' : 'strades.jsonl', t);
  return t;
}

async function processBook(list, s, now, real, cache) {
  const keep = [], closed = [];
  for (const pos of list) {
    const exit = replay(pos, cache.get(pos.symbol) || [], now);
    await applyFunding(pos, exit ? exit.ts : now);
    if (exit) closed.push(settle(pos, exit, s, real));
    else keep.push(pos);
  }
  return { keep, closed };
}

// ---------- stats + trade-count switch rule ----------
function stats(trades) {
  const w = trades.filter((t) => t.net > 0).reduce((a, t) => a + t.net, 0);
  const l = -trades.filter((t) => t.net <= 0).reduce((a, t) => a + t.net, 0);
  return { n: trades.length, net: rd(w - l, 4), pf: l > 0 ? rd(w / l, 2) : w > 0 ? 99 : 0, wr: trades.length ? rd(trades.filter((t) => t.net > 0).length / trades.length, 2) : 0 };
}

function evaluate(s, now) {
  // EV rule (Ali, 27 Nov: "EV'si iyi olsun gerisi önemli değil"): each strategy is scored by EV = net USDT per trade over
  // its last CFG.evWindow closed shadow trades (all time, so a strategy keeps its record across switches). A candidate
  // takes over when it has >= minN trades, EV > 0 and EV >= active EV + CFG.evEdge. PF is reported, not used.
  if (!s.evRule) { s.evRule = true; s.switchMinN = CFG.switchMinN; } // one-time: the 20-trade bar came from the old PF probation
  const sh = db.lines('strades.jsonl').sort((x, y) => x.closedAt - y.closedAt);
  const shOff = offRegime(sh);
  const by = Object.fromEntries(STRATEGIES.filter((x) => walletOk(x.id)).map((x) => [x.id, stableEv(shOff, x.id)]));
  const act = by[s.active] || { n: 0, ev: 0 };
  const note = { t: now, active: s.active, stats: by, trigger: `${s.closedSinceEval || 0} closed trades`, rule: 'EV' };
  s.switchMinN = CFG.switchMinN; // fixed 20-trade bar; the old probation is replaced by fastExit()
  const ranked = Object.entries(by)
    .filter(([id, x]) => id !== s.active && !isBenched(s, id, now) && !killed(sh, id) && x.n >= CFG.switchMinN && x.stable && x.ev > 0 && x.ev >= act.ev + CFG.evEdge)
    .sort((a, b) => b[1].ev - a[1].ev || b[1].n - a[1].n);
  const lock = lockFor(s);
  if (lock) { // locked: stats are logged, nobody takes over before the active has CFG.lockN wallet trades
    note.lock = lock;
    s.closedSinceEval = 0;
    db.append('evals.jsonl', note);
    return note;
  }
  const best = ranked[0];
  const tied = best ? ranked.filter(([, x]) => x.ev === best[1].ev && x.n === best[1].n).map(([id]) => id) : [];
  if (tied.length > 1) { // tie: no switch, wait until the results separate
    note.tie = { ids: tied, ev: best[1].ev, n: best[1].n };
  } else if (best) {
    note.switch = { from: s.active, to: best[0], ev: best[1].ev, pf: best[1].pf, n: best[1].n, activeEv: act.ev };
    s.history.push({ t: now, from: s.active, to: best[0], ev: best[1].ev, pf: best[1].pf, n: best[1].n });
    s.active = best[0];
    s.activeSince = now;
    s.entryEv = best[1].ev;
    s.probation = null;
  }
  s.closedSinceEval = 0;
  db.append('evals.jsonl', note);
  return note;
}

// ---------- 100-trade lock (Ali, 8 Dec: "uygula") ----------
// Every promoted strategy fell from a hot shadow record to wallet PF ~1 (selection bias), and each switch reset the sample.
// Once a strategy is active it keeps the wallet until it has CFG.lockN closed wallet trades under its id (all activations,
// its own idle-fill trades included — the same record the kill rule judges). Until then neither the EV switch nor the
// fast exit may replace it; the kill rule (>= 30 trades, PF < 1.1) still retires it. Idle fill keeps running: backup trades
// are filed under the backup's id, so they neither count toward nor replace the active. FLAT and an active strategy that
// is no longer in the lab are never locked. Replay 30 Nov - 8 Dec on 1 008 shadow trades: no lock 71 trades, +0.74 USDT,
// PF 1.07, 9 switches; lock 60 trades, +6.51 USDT, PF 1.48, 0 switches.
function lockFor(s) {
  if (s.active === FLAT || !STRATEGIES.some((x) => x.id === s.active)) return null;
  const n = db.lines('trades.jsonl').filter((t) => t.strategy === s.active).length;
  return n < CFG.lockN ? { id: s.active, n, of: CFG.lockN } : null;
}

// ---------- fast exit (Ali, 2 Dec: "yanlış 20 işlem boyunca aktif kalmasın") ----------
function isBenched(s, id, now) { return !!(s.benched && s.benched[id] && now - s.benched[id] < CFG.benchH * 3.6e6); }

// Stable score (4 Dec, Ali: "kendi karar versin"): the switch rules rank by ALL-TIME shadow EV and only accept a strategy
// whose first and second half of shadow trades are both net positive. The old last-20 EV chased hot streaks: 14 switches
// in 10 days, promoted strategies fell from shadow PF 1.6-4.4 to real PF ~1 or worse. Replay on 1 020 shadow+real trades
// (24 Nov - 4 Dec): old rule (last-20, n >= 20) -5.09 USDT / 24 switches; this rule (all-time, halves, n >= 50) +0.69 / 6.
function stableEv(sh, id) {
  const all = sh.filter((y) => y.strategy === id);
  const h = Math.floor(all.length / 2);
  const net = (a) => a.reduce((x, t) => x + t.net, 0);
  const st = stats(all);
  return { id, n: all.length, ev: all.length ? rd(st.net / all.length, 4) : 0, pf: st.pf, stable: all.length >= 2 && net(all.slice(0, h)) > 0 && net(all.slice(h)) > 0 };
}

function shadowEv(sh, id) {
  const t = sh.filter((y) => y.strategy === id).slice(-CFG.evWindow);
  const st = stats(t);
  return { id, n: t.length, ev: t.length ? rd(st.net / t.length, 4) : 0, pf: st.pf };
}

function fastExit(s, now) {
  if (s.active === CFG.walletFwd) return null; // judged by the kill rule only
  if (lockFor(s)) return null; // 100-trade lock: no fast exit, only the kill rule can end it early
  const rt = offRegime(db.lines('trades.jsonl')).filter((t) => t.strategy === s.active && t.openedAt >= s.activeSince).sort((a, b) => a.closedAt - b.closedAt);
  const tail = rt.slice(-CFG.exitStreak);
  const streak = tail.length === CFG.exitStreak && tail.every((t) => t.net < 0);
  const realEv = rt.length ? rt.reduce((a, t) => a + t.net, 0) / rt.length : 0;
  const ref = typeof s.entryEv === 'number' ? s.entryEv : 0;
  const weak = rt.length >= CFG.exitCheckN && realEv < (ref > 0 ? ref * CFG.exitEvRatio : 0);
  if (!streak && !weak) return null;
  const why = streak
    ? `art arda ${CFG.exitStreak} zarar`
    : `${rt.length} gerçek işlemde EV ${rd(realEv, 4)} USDT/işlem < gölge EV ${ref} USDT/işlem × ${CFG.exitEvRatio}`;
  s.benched = s.benched || {};
  s.benched[s.active] = now;
  const sh = db.lines('strades.jsonl').sort((x, y) => x.closedAt - y.closedAt);
  const cand = STRATEGIES.filter((x) => walletOk(x.id)).map((x) => stableEv(offRegime(sh), x.id))
    .filter((x) => x.id !== s.active && !isBenched(s, x.id, now) && !killed(sh, x.id) && x.n >= CFG.switchMinN && x.stable && x.ev > 0)
    .sort((a, b) => b.ev - a.ev || b.n - a.n);
  const hist = (s.history || []).slice().reverse().find((h) => h.to === s.active);
  const prev = hist && hist.from !== s.active && hist.from !== FLAT && STRATEGIES.some((x) => x.id === hist.from) && !killed(sh, hist.from) ? hist.from : null;
  const to = cand[0] ? cand[0].id : prev;
  const note = { t: now, active: s.active, rule: 'FAST_EXIT', why, realN: rt.length, realEv: rd(realEv, 4), entryEv: ref };
  if (!to) { // nobody qualifies: keep the active strategy, log once per activation
    delete s.benched[s.active];
    if (s.exitNoTarget === s.activeSince) return null;
    s.exitNoTarget = s.activeSince;
    note.result = 'aday yok, aktif kaldı';
    db.append('evals.jsonl', note);
    return note;
  }
  const toEv = cand[0] ? cand[0] : stableEv(offRegime(sh), to);
  note.switch = { from: s.active, to, ev: toEv.ev, pf: toEv.pf, n: toEv.n, why, fallback: !cand[0] };
  s.history.push({ t: now, from: s.active, to, ev: toEv.ev, pf: toEv.pf, n: toEv.n, why });
  s.active = to;
  s.activeSince = now;
  s.entryEv = toEv.ev;
  s.probation = null;
  db.append('evals.jsonl', note);
  return note;
}

// ---------- kill rule (Ali, 2 Dec: "ben niye yargılıyorum, trader neden yapmıyor?") ----------
// Every strategy is judged on its whole record once it has CFG.killN closed trades: PF < CFG.killPF => retired for good
// (retired.json, rule KILL). The active strategy is judged on its REAL trades (all activations), lab strategies on their
// shadow trades. A killed active strategy hands over to the best lab candidate that meets the switch bar (n >= switchMinN
// shadow trades, EV > 0, not itself kill-eligible); if none qualifies the wallet goes FLAT (no new real entries) and
// evaluate() lets the first qualifying candidate back in. Open real positions run to their own SL/TP/time exit.
const killBar = (id) => (isProven(id) ? { n: CFG.provenKillN, pf: CFG.provenKillPF } : { n: CFG.killN, pf: CFG.killPF });
function killed(sh, id) { const st = stats(sh.filter((t) => t.strategy === id)), b = killBar(id); return st.n >= b.n && st.pf < b.pf; }

function killRule(s, now) {
  const ret = db.read('retired.json', {});
  const sh = db.lines('strades.jsonl').sort((x, y) => x.closedAt - y.closedAt);
  const real = db.lines('trades.jsonl');
  const notes = [];
  const kill = (id, t, book) => {
    const st = stats(t);
    const b = killBar(id);
    if (st.n < b.n || st.pf >= b.pf) return false;
    const why = `${st.n} ${book} işlemde PF ${st.pf} < ${b.pf}`;
    ret[id] = { at: new Date(now).toISOString(), rule: 'KILL', book, n: st.n, pf: st.pf, net: st.net, why };
    notes.push({ id, why, n: st.n, pf: st.pf, net: st.net, book });
    return true;
  };
  let activeKilled = null;
  if (s.active !== FLAT && !isRet(ret, s.active) && kill(s.active, real.filter((t) => t.strategy === s.active), 'gerçek')) activeKilled = notes[notes.length - 1];
  for (const x of STRATEGIES) if (x.id !== s.active && !isRet(ret, x.id)) kill(x.id, sh.filter((t) => t.strategy === x.id), 'gölge');
  if (!notes.length) return null;
  db.write('retired.json', ret);
  const note = { t: now, active: s.active, rule: 'KILL', killed: notes };
  if (activeKilled) {
    const dead = new Set(notes.map((k) => k.id));
    const cand = STRATEGIES.filter((x) => walletOk(x.id)).map((x) => stableEv(offRegime(sh), x.id))
      .filter((x) => !dead.has(x.id) && !isRet(ret, x.id) && !isBenched(s, x.id, now) && !killed(sh, x.id) && x.n >= CFG.switchMinN && x.stable && x.ev > 0)
      .sort((a, b) => b.ev - a.ev || b.n - a.n);
    const to = cand[0] ? cand[0].id : FLAT;
    const why = `KILL: ${activeKilled.why}`;
    note.switch = { from: s.active, to, ev: cand[0] ? cand[0].ev : null, pf: cand[0] ? cand[0].pf : null, n: cand[0] ? cand[0].n : 0, why };
    s.history.push({ t: now, from: s.active, to, ev: note.switch.ev, pf: note.switch.pf, n: note.switch.n, why, rule: 'KILL' });
    s.active = to;
    s.activeSince = now;
    s.entryEv = cand[0] ? cand[0].ev : 0;
    s.probation = null;
  }
  db.append('evals.jsonl', note);
  return note;
}

// ---------- idle fill (Ali, 2 Dec: "işlemsiz boş geçmesini istemiyorum") ----------
// When the wallet has opened nothing for CFG.backupGapH hours, the single best lab strategy (EV over its last 20 shadow
// trades, all-time shadow n >= backupMinN, PF >= backupPF, EV > 0, not benched / kill-eligible) may also open real trades
// until the next real entry resets the clock. Only the #1 backup: on 8 days of shadow data (24 Nov – 2 Dec) letting ANY
// qualifying backup trade dropped PF (0.94 -> 0.92), the #1 only raised it (0.94 -> 0.97; backup trades n 8, PF 1.53).
// Backup trades are real trades under the backup's id, so they never count toward the active strategy's kill/exit record.
function backupFor(s, now) {
  const last = s.lastRealOpen || Math.max(0, ...db.lines('trades.jsonl').map((t) => t.openedAt), ...db.read('pos.json', []).map((p) => p.openedAt));
  s.lastRealOpen = last;
  if (now - last < CFG.backupGapH * 3.6e6) return null;
  const sh = db.lines('strades.jsonl').sort((x, y) => x.closedAt - y.closedAt);
  const best = STRATEGIES.map((x) => ({ ...shadowEv(sh, x.id), all: stats(sh.filter((t) => t.strategy === x.id)) }))
    .filter((x) => x.id !== s.active && walletOk(x.id) && !isBenched(s, x.id, now) && !killed(sh, x.id) && x.all.n >= CFG.backupMinN && x.all.pf >= CFG.backupPF && x.ev > 0)
    .sort((a, b) => b.ev - a.ev || b.n - a.n)[0];
  return best ? { id: best.id, ev: best.ev, pf: best.all.pf, n: best.all.n, idleH: rd((now - last) / 3.6e6, 1) } : null;
}

// ---------- wallet gate (19 Dec) ----------
// Off-regime the wallet may only follow a proven strategy (CFG.proven). An active strategy without a bt edge is replaced
// at once by the best live proven one (by bt PF), the 100-trade lock notwithstanding: the proof is the 4-month bt, not
// 50 shadow trades. No proven strategy alive => FLAT off-regime (the regime slot still trades).
function gate(s, now) {
  if (CFG.walletFwd) {
    const dead = isRet(db.read('retired.json', {}), CFG.walletFwd);
    const to = dead ? FLAT : CFG.walletFwd;
    if (s.active === to) return null;
    const why = dead ? `KAPI: ${CFG.walletFwd} elendi; rejim dışı kasa FLAT` : `KAPI: kasa ileri testte artıda olan ${to} stratejisine geçti (bt n 157, PF 1.56; ileri test n 20, PF 1.57)`;
    const note = { t: now, rule: 'GATE', active: s.active, switch: { from: s.active, to, why } };
    s.history.push({ t: now, from: s.active, to, why, rule: 'GATE' });
    Object.assign(s, { active: to, activeSince: now, entryEv: 0, probation: null });
    db.append('evals.jsonl', note);
    return note;
  }
  if (walletOk(s.active)) return null;
  const sh = db.lines('strades.jsonl');
  const ret = db.read('retired.json', {});
  const best = Object.keys(CFG.proven).filter((id) => walletOk(id) && !isRet(ret, id) && !killed(sh, id))
    .sort((a, b) => CFG.proven[b].btPF - CFG.proven[a].btPF)[0];
  const to = best || FLAT;
  if (to === s.active) return null;
  const why = best
    ? `KAPI: ${s.active} 4 aylık bt'de edge yok; kasa yalnız bt-kanıtlı stratejiyle (${to}: bt n ${CFG.proven[to].btN}, PF ${CFG.proven[to].btPF})`
    : `KAPI: ${s.active} 4 aylık bt'de edge yok ve canlı kanıtlı strateji yok; rejim dışı kasa FLAT`;
  const note = { t: now, rule: 'GATE', active: s.active, switch: { from: s.active, to, why, ...(best ? { btN: CFG.proven[to].btN, btPF: CFG.proven[to].btPF } : {}) } };
  s.history.push({ t: now, from: s.active, to, why, rule: 'GATE', ...(best ? { pf: CFG.proven[to].btPF, n: CFG.proven[to].btN } : {}) });
  s.active = to;
  s.activeSince = now;
  s.entryEv = 0;
  s.probation = null;
  db.append('evals.jsonl', note);
  return note;
}

// ---------- run: every 5 min (scan + exits); minute < 5 = full hourly run (equity, decision log) ----------
async function hour() {
  const now = Date.now();
  const full = new Date(now).getUTCMinutes() < 5;
  const s = getState();
  const cache = new Map();
  const allPos = [...db.read('pos.json', []), ...db.read('spos.json', [])];
  for (const sym of new Set(allPos.map((p) => p.symbol))) // one 1m fetch per symbol from the oldest unchecked minute
    cache.set(sym, await klinesSince(sym, Math.min(...allPos.filter((p) => p.symbol === sym).map((p) => p.checkedTs)), now));
  const realR = await processBook(db.read('pos.json', []), s, now, true, cache);
  const shR = await processBook(db.read('spos.json', []), s, now, false, cache);
  let pos = realR.keep, spos = shR.keep;
  const killNote = killRule(s, now); // before entries: a killed strategy opens nothing this run
  const dead = new Set(killNote ? killNote.killed.map((k) => k.id) : []);
  const exitNote = fastExit(s, now); // checked every run so a wrong active strategy is dropped before new entries
  const gateNote = gate(s, now); // after kill / fast exit: whatever they picked must be proven

  const market = await snapshot();
  const btc = market.find((m) => m.s === 'BTCUSDT');
  const br = market.breadth && market.breadth.all ? { up: market.breadth.all.up, med: market.breadth.all.med, upL: market.breadth.liq ? market.breadth.liq.up : null, fund: market.breadth.all.fund } : null;
  db.write('market.json', { ts: now, market: market.filter((m) => m.s !== 'BTCUSDT').map((m) => ({ s: m.s, px: m.px, ch24: m.ch24, ch1h: m.ch1h })) });
  const lastEntry = db.read('cooldown.json', {});
  const opened = [];
  const backup = backupFor(s, now);
  const upnl = pos.reduce((a, p) => a + p.qty * (p.last - p.entry) * p.dir, 0);
  const equity = s.wallet + upnl;
  for (const st of STRATEGIES) {
    if (dead.has(st.id)) continue;
    for (const m of market) {
      if (m.s === 'BTCUSDT') continue;
      const side = matches(st.long, m, btc) ? 'LONG' : matches(st.short, m, btc) ? 'SHORT' : null;
      if (!side) continue;
      if (!noiseOk(exitFor(st.exit, m.atr1h), m.atr1h)) continue; // stop inside hourly noise: neither wallet nor lab enters
      const ck = `${st.id}|${m.s}`;
      const cdH = Math.max(st.cooldownH || 0, 1); // 5-min scan: same strategy+coin never re-enters within 1 h (hourly-run equivalent)
      if (lastEntry[ck] && now - lastEntry[ck] < cdH * 3.6e6) continue;
      if (spos.some((p) => p.strategy === st.id && p.symbol === m.s)) continue;
      spos.push(buildPos(st.id, side, m, s, equity, btc, br));
      lastEntry[ck] = now;
      const up = inRegime(btc);
      const viaBackup = !up && st.id !== s.active && backup && st.id === backup.id && now - s.lastRealOpen >= CFG.backupGapH * 3.6e6;
      const viaRegime = up && isRegime(st.id);
      if (((st.id === s.active && !up) || viaBackup || viaRegime) && pos.length < CFG.maxOpen && !pos.some((p) => p.symbol === m.s)) {
        const p = buildPos(st.id, side, m, s, equity, btc, br);
        if (viaRegime) { p.regime = true; p.reason = `REJİM (BTC 24s ${btc.ch24} % > ${CFG.regime.btcCh24} %): ${p.reason}`; }
        if (viaBackup) { p.backup = true; p.reason = `YEDEK (${backup.idleH} saat işlemsiz, aktif ${s.active}): ${p.reason}`; }
        pos.push(p);
        opened.push(p);
        s.lastRealOpen = now;
      }
    }
  }
  db.write('pos.json', pos);
  db.write('spos.json', spos);
  db.write('cooldown.json', lastEntry);

  const upnlNow = pos.reduce((a, p) => a + p.qty * (p.last - p.entry) * p.dir + p.funding - p.feeIn, 0);
  if (full) db.append('equity.jsonl', { ts: now, equity: rd(s.wallet + upnlNow, 4) });

  s.closedSinceEval = (s.closedSinceEval || 0) + realR.closed.length + shR.closed.length;
  const evalNote = s.closedSinceEval >= CFG.evalEveryTrades ? evaluate(s, now) : null;
  s.lock = lockFor(s);
  s.regime = { on: inRegime(btc), btc24: btc ? btc.ch24 : null, id: CFG.regime.id, th: CFG.regime.btcCh24, at: now };
  s.breadth = market.breadth ? { ...market.breadth, at: now } : null;
  db.write('state.json', s);

  const summary = {
    t: new Date(now).toISOString(), active: s.active, wallet: rd(s.wallet, 4),
    closed: realR.closed.map((t) => `${t.symbol} ${t.side} ${t.exitReason} ${t.net} USDT`),
    opened: opened.map((p) => `${p.symbol} ${p.side} ${p.lev}x SL ${p.sl_pct}% TP ${p.tp_pct}%${p.backup ? ` (yedek ${p.strategy})` : ''}`),
    ...(backup ? { backup } : {}), regime: inRegime(btc) ? `AÇIK (BTC 24s ${btc.ch24} %): yalnız ${CFG.regime.id}` : 'kapalı',
    ...(market.breadth ? { breadth: market.breadth } : {}),
    open: pos.length, shadowOpen: spos.length, shadowClosed: shR.closed.length, movers: market.length - 1,
    closedSinceEval: s.closedSinceEval,
    ...(s.lock ? { lock: `${s.lock.id} ${s.lock.n}/${s.lock.of}` } : {}),
    ...(evalNote ? { eval: evalNote.switch || (evalNote.lock ? `kilitli (${evalNote.lock.n}/${evalNote.lock.of} kasa işlemi)` : null) || (evalNote.tie ? `beraberlik (${evalNote.tie.ids.join(', ')}), bekleniyor` : 'değişiklik yok') } : {}),
    ...(exitNote ? { fastExit: exitNote.switch || exitNote.result } : {}),
    ...(gateNote ? { gate: gateNote.switch } : {}),
    ...(killNote ? { kill: { killed: killNote.killed, switch: killNote.switch || null } } : {}),
  };
  summary.full = full;
  summary.changed = realR.closed.length + shR.closed.length + opened.length + (spos.length !== shR.keep.length ? 1 : 0) > 0;
  if (full || summary.changed || evalNote || exitNote || killNote || gateNote) db.append('runs.jsonl', summary);
  return summary;
}

module.exports = { hour, notionalFor, _test: { lockFor, stableEv, replay, matches, indicators, leverageFor, stats, evaluate, fastExit, killRule, backupFor, gate, getState }, CFG, FLAT };
