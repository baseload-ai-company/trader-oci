# Rejim seçici (walk-forward) 2026-08 – 2026-11

İşlem: 43607 (tüm lab + emekli stratejiler, 42 strateji, kol = strateji × yön). Seçim: hücrede train n ≥ 30 ve PF ≥ 1.3 olan en yüksek PF'li kol; yoksa İŞLEM YOK.
Katlar: 2026-08 → 2026-09, 2026-08+2026-09 → 2026-10, 2026-08+2026-09+2026-10 → 2026-11. Test = hiç görülmemiş ay.

## Test sonuçları (Eyl+Eki+Kas birleşik, hepsi örneklem dışı)

| yöntem | n | PF | net | Eyl | Eki | Kas | karıştırılmış etiket PF medyan / p90 | p (şans) |
|---|---|---|---|---|---|---|---|---|
| rejim: primary | 454 | 0.91 | -4.067 | 80/1.09 | 228/0.76 | 146/1.02 | 0.99 / 1.13 | 0.785 |
| rejim: dir_htf | 408 | 0.94 | -2.376 | 153/0.88 | 174/0.65 | 81/1.66 | 0.93 / 1.07 | 0.48 |
| rejim: dir | 224 | 1.45 | 9.427 | 86/0.91 | 44/1.63 | 94/2.05 | 1.05 / 1.2 | 0.005 |
| rejim: er72 | 156 | 0.87 | -2.286 | 100/0.83 | 33/1.21 | 23/0.76 | 0.98 / 1.15 | 0.835 |
| en iyi tek kol | 320 | 1.09 | 2.993 | 197/1.18 | 99/0.63 | 24/3.15 | | |
| en iyi tek strateji | 322 | 0.84 | -6.344 | 136/0.97 | 144/0.48 | 42/2.41 | | |
| L-sweeptr (sabit) | 134 | 1.84 | 9.723 | 48/1.42 | 44/1.76 | 42/2.41 | | |
| L-st (sabit) | 386 | 1.24 | 11.232 | 136/0.97 | 157/0.97 | 93/1.85 | | |
| tüm lab ort. | 35012 | 0.88 | -439.795 | 11401/0.97 | 12109/0.79 | 11502/0.89 | | |

Ay hücreleri: n/PF. "p (şans)": rejim etiketleri rastgele karıştırılınca seçicinin bu PF'ye ulaşma oranı; 0,1 üstü = rejim bilgisi şanstan ayırt edilemiyor.
"sabit" satırları geriye bakarak seçildi (bu stratejileri 4 aylık sonuca bakıp biliyoruz): adil kıyas değil, üst sınır.

### Baz seçimler

- 2026-09: kol L-brk:L (train PF 1.62, n 139), strateji L-st (train PF 1.31)
- 2026-10: kol L-engbtcatr:L (train PF 1.58, n 170), strateji L-engvr (train PF 1.26)
- 2026-11: kol L-sweeptr:S (train PF 1.49, n 64), strateji L-sweeptr (train PF 1.37)

- **primary**: BTC 24s yön (±1,5 %) × 4s ADX14 (≥25 trend) × BTC ATR1h (train medyanı); katlar: 2026-09 hücre 11, aktif 3, testte görülmemiş/boş 9; 2026-10 hücre 12, aktif 6, testte görülmemiş/boş 6; 2026-11 hücre 12, aktif 7, testte görülmemiş/boş 5
- **dir_htf**: BTC 24s yön × 4s ADX; katlar: 2026-09 hücre 6, aktif 3, testte görülmemiş/boş 3; 2026-10 hücre 6, aktif 6, testte görülmemiş/boş 0; 2026-11 hücre 6, aktif 5, testte görülmemiş/boş 1
- **dir**: Yalnız BTC 24s yön; katlar: 2026-09 hücre 3, aktif 2, testte görülmemiş/boş 1; 2026-10 hücre 3, aktif 2, testte görülmemiş/boş 1; 2026-11 hücre 3, aktif 3, testte görülmemiş/boş 0
- **er72**: BTC 72s yön (±3 %) × 48s verim oranı (≥0,3 trend); katlar: 2026-09 hücre 5, aktif 2, testte görülmemiş/boş 3; 2026-10 hücre 5, aktif 3, testte görülmemiş/boş 3; 2026-11 hücre 6, aktif 3, testte görülmemiş/boş 3

## Tüm veriyle harita (primary, ATR medyanı 0.54 %) — örneklem İÇİ, canlı karar için değil

| hücre | seçilen kol | n | PF | net | hücredeki işlem |
|---|---|---|---|---|---|
| DN/RANG/HV | L-btcwide:S | 34 | 1.81 | 2.044 | 1491 |
| DN/RANG/LV | İŞLEM YOK |  |  |  | 1334 |
| DN/TRND/HV | L-btc:L | 55 | 2.06 | 5.157 | 4261 |
| DN/TRND/LV | v1:S | 32 | 1.31 | 0.614 | 1096 |
| FLAT/RANG/HV | L-engatr:S | 31 | 3.11 | 3.615 | 3507 |
| FLAT/RANG/LV | L-engrsiatr:L | 45 | 1.93 | 2.475 | 8401 |
| FLAT/TRND/HV | L-st:S | 53 | 1.66 | 3.562 | 8004 |
| FLAT/TRND/LV | L-engbtcatr:L | 63 | 1.69 | 4.295 | 9150 |
| UP/RANG/HV | L-btcatr:L | 49 | 2.04 | 5.099 | 1555 |
| UP/RANG/LV | İŞLEM YOK |  |  |  | 569 |
| UP/TRND/HV | L-engatr2:L | 50 | 2.24 | 5.775 | 3290 |
| UP/TRND/LV | L-wide:L | 35 | 1.87 | 2.459 | 949 |

## Hücre başına ilk 3 kol (tüm veri, n ≥ MIN_N)

- DN/RANG/HV: L-btcwide:S 1.81 (n 34), L-wide:S 1.7 (n 37), L-btc:S 1.68 (n 34)
- DN/RANG/LV: L-allig:S 1.01 (n 44), L-atr:S 1.01 (n 43), L-atrfit:S 0.98 (n 36)
- DN/TRND/HV: L-btc:L 2.06 (n 55), L-btcwide:L 1.51 (n 55), L-btcrsi:L 1.44 (n 41)
- DN/TRND/LV: v1:S 1.31 (n 32), v1:L 1.21 (n 38), L-allig:S 1.03 (n 38)
- FLAT/RANG/HV: L-engatr:S 3.11 (n 31), L-engatr2:S 2.91 (n 31), L-engatr4h:S 2.05 (n 31)
- FLAT/RANG/LV: L-engrsiatr:L 1.93 (n 45), L-macdema:S 1.6 (n 31), L-tfema:S 1.44 (n 73)
- FLAT/TRND/HV: L-st:S 1.66 (n 53), L-st:L 1.6 (n 44), L-macd:S 1.53 (n 44)
- FLAT/TRND/LV: L-engbtcatr:L 1.69 (n 63), L-engbtcwide:L 1.55 (n 63), L-atr:L 1.3 (n 196)
- UP/RANG/HV: L-btcatr:L 2.04 (n 49), L-atr15:L 1.79 (n 51), L-atr:L 1.47 (n 51)
- UP/RANG/LV: v1:L 1.27 (n 44)
- UP/TRND/HV: L-engatr2:L 2.24 (n 50), L-engatr:L 2.09 (n 50), L-engbtcatr:L 1.99 (n 48)
- UP/TRND/LV: L-wide:L 1.87 (n 35), L-atr15:L 1.87 (n 35), L-atr:L 1.76 (n 35)
