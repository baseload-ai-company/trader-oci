// Strategy lab: every strategy is data. long/short = condition lists [field, op, value] over the hourly snapshot.
// Fields: px ch24 ch4h ch1h (%) atr1h (%) vr (x) rng (0–1) fund (%) qvM (M USDT) emaX emaT allig bbp bbw (%)
// macdH (bp) macdX (±1 cross) rsi (0–100) ema50 (±1 side) stDir stFlip (Supertrend 10,3)
// price action: engulf pin brk (±1) inside (1); multi-timeframe: tf4h (±1 vs 4h EMA9) tf4hUp (±1, 2 rising/falling 4h bars); btc.<field> for BTC.
// liquidity sweep: sw24 sw12 (±1: last 1h wick took the prior 24/12-bar low/high, close back inside) swD (% beyond level)
// swW (rejection wick share 0–1) swC (±1: previous bar swept, this bar closed beyond its other extreme).
// exit: SL = clamp(ATR1h × sl_atr_k, sl_min, sl_max) %, TP = SL × tp_mult, max_hold_h hours.
const MOM_L = [['ch24', '>', 0], ['ch4h', '>', 0], ['ch1h', '>', 0], ['rng', '>=', 0.7], ['vr', '>=', 1.3], ['fund', '<=', 0.05], ['btc.ch1h', '>', -0.5]];
const MOM_S = [['ch24', '<', 0], ['ch4h', '<', 0], ['ch1h', '<', 0], ['rng', '<=', 0.3], ['vr', '>=', 1.3], ['fund', '>=', -0.05], ['btc.ch1h', '<', 0.5]];
const EX_STD = { sl_atr_k: 1, sl_min: 0.8, sl_max: 2.5, tp_mult: 3, max_hold_h: 12 };
const EX_WIDE = { sl_atr_k: 1.5, sl_min: 1.2, sl_max: 4, tp_mult: 2, max_hold_h: 12 };
const EX_ATR15 = { sl_atr_k: 1.5, sl_min: 1.5, sl_max: 15, tp_mult: 1.5, max_hold_h: 8 }; // stop outside 1h noise, nearer target; lev follows the stop
const EX_NEAR = { sl_atr_k: 1, sl_min: 0.8, sl_max: 2.5, tp_mult: 1.5, max_hold_h: 8 }; // nearer target: losses that saw half the TP then reversed
const EX_ATR2 = { sl_atr_k: 1.5, sl_min: 1.5, sl_max: 15, tp_mult: 2, max_hold_h: 12 }; // ATR15 stop, farther target for winners
const EX_ATR15T = { ...EX_ATR15, tp_mult: 4, trail_act: 1, trail_k: 0.5 }; // ATR15 stop; after +1×SL the stop trails 0.5×SL behind the best price, far cap 4×SL
const EX_ATR = { sl_atr_k: 1, sl_min: 0.8, sl_max: 12, tp_mult: 2, max_hold_h: 12 }; // stop follows real ATR; leverageFor() lowers lev to keep SL inside liq

const STRATEGIES = [
  { id: 'v1', long: MOM_L, short: MOM_S, exit: EX_STD, cooldownH: 0,
    desc: 'Momentum devamı + BTC rejimi; SL = ATR1h ×1 (0,8–2,5 %), TP = 3×SL, 12 saat' },
  { id: 'v2', long: MOM_L, short: MOM_S, exit: EX_STD, cooldownH: 12,
    desc: 'v1 + aynı coine 12 saat tekrar giriş yok' },
  { id: 'L-wide', long: MOM_L, short: MOM_S, exit: EX_WIDE, cooldownH: 12,
    desc: 'v2 girişleri, geniş stop: SL = ATR1h ×1,5 (1,2–4 %), TP = 2×SL' },
  { id: 'L-btc', long: [...MOM_L, ['btc.ch1h', '>', 0]], short: [...MOM_S, ['btc.ch1h', '<', 0]], exit: EX_STD, cooldownH: 12,
    desc: 'v2 girişleri + BTC aynı yönde' },
  { id: 'L-mirror', long: MOM_S, short: MOM_L, exit: EX_STD, cooldownH: 12,
    desc: 'Ayna: v2 sinyalinin tersine gir (aşırı uzamış hareketi sönümle)' },
  { id: 'L-emax', long: [['emaX', '==', 1], ['vr', '>=', 1.3], ['ch1h', '>', 0]], short: [['emaX', '==', -1], ['vr', '>=', 1.3], ['ch1h', '<', 0]], exit: EX_STD, cooldownH: 12,
    desc: 'EMA9/21 kesişimi (1s) + hacim teyidi' },
  { id: 'L-allig', long: [['allig', '==', 1], ['ch4h', '>', 0], ['vr', '>=', 1.2]], short: [['allig', '==', -1], ['ch4h', '<', 0], ['vr', '>=', 1.2]], exit: EX_WIDE, cooldownH: 12,
    desc: 'Alligator dizilimi (dudak>diş>çene) + 4s yön + hacim' },
  { id: 'L-bbbrk', long: [['bbp', '>=', 1], ['bbw', '>=', 2], ['vr', '>=', 1.5]], short: [['bbp', '<=', 0], ['bbw', '>=', 2], ['vr', '>=', 1.5]], exit: EX_STD, cooldownH: 12,
    desc: 'Bollinger(20,2) bant kırılımı + genişlik ≥2 % + hacim ≥1,5×' },
  { id: 'L-atr', long: MOM_L, short: MOM_S, exit: EX_ATR, cooldownH: 12,
    desc: 'v2 girişleri, gerçek ATR stopu: SL = ATR1h ×1 (0,8–12 %), TP = 2×SL; kaldıraç stopa göre düşer' },
  { id: 'L-atrfit', long: [...MOM_L, ['atr1h', '<=', 2.5]], short: [...MOM_S, ['atr1h', '<=', 2.5]], exit: EX_STD, cooldownH: 12,
    desc: 'v2 girişleri, yalnız ATR1h ≤ 2,5 % coinler (stop gürültünün içinde kalmasın)' },
  { id: 'L-macd', long: [['macdX', '==', 1], ['ema50', '==', 1], ['vr', '>=', 1.2]], short: [['macdX', '==', -1], ['ema50', '==', -1], ['vr', '>=', 1.2]], exit: EX_WIDE, cooldownH: 12,
    desc: 'MACD(12,26,9) histogram kesişimi + EMA50 yönü + hacim ≥1,2×' },
  { id: 'L-rsi', long: [['ema50', '==', 1], ['rsi', '>=', 40], ['rsi', '<=', 55], ['ch1h', '>', 0]], short: [['ema50', '==', -1], ['rsi', '>=', 45], ['rsi', '<=', 60], ['ch1h', '<', 0]], exit: EX_STD, cooldownH: 12,
    desc: 'Trend içi geri çekilme: EMA50 yönünde, RSI(14) 40–55 (short 45–60), son saat dönüş' },
  { id: 'L-st', long: [['stFlip', '==', 1], ['vr', '>=', 1.2]], short: [['stFlip', '==', -1], ['vr', '>=', 1.2]], exit: EX_ATR, cooldownH: 12,
    desc: 'Supertrend(10,3) dönüşü + hacim; ATR stop, kaldıraç stopa göre' },
  { id: 'L-stfade', long: [['stFlip', '==', 1], ['ch24', '<=', -5]], short: [['stFlip', '==', -1], ['ch24', '>=', 5]], exit: EX_WIDE, cooldownH: 12,
    desc: 'Supertrend dönüşü 24s hareketin tersine (Saga6 fikri: yorulan trendi sönümle)' },
  { id: 'L-engulf', long: [['engulf', '==', 1], ['ema50', '==', 1], ['vr', '>=', 1.2]], short: [['engulf', '==', -1], ['ema50', '==', -1], ['vr', '>=', 1.2]], exit: EX_STD, cooldownH: 12,
    desc: 'Price action: yutan mum (1s) EMA50 yönünde + hacim' },
  { id: 'L-pin', long: [['pin', '==', 1], ['rsi', '<=', 45]], short: [['pin', '==', -1], ['rsi', '>=', 55]], exit: EX_STD, cooldownH: 12,
    desc: 'Price action: pin bar reddi (uzun fitil) + RSI aşırı bölgeye yakın' },
  { id: 'L-brk', long: [['brk', '==', 1], ['vr', '>=', 1.5]], short: [['brk', '==', -1], ['vr', '>=', 1.5]], exit: EX_WIDE, cooldownH: 12,
    desc: 'Price action: 1s kapanış önceki 24 saatin zirve/dibini kırdı + hacim ≥1,5×' },
  { id: 'L-mtf', long: [['tf4h', '==', 1], ['tf4hUp', '==', 1], ['ema50', '==', 1], ['rsi', '>=', 45], ['rsi', '<=', 65], ['ch1h', '>', 0]], short: [['tf4h', '==', -1], ['tf4hUp', '==', -1], ['ema50', '==', -1], ['rsi', '>=', 35], ['rsi', '<=', 55], ['ch1h', '<', 0]], exit: EX_STD, cooldownH: 12,
    desc: 'Çoklu zaman dilimi: 4s trend + 4s ardışık yön + 1s EMA50 aynı yönde, RSI aşırı değil' },
  { id: 'L-mtfpa', long: [['tf4h', '==', 1], ['engulf', '==', 1]], short: [['tf4h', '==', -1], ['engulf', '==', -1]], exit: EX_STD, cooldownH: 12,
    desc: 'Çoklu zaman dilimi + price action: 4s trend yönünde 1s yutan mum' },
  // [2026-11-27] Lab refill: 7 slots open after 11 retirements. Built from what survived (trend-side entries with
  // confirmation: engulf+EMA50, EMA cross, BTC filter, wide stop) — breakout, fade and strict-MTF ideas are not repeated.
  { id: 'L-engwide', long: [['engulf', '==', 1], ['ema50', '==', 1], ['vr', '>=', 1.2]], short: [['engulf', '==', -1], ['ema50', '==', -1], ['vr', '>=', 1.2]], exit: EX_WIDE, cooldownH: 12,
    desc: 'L-engulf girişleri, geniş stop: SL = ATR1h ×1,5 (1,2–4 %), TP = 2×SL' },
  { id: 'L-engbtc', long: [['engulf', '==', 1], ['ema50', '==', 1], ['vr', '>=', 1.2], ['btc.ch1h', '>', 0]], short: [['engulf', '==', -1], ['ema50', '==', -1], ['vr', '>=', 1.2], ['btc.ch1h', '<', 0]], exit: EX_STD, cooldownH: 12,
    desc: 'L-engulf girişleri + BTC son saat aynı yönde' },
  { id: 'L-btcwide', long: [...MOM_L, ['btc.ch1h', '>', 0]], short: [...MOM_S, ['btc.ch1h', '<', 0]], exit: EX_WIDE, cooldownH: 12,
    desc: 'L-btc girişleri, geniş stop: SL = ATR1h ×1,5 (1,2–4 %), TP = 2×SL' },
  { id: 'L-emat', long: [['emaX', '==', 1], ['ema50', '==', 1], ['vr', '>=', 1.3]], short: [['emaX', '==', -1], ['ema50', '==', -1], ['vr', '>=', 1.3]], exit: EX_STD, cooldownH: 12,
    desc: 'EMA9/21 kesişimi yalnız EMA50 trendi yönünde + hacim ≥1,3×' },
  { id: 'L-macdema', long: [['macdH', '>', 0], ['emaX', '==', 1], ['vr', '>=', 1.2]], short: [['macdH', '<', 0], ['emaX', '==', -1], ['vr', '>=', 1.2]], exit: EX_WIDE, cooldownH: 12,
    desc: 'EMA9/21 kesişimi + MACD histogram aynı tarafta + hacim ≥1,2×; geniş stop' },
  { id: 'L-tfema', long: [['tf4h', '==', 1], ['emaX', '==', 1], ['ema50', '==', 1]], short: [['tf4h', '==', -1], ['emaX', '==', -1], ['ema50', '==', -1]], exit: EX_STD, cooldownH: 12,
    desc: 'Çoklu zaman dilimi (hafif): 4s EMA9 yönünde 1s EMA9/21 kesişimi + EMA50' },
  { id: 'L-impulse', long: [['ch1h', '>=', 1], ['vr', '>=', 2], ['ema50', '==', 1], ['rsi', '<=', 70]], short: [['ch1h', '<=', -1], ['vr', '>=', 2], ['ema50', '==', -1], ['rsi', '>=', 30]], exit: EX_STD, cooldownH: 12,
    desc: 'Hacimli itki: son saat ≥1 % + hacim ≥2× trend yönünde, RSI aşırı değil' },
  // [2026-11-27] Stop-noise test: 8 of 22 real v2 losses were stopped within 5 min with a fixed 2.5 % stop on coins whose
  // ATR1h is 4–11 %. Stop = ATR1h ×1.5 (1.5–15 %), TP = 1.5×SL, 8 h. Replaces retired-by-hand L-stfade and L-atrfit.
  { id: 'L-atr15', long: MOM_L, short: MOM_S, exit: EX_ATR15, cooldownH: 12,
    desc: 'v2 girişleri, ATR stopu: SL = ATR1h ×1,5 (1,5–15 %), TP = 1,5×SL, 8 saat; kaldıraç stopa göre düşer' },
  { id: 'L-engatr', long: [['engulf', '==', 1], ['ema50', '==', 1], ['vr', '>=', 1.2]], short: [['engulf', '==', -1], ['ema50', '==', -1], ['vr', '>=', 1.2]], exit: EX_ATR15, cooldownH: 12,
    desc: 'L-engulf girişleri, ATR stopu: SL = ATR1h ×1,5 (1,5–15 %), TP = 1,5×SL, 8 saat' },
  // [2026-11-27 21:00] Lab refill (3 slots): L-engulf losses saw half the TP then reversed (45.5 %) → nearer TP;
  // L-btc losses stopped within 15 min (53.3 %) → ATR stop outside noise; engulf late entries → RSI not stretched.
  { id: 'L-engnear', long: [['engulf', '==', 1], ['ema50', '==', 1], ['vr', '>=', 1.2]], short: [['engulf', '==', -1], ['ema50', '==', -1], ['vr', '>=', 1.2]], exit: EX_NEAR, cooldownH: 12,
    desc: 'L-engulf girişleri, yakın hedef: SL = ATR1h ×1 (0,8–2,5 %), TP = 1,5×SL, 8 saat' },
  { id: 'L-btcatr', long: [...MOM_L, ['btc.ch1h', '>', 0]], short: [...MOM_S, ['btc.ch1h', '<', 0]], exit: EX_ATR15, cooldownH: 12,
    desc: 'L-btc girişleri, ATR stopu: SL = ATR1h ×1,5 (1,5–15 %), TP = 1,5×SL, 8 saat; kaldıraç stopa göre düşer' },
  { id: 'L-engrsi', long: [['engulf', '==', 1], ['ema50', '==', 1], ['vr', '>=', 1.2], ['rsi', '>=', 40], ['rsi', '<=', 65]], short: [['engulf', '==', -1], ['ema50', '==', -1], ['vr', '>=', 1.2], ['rsi', '>=', 35], ['rsi', '<=', 60]], exit: EX_STD, cooldownH: 12,
    desc: 'L-engulf girişleri, RSI(14) 40–65 (short 35–60): uzamış harekette geç girişi ele' },
  { id: 'L-engbtcatr', long: [['engulf', '==', 1], ['ema50', '==', 1], ['vr', '>=', 1.2], ['btc.ch1h', '>', 0]], short: [['engulf', '==', -1], ['ema50', '==', -1], ['vr', '>=', 1.2], ['btc.ch1h', '<', 0]], exit: EX_ATR15, cooldownH: 12,
    desc: 'L-engatr girişleri + BTC son saat aynı yönde; ATR stopu SL = ATR1h ×1,5 (1,5–15 %), TP = 1,5×SL, 8 saat' },
  // [2026-11-29 07:00] Lab refill (2 slots): ATR15 stop lifted engulf PF 1.34 → 3.09; L-engnear lost 83.3 % of losses to
  // 15-min stops with a fixed 2.5 % stop → carry the ATR stop to the EMA-cross family (L-tfema PF 4.16) and test a farther TP on engulf.
  { id: 'L-tfatr', long: [['tf4h', '==', 1], ['emaX', '==', 1], ['ema50', '==', 1]], short: [['tf4h', '==', -1], ['emaX', '==', -1], ['ema50', '==', -1]], exit: EX_ATR15, cooldownH: 12,
    desc: 'L-tfema girişleri, ATR stopu: SL = ATR1h ×1,5 (1,5–15 %), TP = 1,5×SL, 8 saat' },
  { id: 'L-engatr2', long: [['engulf', '==', 1], ['ema50', '==', 1], ['vr', '>=', 1.2]], short: [['engulf', '==', -1], ['ema50', '==', -1], ['vr', '>=', 1.2]], exit: EX_ATR2, cooldownH: 12,
    desc: 'L-engatr girişleri, uzak hedef: SL = ATR1h ×1,5 (1,5–15 %), TP = 2×SL, 12 saat' },
  // [2026-11-29 hourly] Lab refill (1 slot): on BTC-filtered momentum the capped wide stop won (L-btcwide PF 2.31) and the
  // uncapped ATR15 stop lost (L-btcatr PF 0.80, retired) → test the capped wide stop on the engulf + BTC entry (L-engbtc PF 2.77).
  { id: 'L-engbtcwide', long: [['engulf', '==', 1], ['ema50', '==', 1], ['vr', '>=', 1.2], ['btc.ch1h', '>', 0]], short: [['engulf', '==', -1], ['ema50', '==', -1], ['vr', '>=', 1.2], ['btc.ch1h', '<', 0]], exit: EX_WIDE, cooldownH: 12,
    desc: 'L-engbtc girişleri, geniş stop: SL = ATR1h ×1,5 (1,2–4 %), TP = 2×SL, 12 saat' },
  // [2026-11-30 16:00] Lab refill (1 slot): EMA-cross family stays profitable with the std stop (L-tfema PF 1.41) but the
  // uncapped ATR15 stop loses on it (L-tfatr PF 0.93), as on BTC momentum where the capped wide stop won (L-btcwide PF 1.57)
  // → test the capped wide stop on L-tfema entries.
  { id: 'L-tfwide', long: [['tf4h', '==', 1], ['emaX', '==', 1], ['ema50', '==', 1]], short: [['tf4h', '==', -1], ['emaX', '==', -1], ['ema50', '==', -1]], exit: EX_WIDE, cooldownH: 12,
    desc: 'L-tfema girişleri, geniş stop: SL = ATR1h ×1,5 (1,2–4 %), TP = 2×SL, 12 saat' },
  // [2026-12-01 06:00] Lab refill (1 slot): the RSI filter on engulf loses only to stop noise (L-engrsi: 75 % of losses
  // stopped within 15 min, fixed 2.5 % stop), while the ATR15 stop made engulf the lab leader (L-engatr PF 1.67)
  // → test the RSI-filtered engulf entry with the ATR15 stop.
  { id: 'L-engrsiatr', long: [['engulf', '==', 1], ['ema50', '==', 1], ['vr', '>=', 1.2], ['rsi', '>=', 40], ['rsi', '<=', 65]], short: [['engulf', '==', -1], ['ema50', '==', -1], ['vr', '>=', 1.2], ['rsi', '>=', 35], ['rsi', '<=', 60]], exit: EX_ATR15, cooldownH: 12,
    desc: 'L-engrsi girişleri, ATR stopu: SL = ATR1h ×1,5 (1,5–15 %), TP = 1,5×SL, 8 saat' },
  // [2026-12-01 hourly] Lab refill (1 slot): engulf + ATR15 leads (L-engatr PF 1.57); adding BTC filter or a farther TP
  // hurt it (L-engbtcatr PF 0.65, L-engatr2 retired) → keep the exit, filter for stronger candles (volume + range side).
  { id: 'L-engvr', long: [['engulf', '==', 1], ['ema50', '==', 1], ['vr', '>=', 1.6], ['rng', '>=', 0.6]], short: [['engulf', '==', -1], ['ema50', '==', -1], ['vr', '>=', 1.6], ['rng', '<=', 0.4]], exit: EX_ATR15, cooldownH: 12,
    desc: 'L-engatr + güçlü hacim (vr ≥ 1,6) ve fiyat aralığın doğru yarısında; ATR stopu: SL = ATR1h ×1,5 (1,5–15 %), TP = 1,5×SL, 8 saat' },
  // [2026-12-01 hourly] Lab refill (1 slot): BTC-filtered momentum has the most trades (L-btc n 81, PF 1.19) but 51.8 % of
  // its losses stop within 15 min (fixed ~2.4 % stop); the uncapped ATR15 stop lost on it (L-btcatr PF 0.80, big losses),
  // the 4 %-capped wide stop won (L-btcwide PF 1.31) → middle ground: ATR stop out of noise but capped at 6 %, near TP.
  { id: 'L-btccap', long: [...MOM_L, ['btc.ch1h', '>', 0]], short: [...MOM_S, ['btc.ch1h', '<', 0]], exit: { sl_atr_k: 1.5, sl_min: 1.5, sl_max: 6, tp_mult: 1.5, max_hold_h: 8 }, cooldownH: 12,
    desc: 'L-btc girişleri, sınırlı ATR stopu: SL = ATR1h ×1,5 (1,5–6 %), TP = 1,5×SL, 8 saat' },
  // [2026-12-01] Liquidity sweep family (Ali: lab had no sweep/SMC). Offline backtest bt/ (66 coins, 4 Aug – 30 Nov 2026,
  // 5-min scan, live code): 45 sweep variants; only the trend-side sweep passed: n 184, PF 1.61 (IS Aug–Oct 1.39, OOS Nov 2.41).
  // Plain, counter-trend, RSI, volume and confirmed (swC) sweeps all PF 0.66–0.92. Takes the slot of L-tfwide (bt PF 0.80).
  { id: 'L-sweeptr', long: [['sw24', '==', 1], ['ema50', '==', 1]], short: [['sw24', '==', -1], ['ema50', '==', -1]], exit: EX_WIDE, cooldownH: 12,
    desc: 'Likidite avı (sweep) trend yönünde: 1s iğne önceki 24 saatin dibini/tepesini aldı, kapanış seviyenin içinde, EMA50 aynı yönde; geniş stop SL = ATR1h ×1,5 (1,2–4 %), TP = 2×SL' },
  // [Opus 5.5 — 2026-12-01 hourly] Lab refill (1 slot): active L-engatr (n 23, PF 1.54) — of its 12 real trades, 4 ran to
  // the 8 h time exit for net −0.40 USDT (3 of them losers): the signal fades if TP is not reached early. Same entry and
  // ATR15 stop, max hold cut to 4 h. Farther TP (L-engatr2) and nearer TP on the fixed stop (L-engnear) are retired.
  { id: 'L-engatr4h', long: [['engulf', '==', 1], ['ema50', '==', 1], ['vr', '>=', 1.2]], short: [['engulf', '==', -1], ['ema50', '==', -1], ['vr', '>=', 1.2]], exit: { sl_atr_k: 1.5, sl_min: 1.5, sl_max: 15, tp_mult: 1.5, max_hold_h: 4 }, cooldownH: 12,
    desc: 'L-engatr girişleri, kısa tutma: SL = ATR1h ×1,5 (1,5–15 %), TP = 1,5×SL, en çok 4 saat' },
  // [Opus 5.5 — 2026-12-01 17:00] Lab refill (1 slot): the RSI-not-stretched filter lifted engulf PF 1.16 → 1.36 (L-engrsi);
  // the BTC-filtered momentum entry is the busiest profitable family (L-btc n 89 PF 1.32, L-btcwide n 49 PF 1.45, capped
  // wide stop wins) but enters after a strong hour → drop stretched entries (RSI > 70 long / < 30 short), keep EX_WIDE.
  { id: 'L-btcrsi', long: [...MOM_L, ['btc.ch1h', '>', 0], ['rsi', '<=', 70]], short: [...MOM_S, ['btc.ch1h', '<', 0], ['rsi', '>=', 30]], exit: EX_WIDE, cooldownH: 12,
    desc: 'L-btcwide girişleri + RSI(14) aşırı değil (long ≤ 70, short ≥ 30); geniş stop SL = ATR1h ×1,5 (1,2–4 %), TP = 2×SL' },
  // [Opus 5.5 — 2026-12-02 04:00] Lab refill (1 slot): engulf family shadow trades (n 171) by stop size: SL 2–4 % PF 1.58,
  // 4–8 % PF 1.48, SL ≥ 8 % (ATR1h ≳ 5.3 %) PF 1.07 — the hyper-volatile coins carry the edge away. Keep the leader
  // L-engatr entry and ATR15 exit, skip coins with ATR1h > 5 %. (L-atrfit capped momentum at 2.5 % with a fixed stop; different.)
  { id: 'L-engatrlo', long: [['engulf', '==', 1], ['ema50', '==', 1], ['vr', '>=', 1.2], ['atr1h', '<=', 5]], short: [['engulf', '==', -1], ['ema50', '==', -1], ['vr', '>=', 1.2], ['atr1h', '<=', 5]], exit: EX_ATR15, cooldownH: 12,
    desc: 'L-engatr girişleri, yalnız ATR1h ≤ 5 % coinler; ATR stopu SL = ATR1h ×1,5 (1,5–7,5 %), TP = 1,5×SL, 8 saat' },
  // [Opus 5.5 — 2026-12-02 07:00] Lab refill (2 slots): on the fixed std stop both filters lifted engulf on their own
  // (L-engulf PF 1.15 → L-engbtc PF 1.95, L-engrsi PF 1.36) but were never combined; BTC + other exits (ATR15, wide) were
  // retired, so keep EX_STD. Leader L-engatr: real LONG trades EV −0.006 USDT/trade (n 16, 6 time exits) vs SHORT +0.139
  // → engulf against the 24 h move looks like a bounce that fades; require ch24 on the trade side.
  { id: 'L-engbtcrsi', long: [['engulf', '==', 1], ['ema50', '==', 1], ['vr', '>=', 1.2], ['btc.ch1h', '>', 0], ['rsi', '>=', 40], ['rsi', '<=', 65]], short: [['engulf', '==', -1], ['ema50', '==', -1], ['vr', '>=', 1.2], ['btc.ch1h', '<', 0], ['rsi', '>=', 35], ['rsi', '<=', 60]], exit: EX_STD, cooldownH: 12,
    desc: 'L-engbtc girişleri + RSI(14) 40–65 (short 35–60); SL = ATR1h ×1 (0,8–2,5 %), TP = 3×SL, 12 saat' },
  { id: 'L-engatr24', long: [['engulf', '==', 1], ['ema50', '==', 1], ['vr', '>=', 1.2], ['ch24', '>', 0]], short: [['engulf', '==', -1], ['ema50', '==', -1], ['vr', '>=', 1.2], ['ch24', '<', 0]], exit: EX_ATR15, cooldownH: 12,
    desc: 'L-engatr girişleri + 24s değişim işlem yönünde; ATR stopu SL = ATR1h ×1,5 (1,5–15 %), TP = 1,5×SL, 8 saat' },
  // [Opus 5.5 — 2026-12-04 hourly] Lab refill (1 slot): two filters each lifted the leader L-engatr (PF 1.62, n 43) on
  // their own — strong candle L-engvr (vr ≥ 1.6 + range side, PF 3.08, n 11) and calm coins L-engatrlo (ATR1h ≤ 5 %,
  // n 7, no loss) — never combined. Same entry family and ATR15 exit; L-engatr24 / L-engatr4h (WSR ≤ BSR) not repeated.
  { id: 'L-engvrlo', long: [['engulf', '==', 1], ['ema50', '==', 1], ['vr', '>=', 1.6], ['rng', '>=', 0.6], ['atr1h', '<=', 5]], short: [['engulf', '==', -1], ['ema50', '==', -1], ['vr', '>=', 1.6], ['rng', '<=', 0.4], ['atr1h', '<=', 5]], exit: EX_ATR15, cooldownH: 12,
    desc: 'L-engvr girişleri, yalnız ATR1h ≤ 5 % coinler; ATR stopu SL = ATR1h ×1,5 (1,5–7,5 %), TP = 1,5×SL, 8 saat' },
  // [Opus 5.5 — 2026-12-07 hourly] Lab refill (1 slot): engulf + ATR15 shadow trades (n 109): vr ≥ 1.6 → n 73, EV +0.236
  // USDT/trade, PF 2.44; vr < 1.6 → n 36, EV +0.002, PF 1.01 — the volume threshold alone carries the edge, ch24/ch1h side
  // add nothing. L-engvr also needs the range-side filter and is slow (n 22); test vr ≥ 1.6 alone to reach the 50-trade bar.
  { id: 'L-engvr16', long: [['engulf', '==', 1], ['ema50', '==', 1], ['vr', '>=', 1.6]], short: [['engulf', '==', -1], ['ema50', '==', -1], ['vr', '>=', 1.6]], exit: EX_ATR15, cooldownH: 12,
    desc: 'L-engatr girişleri, yalnız güçlü hacim (vr ≥ 1,6, aralık filtresi yok); ATR stopu SL = ATR1h ×1,5 (1,5–15 %), TP = 1,5×SL, 8 saat' },
  // [Opus 5.5 — 2026-12-08] Trailing test (Ali: "uygula"): L-engatr's wallet profit came from top-mover alts hitting the
  // 16–24 % TP; a fixed 1.5×SL target caps those runs. Same entry and ATR15 stop; no fixed 1.5×SL target: after +1×SL the
  // stop trails 0.5×SL behind the best 1m price (locks ≥ +0.5×SL), far cap 4×SL, 8 h. Shadow only until it earns the switch bar.
  { id: 'L-engatrtr', long: [['engulf', '==', 1], ['ema50', '==', 1], ['vr', '>=', 1.2]], short: [['engulf', '==', -1], ['ema50', '==', -1], ['vr', '>=', 1.2]], exit: EX_ATR15T, cooldownH: 12,
    desc: 'L-engatr girişleri, iz süren stop: SL = ATR1h ×1,5 (1,5–15 %); +1×SL sonrası stop en iyi fiyatın 0,5×SL gerisinden izler, üst hedef 4×SL, 8 saat' },
  // [2026-12-08] Regime slot (engine CFG.regime, not a switch candidate): L-engatr entry LONG only while BTC 24 h > +1.5 %.
  // bt walk-forward PF 2.10 (Sep 3.18 / Oct 1.35 / Nov 1.91, n 72, p 0.001); L-engatr short side PF 0.58.
  { id: 'L-engup', long: [['engulf', '==', 1], ['ema50', '==', 1], ['vr', '>=', 1.2], ['btc.ch24', '>', 1.5]], short: [['btc.ch24', '<', -1e9]], exit: EX_ATR15, cooldownH: 12,
    desc: 'Rejim slotu: BTC 24s > +%1,5 iken L-engatr girişi yalnız LONG; ATR stopu SL = ATR1h ×1,5 (1,5–15 %), TP = 1,5×SL, 8 saat' },
  // [Opus 5.5 — 2026-12-10 hourly] Lab refill (1 slot): engulf-family wallet trades (n 78): coin's own 1h change in trade
  // direction → n 49, EV +0.136 USDT/trade, PF 1.71; against → n 29, EV −0.126, PF 0.57 (the 3–15 min stop-outs). Only the
  // BTC 1h side was tested before (L-engbtc*); the coin's own ch1h side is new. Same entry and ATR15 exit as the leader.
  { id: 'L-engch1h', long: [['engulf', '==', 1], ['ema50', '==', 1], ['vr', '>=', 1.2], ['ch1h', '>', 0]], short: [['engulf', '==', -1], ['ema50', '==', -1], ['vr', '>=', 1.2], ['ch1h', '<', 0]], exit: EX_ATR15, cooldownH: 12,
    desc: 'L-engatr girişleri + coinin 1s değişimi işlem yönünde; ATR stopu SL = ATR1h ×1,5 (1,5–15 %), TP = 1,5×SL, 8 saat' },
  // [Opus 5.5 — 2026-12-16 hourly] Lab refill (1 slot): engulf + ATR15 family trades (n 128, deduped): coin's 1h change in
  // trade direction 0–5 % → n 66, EV +0.110 USDT/trade, PF 1.58 (halves 2.12 / 1.07); > 5 % (spike already run) → n 12, PF 1.00,
  // stopped within minutes (e.g. ch1h 12 %, stop in 1 min); against → n 47, PF 0.89. L-engch1h has no upper cap; cap at 5 %.
  { id: 'L-engch1hcap', long: [['engulf', '==', 1], ['ema50', '==', 1], ['vr', '>=', 1.2], ['ch1h', '>', 0], ['ch1h', '<=', 5]], short: [['engulf', '==', -1], ['ema50', '==', -1], ['vr', '>=', 1.2], ['ch1h', '<', 0], ['ch1h', '>=', -5]], exit: EX_ATR15, cooldownH: 12,
    desc: 'L-engatr girişleri + coinin 1s değişimi işlem yönünde ama en çok 5 % (sıçramanın tepesinden girme); ATR stopu SL = ATR1h ×1,5 (1,5–15 %), TP = 1,5×SL, 8 saat' },
  // [Opus 5.5 — 2026-12-16 21:00 hourly] Lab refill (2 slots): engulf + ATR15 wallet trades (n 66, deduped): LONG n 54,
  // EV +0.071 USDT/trade, PF 1.31; SHORT n 12, EV −0.126, PF 0.62 (bt short side PF 0.58 too). L-engup keeps long-only but
  // only under BTC 24 h > +1.5 % (n 14, slow); test long-only without the regime gate. Within LONG: ch24 ≥ 15 % → n 39,
  // EV +0.129, PF 1.55 (halves 2.04 / 1.03); ch24 < 15 % → n 15, PF 0.66. L-engatr24 only asked ch24 > 0 on both sides.
  { id: 'L-englong', long: [['engulf', '==', 1], ['ema50', '==', 1], ['vr', '>=', 1.2]], short: [['btc.ch24', '<', -1e9]], exit: EX_ATR15, cooldownH: 12,
    desc: 'L-engatr girişleri yalnız LONG (rejim şartı yok); ATR stopu SL = ATR1h ×1,5 (1,5–15 %), TP = 1,5×SL, 8 saat' },
  { id: 'L-engtop', long: [['engulf', '==', 1], ['ema50', '==', 1], ['vr', '>=', 1.2], ['ch24', '>=', 15]], short: [['btc.ch24', '<', -1e9]], exit: EX_ATR15, cooldownH: 12,
    desc: 'L-engatr girişleri yalnız LONG ve coin 24s ≥ +15 % (güçlü top mover); ATR stopu SL = ATR1h ×1,5 (1,5–15 %), TP = 1,5×SL, 8 saat' },
  // [Opus 5.5 — 2026-12-19 hourly] Lab refill (1 slot): engulf refinements are not repeated (4-month bt PF < 0.9 on most).
  // The proven sweep entry (L-sweeptr) hits its 4 % stop cap on coins with ATR1h 3.4–8.8 %: live shadow n 16, 10 stops. bt
  // (bt/out/results.md, S-sw24tr-cap6, 4 Aug – 30 Nov): 6 % cap + 1.5×SL target n 175, PF 1.62 (IS 1.36, OOS 2.66) vs
  // L-sweeptr n 158, PF 1.48 (1.32 / 2.29). Shadow only: not in CFG.proven.
  { id: 'L-sweepcap', long: [['sw24', '==', 1], ['ema50', '==', 1]], short: [['sw24', '==', -1], ['ema50', '==', -1]], exit: { sl_atr_k: 1.5, sl_min: 1.5, sl_max: 6, tp_mult: 1.5, max_hold_h: 8 }, cooldownH: 12,
    desc: 'L-sweeptr girişleri, sınırlı ATR stopu: SL = ATR1h ×1,5 (1,5–6 %), TP = 1,5×SL, 8 saat' },
  // [Opus 5.5 — 2026-12-21 19:00 hourly] Lab refill (2 slots): the calm-coin filter (ATR1h ≤ 5 %) is the one engulf edge that
  // holds in both halves (family n 155 deduped: stop < 7.5 % → n 46, EV +0.105 USDT/trade, PF 2.06, halves 2.53 / 1.61; stop ≥ 7.5 %
  // → n 109, PF 0.91). It was only applied to L-engatr/L-engvr. (1) L-engrsiatr shadow n 45: ATR1h ≤ 5 % → n 10, EV +0.190,
  // PF 3.39 (halves 2.03 / 5.33); the rest PF 1.15. (2) L-engbtc (fixed 2.5 % stop) n 31: ATR1h 2.5–5 % → n 23, EV +0.105,
  // PF 2.23 (halves 2.28 / 1.63); ATR < 2.5 % or > 5 % → n 8, net loss. Sweep family too thin (n 16) for a new slot.
  { id: 'L-engrsilo', long: [['engulf', '==', 1], ['ema50', '==', 1], ['vr', '>=', 1.2], ['rsi', '>=', 40], ['rsi', '<=', 65], ['atr1h', '<=', 5]], short: [['engulf', '==', -1], ['ema50', '==', -1], ['vr', '>=', 1.2], ['rsi', '>=', 35], ['rsi', '<=', 60], ['atr1h', '<=', 5]], exit: { ...EX_ATR15, sl_max: 7.5 }, cooldownH: 12,
    desc: 'L-engrsiatr girişleri, yalnız ATR1h ≤ 5 % coinler; ATR stopu SL = ATR1h ×1,5 (1,5–7,5 %), TP = 1,5×SL, 8 saat' },
  { id: 'L-engbtcmid', long: [['engulf', '==', 1], ['ema50', '==', 1], ['vr', '>=', 1.2], ['btc.ch1h', '>', 0], ['atr1h', '>=', 2.5], ['atr1h', '<=', 5]], short: [['engulf', '==', -1], ['ema50', '==', -1], ['vr', '>=', 1.2], ['btc.ch1h', '<', 0], ['atr1h', '>=', 2.5], ['atr1h', '<=', 5]], exit: EX_STD, cooldownH: 12,
    desc: 'L-engbtc girişleri, yalnız ATR1h 2,5–5 % coinler; SL = ATR1h ×1 (0,8–2,5 %), TP = 3×SL, 12 saat' },
  // [Opus 5.5 — 2026-12-24 11:00 hourly] Lab refill (1 slot): sweep family live trades (L-sweeptr + L-sweepcap, n 18 deduped):
  // ATR1h > 5 % → n 11, EV −0.251 USDT/trade, PF 0.00 (all stops, incl. the 6 % cap of L-sweepcap); ATR1h ≤ 5 % → n 7,
  // EV +0.009, PF 1.06. The calm-coin filter is the one engulf edge that held in both halves; it was never put on the
  // bt-proven sweep entry. Same entry as L-sweeptr, ATR1h ≤ 5 %, stop ATR1h ×1.5 (1.5–7.5 %) so it sits outside 1h noise.
  { id: 'L-sweeplo', long: [['sw24', '==', 1], ['ema50', '==', 1], ['atr1h', '<=', 5]], short: [['sw24', '==', -1], ['ema50', '==', -1], ['atr1h', '<=', 5]], exit: { sl_atr_k: 1.5, sl_min: 1.5, sl_max: 7.5, tp_mult: 2, max_hold_h: 12 }, cooldownH: 12,
    desc: 'L-sweeptr girişleri, yalnız ATR1h ≤ 5 % coinler; ATR stopu SL = ATR1h ×1,5 (1,5–7,5 %), TP = 2×SL, 12 saat' },
  // [Opus 5.5 — 2026-12-24 15:00 hourly] Lab refill (1 slot): engulf-family shadow trades (n 838 deduped): ATR1h ≤ 5 % and
  // |ch1h| ≤ 2 % → n 269, EV +0.120 USDT/trade, PF 2.51 (halves +10.68 / +21.71 USDT); ATR1h ≤ 5 % but |ch1h| > 2 % → n 68,
  // EV −0.102, PF 0.53 (late entry on the spike). Real engulf trades agree: n 40, PF 2.18 vs n 4 above 2 %. L-engch1hcap capped
  // at 5 % without the calm-coin filter and was retired; this caps the 1h move at 2 % inside the calm-coin band.
  { id: 'L-englocap', long: [['engulf', '==', 1], ['ema50', '==', 1], ['vr', '>=', 1.2], ['atr1h', '<=', 5], ['ch1h', '<=', 2]], short: [['engulf', '==', -1], ['ema50', '==', -1], ['vr', '>=', 1.2], ['atr1h', '<=', 5], ['ch1h', '>=', -2]], exit: { ...EX_ATR15, sl_max: 7.5 }, cooldownH: 12,
    desc: 'L-engatrlo girişleri + son saat hareketi en çok 2 % (sıçramanın tepesinden girme); ATR stopu SL = ATR1h ×1,5 (1,5–7,5 %), TP = 1,5×SL, 8 saat' },
  // [Opus 5.5 — 2026-12-26 08:00 hourly] Lab refill (1 slot): engulf-family trades (last 1 000 shadow + 204 real, deduped n 192)
  // in calm coins (ATR1h ≤ 5 %) with |ch1h| ≤ 2 %: BTC 24h AGAINST the trade side → n 35, EV +0.125 USDT/trade, PF 2.80
  // (halves +3.03 / +1.33 USDT); BTC 24h WITH the side → n 14, EV −0.051, PF 0.56. Same split in all calm engulf trades
  // (PF 1.84 vs 0.51). Relative strength: the coin's own engulf against the market tide. Opposite of retired L-engup
  // (BTC 24h > +1.5 % LONG only), not a repeat.
  { id: 'L-engrs', long: [['engulf', '==', 1], ['ema50', '==', 1], ['vr', '>=', 1.2], ['atr1h', '<=', 5], ['ch1h', '<=', 2], ['btc.ch24', '<=', 0]], short: [['engulf', '==', -1], ['ema50', '==', -1], ['vr', '>=', 1.2], ['atr1h', '<=', 5], ['ch1h', '>=', -2], ['btc.ch24', '>=', 0]], exit: { ...EX_ATR15, sl_max: 7.5 }, cooldownH: 12,
    desc: 'L-englocap girişleri + BTC 24s işlem yönünün tersinde (coinin kendi gücü); ATR stopu SL = ATR1h ×1,5 (1,5–7,5 %), TP = 1,5×SL, 8 saat' },
  // [Opus 5.5 — 2026-12-26 15:00 hourly] Lab refill (1 slot): engulf-family trades (1 000 shadow + 204 real, deduped n 194)
  // in calm coins (ATR1h ≤ 5 %) with |ch1h| ≤ 2 %: 24h move ≥ 15 % IN the trade direction → n 27, EV +0.184 USDT/trade,
  // PF 3.70 (halves +3.04 / +1.93 USDT; LONG n 21 PF 3.72, SHORT n 6 PF 3.65); 5–15 % → n 22, EV +0.010, PF 1.09.
  // Without the calm filter the same ≥ 15 % split is PF 1.00 (n 137) — why retired L-engtop (LONG only, no calm filter) failed.
  { id: 'L-englotop', long: [['engulf', '==', 1], ['ema50', '==', 1], ['vr', '>=', 1.2], ['atr1h', '<=', 5], ['ch1h', '<=', 2], ['ch24', '>=', 15]], short: [['engulf', '==', -1], ['ema50', '==', -1], ['vr', '>=', 1.2], ['atr1h', '<=', 5], ['ch1h', '>=', -2], ['ch24', '<=', -15]], exit: { ...EX_ATR15, sl_max: 7.5 }, cooldownH: 12,
    desc: 'L-englocap girişleri + coinin 24s hareketi işlem yönünde en az 15 % (iki yön, sakin coin); ATR stopu SL = ATR1h ×1,5 (1,5–7,5 %), TP = 1,5×SL, 8 saat' },
  // [Opus 5.5 — 2027-01-01 23:00 hourly] Lab refill (1 slot, L-sweepcap retired): engulf-family ATR15 trades (shadow + real,
  // deduped n 210, EV scaled to 6 USDT notional) in calm coins (ATR1h ≤ 5 %) with |ch1h| ≤ 2 % (n 62): ATR1h 3,5–5 % →
  // n 30, EV +0.190 USDT/trade, PF 3.08 (halves +3.56 / +2.15 USDT; LONG n 25 PF 3.23, SHORT n 5 PF 2.40); ATR1h < 3,5 % →
  // n 32, EV +0.015, PF 1.17 (halves +0.23 / +0.24). Above 5 % the family loses (5–7 % PF 0.90, > 7 % PF 0.82). New band,
  // not a repeat of retired L-engbtcmid (BTC-filtered engulf, fixed 2.5 % stop, ATR 2.5–5 %).
  { id: 'L-engmid', long: [['engulf', '==', 1], ['ema50', '==', 1], ['vr', '>=', 1.2], ['atr1h', '>=', 3.5], ['atr1h', '<=', 5], ['ch1h', '<=', 2]], short: [['engulf', '==', -1], ['ema50', '==', -1], ['vr', '>=', 1.2], ['atr1h', '>=', 3.5], ['atr1h', '<=', 5], ['ch1h', '>=', -2]], exit: { ...EX_ATR15, sl_max: 7.5 }, cooldownH: 12,
    desc: 'L-englocap girişleri, yalnız ATR1h 3,5–5 % coinler (sakin ama stop gürültünün dışında); ATR stopu SL = ATR1h ×1,5 (5,25–7,5 %), TP = 1,5×SL, 8 saat' },
];

const OPS = { '>': (a, b) => a > b, '>=': (a, b) => a >= b, '<': (a, b) => a < b, '<=': (a, b) => a <= b, '==': (a, b) => a === b };

function matches(conds, snap, btc) {
  return conds.every(([field, op, v]) => {
    const src = field.startsWith('btc.') ? btc : snap;
    const val = src && src[field.replace(/^btc\./, '')];
    return val != null && isFinite(val) && OPS[op](val, v);
  });
}

function exitFor(e, atr1h) {
  const sl = Math.min(e.sl_max, Math.max(e.sl_min, (atr1h || e.sl_min) * e.sl_atr_k));
  const r2 = (x) => Math.round(x * 100) / 100;
  return { sl_pct: r2(sl), tp_pct: r2(sl * e.tp_mult), max_hold_h: e.max_hold_h,
    ...(e.trail_k ? { trail_act: r2(sl * e.trail_act), trail_dist: r2(sl * e.trail_k) } : {}) }; // trailing: % from entry, % behind best price
}

// Noise gate (Ali, 3 Dec: "karar mekanizması kendi giriyor olmalı"): no strategy enters when its stop would sit inside
// the coin's hourly noise. 991 trades (real + shadow, 24 Nov - 3 Dec): SL < 0.5 x ATR1h -> n 325, -10.82 USDT, PF 0.75
// (both halves < 1: 0.66 / 0.90; real only PF 0.29, 56 % stopped within 30 min); the rest PF 1.27, +29.33 USDT.
const NOISE_MIN_SL_ATR = 0.5;
const noiseOk = (ex, atr1h) => !(atr1h > 0) || ex.sl_pct >= NOISE_MIN_SL_ATR * atr1h;

// Retired strategies (retire.js) are left out of the scan and the switch rule; their closed trades stay in the history.
const RETIRED = new Set(require('./retire').retiredIds());

module.exports = { STRATEGIES: STRATEGIES.filter((x) => !RETIRED.has(x.id)), ALL_STRATEGIES: STRATEGIES, RETIRED, matches, exitFor, noiseOk, NOISE_MIN_SL_ATR };
