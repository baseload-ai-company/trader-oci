// Replays src/structure.js (own OB detector) on Ali's three reference charts (9 Dec 2026, 5m): prints the 5 shown OBs,
// the major swing high/low and the trend lines at the chart's time, then every bar where the setup fires.
// Usage: node bt/smc-check.js <dir with SYMBOL-5m-YYYY-MM-DD.csv files>
const fs = require('fs'), path = require('path');
const { Structure, setup, signal } = require('../src/structure');
const dir = process.argv[2] || 'bt/check';
const SPEC = { // chart times in UTC (charts are UTC+3)
  TRUSTUSDT: { at: '14:25', spec: 'OBs red 0.0822-0.0855 & 0.0790-0.0812, blue 0.0683-0.0710 & 0.0650-0.0660; Weak High 0.0877, Strong Low ~0.0386; LONG break of falling line ~14:00, stop ~0.0672, TP ~0.0868' },
  BERAUSDT: { at: '09:30', spec: 'SHORT ~0.0636 break of the rising line ~09:00, stop ~0.0645, TP ~0.0627' },
  FIGHTUSDT: { at: '14:15', spec: 'LONG ~0.0260 after the falling line broke ~13:00, stop ~0.0237, TP ~0.0295' },
};
const hm = (t) => new Date(t).toISOString().slice(5, 16).replace('T', ' ');
for (const [sym, { at, spec }] of Object.entries(SPEC)) {
  const rows = [];
  for (const f of fs.readdirSync(dir).filter((x) => x.startsWith(`${sym}-5m-`)).sort())
    for (const ln of fs.readFileSync(path.join(dir, f), 'utf8').split('\n')) {
      const c = ln.split(','); if (c.length < 6 || !/^\d+$/.test(c[0])) continue;
      const t = +c[0] > 1e14 ? Math.floor(+c[0] / 1000) : +c[0];
      rows.push([t, +c[1], +c[2], +c[3], +c[4]]);
    }
  console.log(`\n${sym} — chart: ${spec} — bars ${rows.length}`);
  const day = Date.UTC(2026, 11, 9), snapT = Date.parse(`2026-12-09T${at}:00Z`), s = new Structure();
  for (const r of rows) {
    s.push(...r);
    if (r[0] === snapT) {
      console.log(`  at ${at} UTC shown OBs (newest first):`);
      for (const o of s.shown()) console.log(`    ${o.d > 0 ? 'blue' : 'red '} ${o.bot.toPrecision(4)}-${o.top.toPrecision(4)} from ${hm(o.t)}`);
      const o = setup(s), M = s.major;
      console.log(`  major high ${M.hi && M.hi.v}, major low ${M.lo && M.lo.v}`);
      console.log(`  long trend ${o.trend}, pullback ${o.pullback}, long line ${o.long && `${hm(rows[0][0] + o.long.i0 * 3e5)} ${o.long.v0.toPrecision(4)} slope ${o.long.slope.toPrecision(3)}`}, short line ${o.short ? `${hm(rows[0][0] + o.short.i0 * 3e5)} ${o.short.v0.toPrecision(4)}` : '-'}, stop ${o.stop && o.stop.toPrecision(4)}, TP ${o.tp && o.tp.toPrecision(4)}`);
    }
    if (r[0] < day) continue;
        for (const loose of [false, true]) { const g = signal(s, loose); if (g.d) console.log(`  ${loose ? 'OXL' : 'OX '} ${hm(r[0] + 3e5)} UTC ${g.d > 0 ? 'LONG' : 'SHORT'} entry ${r[4]} stop ${g.stop.toPrecision(4)} (${g.sl}%) TP ${g.tpPx.toPrecision(4)} (${g.tp}%)`); }
  }
}
