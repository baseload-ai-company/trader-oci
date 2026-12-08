#!/usr/bin/env bash
# Hourly klines of every USDT-M USDT perp for the forward-trade window (DAYS), from data.binance.vision daily files.
set -u
OUT=${1:-research/breadth/data}; mkdir -p "$OUT"
DAYS=${DAYS:-$(python3 -c "import datetime as d;s=d.date(2026,11,22);e=d.date.today()-d.timedelta(days=1);print(' '.join(str(s+d.timedelta(i)) for i in range((e-s).days+1)))")}
L=https://s3-ap-northeast-1.amazonaws.com/data.binance.vision; P=data/futures/um/daily/klines/
: > "$OUT/syms.txt"; M=""
while :; do
  X=$(curl -sf --retry 3 "$L?delimiter=/&prefix=$P&marker=$M")
  echo "$X" | grep -o "<Prefix>$P[A-Z0-9]*USDT/</Prefix>" | sed "s#<Prefix>$P##;s#/</Prefix>##" >> "$OUT/syms.txt"
  echo "$X" | grep -q "<IsTruncated>true" || break
  M=$(echo "$X" | grep -o "<Prefix>$P[^<]*</Prefix>" | tail -1 | sed 's#<Prefix>##;s#</Prefix>##')
done
sort -u -o "$OUT/syms.txt" "$OUT/syms.txt"; echo "symbols: $(wc -l < "$OUT/syms.txt")"
job() { local f="$OUT/$1-$2.csv"; [ -s "$f" ] && return
  curl -sfL --retry 2 -o "$f.zip" "https://data.binance.vision/data/futures/um/daily/klines/$1/1h/$1-1h-$2.zip" && unzip -p "$f.zip" > "$f"; rm -f "$f.zip"; }
export -f job; export OUT
for s in $(cat "$OUT/syms.txt"); do for d in $DAYS; do echo "$s $d"; done; done | xargs -P 32 -n 2 bash -c 'job "$@"' _
ls "$OUT" | wc -l
