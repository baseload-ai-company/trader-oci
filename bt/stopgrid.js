// Stop-distance grid: every live entry family × SL = ATR1h × k (k 1–3, floor 0.8 %, cap 15 %) × TP = SL × m (m 1–3), 12 h hold.
const S = require('../src/strategies').ALL_STRATEGIES;
const get = (id) => S.find((x) => x.id === id);
const ENTRY = { // entry family -> the live strategy that carries it (its own exit is the baseline)
  mom: 'L-atr15', mombtc: 'L-btc', engulf: 'L-engatr', engbtc: 'L-engbtc', engrsi: 'L-engrsi', engvr: 'L-engvr',
  macdema: 'L-macdema', emat: 'L-emat', sweeptr: 'L-sweeptr', st: 'L-st',
};
const KS = [1, 1.5, 2, 2.5, 3], MS = [1, 1.5, 2, 3];
const CANDIDATES = [];
for (const [fam, id] of Object.entries(ENTRY)) {
  const b = get(id);
  for (const k of KS) for (const m of MS)
    CANDIDATES.push({ id: `G-${fam}-k${k}-m${m}`, family: fam, k, m, long: b.long, short: b.short, cooldownH: 12,
      exit: { sl_atr_k: k, sl_min: 0.8, sl_max: 15, tp_mult: m, max_hold_h: 12 }, desc: `${id} girişi, SL ATR×${k}, TP ${m}×SL` });
}
module.exports = { CANDIDATES, ENTRY };
