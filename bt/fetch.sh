#!/usr/bin/env bash
# Downloads Binance USDT-M 1h and 5m klines from data.binance.vision (public archive) into $1 (default bt/data).
# Monthly archive first; months without one yet (the current/last month) fall back to daily files.
set -u
OUT=${1:-bt/data}; MONTHS=${MONTHS:-"2026-08 2026-09 2026-10 2026-11"}
mkdir -p "$OUT"
B=https://data.binance.vision/data/futures/um
job() { # sym interval month
  local s=$1 i=$2 m=$3 f="$OUT/$1-$2-$3.csv"
  [ -s "$f" ] && return
  if curl -sfL --retry 3 -o "$f.zip" "$B/monthly/klines/$s/$i/$s-$i-$m.zip"; then unzip -p "$f.zip" > "$f"; rm -f "$f.zip"; return; fi
  rm -f "$f.zip"; : > "$f"
  local d; for d in $(seq -w 1 31); do
    curl -sfL --retry 2 -o "$f.d.zip" "$B/daily/klines/$s/$i/$s-$i-$m-$d.zip" && unzip -p "$f.d.zip" >> "$f"; rm -f "$f.d.zip"
  done
}
export -f job; export OUT B
for s in $(cat bt/symbols.txt); do for i in 1h 5m; do for m in $MONTHS; do echo "$s $i $m"; done; done; done | xargs -P 24 -n 3 bash -c 'job "$@"' _
ls "$OUT" | wc -l; du -sh "$OUT"
