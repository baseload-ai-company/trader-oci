// LIQ-OI "forced-selling reversal" single-hypothesis backtest (one fixed rule, no parameter search).
// Shock: 5m bar range >= 4 x ATR14 (Wilder, through the previous bar), close in the shock direction.
// Forced flow: open interest fell >= 3 % over the last 10 minutes, using only readings stamped before the shock bar's close.
// Entry: opposite the shock at the next bar's open. SL: shock extreme +/- 0.25 ATR. TP: 50 % of the distance entry -> shock open.
// Time stop 2 h. SL and TP in the same bar = SL. One position per coin at a time.
// Costs: 0.05 % fee + 0.05 % slippage per side (and again with 0.15 % slippage). Control: the same rule without the OI condition.
// Usage: node bt/liqoi/liqoi.js <dataDir> <outDir>
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const dataDir = process.argv[2] || 'bt/liqoi/data', outDir = process.argv[3] || 'bt/liqoi/out';
fs.mkdirSync(outDir, { recursive: true });
const syms = fs.readFileSync(path.join(__dirname, '..', 'symbols.txt'), 'utf8').split(/\s+/).filter(Boolean);
const MONTHS = ['2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11'];
const IS_END = Date.UTC(2026, 7, 1); // IS Jan–Jul, OOS Aug–Nov (by entry time)
const M5 = 300000, FEE = 0.0005, HOLD = 2 * 3600000;
const log = [];
const say = (s) => { console.log(s); log.push(s); };

function readCsv(f) {
  const p = path.join(dataDir, f);
  if (!fs.existsSync(p)) return null;
  const txt = fs.readFileSync(p, 'utf8');
  return txt ? txt.split('\n') : null;
}

let metricsHeader = null;
function loadSym(sym) {
  const bars = []; const klMonths = [];
  for (const m of MONTHS) {
    const lines = readCsv(`${sym}-5m-${m}.csv`);
    if (!lines) continue;
    let k = 0;
    for (const ln of lines) {
      const c = ln.split(',');
      if (c.length < 6 || !/^\d/.test(c[0])) continue;
      let t = +c[0]; if (t > 1e14) t = Math.floor(t / 1000);
      bars.push([t, +c[1], +c[2], +c[3], +c[4]]); k++;
    }
    if (k) klMonths.push(m);
  }
  bars.sort((a, b) => a[0] - b[0]);
  const dedup = bars.filter((b, i) => i === 0 || b[0] !== bars[i - 1][0]);
  const oi = new Map(); const days = new Set();
  for (const m of MONTHS) {
    const lines = readCsv(`${sym}-metrics-${m}.csv`);
    if (!lines) continue;
    let iT = -1, iO = -1;
    for (const ln of lines) {
      const c = ln.split(',');
      if (!/^\d/.test(c[0])) { // header (repeated once per daily file): resolve columns by name
        const h = c.map((x) => x.trim());
        if (h.includes('create_time')) { iT = h.indexOf('create_time'); iO = h.indexOf('sum_open_interest'); if (!metricsHeader) metricsHeader = h.join(','); }
        continue;
      }
      if (iT < 0 || iO < 0) continue;
      const t = Date.parse(c[iT].trim().replace(' ', 'T') + 'Z');
      const v = +c[iO];
      if (!isFinite(t) || !(v > 0)) continue;
      oi.set(Math.round(t / 60000) * 60000, v);
      days.add(c[iT].slice(0, 10));
    }
  }
  return { bars: dedup, oi, klMonths, oiDays: days.size };
}

// oiMode: 'none' (control) | 'strict' (readings stamped <= shock open, i.e. before close) | 'atclose' (info only: reading stamped at close)
function run(sym, d, oiMode, out) {
  const b = d.bars, n = b.length;
  let atr = NaN, seed = 0, busyUntil = 0, oiMissing = 0;
  const atrPrev = new Float64Array(n).fill(NaN);
  for (let i = 1; i < n; i++) {
    atrPrev[i] = atr; // ATR through bar i-1
    const tr = Math.max(b[i][2] - b[i][3], Math.abs(b[i][2] - b[i - 1][4]), Math.abs(b[i][3] - b[i - 1][4]));
    if (i <= 14) { seed += tr; if (i === 14) atr = seed / 14; } else atr = (atr * 13 + tr) / 14;
  }
  for (let i = 15; i < n - 1; i++) {
    const [t, o, h, l, c] = b[i], a = atrPrev[i];
    if (!(a > 0) || h - l < 4 * a) continue;
    const dir = c > o ? 1 : c < o ? -1 : 0; // shock direction
    if (!dir) continue;
    if (b[i + 1][0] !== t + M5) continue; // next bar must exist
    if (b[i + 1][0] < busyUntil) continue;
    if (oiMode !== 'none') {
      const r0t = oiMode === 'strict' ? t : t + M5;
      const r0 = d.oi.get(r0t), r10 = d.oi.get(r0t - 2 * M5);
      if (!(r0 > 0) || !(r10 > 0)) { oiMissing++; continue; }
      if (r0 / r10 - 1 > -0.03) continue;
    }
    const side = -dir; // trade against the shock
    const E = b[i + 1][1];
    const sl = side === 1 ? l - 0.25 * a : h + 0.25 * a;
    const tp = E + 0.5 * (o - E);
    if (side * (tp - E) <= 0 || side * (E - sl) <= 0) continue; // gap past shock open / stop: no valid trade
    const tEnd = b[i + 1][0] + HOLD;
    let exit = null, why = 'time', j = i + 1;
    for (; j < n && b[j][0] < tEnd; j++) {
      const hitSl = side === 1 ? b[j][3] <= sl : b[j][2] >= sl;
      const hitTp = side === 1 ? b[j][2] >= tp : b[j][3] <= tp;
      if (hitSl) { exit = sl; why = 'sl'; break; }
      if (hitTp) { exit = tp; why = 'tp'; break; }
    }
    if (exit === null) { j = Math.min(j, n) - 1; exit = b[j][4]; }
    busyUntil = b[j][0] + M5;
    const tE = b[i + 1][0];
    out.push({ sym, side, t: tE, m: new Date(tE).toISOString().slice(0, 7), g: side * (exit / E - 1), why, rng: +((h - l) / a).toFixed(1) });
  }
  return oiMissing;
}

const net = (tr, slip) => tr.g - 2 * (FEE + slip);
function stats(tr, slip = 0.0005) {
  let w = 0, ls = 0, s = 0;
  for (const x of tr) { const r = slip < 0 ? x.g : net(x, slip); s += r; if (r > 0) w += r; else ls -= r; }
  return { n: tr.length, pf: ls > 0 ? w / ls : (w > 0 ? Infinity : 0), net: s * 100, win: tr.length ? tr.filter((x) => (slip < 0 ? x.g : net(x, slip)) > 0).length / tr.length : 0 };
}
const f2 = (x) => (isFinite(x) ? x.toFixed(2) : '∞');
function top5Pf(tr) { const s = [...tr].sort((a, b) => net(b, 0.0005) - net(a, 0.0005)); return stats(s.slice(5)).pf; }
function coinShare(tr) {
  const by = {}; for (const x of tr) by[x.sym] = (by[x.sym] || 0) + net(x, 0.0005);
  const tot = Object.values(by).reduce((a, b) => a + b, 0);
  const [sym, v] = Object.entries(by).sort((a, b) => b[1] - a[1])[0] || ['-', 0];
  return { sym, share: tot > 0 ? v / tot : Infinity, tot };
}

const sets = { oi: [], ctl: [], atclose: [] };
const cov = []; let oiMiss = 0, oiMissC = 0;
for (const sym of syms) {
  const d = loadSym(sym);
  cov.push(`${sym}: kline months ${d.klMonths.length}/11${d.klMonths.length ? ` (${d.klMonths[0]}..${d.klMonths[d.klMonths.length - 1]})` : ''}, bars ${d.bars.length}, OI days ${d.oiDays}/334`);
  if (d.bars.length < 100) continue;
  oiMiss += run(sym, d, 'strict', sets.oi);
  run(sym, d, 'none', sets.ctl);
  oiMissC += run(sym, d, 'atclose', sets.atclose);
}

function block(name, tr) {
  const all = stats(tr), is = stats(tr.filter((x) => x.t < IS_END)), oos = stats(tr.filter((x) => x.t >= IS_END));
  const s15 = stats(tr, 0.0015), g = stats(tr, -1), t5 = top5Pf(tr), cs = coinShare(tr);
  const L = stats(tr.filter((x) => x.side === 1)), S = stats(tr.filter((x) => x.side === -1));
  const ex = { sl: 0, tp: 0, time: 0 }; tr.forEach((x) => ex[x.why]++);
  const checks = [
    ['n ≥ 100', all.n >= 100, `${all.n}`],
    ['IS PF ≥ 1.3', is.pf >= 1.3, f2(is.pf)],
    ['OOS PF ≥ 1.3', oos.pf >= 1.3, f2(oos.pf)],
    ['PF @0.15 % slip ≥ 1.1', s15.pf >= 1.1, f2(s15.pf)],
    ['PF without top 5 ≥ 1.1', t5 >= 1.1, f2(t5)],
    ['top coin ≤ 20 % of net', cs.share <= 0.2, cs.tot > 0 ? `${cs.sym} ${(cs.share * 100).toFixed(0)} %` : 'net ≤ 0'],
  ];
  const pass = checks.every((c) => c[1]);
  const L1 = [`### ${name}`, '', `| | n | PF | net % (sum) | win % |`, '|---|---|---|---|---|',
    `| all (0.05+0.05) | ${all.n} | ${f2(all.pf)} | ${all.net.toFixed(1)} | ${(all.win * 100).toFixed(0)} |`,
    `| PF0 (gross) | ${g.n} | ${f2(g.pf)} | ${g.net.toFixed(1)} | ${(g.win * 100).toFixed(0)} |`,
    `| slip 0.15 % | ${s15.n} | ${f2(s15.pf)} | ${s15.net.toFixed(1)} | ${(s15.win * 100).toFixed(0)} |`,
    `| IS Jan–Jul | ${is.n} | ${f2(is.pf)} | ${is.net.toFixed(1)} | ${(is.win * 100).toFixed(0)} |`,
    `| OOS Aug–Nov | ${oos.n} | ${f2(oos.pf)} | ${oos.net.toFixed(1)} | ${(oos.win * 100).toFixed(0)} |`,
    `| long (after dump) | ${L.n} | ${f2(L.pf)} | ${L.net.toFixed(1)} | ${(L.win * 100).toFixed(0)} |`,
    `| short (after pump) | ${S.n} | ${f2(S.pf)} | ${S.net.toFixed(1)} | ${(S.win * 100).toFixed(0)} |`,
    '', `Exits: SL ${ex.sl}, TP ${ex.tp}, time ${ex.time}.`, '',
    '| month | n | PF | PF0 | net % |', '|---|---|---|---|---|'];
  for (const m of MONTHS) { const mt = tr.filter((x) => x.m === m); const a = stats(mt), b = stats(mt, -1); L1.push(`| ${m} | ${a.n} | ${f2(a.pf)} | ${f2(b.pf)} | ${a.net.toFixed(1)} |`); }
  L1.push('', '| gate | result | value |', '|---|---|---|', ...checks.map((c) => `| ${c[0]} | ${c[1] ? 'PASS' : 'FAIL'} | ${c[2]} |`), '', `**${pass ? 'PASSED' : 'FAILED'}**`, '');
  return { md: L1.join('\n'), pass, all };
}

const A = block('LIQ-OI (OI rule, readings stamped before shock close)', sets.oi);
const C = block('Control (same rule, no OI condition)', sets.ctl);
const X = block('Info only, NOT the rule: OI reading stamped at shock close (published after close)', sets.atclose);
const md = ['# LIQ-OI forced-selling reversal test', '', `Run ${new Date().toISOString()}. 66 coins, 5m, Jan–Nov 2026. Costs 0.05 % fee + 0.05 % slip per side unless noted. One position per coin.`, '',
  `Metrics header: \`${metricsHeader}\` (OI = sum_open_interest, contracts).`, `Shock candidates skipped for missing OI readings: strict ${oiMiss}, at-close ${oiMissC}.`, '',
  `Control difference: PF ${f2(A.all.pf)} vs ${f2(C.all.pf)} (Δ ${f2(A.all.pf - C.all.pf)}), n ${A.all.n} vs ${C.all.n}.`, '',
  A.md, C.md, X.md, '## Data coverage', '', ...cov.map((x) => `- ${x}`), ''].join('\n');
fs.writeFileSync(path.join(outDir, 'results.md'), md);
fs.writeFileSync(path.join(outDir, 'trades.json.gz'), zlib.gzipSync(JSON.stringify(sets)));
say(md.split('\n').slice(0, 12).join('\n'));
