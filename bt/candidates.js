// Liquidity sweep candidates (bt only until they pass): entry families × exit profiles. Fields come from extra.js sweep().
const EXITS = {
  std: { sl_atr_k: 1, sl_min: 0.8, sl_max: 2.5, tp_mult: 3, max_hold_h: 12 },
  near: { sl_atr_k: 1, sl_min: 0.8, sl_max: 2.5, tp_mult: 1.5, max_hold_h: 8 },
  wide: { sl_atr_k: 1.5, sl_min: 1.2, sl_max: 4, tp_mult: 2, max_hold_h: 12 },
  atr15: { sl_atr_k: 1.5, sl_min: 1.5, sl_max: 15, tp_mult: 1.5, max_hold_h: 8 },
  cap6: { sl_atr_k: 1.5, sl_min: 1.5, sl_max: 6, tp_mult: 1.5, max_hold_h: 8 },
};
const ENTRIES = {
  sw24: { long: [['sw24', '==', 1]], short: [['sw24', '==', -1]], desc: '24 saatlik dip/tepe iğneyle alındı, kapanış seviyenin içinde' },
  sw24vr: { long: [['sw24', '==', 1], ['vr', '>=', 1.3]], short: [['sw24', '==', -1], ['vr', '>=', 1.3]], desc: 'sw24 + hacim ≥1,3×' },
  sw24tr: { long: [['sw24', '==', 1], ['ema50', '==', 1]], short: [['sw24', '==', -1], ['ema50', '==', -1]], desc: 'sw24 EMA50 trendi yönünde (trend içi likidite avı)' },
  sw24rev: { long: [['sw24', '==', 1], ['ch24', '<=', -3]], short: [['sw24', '==', -1], ['ch24', '>=', 3]], desc: 'sw24, 24s hareketin tersine (tükenme sonrası dönüş)' },
  sw24rsi: { long: [['sw24', '==', 1], ['rsi', '<=', 40]], short: [['sw24', '==', -1], ['rsi', '>=', 60]], desc: 'sw24 + RSI aşırı bölgede' },
  sw24w: { long: [['sw24', '==', 1], ['swW', '>=', 0.5]], short: [['sw24', '==', -1], ['swW', '>=', 0.5]], desc: 'sw24 + red iğnesi mumun ≥%50’si' },
  sw12w: { long: [['sw12', '==', 1], ['swW', '>=', 0.5], ['vr', '>=', 1.2]], short: [['sw12', '==', -1], ['swW', '>=', 0.5], ['vr', '>=', 1.2]], desc: '12 saatlik sweep + iğne ≥%50 + hacim ≥1,2×' },
  swC: { long: [['swC', '==', 1]], short: [['swC', '==', -1]], desc: 'Onaylı sweep: önceki mum 24s seviyeyi süpürdü, bu mum onun diğer ucunun ötesinde kapandı' },
  swCtf: { long: [['swC', '==', 1], ['tf4h', '==', 1]], short: [['swC', '==', -1], ['tf4h', '==', -1]], desc: 'Onaylı sweep + 4s trend aynı yönde' },
};
const CANDIDATES = [];
for (const [e, en] of Object.entries(ENTRIES)) for (const [x, exit] of Object.entries(EXITS))
  CANDIDATES.push({ id: `S-${e}-${x}`, family: 'sweep', long: en.long, short: en.short, exit, cooldownH: 12, desc: `${en.desc}; çıkış ${x}` });
// Trailing-stop grid on the L-engatr entry (8 Dec): activation × trail distance, both in SL multiples, far cap 4×SL.
const ENG = { long: [['engulf', '==', 1], ['ema50', '==', 1], ['vr', '>=', 1.2]], short: [['engulf', '==', -1], ['ema50', '==', -1], ['vr', '>=', 1.2]] };
for (const [act, k] of [[0.5, 0.5], [1, 1], [1.5, 0.5], [1, 0.75]])
  CANDIDATES.push({ id: `T-engatr-a${act}-k${k}`, family: 'trail', ...ENG, exit: { ...EXITS.atr15, tp_mult: 4, trail_act: act, trail_k: k }, cooldownH: 12, desc: `L-engatr girişi; +${act}×SL sonrası stop ${k}×SL geriden izler, üst hedef 4×SL, 8 saat` });
// Trendline lab (9 Dec, Ali: "aynı resme bakan retail ne yapar, balina ne yapar"). Fields from extra.js trendline().
// RETAIL = trade the line the textbook way (breakout / bounce); WHALE = trade against retail's obvious stops and breakouts
// (stop sweep beyond the line, failed breakout). Each entry × every exit profile; pick on IS (< 1 Nov), judge on OOS.
const TL = {
  rBrk: ['retail', { long: [['tlBrk', '==', 1]], short: [['tlBrk', '==', -1]] }, 'Retail: 1s kapanış trend çizgisini kırdı, kırılım yönünde gir'],
  rBrkVr: ['retail', { long: [['tlBrk', '==', 1], ['vr', '>=', 1.3]], short: [['tlBrk', '==', -1], ['vr', '>=', 1.3]] }, 'Retail: hacimli (≥1,3×) çizgi kırılımı'],
  rBrkTr: ['retail', { long: [['tlBrk', '==', 1], ['ema50', '==', 1]], short: [['tlBrk', '==', -1], ['ema50', '==', -1]] }, 'Retail: EMA50 yönünde çizgi kırılımı'],
  rBnc: ['retail', { long: [['tlBnc', '==', 1]], short: [['tlBnc', '==', -1]] }, 'Retail: çizgiye değip geri dönen mum (destekten al, dirençten sat)'],
  rBncTr: ['retail', { long: [['tlBnc', '==', 1], ['ema50', '==', 1]], short: [['tlBnc', '==', -1], ['ema50', '==', -1]] }, 'Retail: EMA50 yönünde çizgiden dönüş'],
  wSwp: ['whale', { long: [['tlSwp', '==', 1]], short: [['tlSwp', '==', -1]] }, 'Balina: iğne çizginin ötesindeki stopları aldı, kapanış çizginin içinde, ters yöne gir'],
  wSwpTr: ['whale', { long: [['tlSwp', '==', 1], ['ema50', '==', 1]], short: [['tlSwp', '==', -1], ['ema50', '==', -1]] }, 'Balina: EMA50 yönünde çizgi stop avı'],
  wSwpVr: ['whale', { long: [['tlSwp', '==', 1], ['vr', '>=', 1.3]], short: [['tlSwp', '==', -1], ['vr', '>=', 1.3]] }, 'Balina: hacimli (≥1,3×) çizgi stop avı'],
  wFake: ['whale', { long: [['tlFake', '==', 1]], short: [['tlFake', '==', -1]] }, 'Balina: önceki mum çizgiyi kırdı (retail girdi), bu mum geri döndü: sahte kırılımın tersine gir'],
  wFakeTr: ['whale', { long: [['tlFake', '==', 1], ['ema50', '==', 1]], short: [['tlFake', '==', -1], ['ema50', '==', -1]] }, 'Balina: EMA50 yönünde sahte kırılım tersi'],
};
for (const [e, [fam, en, desc]] of Object.entries(TL)) for (const [x, exit] of Object.entries(EXITS))
  CANDIDATES.push({ id: `TL-${e}-${x}`, family: `tl-${fam}`, long: en.long, short: en.short, exit, cooldownH: 12, desc: `${desc}; çıkış ${x}` },
    // Mirror (Ali, 9 Dec: "normali öldüyse mirror etkisini de koy"): same signal, opposite side, same exit profile.
    { id: `TLM-${e}-${x}`, family: `tlm-${fam}`, long: en.short, short: en.long, exit, cooldownH: 12, desc: `AYNA · ${desc} → ters yönde; çıkış ${x}` });
// Two-line setups (9 Dec, Ali: long trend line on 1h + current counter line on 15m, position only when they are opposite).
// Fields from src/twoline.js via bt/backtest.js tl2(); checked only right after a 15m close.
const TL2 = {
  r2brk: ['retail', 'kısa karşı çizgi uzun trend yönünde kırıldı (geri çekilme bitti)'],
  r2bnc: ['retail', 'uzun trend çizgisine değip trend yönünde kapandı'],
  w2swp: ['whale', 'iğne uzun trend çizgisinin ötesindeki stopları aldı, kapanış trend tarafında'],
  w2fake: ['whale', 'kısa çizgi kırılımı geri döndü (retail tuzakta), uzun trendin tersine'],
};
for (const [f, [fam, desc]] of Object.entries(TL2)) for (const [x, exit] of Object.entries(EXITS)) {
  CANDIDATES.push({ id: `T2-${f}-${x}`, family: `t2-${fam}`, long: [[f, '==', 1]], short: [[f, '==', -1]], exit, cooldownH: 4, desc: `İki çizgi · ${desc}; çıkış ${x}` },
    { id: `T2M-${f}-${x}`, family: `t2m-${fam}`, long: [[f, '==', -1]], short: [[f, '==', 1]], exit, cooldownH: 4, desc: `AYNA · iki çizgi · ${desc} → ters yön; çıkış ${x}` });
}
// Order-block trend + pullback (9 Dec, Ali's SMC claim): src/ob.js on 1h OBs, entry on the 15m close that ends the pullback.
const OBE = { ob: 'son zıt renk OB (pullback) uzun trend yönünde aşıldı', obS: 'ob + en eski OB çizgisinin eğimi trend yönünde', obL: 'ob + fiyat en eski OB çizgisinin trend tarafında' };
for (const [f, desc] of Object.entries(OBE)) for (const [x, exit] of Object.entries(EXITS)) {
  CANDIDATES.push({ id: `OB-${f}-${x}`, family: 'ob', long: [[f, '==', 1]], short: [[f, '==', -1]], exit, cooldownH: 4, desc: `Order block · ${desc}; çıkış ${x}` },
    { id: `OBM-${f}-${x}`, family: 'obm', long: [[f, '==', -1]], short: [[f, '==', 1]], exit, cooldownH: 4, desc: `AYNA · order block · ${desc} → ters yön; çıkış ${x}` });
}
// Order blocks on 5m (own detector, src/structure.js). OX = Ali's rule of 9 Dec: of the 5 newest OBs the 2 newest are one
// colour (pullback) and the 3 before them the opposite colour (long trend); entry when a close breaks the short line;
// structural stop/TP. OXL = the earlier rule (oldest vs newest shown colour). M = mirror on its own structure.
// OXB / OXLB = case (b), Ali 9 Dec: the long line broke → the new direction, stop past the OB of the breaking move, TP at the
// oldest of the 5 shown OBs.
for (const [f, nm, desc] of [['ox', 'OX', '2 yeni + 3 eski zıt renk OB'], ['oxl', 'OXL', 'en eski / en yeni OB rengi'], ['oxb', 'OXB', '2+3 OB · uzun çizgi kırıldı, ters yön'], ['oxlb', 'OXLB', 'eski/yeni renk · uzun çizgi kırıldı, ters yön']]) {
  for (const [x, exit] of Object.entries({ yapi: { struct: 'n', f, max_hold_h: 12 }, yapi15R: { struct: 'r', f, max_hold_h: 12 }, std: EXITS.std, atr15: EXITS.atr15 }))
    CANDIDATES.push({ id: `${nm}-${x}`, family: f, long: [[f, '==', 1]], short: [[f, '==', -1]], exit, cooldownH: 2, desc: `OB 5dk · ${desc} · kısa çizgi kırıldı; çıkış ${x}` });
  for (const [x, exit] of Object.entries({ yapi: { struct: 'm', f, max_hold_h: 12 }, yapi15R: { struct: 'mr', f, max_hold_h: 12 }, std: EXITS.std, atr15: EXITS.atr15 }))
    CANDIDATES.push({ id: `${nm}M-${x}`, family: `${f}m`, long: [[f, '==', -1]], short: [[f, '==', 1]], exit, cooldownH: 2, desc: `AYNA · OB 5dk · ${desc} · ters yön, kendi yapısı; çıkış ${x}` });
}
// (c) CHoCH entry (Ali, 10 Dec): 5m CHoCH close, SL farthest wick of the CHoCH leg, TP 2R; CHC = stop ≤ 3 ATR; M = mirror
for (const [f, nm, desc] of [['ch', 'CH', 'CHoCH, SL en uç fitil, TP 2R'], ['chc', 'CHC', 'CHoCH, stop ≤ 3 ATR, TP 2R']]) {
  CANDIDATES.push({ id: `${nm}-2R`, family: f, long: [[f, '==', 1]], short: [[f, '==', -1]], exit: { struct: 'n', f, max_hold_h: 12 }, cooldownH: 1, desc: `5dk ${desc}` });
  CANDIDATES.push({ id: `${nm}M-2R`, family: `${f}m`, long: [[f, '==', -1]], short: [[f, '==', 1]], exit: { struct: 'm', f, max_hold_h: 12 }, cooldownH: 1, desc: `AYNA · 5dk ${desc}` });
}
// Pump test (Ali, 11 Dec: UMA/ZETA won after a CHoCH at the top of a big vertical pump): CH-2R only after a ≥X % move in
// the last W h. PS = short CHoCH after pump, PL = long CHoCH after pump, DL = long CHoCH after dump, DS = short after dump.
const NEVER = [['ch', '==', 9]];
for (const w of [2, 4]) for (const x of [10, 20, 30]) {
  const c = { cooldownH: 1, exit: { struct: 'n', f: 'ch', max_hold_h: 12 }, family: 'chpump' };
  CANDIDATES.push({ id: `PS${w}h${x}`, ...c, long: NEVER, short: [['ch', '==', -1], [`pu${w}`, '>=', x]], desc: `short CHoCH, ${w}s içinde ≥%${x} pump sonrası` });
  CANDIDATES.push({ id: `PL${w}h${x}`, ...c, long: [['ch', '==', 1], [`pu${w}`, '>=', x]], short: NEVER, desc: `long CHoCH, ${w}s içinde ≥%${x} pump sonrası` });
  CANDIDATES.push({ id: `DL${w}h${x}`, ...c, long: [['ch', '==', 1], [`dn${w}`, '>=', x]], short: NEVER, desc: `long CHoCH, ${w}s içinde ≥%${x} düşüş sonrası` });
  CANDIDATES.push({ id: `DS${w}h${x}`, ...c, long: NEVER, short: [['ch', '==', -1], [`dn${w}`, '>=', x]], desc: `short CHoCH, ${w}s içinde ≥%${x} düşüş sonrası` });
}
module.exports = { CANDIDATES, EXITS, ENTRIES, TL };
