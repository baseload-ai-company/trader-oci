// Writes data.json to the gh-pages branch in the format the dashboard (index.html, the old Claude Trader page) reads.
// Token: ~/.trader-token (fine-grained, this repo only, Contents read/write). Never logged.
// Once a day (UTC 00) the gh-pages history is squashed to a single commit so hourly data commits don't grow the repo.
const fs = require('fs');
const path = require('path');
const os = require('os');
const bn = require('./binance');
const db = require('./store');
const { ALL_STRATEGIES: STRATEGIES, RETIRED } = require('./strategies');
const GOALS = require('./goals');
const { opinion } = require('./opinion');

// Tried-strategies table: PnL, BSR (win count share) and WSR (|PnL| share of winners), purpose and a data-driven reason.
function triedSummary(strades, s) {
  const pct = (x) => Math.round(x * 1000) / 10;
  return STRATEGIES.map((L, i) => {
    const t = strades.filter((x) => x.strategy === L.id);
    const n = t.length, win = t.filter((x) => x.net > 0), los = t.filter((x) => x.net <= 0);
    const gw = win.reduce((a, x) => a + x.net, 0), gl = -los.reduce((a, x) => a + x.net, 0);
    const pnl = gw - gl, pf = gl > 0 ? gw / gl : (gw > 0 ? 99 : 0);
    const bsr = n ? win.length / n : 0, wsr = gw + gl > 0 ? gw / (gw + gl) : 0;
    const status = L.id === s.active ? 'aktif' : RETIRED.has(L.id) ? 'emekli' : 'aday';
    let why;
    if (!n) why = 'Henüz sinyal oluşmadı; koşullar en hareketli coinlerde nadiren aynı anda tutuyor.';
    else if (n < 5) why = `Karar için erken (${n} işlem).`;
    else if (pf >= 1.3 && wsr > bsr) why = `Başarısız değil: PF ${pf.toFixed(2)}, WSR > BSR (kazançlar kayıplardan büyük).`;
    else {
      const avg = (a, f) => (a.length ? a.reduce((x, y) => x + f(y), 0) / a.length : 0);
      const fast = los.filter((x) => x.holdMin <= 15).length / (los.length || 1);
      const near = los.filter((x) => x.tp_pct && x.mfe >= 0.5 * x.tp_pct).length / (los.length || 1);
      const never = los.filter((x) => (x.mfe || 0) < 0.3).length / (los.length || 1);
      if (fast >= 0.5) why = `Stop gürültüye takılıyor: kayıpların %${pct(fast)}'i 15 dakika içinde stop oldu (ort. stop %${avg(los, (x) => x.sl_pct).toFixed(2)}).`;
      else if (near >= 0.4) why = `Fiyat hedefe yaklaşıp döndü: kayıpların %${pct(near)}'i hedefin yarısını gördü; TP uzak ya da kâr koruma yok.`;
      else if (never >= 0.5) why = `Yön hatalı: kayıpların %${pct(never)}'i hiç kâra geçmedi; giriş sinyali tersine çalışıyor.`;
      else if (wsr <= bsr) why = `Kazançlar küçük, kayıplar büyük: WSR %${pct(wsr)} ≤ BSR %${pct(bsr)}.`;
      else why = `PF ${pf.toFixed(2)}: kazançlar kayıpları karşılamıyor.`;
      if (status === 'emekli') why = `Emekli (${los.length} kayıp, PF ${pf.toFixed(2)}). ${why}`;
    }
    const k = KILLS()[L.id];
    if (k) why = `KILL kuralıyla emekli: ${k.why}. ${why}`;
    return { no: i + 1, id: L.id, name: L.desc, status, n, pnl_usdt: Math.round(pnl * 1e4) / 1e4, pf: Math.round(pf * 100) / 100,
      bsr_pct: pct(bsr), wsr_pct: pct(wsr), wsr_gt_bsr: n > 0 && wsr > bsr, goal: GOALS[L.id] || '', why };
  }).sort((a, b) => b.pnl_usdt - a.pnl_usdt);
}

// Kill-rule retirements (engine.killRule): retired.json entries with rule KILL.
const KILLS = () => Object.fromEntries(Object.entries(db.read('retired.json', {})).filter(([, v]) => v && v.rule === 'KILL'));

const REPO = 'baseload-ai-company/trader-oci';
const BRANCH = 'gh-pages';
const CFG = { fee: 0.0005, slip: 0.0005, mmr: 0.005, maxLev: 20, startWallet: 10, baseNotional: 6, maxOpen: 10, minQv_musdt: 50, topN: 10 };
const rd = (x, d = 4) => (x == null || !isFinite(x) ? x : Math.round(x * 10 ** d) / 10 ** d);
const H = 3.6e6;

function compactPos(p, now) {
  const last = p.last ?? p.entry;
  return {
    id: p.id, sym: p.symbol, side: p.side, lev: p.lev,
    entry: rd(p.entry, 8), last: rd(last, 8), sl: rd(p.sl, 8), tp: rd(p.tp, 8), liq: rd(p.liq, 8),
    notional_usdt: rd(p.notional, 2), margin_usdt: rd(p.margin, 4),
    upnl_usdt: rd(p.qty * (last - p.entry) * p.dir + p.funding - p.feeIn, 4),
    mfe_pct: rd(p.mfe, 2), mae_pct: rd(p.mae, 2), age_h: rd((now - p.openedAt) / H, 1), openedAt: p.openedAt,
    version: p.strategy, supports: p.supports || [p.strategy], lab: false,
    reason: p.reason || `${p.strategy} kuralı eşleşti`,
  };
}

function runSummary(r) {
  const saw = `${r.movers} hareketli coin tarandı; ${r.open} açık gerçek, ${r.shadowOpen} açık gölge pozisyon.`;
  const did = [
    r.opened.length ? `Açılan: ${r.opened.join('; ')}` : r.open >= CFG.maxOpen ? `Yeni pozisyon yok: ${CFG.maxOpen} pozisyon sınırı dolu.` : 'Pozisyon bulunmadı.',
    r.closed.length ? `Kapanan: ${r.closed.join('; ')}` : '',
    r.kill ? `KILL kuralı: ${r.kill.killed.map((k) => `${k.id} emekli (${k.why})`).join('; ')}${r.kill.switch ? `. Aktif ${r.kill.switch.from} → ${r.kill.switch.to === 'FLAT' ? 'FLAT (uygun aday yok, yeni gerçek işlem açılmıyor)' : `${r.kill.switch.to} (EV ${r.kill.switch.ev} USDT/işlem, ${r.kill.switch.n} gölge işlem)`}` : ''}.` : '',
    r.eval ? `İşlem sayısı bazlı değerlendirme: ${typeof r.eval === 'string' ? r.eval : `${r.eval.from} → ${r.eval.to} (EV ${r.eval.ev} USDT/işlem, ${r.eval.n} işlem)`}` : '',
  ].filter(Boolean).join(' ');
  const exp = r.active === 'FLAT' ? 'Kural motoru: FLAT, aktif strateji yok; bir lab adayı geçiş barını (20 gölge işlem, EV > 0) geçince devralır.' : `Kural motoru: aktif strateji ${r.active}; SL/TP 1 dakikalık mumlarla izleniyor.`;
  return `Gördüm: ${saw}\nKarar: ${did}\nBeklenti: ${exp}`;
}

// 15m OHLC candles around each position, cached for closed trades (they never change).
// Key includes closedAt: shadow trades of different strategies often share sym + openedAt (same scan, same ms) but close at
// different times, so a sym|openedAt key handed one trade another trade's (shorter) chart. A closed chart is cached only once
// its window (exit + 1 h) has fully passed, so a chart fetched right after the exit is not frozen half-empty.
async function charts(items, now) {
  const cache = db.read('charts-cache.json', {});
  const out = [], seen = new Set();
  for (const it of items) {
    const key = `${it.sym}|${it.openedAt}|${it.closedAt || 'open'}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (it.closedAt && cache[key] && cache[key].candles[0]?.length === 5) { out.push(cache[key]); continue; }
    try {
      const start = it.openedAt - H, end = Math.min(now, (it.closedAt || now) + H);
      const k = await bn.klines(it.sym, '15m', { startTime: start, endTime: end, limit: 200 });
      const c = { sym: it.sym, openedAt: it.openedAt, closedAt: it.closedAt || null, interval: '15m', candles: k.map((x) => [x[0], +x[1], +x[2], +x[3], +x[4]]) }; // [t, açılış, yüksek, düşük, kapanış]
      if (it.closedAt && now >= it.closedAt + H) cache[key] = c;
      out.push(c);
    } catch { /* chart is optional */ }
  }
  for (const k of Object.keys(cache)) if (!seen.has(k)) delete cache[k];
  db.write('charts-cache.json', cache);
  return out;
}

// Strategy rank over time, rebuilt from the shadow book: every hour of the last 7 days, each live (non-retired) strategy is
// scored like engine.evaluate() (EV = mean net of its last 20 closed shadow trades at that moment) and ranked, 1 = best.
function rankHistory(strades, now) {
  const ids = STRATEGIES.filter((x) => !RETIRED.has(x.id)).map((x) => x.id);
  const by = Object.fromEntries(ids.map((id) => [id, strades.filter((t) => t.strategy === id).sort((a, b) => a.closedAt - b.closedAt)]));
  const first = Math.min(...strades.map((t) => t.closedAt));
  if (!isFinite(first)) return null;
  const ts = [];
  for (let t = Math.ceil(Math.max(first, now - 7 * 24 * H) / H) * H; t < now; t += H) ts.push(t);
  ts.push(now);
  const rank = {}, ev = {};
  for (const id of ids) { rank[id] = []; ev[id] = []; }
  for (const t of ts) {
    const cur = [];
    for (const id of ids) {
      const a = by[id]; let k = 0; while (k < a.length && a[k].closedAt <= t) k++;
      const w = a.slice(Math.max(0, k - 20), k);
      const v = w.length ? rd(w.reduce((x, y) => x + y.net, 0) / w.length, 4) : null;
      ev[id].push(v); if (v != null) cur.push([id, v, k]);
    }
    cur.sort((x, y) => y[1] - x[1] || y[2] - x[2]);
    const pos = new Map(cur.map((x, i) => [x[0], i + 1]));
    for (const id of ids) rank[id].push(pos.get(id) ?? null);
  }
  return { ts, ids, rank, ev };
}

const decision = (r) => ({ ts: Date.parse(r.t), version: r.active, summary: runSummary(r), actions: [...r.opened.map((x) => `AÇ ${x}`), ...r.closed.map((x) => `KAPAT ${x}`)] });
const DECISION_WINDOW = 2 * H; // Özet shows the last 2 hours; older entries live in archive.json (Arşiv page)
function archive(now) {
  return { generated_utc: new Date(now).toISOString(), decisions: db.lines('runs.jsonl').slice(-3000).map(decision) };
}

async function build() {
  const now = Date.now();
  const s = db.read('state.json', {});
  const trades = db.lines('trades.jsonl').map((t) => ({ ...t, version: t.version || t.strategy, supports: t.supports || [t.strategy], reason: t.reason || `${t.strategy} kuralı` }));
  const strades = db.lines('strades.jsonl').map((t) => ({ ...t, version: t.version || t.strategy, supports: t.supports || [t.strategy], lab: true, reason: t.reason || `${t.strategy} kuralı` }));
  const open = db.read('pos.json', []).map((p) => compactPos(p, now));
  const sopen = db.read('spos.json', []).map((p) => ({ ...compactPos(p, now), lab: true }));
  const runs = db.lines('runs.jsonl').slice(-300).filter((r) => Date.parse(r.t) >= now - DECISION_WINDOW);
  // hourly points + one live point (wallet + open uPnL) so the dashboard never shows a stale equity
  const liveEq = (s.wallet || 0) + open.reduce((a, p) => a + (p.upnl_usdt || 0), 0);
  const equity = [...db.lines('equity.jsonl').slice(-1999), { ts: now, equity: Math.round(liveEq * 1e4) / 1e4, live: true }];
  const strategies = [{ version: 'v1', at: s.createdAt, rules: STRATEGIES.find((x) => x.id === 'v1').desc, reason: 'Oracle Frankfurt üzerinde yeni sistemin başlangıç stratejisi (kural motoru, saatlik).' },
    ...(s.history || []).map((h) => ({ version: h.to, at: h.t, rules: h.to === 'FLAT' ? 'FLAT: aktif strateji yok, yeni gerçek işlem açılmıyor' : (STRATEGIES.find((x) => x.id === h.to) || {}).desc || h.to,
      reason: h.rule === 'KILL' ? `${h.from} öldürüldü (${h.why})${h.to === 'FLAT' ? '; uygun aday yok, kasa beklemede.' : `; yerine EV ${h.ev} USDT/işlem, PF ${h.pf}, ${h.n} gölge işlemle geçti.`}` : `EV kuralı: ${h.from} yerine geçti (${h.ev != null ? `EV ${h.ev} USDT/işlem, ` : ''}PF ${h.pf}, ${h.n} gölge işlem).` }))];
  // EV per strategy, same as engine.evaluate(): net USDT per trade over the last 20 closed shadow trades.
  const evBy = {};
  for (const t of [...strades].sort((x, y) => x.closedAt - y.closedAt)) (evBy[t.strategy] = evBy[t.strategy] || []).push(t.net);
  for (const k of Object.keys(evBy)) { const w = evBy[k].slice(-20); evBy[k] = Math.round(w.reduce((a, x) => a + x, 0) / w.length * 1e4) / 1e4; }
  for (const p of sopen) p.ev = evBy[p.version] ?? null;
  // taken = the wallet opened the same signal (same strategy, coin and minute). Everything else is a "pas" (skip): the
// wallet stood aside, because the strategy was not active or the position cap / same-coin rule blocked it.
  const realKey = new Set(trades.map((t) => `${t.strategy}|${t.symbol}|${Math.round(t.openedAt / 6e4)}`));
  const isTaken = (t) => [-1, 0, 1].some((d) => realKey.has(`${t.strategy}|${t.symbol}|${Math.round(t.openedAt / 6e4) + d}`));
  // activeThen = the signal's strategy was the ACTIVE one when the signal fired (Ali, 5 Ara): only those skips are real
  // "would-have" money; lab skips of other strategies or other periods never could have opened, so the dashboard KPIs ignore them.
  const spans = [{ t: Number(s.createdAt) || 0, to: 'v1' }, ...(s.history || []).map((h) => ({ t: typeof h.t === 'number' ? h.t : Date.parse(h.t), to: h.to }))].sort((a, b) => a.t - b.t);
  const activeAt = (ts) => { let a = null; for (const x of spans) { if (x.t <= ts) a = x.to; else break; } return a; };
  const activeThen = (strategy, ts) => strategy != null && activeAt(ts) === strategy;
  for (const p of sopen) p.activeThen = activeThen(p.version, p.openedAt);
  const skipped = strades.slice(-1000).map((t) => ({ ...t, ev: evBy[t.strategy] ?? null, taken: isTaken(t), activeThen: activeThen(t.strategy, t.openedAt) }));
  const tried = triedSummary(strades, s);
  const chartItems = [...open, ...sopen.slice(-30)].map((p) => ({ sym: p.sym, openedAt: p.openedAt }))
    .concat([...trades.slice(-20), ...skipped.slice(-30)].map((t) => ({ sym: t.symbol, openedAt: t.openedAt, closedAt: t.closedAt })));
  return {
    generated_utc: new Date(now).toISOString(),
    config: CFG,
    kills: Object.entries(KILLS()).map(([id, v]) => ({ id, ...v })).sort((a, b) => Date.parse(b.at) - Date.parse(a.at)),
    kill_rule: { n: require('./engine').CFG.killN, pf: require('./engine').CFG.killPF, early: { n: require('./engine').CFG.earlyKillN, pf: require('./engine').CFG.earlyKillPF } },
    state: { wallet: s.wallet, startWallet: s.startWallet, version: s.active, createdAt: s.createdAt, activeSince: s.activeSince, switchMinN: s.switchMinN, lock: s.lock || null, regime: s.regime || null, breadth: s.breadth || null },
    open, trades: trades.slice(-300), equity,
    decisions: runs.map(decision), decision_window_h: DECISION_WINDOW / H,
    strategies, market: db.read('market.json', null),
    skipped_open: sopen, skipped,
    lab: STRATEGIES.map((L) => { const ret = db.read('retired.json', {})[L.id]; const mine = strades.filter((t) => t.strategy === L.id);
      // start = first shadow signal (no creation time is stored); end = retirement time, or the last closed shadow trade for hand-retired ones
      const start = mine.length ? Math.min(...mine.map((t) => t.openedAt)) : null;
      const end = RETIRED.has(L.id) ? (ret && ret.at ? Date.parse(ret.at) : mine.length ? Math.max(...mine.map((t) => t.closedAt)) : null) : null;
      return { id: L.id, rule: L.desc, status: L.id === s.active ? 'aktif' : RETIRED.has(L.id) ? 'emekli' : 'aday', start, end }; }),
    lab_summary: tried,
    rank_history: rankHistory(strades, now),
    opinion: opinion(s, tried, trades, strades, evBy, s.switchMinN || 10),
    fwd: require('./fwd').summary(now), // forward test T2M-r2bnc-atr15 (src/fwd.js), separate from the lab
    charts: await charts(chartItems, now),
  };
}

async function gh(method, url, token, body) {
  return fetch(`https://api.github.com/repos/${REPO}${url}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'trader-oci', 'X-GitHub-Api-Version': '2022-11-28' },
    body: body ? JSON.stringify(body) : undefined,
  });
}

// Replace gh-pages history with one parentless commit holding the current tree.
async function squash(token) {
  const ref = await gh('GET', `/git/ref/heads/${BRANCH}`, token);
  if (!ref.ok) return `squash ref HTTP ${ref.status}`;
  const head = (await ref.json()).object.sha;
  const cm = await gh('GET', `/git/commits/${head}`, token);
  if (!cm.ok) return `squash commit HTTP ${cm.status}`;
  const tree = (await cm.json()).tree.sha;
  const nc = await gh('POST', '/git/commits', token, { message: `dashboard snapshot ${new Date().toISOString()}`, tree, parents: [] });
  if (!nc.ok) return `squash yeni commit HTTP ${nc.status}`;
  const up = await gh('PATCH', `/git/refs/heads/${BRANCH}`, token, { sha: (await nc.json()).sha, force: true });
  return up.ok ? 'geçmiş sıkıştırıldı' : `squash ref güncelleme HTTP ${up.status}`;
}

// Dashboard page: web/ in this repo is the page source (index.html, PWA files, icons, config.js). When any file's hash
// differs from what was last pushed (pages-ok.json), the changed files are copied to gh-pages. The VM git-pulls every 5 min,
// so a merged page change goes live on the next run.
const crypto = require('crypto');
const WEB = path.join(__dirname, '../web');
const webFiles = (d = WEB, pre = '') => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? webFiles(path.join(d, e.name), `${pre}${e.name}/`) : [`${pre}${e.name}`]);

async function putFile(token, p, buf, msg) {
  const cur = await gh('GET', `/contents/${p}?ref=${BRANCH}`, token);
  const sha = cur.ok ? (await cur.json()).sha : undefined;
  const r = await gh('PUT', `/contents/${p}`, token, { message: msg, content: buf.toString('base64'), branch: BRANCH, ...(sha ? { sha } : {}) });
  if (!r.ok) throw new Error(`${p} HTTP ${r.status}`);
}

async function ensureAssets(token) {
  const done = db.read('pages-ok.json', {});
  const changed = [];
  for (const p of webFiles()) {
    const buf = fs.readFileSync(path.join(WEB, p));
    const h = crypto.createHash('sha1').update(buf).digest('hex');
    if (done[p] === h) continue;
    await putFile(token, p, buf, `page ${p}`);
    done[p] = h; changed.push(p);
    db.write('pages-ok.json', done);
  }
  return changed.length ? ` · sayfa güncellendi (${changed.join(', ')})` : '';
}

async function publish() {
  const tokenFile = path.join(os.homedir(), '.trader-token');
  if (!fs.existsSync(tokenFile)) return 'token yok, yayın atlandı';
  const token = fs.readFileSync(tokenFile, 'utf8').trim();
  let assets;
  try { assets = await ensureAssets(token); } catch (e) { assets = ` · sayfa kurulum hatası: ${e.message}`; }
  const data = await build();
  const content = Buffer.from(JSON.stringify(data)).toString('base64');
  let msg = 'yayın hatası: sha çakışması';
  for (let i = 0; i < 2; i++) {
    const cur = await gh('GET', `/contents/data.json?ref=${BRANCH}`, token);
    const sha = cur.ok ? (await cur.json()).sha : undefined;
    const r = await gh('PUT', '/contents/data.json', token, { message: `data ${data.generated_utc}`, content, branch: BRANCH, ...(sha ? { sha } : {}) });
    if (r.ok) { msg = `yayınlandı (${Math.round(content.length * 0.75 / 1024)} KB)`; break; }
    if (r.status !== 409) { msg = `yayın hatası HTTP ${r.status}`; break; }
  }
  if (new Date().getUTCMinutes() < 5 || !db.read('archive-ok.json', null)) { // hourly: decision archive for the Arşiv page
    try {
      const buf = Buffer.from(JSON.stringify(archive(Date.now())));
      await putFile(token, 'archive.json', buf, `archive ${data.generated_utc}`);
      db.write('archive-ok.json', data.generated_utc);
      msg += ` · arşiv (${Math.round(buf.length / 1024)} KB)`;
    } catch (e) { msg += ` · arşiv hatası: ${e.message}`; }
  }
  if (new Date().getUTCMinutes() % 15 < 5 || !db.read('ta-ok.json', null)) { // every 15 min (new 15m bar): Teknik Analiz page
    try {
      const buf = Buffer.from(JSON.stringify(await require('./ta').build()));
      await putFile(token, 'ta.json', buf, `ta ${data.generated_utc}`);
      db.write('ta-ok.json', data.generated_utc);
      msg += ` · ta (${Math.round(buf.length / 1024)} KB)`;
    } catch (e) { msg += ` · ta hatası: ${e.message}`; }
  }
  msg += assets;
  if ((new Date().getUTCHours() === 0 && new Date().getUTCMinutes() < 5) || process.argv.includes('--squash')) msg += ' · ' + (await squash(token));
  return msg;
}

module.exports = { publish, build, archive };

if (require.main === module) publish().then((m) => console.log(new Date().toISOString(), m)).catch((e) => { console.error('HATA', e.message); process.exit(1); });
