// Order-block trend/pullback (Ali, 9 Dec): "LuxAlgo SMC order block'larında en eskinin renginde çektiğim çizgi uzun trendi,
// son zıt renk OB pullback'i (kısa trendi) temsil eder; kısa dönem bitip uzun trend devam edince işlem açarım".
// Own SMC-style detection (not LuxAlgo code). On 1h bars: swing highs/lows (±K). A close above the latest unbroken swing
// high = bullish break of structure; the bullish OB is the down candle with the lowest low between that swing and the break
// (fallback: lowest-low candle). Mirror for bearish OBs. Bars: [openTime, o, h, l, c] numbers.
// obSig on the last completed 15m bar (entry = open of the next bar):
//   trend = colour of the OLDEST OB in the window (+1 bullish, -1 bearish); trend line through the two oldest OBs of that
//   colour (bullish: their lows, bearish: their highs). Pullback = the LATEST OB has the opposite colour.
//   ob    ±1 pullback over: this 15m close went past the latest opposite OB in the trend direction (prev close not)
//   obS   ±1 ob + trend line slope agrees with the colour (rising for bullish)
//   obL   ±1 ob + price still on the trend side of the trend line
const K = 3;

function orderBlocks(h1) {
  const n = h1.length, hi = h1.map((b) => b[2]), lo = h1.map((b) => b[3]), op = h1.map((b) => b[1]), cl = h1.map((b) => b[4]);
  const isPiv = (i, up) => { for (let j = i - K; j <= i + K; j++) if (j !== i && (up ? hi[j] > hi[i] : lo[j] < lo[i])) return false; return true; };
  const obs = [];
  let sh = null, sl = null; // latest swing high / low not yet broken: index
  for (let i = 2 * K; i < n; i++) {
    const p = i - K; // pivot confirmed K bars later
    if (isPiv(p, true)) sh = p;
    if (isPiv(p, false)) sl = p;
    if (sh != null && cl[i] > hi[sh] && cl[i - 1] <= hi[sh]) {
      let k = -1;
      for (let j = sh; j < i; j++) if (cl[j] < op[j] && (k < 0 || lo[j] < lo[k])) k = j;
      if (k < 0) for (let j = sh; j < i; j++) if (k < 0 || lo[j] < lo[k]) k = j;
      obs.push({ d: 1, i: k, t: h1[k][0], top: hi[k], bot: lo[k], at: i });
      sh = null;
    }
    if (sl != null && cl[i] < lo[sl] && cl[i - 1] >= lo[sl]) {
      let k = -1;
      for (let j = sl; j < i; j++) if (cl[j] > op[j] && (k < 0 || hi[j] > hi[k])) k = j;
      if (k < 0) for (let j = sl; j < i; j++) if (k < 0 || hi[j] > hi[k]) k = j;
      obs.push({ d: -1, i: k, t: h1[k][0], top: hi[k], bot: lo[k], at: i });
      sl = null;
    }
  }
  return obs.sort((a, b) => a.t - b.t);
}

function obSig(h1, m15) {
  const z = { trend: 0, pb: 0, ob: 0, obS: 0, obL: 0 };
  const obs = orderBlocks(h1);
  if (obs.length < 3) return { ...z, obs };
  const trend = obs[0].d, same = obs.filter((o) => o.d === trend), last = obs[obs.length - 1];
  if (same.length < 2) return { ...z, trend, obs };
  const [a, b] = same.slice(0, 2), va = trend > 0 ? a.bot : a.top, vb = trend > 0 ? b.bot : b.top;
  const slope = (vb - va) / (b.t - a.t), lineAt = (t) => vb + slope * (t - b.t);
  const out = { ...z, trend, obs, line: { ta: a.t, va, tb: b.t, vb }, pbOb: last.d === -trend ? last : null };
  if (last.d !== -trend) return out;
  out.pb = 1;
  const x = m15.length - 1, c = m15[x][4], cp = m15[x - 1][4], edge = trend > 0 ? last.top : last.bot;
  if (trend * (c - edge) > 0 && trend * (cp - edge) <= 0) {
    out.ob = trend;
    if (Math.sign(slope) === trend) out.obS = trend;
    if (trend * (c - lineAt(m15[x][0])) > 0) out.obL = trend;
  }
  return out;
}

module.exports = { orderBlocks, obSig };
