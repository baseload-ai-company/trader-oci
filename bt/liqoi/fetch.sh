#!/usr/bin/env bash
# LIQ-OI test data: Binance USDT-M 5m klines (monthly archive, daily fallback) + daily metrics (open interest)
# from data.binance.vision, Jan–Nov 2026, for bt/symbols.txt. Missing files stay missing (no fill).
set -u
OUT=${1:-bt/liqoi/data}; MONTHS=${MONTHS:-"2026-01 2026-02 2026-03 2026-04 2026-05 2026-06 2026-07 2026-08 2026-09 2026-10 2026-11"}
mkdir -p "$OUT"
B=https://data.binance.vision/data/futures/um
kl() { # sym month
  local s=$1 m=$2 f="$OUT/$1-5m-$2.csv"
  [ -s "$f" ] && return
  if curl -sfL --retry 3 -o "$f.zip" "$B/monthly/klines/$s/5m/$s-5m-$m.zip"; then unzip -p "$f.zip" > "$f"; rm -f "$f.zip"; return; fi
  rm -f "$f.zip"; : > "$f"
  local d; for d in $(seq -w 1 31); do
    curl -sfL --retry 2 -o "$f.d.zip" "$B/daily/klines/$s/5m/$s-5m-$m-$d.zip" && unzip -p "$f.d.zip" >> "$f"; rm -f "$f.d.zip"
  done
}
mt() { # sym month : concatenates the daily metrics files of one month
  local s=$1 m=$2 f="$OUT/$1-metrics-$2.csv"
  [ -s "$f" ] && return
  : > "$f.tmp"
  local d; for d in $(seq -w 1 31); do
    curl -sfL --retry 2 -o "$f.d.zip" "$B/daily/metrics/$s/$s-metrics-$m-$d.zip" && unzip -p "$f.d.zip" >> "$f.tmp"; rm -f "$f.d.zip"
  done
  mv "$f.tmp" "$f"
}
export -f kl mt; export OUT B
for s in $(cat bt/symbols.txt); do for m in $MONTHS; do echo "kl $s $m"; echo "mt $s $m"; done; done | xargs -P 32 -n 3 bash -c '"$1" "$2" "$3"' _
ls "$OUT" | wc -l; du -sh "$OUT"
