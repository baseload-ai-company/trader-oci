// "En taze 5m dönüşü" checks (Ali, 20 Dec 2026), run in GitHub Actions (www.binance.com/fapi serves the USDT-M data the
// runner cannot get from fapi.binance.com). 1) TradingView v8 cases Ali checked by hand (SUI, LTC): side, SL and the 5m
// turn bar of ta.fresh() with the bars up to the signal close. 2) No look-ahead: every listed coin, rerun with the bars up
// to its 5m turn bar only. 3) Normal / Mirror (analyse) and the MTF plan main vs branch identical. 4) ta.build() main vs
// branch: run time and number of Binance requests. Writes bt/out/fresh-check.md and bt/out/ta-snap.json.
const fs = require('fs');
const f0 = global.fetch; let calls = 0;
global.fetch = (u, o) => { calls++; return f0(String(u).replace('https://fapi.binance.com', 'https://www.binance.com'), o); };
const mtf = require('../src/mtf'), ta = require('../src/ta'), bn = require('../src/binance');
const num = (k) => [+k[0], +k[1], +k[2], +k[3], +k[4]];
const out = [], log = (s) => { console.log(s); out.push(s); };
const tsi = (t) => new Date(t + 3 * 3.6e6).toISOString().slice(0, 16).replace('T', ' ');
const M15 = 9e5, H1 = 3.6e6;
const upTo = (k5, k15, k1h, T) => { const a = k5.filter((x) => x[0] + 3e5 <= T); return [a, k15.filter((x) => x[0] + M15 <= T), k1h.filter((x) => x[0] + H1 <= T), a[a.length - 1]]; };
const flat = (b) => [b[0], b[4], b[4], b[4], b[4]]; // "live" bar without wick at the cut
// why a cut is not listed: the MTF state on those bars (main / 15m / 5m, SL vs close)
const why = (a, b, c) => { const n = mtf.simulate(a, b, c).now, x = a[a.length - 1][4]; return `1H ${n.main} 15m ${n.m15} 5m ${n.m5}, SL ${n.sl == null ? '–' : +n.sl.toPrecision(6)}, kapanış ${x}`; };
const fx = (f) => (f ? `${f.dir > 0 ? 'LONG' : 'SHORT'} dönüş ${tsi(f.at)} TSİ, SL ${f.stop}, ok ${f.ok}` : 'liste dışı');

(async () => {
  const oldTa = fs.existsSync('/tmp/ta-main.js') ? require('/tmp/ta-main.js') : null;
  // 1) TradingView v8 (Ali's charts, 20 Dec): signal close time, side, SL
  for (const [sym, SIG, d, sl, tol] of [['SUIUSDT', Date.UTC(2026, 11, 20, 6, 15), 1, 0.5904, 0.0001], ['LTCUSDT', Date.UTC(2026, 11, 20, 11, 50), 1, 42.27, 0.01]]) {
    const [k5, k15, k1h] = (await Promise.all([bn.klines(sym, '5m', { limit: 1000 }), bn.klines(sym, '15m', { limit: 499 }), bn.klines(sym, '1h', { limit: 499 })])).map((k) => k.slice(0, -1).map(num));
    const [a, b, c, last] = upTo(k5, k15, k1h, SIG), f = ta.fresh(a, b, c, flat(last), SIG);
    const pass = f && f.dir === d && Math.abs(f.stop - sl) <= tol && f.at === SIG;
    const s5 = mtf.structure(a, mtf.P.len5); let i = s5.length - 1; while (i > 0 && s5[i - 1].d === s5[s5.length - 1].d) i--;
    log(`   ${sym} sinyal mumunda: ${why(a, b, c)}; 5m yapısı ${tsi(a[i][0] + 3e5)} TSİ'den beri ${s5[s5.length - 1].d > 0 ? 'yukarı' : 'aşağı'}`);
    log(`1) ${sym} TradingView v8 ${tsi(SIG)} TSİ ${d > 0 ? 'LONG' : 'SHORT'} SL ${sl}, 5m dönüş mumu = sinyal mumu → ${pass ? 'PASS' : 'FAIL'} (fresh: ${fx(f)})`);
  }
  // 4) build main vs branch (main first so the branch is not favoured by warm caches)
  let tMain = null, cMain = null, bMain = null;
  if (oldTa) { calls = 0; const t = Date.now(); bMain = await oldTa.build(); tMain = (Date.now() - t) / 1000; cMain = calls; }
  calls = 0; const t1 = Date.now(), b = await ta.build(), tNew = (Date.now() - t1) / 1000, cNew = calls;
  log(`4) ta.build: main ${tMain != null ? tMain.toFixed(1) + ' s, ' + cMain + ' istek' : '–'} · branch ${tNew.toFixed(1)} s, ${cNew} istek · ${b.coins.length} coin, fresh listesinde ${b.coins.filter((c) => c.fresh).length} (UYGUN ${b.coins.filter((c) => c.fresh && c.fresh.ok).length})`);
  // 3) Normal / Mirror + MTF plan identical on the same bars (both builds race the market, so rerun both on one fetch)
  let eq = 0, ne = 0, eqM = 0, neM = 0; const diff = [];
  // 2) look-ahead: each listed coin, bars up to its turn bar only
  let la = 0, laOk = 0, laSl = 0; const laBad = [];
  for (const c of b.coins.slice(0, 45)) {
    const raw = await bn.klines(c.sym, '5m', { limit: 1000 });
    if (oldTa) {
      const A = oldTa.analyse(c.sym, raw, 1e8, 1), B = ta.analyse(c.sym, raw, 1e8, 1);
      JSON.stringify(A) === JSON.stringify(B) ? eq++ : (ne++, diff.push(c.sym));
      await oldTa.addMtf(A, c.sym, raw); await ta.addMtf(B, c.sym, raw); // same coin, 15m / 1h fetched twice: compare only if the bars did not move
      const strip = (m) => JSON.stringify({ ...m, draw: undefined });
      strip(A.mtf) === strip(B.mtf) ? eqM++ : neM++;
    }
    if (!c.fresh) continue;
    const [k15, k1h] = (await Promise.all([bn.klines(c.sym, '15m', { limit: 499 }), bn.klines(c.sym, '1h', { limit: 499 })])).map((k) => k.slice(0, -1).map(num));
    const k5 = raw.slice(0, -1).map(num), lv = num(raw[raw.length - 1]), now = Date.now();
    const fNow = ta.fresh(k5, k15, k1h, lv, now); if (!fNow) continue; // left the list since the build
    const [a, bb, cc, last] = upTo(k5, k15, k1h, fNow.at), fCut = ta.fresh(a, bb, cc, flat(last), fNow.at);
    la++;
    if (fCut && fCut.dir === fNow.dir && fCut.at === fNow.at && fCut.ageMin === 0) { laOk++; if (fCut.stop === fNow.stop) laSl++; } else laBad.push(`${c.sym}: şimdi ${fx(fNow)} | kesik ${fx(fCut)}${fCut ? '' : ` (kesikte ${why(a, bb, cc)})`}`);
  }
  if (oldTa) log(`3) Normal/Mirror analyse main vs branch, aynı mumlar: ${eq} aynı, ${ne} farklı${diff.length ? ' (' + diff.join(' ') + ')' : ''} · MTF planı (mtf alanı) ${eqM} aynı, ${neM} farklı`);
  log(`2) Geleceğe bakma: listedeki ${la} coin, yalnız dönüş mumuna kadarki veriyle → yön + dönüş mumu aynı: ${laOk}/${la}; SL de aynı: ${laSl}/${laOk} (SL, dönüşten sonra yeni 15m swing onaylanırsa değişir: kural canlı 15m swing'i kullanır)${laBad.length ? '\n   ' + laBad.join('\n   ') : ''}`);
  log(`   liste (build anı): ${b.coins.filter((c) => c.fresh).sort((x, y) => (y.fresh.ok ? 1 : 0) - (x.fresh.ok ? 1 : 0) || x.fresh.ageMin - y.fresh.ageMin).map((c) => `${c.sym.replace('USDT', '')} ${c.fresh.dir > 0 ? 'L' : 'S'} ${c.fresh.ageMin}dk ${c.fresh.slPct}% ${c.fresh.ok ? 'UYGUN' : 'SL-uygun-değil'}`).join(', ') || 'boş'}`);
  fs.writeFileSync('bt/out/ta-snap.json', JSON.stringify(b));
  fs.writeFileSync('bt/out/fresh-check.md', out.join('\n') + '\n');
})().catch((e) => { log('FAILED ' + e.stack); fs.writeFileSync('bt/out/fresh-check.md', out.join('\n') + '\n'); });
