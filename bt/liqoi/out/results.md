# LIQ-OI forced-selling reversal test

Run 2026-12-20T14:32:12.054Z. 66 coins, 5m, Jan–Nov 2026. Costs 0.05 % fee + 0.05 % slip per side unless noted. One position per coin.

Metrics header: `create_time,symbol,sum_open_interest,sum_open_interest_value,count_toptrader_long_short_ratio,sum_toptrader_long_short_ratio,count_long_short_ratio,sum_taker_long_short_vol_ratio` (OI = sum_open_interest, contracts).
Shock candidates skipped for missing OI readings: strict 6, at-close 6.

Control difference: PF 0.90 vs 0.60 (Δ 0.30), n 149 vs 32401.

### LIQ-OI (OI rule, readings stamped before shock close)

| | n | PF | net % (sum) | win % |
|---|---|---|---|---|
| all (0.05+0.05) | 149 | 0.90 | -28.4 | 50 |
| PF0 (gross) | 149 | 1.01 | 1.4 | 54 |
| slip 0.15 % | 149 | 0.81 | -58.2 | 46 |
| IS Jan–Jul | 47 | 1.36 | 18.5 | 51 |
| OOS Aug–Nov | 102 | 0.80 | -47.0 | 49 |
| long (after dump) | 107 | 0.75 | -58.6 | 51 |
| short (after pump) | 42 | 1.68 | 30.2 | 45 |

Exits: SL 63, TP 77, time 9.

| month | n | PF | PF0 | net % |
|---|---|---|---|---|
| 2026-01 | 6 | 0.64 | 0.83 | -2.0 |
| 2026-02 | 6 | 0.12 | 0.14 | -16.3 |
| 2026-03 | 3 | 28.10 | ∞ | 5.2 |
| 2026-04 | 14 | 2.17 | 2.49 | 16.4 |
| 2026-05 | 6 | 6.10 | 7.11 | 12.2 |
| 2026-06 | 8 | 3.28 | 4.14 | 9.2 |
| 2026-07 | 4 | 0.01 | 0.05 | -6.2 |
| 2026-08 | 9 | 12.13 | 16.88 | 17.2 |
| 2026-09 | 11 | 0.18 | 0.20 | -43.1 |
| 2026-10 | 37 | 1.60 | 1.78 | 34.6 |
| 2026-11 | 45 | 0.54 | 0.60 | -55.6 |

| gate | result | value |
|---|---|---|
| n ≥ 100 | PASS | 149 |
| IS PF ≥ 1.3 | PASS | 1.36 |
| OOS PF ≥ 1.3 | FAIL | 0.80 |
| PF @0.15 % slip ≥ 1.1 | FAIL | 0.81 |
| PF without top 5 ≥ 1.1 | FAIL | 0.66 |
| top coin ≤ 20 % of net | FAIL | net ≤ 0 |

**FAILED**

### Control (same rule, no OI condition)

| | n | PF | net % (sum) | win % |
|---|---|---|---|---|
| all (0.05+0.05) | 32401 | 0.60 | -6968.7 | 43 |
| PF0 (gross) | 32401 | 0.97 | -488.5 | 50 |
| slip 0.15 % | 32401 | 0.38 | -13448.9 | 33 |
| IS Jan–Jul | 20005 | 0.60 | -4164.2 | 44 |
| OOS Aug–Nov | 12396 | 0.61 | -2804.6 | 42 |
| long (after dump) | 15910 | 0.62 | -3404.5 | 44 |
| short (after pump) | 16491 | 0.58 | -3564.2 | 42 |

Exits: SL 15491, TP 16102, time 808.

| month | n | PF | PF0 | net % |
|---|---|---|---|---|
| 2026-01 | 2652 | 0.56 | 0.94 | -591.7 |
| 2026-02 | 2209 | 0.52 | 0.86 | -582.6 |
| 2026-03 | 2704 | 0.56 | 0.99 | -554.0 |
| 2026-04 | 2568 | 0.58 | 0.88 | -680.3 |
| 2026-05 | 2609 | 0.55 | 0.92 | -602.1 |
| 2026-06 | 3301 | 0.77 | 1.19 | -397.5 |
| 2026-07 | 3962 | 0.59 | 1.02 | -756.0 |
| 2026-08 | 3535 | 0.55 | 0.91 | -847.7 |
| 2026-09 | 3003 | 0.66 | 1.05 | -533.0 |
| 2026-10 | 3099 | 0.64 | 1.03 | -582.5 |
| 2026-11 | 2759 | 0.58 | 0.83 | -841.4 |

| gate | result | value |
|---|---|---|
| n ≥ 100 | PASS | 32401 |
| IS PF ≥ 1.3 | FAIL | 0.60 |
| OOS PF ≥ 1.3 | FAIL | 0.61 |
| PF @0.15 % slip ≥ 1.1 | FAIL | 0.38 |
| PF without top 5 ≥ 1.1 | FAIL | 0.60 |
| top coin ≤ 20 % of net | FAIL | net ≤ 0 |

**FAILED**

### Info only, NOT the rule: OI reading stamped at shock close (published after close)

| | n | PF | net % (sum) | win % |
|---|---|---|---|---|
| all (0.05+0.05) | 751 | 0.83 | -199.5 | 51 |
| PF0 (gross) | 751 | 0.96 | -49.3 | 52 |
| slip 0.15 % | 751 | 0.72 | -349.7 | 48 |
| IS Jan–Jul | 466 | 0.78 | -157.5 | 51 |
| OOS Aug–Nov | 285 | 0.91 | -42.0 | 51 |
| long (after dump) | 596 | 0.76 | -220.6 | 49 |
| short (after pump) | 155 | 1.08 | 21.1 | 58 |

Exits: SL 305, TP 362, time 84.

| month | n | PF | PF0 | net % |
|---|---|---|---|---|
| 2026-01 | 86 | 0.56 | 0.67 | -59.1 |
| 2026-02 | 52 | 0.55 | 0.66 | -34.4 |
| 2026-03 | 53 | 1.00 | 1.20 | -0.2 |
| 2026-04 | 89 | 0.73 | 0.82 | -49.4 |
| 2026-05 | 62 | 0.86 | 1.08 | -8.0 |
| 2026-06 | 69 | 1.17 | 1.36 | 15.1 |
| 2026-07 | 55 | 0.81 | 0.90 | -21.4 |
| 2026-08 | 90 | 0.86 | 1.00 | -18.0 |
| 2026-09 | 62 | 0.92 | 1.02 | -10.2 |
| 2026-10 | 58 | 1.11 | 1.25 | 10.0 |
| 2026-11 | 75 | 0.83 | 0.93 | -23.9 |

| gate | result | value |
|---|---|---|
| n ≥ 100 | PASS | 751 |
| IS PF ≥ 1.3 | FAIL | 0.78 |
| OOS PF ≥ 1.3 | FAIL | 0.91 |
| PF @0.15 % slip ≥ 1.1 | FAIL | 0.72 |
| PF without top 5 ≥ 1.1 | FAIL | 0.77 |
| top coin ≤ 20 % of net | FAIL | net ≤ 0 |

**FAILED**

## Data coverage

- BTCUSDT: kline months 11/11 (2026-01..2026-11), bars 96192, OI days 334/334
- AIOTUSDT: kline months 11/11 (2026-01..2026-11), bars 96192, OI days 334/334
- LISTAUSDT: kline months 11/11 (2026-01..2026-11), bars 96192, OI days 334/334
- EVAAUSDT: kline months 11/11 (2026-01..2026-11), bars 96192, OI days 334/334
- AKEUSDT: kline months 11/11 (2026-01..2026-11), bars 96192, OI days 334/334
- ZECUSDT: kline months 11/11 (2026-01..2026-11), bars 96192, OI days 334/334
- GUAUSDT: kline months 11/11 (2026-01..2026-11), bars 96192, OI days 334/334
- INJUSDT: kline months 11/11 (2026-01..2026-11), bars 96192, OI days 334/334
- BIGTIMEUSDT: kline months 11/11 (2026-01..2026-11), bars 96192, OI days 334/334
- BLESSUSDT: kline months 11/11 (2026-01..2026-11), bars 96192, OI days 334/334
- DOSUSDT: kline months 4/11 (2026-08..2026-11), bars 32076, OI days 112/334
- MANTRAUSDT: kline months 9/11 (2026-03..2026-11), bars 78240, OI days 272/334
- MMTUSDT: kline months 11/11 (2026-01..2026-11), bars 96192, OI days 334/334
- HYPEUSDT: kline months 11/11 (2026-01..2026-11), bars 96192, OI days 334/334
- ENAUSDT: kline months 11/11 (2026-01..2026-11), bars 96192, OI days 334/334
- PIEVERSEUSDT: kline months 11/11 (2026-01..2026-11), bars 96192, OI days 334/334
- BTWUSDT: kline months 6/11 (2026-06..2026-11), bars 51669, OI days 180/334
- VVVUSDT: kline months 11/11 (2026-01..2026-11), bars 96192, OI days 334/334
- SSVUSDT: kline months 11/11 (2026-01..2026-11), bars 96192, OI days 334/334
- ELSAUSDT: kline months 11/11 (2026-01..2026-11), bars 90055, OI days 313/334
- INITUSDT: kline months 11/11 (2026-01..2026-11), bars 96192, OI days 334/334
- NEARUSDT: kline months 11/11 (2026-01..2026-11), bars 96192, OI days 334/334
- XMRUSDT: kline months 11/11 (2026-01..2026-11), bars 96192, OI days 334/334
- SEIUSDT: kline months 11/11 (2026-01..2026-11), bars 96192, OI days 334/334
- HAEDALUSDT: kline months 11/11 (2026-01..2026-11), bars 96192, OI days 334/334
- ONEUSDT: kline months 11/11 (2026-01..2026-11), bars 96192, OI days 334/334
- BLURUSDT: kline months 11/11 (2026-01..2026-11), bars 96192, OI days 334/334
- PORTALUSDT: kline months 11/11 (2026-01..2026-11), bars 96192, OI days 334/334
- PONSUSDT: kline months 3/11 (2026-09..2026-11), bars 24687, OI days 86/334
- CFGUSDT: kline months 9/11 (2026-03..2026-11), bars 74724, OI days 260/334
- WLFIUSDT: kline months 11/11 (2026-01..2026-11), bars 96192, OI days 334/334
- ACEUSDT: kline months 11/11 (2026-01..2026-11), bars 96192, OI days 334/334
- IDOLUSDT: kline months 11/11 (2026-01..2026-11), bars 96192, OI days 334/334
- OUSDT: kline months 6/11 (2026-06..2026-11), bars 45939, OI days 160/334
- BULLAUSDT: kline months 11/11 (2026-01..2026-11), bars 96192, OI days 334/334
- LABUSDT: kline months 11/11 (2026-01..2026-11), bars 96192, OI days 334/334
- FIGHTUSDT: kline months 11/11 (2026-01..2026-11), bars 89709, OI days 312/334
- EULUSDT: kline months 11/11 (2026-01..2026-11), bars 96192, OI days 334/334
- SWARMSUSDT: kline months 11/11 (2026-01..2026-11), bars 96192, OI days 334/334
- TRUMPUSDT: kline months 11/11 (2026-01..2026-11), bars 96192, OI days 334/334
- INXUSDT: kline months 11/11 (2026-01..2026-11), bars 87612, OI days 305/334
- ZROUSDT: kline months 11/11 (2026-01..2026-11), bars 96192, OI days 334/334
- MONUSDT: kline months 11/11 (2026-01..2026-11), bars 96192, OI days 334/334
- LITUSDT: kline months 11/11 (2026-01..2026-11), bars 96192, OI days 334/334
- SAHARAUSDT: kline months 11/11 (2026-01..2026-11), bars 96192, OI days 334/334
- CYSUSDT: kline months 11/11 (2026-01..2026-11), bars 96192, OI days 334/334
- ONUSDT: kline months 11/11 (2026-01..2026-11), bars 96192, OI days 334/334
- OPGUSDT: kline months 8/11 (2026-04..2026-11), bars 64038, OI days 223/334
- ARIAUSDT: kline months 11/11 (2026-01..2026-11), bars 96192, OI days 334/334
- PHAROSUSDT: kline months 7/11 (2026-05..2026-11), bars 57825, OI days 201/334
- MOVEUSDT: kline months 11/11 (2026-01..2026-11), bars 96192, OI days 334/334
- THEUSDT: kline months 11/11 (2026-01..2026-11), bars 96192, OI days 334/334
- TAGUSDT: kline months 11/11 (2026-01..2026-11), bars 96192, OI days 334/334
- ICNTUSDT: kline months 11/11 (2026-01..2026-11), bars 96192, OI days 334/334
- ROBOUSDT: kline months 10/11 (2026-02..2026-11), bars 79671, OI days 277/334
- VANAUSDT: kline months 11/11 (2026-01..2026-11), bars 96192, OI days 334/334
- RIVERUSDT: kline months 11/11 (2026-01..2026-11), bars 96192, OI days 334/334
- PUMPUSDT: kline months 11/11 (2026-01..2026-11), bars 96192, OI days 334/334
- BERAUSDT: kline months 11/11 (2026-01..2026-11), bars 96192, OI days 334/334
- LIGHTUSDT: kline months 11/11 (2026-01..2026-11), bars 96192, OI days 334/334
- JCTUSDT: kline months 11/11 (2026-01..2026-11), bars 96192, OI days 334/334
- ETHUSDT: kline months 11/11 (2026-01..2026-11), bars 96192, OI days 334/334
- SOLUSDT: kline months 11/11 (2026-01..2026-11), bars 96192, OI days 334/334
- XRPUSDT: kline months 11/11 (2026-01..2026-11), bars 96192, OI days 334/334
- DOGEUSDT: kline months 11/11 (2026-01..2026-11), bars 96192, OI days 334/334
- SUIUSDT: kline months 11/11 (2026-01..2026-11), bars 96192, OI days 334/334
