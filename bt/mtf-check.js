// MTF acceptance check (Ali, 20 Dec 2026): LTCUSDT signal at 20 Dec 14:50 Istanbul, look-ahead cut test, Normal/Mirror
// unchanged (src/ta.js analyse on the same bars, main vs branch) and ta.build() run time before/after. Needs Binance
// USDT-M public endpoints (fapi); falls back to the spot market-data host when fapi refuses the runner.
const fs = require('fs');
const mtf = require('../src/mtf');
const HOSTS = [['fapi', 'https://fapi.binance.com/fapi/v1/klines'], ['fapi-www', 'https://www.binance.com/fapi/v1/klines'], ['fapi-1', 'https://fapi1.binance.com/fapi/v1/klines'], ['spot', 'https://data-api.binance.vision/api/v3/klines']];
const num = (k) => [+k[0], +k[1], +k[2], +k[3], +k[4]];
const out = [];
const log = (...a) => { const s = a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '); console.log(s); out.push(s); };
const tsi = (t) => new Date(t + 3 * 3.6e6).toISOString().slice(0, 16).replace('T', ' ');

async function kl(url, sym, iv, extra) {
  const r = await fetch(`${url}?${new URLSearchParams({ symbol: sym, interval: iv, ...extra })}`);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}
(async () => {
  const SIG = Date.UTC(2026, 11, 20, 11, 50); // 14:50 TSİ
  let src = null, k5, k15, k1h;
  for (const [name, url] of HOSTS) {
    try {
      // the same windows as ta.js (1000 × 5m, 499 × 15m, 499 × 1h), ending 2 h after the signal
      const end = { endTime: String(SIG + 2 * 3.6e6) };
      [k5, k15, k1h] = await Promise.all([kl(url, 'LTCUSDT', '5m', { limit: 1000, ...end }), kl(url, 'LTCUSDT', '15m', { limit: 499, ...end }), kl(url, 'LTCUSDT', '1h', { limit: 499, ...end })]);
      src = name; break;
    } catch (e) { log(`${name}: ${e.message}`); }
  }
  if (!src) { log('no Binance source reachable'); fs.writeFileSync('bt/out/mtf-check.md', out.join('\n') + '\n'); return; }
  const now = Date.now(), closed = (k) => k.map(num).filter((b) => b[0] + (k === k5 ? 3e5 : k === k15 ? 9e5 : 3.6e6) <= now);
  const a5 = closed(k5), a15 = closed(k15), a1 = closed(k1h);
  log(`source ${src}; 5m ${a5.length} bars ${tsi(a5[0][0])} → ${tsi(a5[a5.length - 1][0])} TSİ`);
  const r = mtf.simulate(a5, a15, a1);
  const all = [...r.trades, ...(r.pos ? [{ ...r.pos, open: true }] : [])];
  log('signals 13:00–16:00 TSİ:');
  for (const x of all.filter((x) => Math.abs(x.t0 - SIG) <= 2 * 3.6e6)) log(`  ${tsi(x.t0)} ${x.d > 0 ? 'LONG' : 'SHORT'} entry ${x.entry} SL ${x.sl.toFixed(4)} TP ${x.tp.toFixed(4)} risk ${x.riskPct.toFixed(2)}% ${x.open ? 'open' : x.win ? 'TP' : 'SL'}`);
  const hit = all.find((x) => x.t0 === SIG);
  const pass = hit && hit.d > 0 && Math.abs(hit.entry - 42.79) <= 0.01 && Math.abs(hit.sl - 42.27) <= 0.01 && Math.abs(hit.tp - 43.57) <= 0.01;
  log(`LTC 14:50 TSİ expected LONG 42.79 / 42.27 / 43.57 → ${pass ? 'PASS' : 'FAIL'}${hit ? ` (got ${hit.d > 0 ? 'LONG' : 'SHORT'} ${hit.entry} / ${hit.sl.toFixed(4)} / ${hit.tp.toFixed(4)})` : ' (no signal at that bar)'}`);
  // per-bar state around the signal (diagnosis)
  for (let i = 0; i < a5.length; i++) if (Math.abs(a5[i][0] + 3e5 - SIG) <= 9e5) {
    const s = mtf.simulate(a5.slice(0, i + 1), a15, a1).now; log(`  close ${tsi(a5[i][0] + 3e5)} c ${a5[i][4]} main ${s.main} 15m ${s.m15} 5m ${s.m5} align ${s.align} sl ${s.sl && s.sl.toFixed(4)} risk% ${s.riskPct && s.riskPct.toFixed(2)} valid ${s.valid}`);
  }
  // look-ahead: cut every input at each signal's entry bar close and rerun
  let same = 0, diff = 0;
  for (const x of r.trades.concat(r.pos ? [r.pos] : [])) {
    const T = x.t0, c5 = a5.filter((b) => b[0] + 3e5 <= T), c15 = a15.filter((b) => b[0] + 9e5 <= T), c1 = a1.filter((b) => b[0] + 3.6e6 <= T);
    const p = mtf.simulate(c5, c15, c1).pos;
    if (p && p.t0 === T && p.entry === x.entry && p.sl === x.sl && p.tp === x.tp) same++; else diff++;
  }
  log(`look-ahead cut test: ${same} same, ${diff} different`);
  // Normal / Mirror unchanged: analyse() of main vs branch on the same raw bars
  if (fs.existsSync('/tmp/ta-main.js')) {
    const oldTa = require('/tmp/ta-main.js'), newTa = require('../src/ta');
    let eq = 0, ne = 0;
    for (let cut = 1000; cut >= 760; cut -= 24) {
      const k = k5.slice(0, cut), A = JSON.stringify(oldTa.analyse('LTCUSDT', k, 1e8, 1)), B = JSON.stringify(newTa.analyse('LTCUSDT', k, 1e8, 1));
      A === B ? eq++ : ne++;
    }
    log(`Normal/Mirror analyse main vs branch: ${eq} identical, ${ne} different`);
  }
  // run time: ta.build() before (main) and after (branch); only meaningful on fapi
  if (src === 'fapi' && fs.existsSync('/tmp/ta-main.js')) {
    for (const [name, m] of [['before (main)', '/tmp/ta-main.js'], ['after (branch)', '../src/ta']]) {
      const t = Date.now(); const b = await require(m).build();
      log(`ta.build ${name}: ${((Date.now() - t) / 1000).toFixed(1)} s, ${b.coins.length} coins, mtf ok ${b.coins.filter((c) => c.mtf).length}, GİRİLEBİLİR ${b.coins.filter((c) => c.mtf && c.mtf.state === 'GİRİLEBİLİR').length}`);
    }
  }
  // run time on the runner: fapi refuses it (451), so rewrite fapi.binance.com → www.binance.com for both builds
  if (src === 'fapi-www' && fs.existsSync('/tmp/ta-main.js')) {
    const f0 = global.fetch; global.fetch = (u, o) => f0(String(u).replace('https://fapi.binance.com', 'https://www.binance.com'), o);
    for (const [name, m] of [['before (main)', '/tmp/ta-main.js'], ['after (branch)', '../src/ta'], ['before (main) again', '/tmp/ta-main.js'], ['after (branch) again', '../src/ta']]) {
      const t = Date.now(); const b = await require(m).build();
      log(`ta.build ${name}: ${((Date.now() - t) / 1000).toFixed(1)} s, ${b.coins.length} coins, mtf ok ${b.coins.filter((c) => c.mtf).length}, GİRİLEBİLİR ${b.coins.filter((c) => c.mtf && c.mtf.state === 'GİRİLEBİLİR').length}, KAÇTI ${b.coins.filter((c) => c.mtf && c.mtf.state === 'KAÇTI').length}, JSON ${Math.round(JSON.stringify(b).length / 1024)} KB`);
    }
    global.fetch = f0;
  }
  if (src !== 'fapi') {
    const url = HOSTS.find((h) => h[0] === src)[1], syms = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'XRPUSDT', 'DOGEUSDT', 'LTCUSDT', 'ADAUSDT', 'LINKUSDT', 'AVAXUSDT', 'DOTUSDT'];
    let tReq = 0, tCpu = 0;
    for (const s of syms) {
      let t = Date.now(); const [b5, b15, b1] = await Promise.all([kl(url, s, '5m', { limit: 1000 }), kl(url, s, '15m', { limit: 499 }), kl(url, s, '1h', { limit: 499 })]); tReq += Date.now() - t;
      t = Date.now(); mtf.analyse(b5.slice(0, -1).map(num), b15.slice(0, -1).map(num), b1.slice(0, -1).map(num), +b5[b5.length - 1][4]); tCpu += Date.now() - t;
    }
    log(`MTF cost per coin (${src}, ${syms.length} coins): 15m+1h requests (parallel with a 5m one) ${(tReq / syms.length).toFixed(0)} ms, mtf.analyse ${(tCpu / syms.length).toFixed(1)} ms → 62 coins ≈ +${((tReq / 2 + tCpu) * 62 / syms.length / 1000).toFixed(1)} s`);
  }
  fs.writeFileSync('bt/out/mtf-check.md', out.join('\n') + '\n');
})();
