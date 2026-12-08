// Replay of the engine's switch rules on recorded shadow trades: with vs without the 100-trade lock.
// Inputs: /tmp/w/strades.json + trades.json = union of 'skipped' and 'trades' across gh-pages data.json history; /tmp/d/data.json = current data.json.
const S = require('/tmp/w/strades.json'), R = require('/tmp/w/trades.json'), D = require('/tmp/d/data.json');
const CFG = { switchMinN: 50, evEdge: 0.02, exitStreak: 3, exitCheckN: 5, exitEvRatio: 0.5, benchH: 24, evalEvery: 10, killN: 30, killPF: 1.1 };
const retiredAt = Object.fromEntries(D.lab.filter((l) => l.end && l.status !== 'aktif').map((l) => [l.id, l.end]));
const stats = (t) => { const w = t.filter((x) => x.net > 0).reduce((a, x) => a + x.net, 0), l = -t.filter((x) => x.net <= 0).reduce((a, x) => a + x.net, 0); return { n: t.length, net: w - l, pf: l > 0 ? w / l : w > 0 ? 99 : 0 }; };
function run(start, active0, since0, lockN, entryEv0 = 0.27) {
  const ids = [...new Set(S.map((t) => t.strategy))];
  const ev = [];
  for (const t of S) { if (t.closedAt >= start || t.openedAt >= start) { ev.push({ ts: t.openedAt, k: 1, t }); ev.push({ ts: t.closedAt, k: 0, t }); } }
  ev.sort((a, b) => a.ts - b.ts || a.k - b.k);
  const s = { active: active0, since: since0, entryEv: entryEv0, bench: {}, killed: new Set(), sw: [], closedSince: 0 };
  const sh = S.filter((t) => t.closedAt < start); // shadow closed so far
  const real = S.filter((t) => t.strategy === active0 && t.openedAt >= since0 && t.closedAt < start).map((t) => ({ ...t })); // real (sim) closed
  const openReal = new Set(S.filter((t) => t.strategy === active0 && t.openedAt >= since0 && t.openedAt < start && t.closedAt >= start).map((t) => t.id));
  const realAll = [...real];
  const live = (id, now) => !(retiredAt[id] && retiredAt[id] < now) && !s.killed.has(id);
  const benched = (id, now) => s.bench[id] && now - s.bench[id] < CFG.benchH * 3.6e6;
  const stable = (id) => { const a = sh.filter((x) => x.strategy === id); const h = Math.floor(a.length / 2); const n = (z) => z.reduce((p, x) => p + x.net, 0); const st = stats(a); return { id, n: a.length, ev: a.length ? st.net / a.length : 0, stable: a.length >= 2 && n(a.slice(0, h)) > 0 && n(a.slice(h)) > 0 }; };
  const shKilled = (id) => { const st = stats(sh.filter((x) => x.strategy === id)); return st.n >= CFG.killN && st.pf < CFG.killPF; };
  const cands = (now, excl) => ids.filter((id) => id !== excl && live(id, now) && !benched(id, now) && !shKilled(id)).map(stable).filter((x) => x.n >= CFG.switchMinN && x.stable && x.ev > 0).sort((a, b) => b.ev - a.ev || b.n - a.n);
  const activeReal = () => realAll.filter((t) => t.strategy === s.active).length; // accumulated kasa trades of the active
  const locked = () => lockN && s.active !== 'FLAT' && activeReal() < lockN;
  const sw = (now, to, why) => { s.sw.push({ t: new Date(now).toISOString().slice(0, 16), from: s.active, to, why }); s.active = to; s.since = now; };
  for (const e of ev) {
    const now = e.ts, t = e.t;
    if (e.k === 0) {
      if (t.closedAt < start) continue;
      sh.push(t); s.closedSince++;
      if (openReal.has(t.id)) { realAll.push(t); openReal.delete(t.id); }
      // kill
      if (s.active !== 'FLAT' && !s.killed.has(s.active)) { const st = stats(realAll.filter((x) => x.strategy === s.active)); if (st.n >= CFG.killN && st.pf < CFG.killPF) { s.killed.add(s.active); const c = cands(now, s.active)[0]; sw(now, c ? c.id : 'FLAT', `KILL ${st.n} PF ${st.pf.toFixed(2)}`); s.entryEv = c ? c.ev : 0; } }
      // fast exit
      if (s.active !== 'FLAT' && !locked()) {
        const rt = realAll.filter((x) => x.strategy === s.active && x.openedAt >= s.since).sort((a, b) => a.closedAt - b.closedAt);
        const tail = rt.slice(-CFG.exitStreak); const streak = tail.length === CFG.exitStreak && tail.every((x) => x.net < 0);
        const rev = rt.length ? rt.reduce((a, x) => a + x.net, 0) / rt.length : 0; const weak = rt.length >= CFG.exitCheckN && rev < (s.entryEv > 0 ? s.entryEv * CFG.exitEvRatio : 0);
        if ((streak || weak) && s.fxAt !== s.since) { s.bench[s.active] = now; const c = cands(now, s.active)[0]; if (c) { sw(now, c.id, streak ? 'FAST 3 zarar' : 'FAST zayıf EV'); s.entryEv = c.ev; } else { delete s.bench[s.active]; s.fxAt = s.since; } }
      }
      // evaluate every 10 closed
      if (s.closedSince >= CFG.evalEvery) {
        s.closedSince = 0;
        if (!locked()) { const act = s.active === 'FLAT' ? { ev: 0 } : stable(s.active); const c = cands(now, s.active).filter((x) => x.ev >= act.ev + CFG.evEdge); if (c[0] && !(c[1] && c[1].ev === c[0].ev && c[1].n === c[0].n)) { sw(now, c[0].id, `EV ${c[0].ev.toFixed(3)} vs ${act.ev.toFixed(3)}`); s.entryEv = c[0].ev; } }
      }
    } else if (t.strategy === s.active && t.openedAt >= start) openReal.add(t.id);
  }
  const win = realAll.filter((t) => t.openedAt >= start);
  const st = stats(win);
  return { n: st.n, net: +st.net.toFixed(2), pf: +st.pf.toFixed(2), switches: s.sw.length, end: s.active, endCount: activeReal(), sw: s.sw };
}
const H = (x) => Date.parse(x);
for (const [start, act, since] of [['2026-11-30T00:00Z', 'L-engatr', '2026-11-29T02:16Z'], ['2026-12-01T00:00Z', 'L-engatr', '2026-11-29T02:16Z'], ['2026-12-02T00:00Z', 'L-btccap', '2026-12-01T23:46Z'], ['2026-12-03T00:00Z', 'L-engatr', '2026-12-02T19:51Z']]) {
  console.log(`\n### start ${start} active ${act}`);
  for (const lock of [0, 100]) { const r = run(H(start), act, H(since), lock); console.log(lock ? 'KİLİT 100' : 'kilitsiz ', JSON.stringify({ n: r.n, net: r.net, pf: r.pf, sw: r.switches, end: r.end, endCount: r.endCount })); if (process.env.V) for (const x of r.sw) console.log('   ', JSON.stringify(x)); }
}
const act = R.filter((t) => t.openedAt >= H('2026-11-30T00:00Z')); const st = stats(act); console.log('\ngerçekleşen kasa (30 Kas→):', act.length, st.net.toFixed(2), st.pf.toFixed(2));
