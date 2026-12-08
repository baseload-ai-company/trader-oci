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
module.exports = { CANDIDATES, EXITS, ENTRIES };
