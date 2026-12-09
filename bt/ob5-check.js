// Replays src/ob5.js on Ali's three reference charts (9 Dec 2026, 5m): prints every bar where the setup fires with its
// stop/TP, next to what the charts show. Usage: node bt/ob5-check.js <dir with SYMBOL-5m-YYYY-MM-DD.csv files>
const fs = require('fs'), path = require('path');
const { ob5 } = require('../src/ob5');
const dir = process.argv[2] || 'bt/check';
const SPEC = { // from the charts (UTC+3 on the charts; times below in UTC)
  TRUSTUSDT: 'LONG ~0.0774 break of the falling line ~14:00 UTC, stop ~0.0672, TP ~0.0868',
  BERAUSDT: 'SHORT ~0.0636 break of the rising line ~09:00 UTC, stop ~0.0645, TP ~0.0627',
  FIGHTUSDT: 'LONG ~0.0260 after the falling line broke ~13:00 UTC, stop ~0.0237, TP ~0.0295',
};
for (const [sym, spec] of Object.entries(SPEC)) {
  const rows = [];
  for (const f of fs.readdirSync(dir).filter((x) => x.startsWith(`${sym}-5m-`)).sort())
    for (const ln of fs.readFileSync(path.join(dir, f), 'utf8').split('\n')) {
      const c = ln.split(','); if (c.length < 6 || !/^\d+$/.test(c[0])) continue;
      const t = +c[0] > 1e14 ? Math.floor(+c[0] / 1000) : +c[0];
      rows.push([t, +c[1], +c[2], +c[3], +c[4]]);
    }
  console.log(`\n${sym} — chart: ${spec} — bars ${rows.length}`);
  const day = Date.UTC(2026, 11, 9);
  for (let i = 299; i < rows.length; i++) {
    if (rows[i][0] < day) continue;
    const r = ob5(rows.slice(i - 299, i + 1));
    if (r.o5) {
      const e = rows[i][4];
      console.log(`${new Date(rows[i][0] + 3e5).toISOString().slice(11, 16)} UTC ${r.o5 > 0 ? 'LONG' : 'SHORT'} entry ${e} stop ${r.stop.toPrecision(4)} (${r.o5Sl}%) TP ${r.ext.toPrecision(4)} (${r.o5Tp}%)`);
    }
  }
}
