// MTF checks (Ali, 20 Dec 2026), run in GitHub Actions: fapi.binance.com refuses the runner (451), www.binance.com/fapi
// serves the same USDT-M data. 1) SUI and LTC signals (entry / SL / TP) + the drawn Tepe / Dip / Denge levels on live data,
// 2) Normal / Mirror analyse() main vs branch on the same bars, 4) every coin of a full ta.build() carries mtf.draw.
// Writes bt/out/mtf-check.md and bt/out/ta-snap.json (snapshot for rendering the page offline).
const fs = require('fs');
const f0 = global.fetch;
global.fetch = (u, o) => f0(String(u).replace('https://fapi.binance.com', 'https://www.binance.com'), o);
const mtf = require('../src/mtf'), ta = require('../src/ta'), bn = require('../src/binance');
const num = (k) => [+k[0], +k[1], +k[2], +k[3], +k[4]];
const out = [], log = (s) => { console.log(s); out.push(s); };
const tsi = (t) => new Date(t + 3 * 3.6e6).toISOString().slice(0, 16).replace('T', ' ');
const near = (a, b, tol) => Math.abs(a - b) <= tol;

(async () => {
  const oldTa = fs.existsSync('/tmp/ta-main.js') ? require('/tmp/ta-main.js') : null;
  const cases = [['SUIUSDT', Date.UTC(2026, 11, 20, 6, 15), 1, 0.5975, 0.5904, 0.6081, 0.0001], ['LTCUSDT', Date.UTC(2026, 11, 20, 11, 50), 1, 42.79, 42.27, 43.57, 0.01]];
  for (const [sym, SIG, d, en, sl, tp, tol] of cases) {
    const [k5, k15, k1h] = await Promise.all([bn.klines(sym, '5m', { limit: 1000 }), bn.klines(sym, '15m', { limit: 499 }), bn.klines(sym, '1h', { limit: 499 })]);
    const c = (k) => k.slice(0, -1).map(num), r = mtf.simulate(c(k5), c(k15), c(k1h));
    const hit = [...r.trades, ...(r.pos ? [r.pos] : [])].find((x) => x.t0 === SIG);
    const pass = hit && hit.d === d && near(hit.entry, en, tol) && near(hit.sl, sl, tol) && near(hit.tp, tp, tol);
    log(`1) ${sym} ${tsi(SIG)} TSİ expected ${d > 0 ? 'LONG' : 'SHORT'} ${en} / SL ${sl} / TP ${tp} → ${pass ? 'PASS' : 'FAIL'}${hit ? ` (got ${hit.d > 0 ? 'LONG' : 'SHORT'} ${hit.entry} / ${hit.sl.toPrecision(5)} / ${hit.tp.toPrecision(5)})` : ' (no signal at that bar)'}`);
    // what the page draws now for this coin
    const a = ta.analyse(sym, k5, 1e8, 0); await ta.addMtf(a, sym, k5); const g = a.mtf.draw;
    log(`   page now (${tsi(+k5[k5.length - 1][0])} bar): state ${a.mtf.state}, Tepe ${g && g.hi.v}, Dip ${g && g.lo.v}, Denge ${g && +((g.hi.v + g.lo.v) / 2).toPrecision(6)}, plan ${a.mtf.plan.dir ? `${a.mtf.plan.entry} / ${a.mtf.plan.stop} / ${a.mtf.plan.tp}` : '–'}, legs ${g && g.legs.length}, choch ${g && g.choch.length}, supply ${g && g.supply ? g.supply.top : '–'}, demand ${g && g.demand ? g.demand.bot : '–'}, band ${g && g.band ? 'yes' : 'no'}`);
    if (oldTa) {
      let eq = 0, ne = 0;
      for (let cut = 1000; cut >= 760; cut -= 24) { const k = k5.slice(0, cut); JSON.stringify(oldTa.analyse(sym, k, 1e8, 1)) === JSON.stringify(ta.analyse(sym, k, 1e8, 1)) ? eq++ : ne++; }
      log(`2) ${sym} Normal/Mirror analyse main vs branch: ${eq} identical, ${ne} different`);
    }
  }
  const t = Date.now(), b = await ta.build();
  const miss = b.coins.filter((c) => !c.mtf || !c.mtf.draw).map((c) => c.sym);
  log(`4) ta.build ${((Date.now() - t) / 1000).toFixed(1)} s: ${b.coins.length} coins, mtf.draw filled ${b.coins.length - miss.length}${miss.length ? `, missing: ${miss.join(' ')}` : ''}`);
  if (oldTa) { // Normal / Mirror on every scanned coin of this build: rerun main's analyse on fresh bars would race the market, so compare plan fields only
    log(`   coins with an MTF plan: ${b.coins.filter((c) => c.mtf && c.mtf.plan.dir).map((c) => `${c.sym} ${c.mtf.state}`).join(', ') || 'none'}`);
  }
  if (!b.coins.some((c) => c.sym === 'SUIUSDT')) { const k5 = await bn.klines('SUIUSDT', '5m', { limit: 1000 }); const a = ta.analyse('SUIUSDT', k5, 1e8, 0); await ta.addMtf(a, 'SUIUSDT', k5); b.coins.push(a); }
  fs.writeFileSync('bt/out/ta-snap.json', JSON.stringify(b));
  fs.writeFileSync('bt/out/mtf-check.md', out.join('\n') + '\n');
})().catch((e) => { log('FAILED ' + e.stack); fs.writeFileSync('bt/out/mtf-check.md', out.join('\n') + '\n'); });
