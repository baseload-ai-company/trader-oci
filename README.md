# trader-oci

Binance USDT-M paper trader running on an Oracle Always Free VM (Frankfurt). Public endpoints only, no API keys, no secrets.

- `deploy/bootstrap.sh`: clones the repo, installs cron (git pull every 5 min, hourly run at minute 1).
- `src/hour.js`: hourly entry point (lock-protected).
- `src/engine.js`: paper engine: 1m replay for SL/TP/timeout, funding, isolated-margin liquidation, real book (active strategy, wallet) + shadow book (every lab strategy).
- `src/strategies.js`: strategy lab as data.
- Data lives on the VM in `~/trader-data` (state.json, pos.json, spos.json, trades.jsonl, strades.jsonl, evals.jsonl, runs.jsonl).

Switch rule (trade-count based, not on a clock): evaluated after every 10 closed trades (real + lab). A lab strategy replaces the active one when, since the active strategy started, it has n >= 10 shadow trades, PF >= 1.3 and PF >= active PF + 0.3. If the first 10 real trades after a switch have PF < 1, the bar goes to n >= 20.
Kill rule (`engine.killRule`, every run, before entries): once a strategy has 30 closed trades and PF < 1.1 it is retired for good (`retired.json`, rule KILL). The active strategy is judged on its real trades, lab strategies on their shadow trades. A killed active strategy hands over to the best lab candidate meeting the switch bar (20 shadow trades, EV > 0, not kill-eligible); if none qualifies the wallet goes FLAT (no new real entries) until one does. Each kill is logged in evals.jsonl / runs.jsonl and shown on the dashboard header.
Idle fill (`engine.backupFor`): if the wallet has opened no real trade for 3 h, the #1 lab backup (best EV over its last 20 shadow trades, all-time shadow n >= 20, PF >= 1.3, EV > 0, not benched or kill-eligible) may open real trades too, until the next real entry resets the clock. Backup trades are tagged `backup: true` and logged as "yedek" in the decision log.
- `src/denge.js`: denge box scanner for the Teknik Analiz page (same rule as TradingView "MTF Ana Trend Takibi v14"); its paper trades run in `src/align-fwd.js` (dgpos.json, dgtrades.jsonl), separate from the wallet.
- `web/`: dashboard page (index.html, PWA files, icons). `publish.js` pushes any changed file to gh-pages on the next run; `archive.json` (decision archive) is written hourly.
