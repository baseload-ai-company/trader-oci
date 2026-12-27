// "Genel görüş" above the strategy-versions table: rule-generated from the lab numbers (no LLM on the VM).
// Regenerated whenever the active strategy changes (cached in opinion.json, keyed on active + activeSince + VER).
const db = require('./store');

const VER = 1;
const n2 = (x, d = 2) => (x == null || !isFinite(x) ? '—' : Number(x).toFixed(d));
const trN = (x, d = 2) => n2(x, d).replace('.', ',');
const sgn = (x, d, f) => (x > 0 ? '+' : '') + f(x, d);
const dt = (ms, loc) => new Date(ms).toLocaleString(loc, { timeZone: 'Europe/Istanbul', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

function sstats(t) {
  const w = t.filter((x) => x.net > 0).reduce((a, x) => a + x.net, 0);
  const l = -t.filter((x) => x.net <= 0).reduce((a, x) => a + x.net, 0);
  return { n: t.length, net: w - l, pf: l > 0 ? w / l : w > 0 ? 99 : 0, ev: t.length ? (w - l) / t.length : 0 };
}

// tried = publish.triedSummary() rows; evBy = EV (last 20 shadow trades) per strategy.
function generate(s, tried, trades, strades, evBy, minN) {
  const act = s.active;
  const sinceT = trades.filter((t) => t.openedAt >= (s.activeSince || 0));
  const real = sstats(sinceT);
  const shAct = sstats(strades.filter((t) => t.strategy === act));
  const h = (s.history || []).slice(-1)[0];
  const live = tried.filter((x) => x.status !== 'emekli');
  const retired = tried.filter((x) => x.status === 'emekli');
  const evA = evBy[act] ?? 0;
  const cands = live.filter((x) => x.id !== act && x.n >= minN).map((x) => ({ ...x, ev: evBy[x.id] ?? 0 })).sort((a, b) => b.ev - a.ev);
  const lead = cands[0];
  const edge = tried.filter((x) => x.n >= 10 && x.pf >= 1.3 && x.wsr_gt_bsr).sort((a, b) => b.pf - a.pf);
  const byPnl = [...live].sort((a, b) => b.pnl_usdt - a.pnl_usdt);
  const maxN = Math.max(0, ...tried.map((x) => x.n));
  const n30 = tried.filter((x) => x.n >= 30).length;
  const tr = [], en = [];

  tr.push(`Aktif strateji ${act}, ${dt(s.activeSince, 'tr-TR')} itibarıyla. O günden beri ${real.n} gerçek işlem, net ${sgn(real.net, 4, trN)} USDT${real.n ? `, PF ${trN(real.pf)}` : ''}.`);
  en.push(`Active strategy is ${act}, since ${dt(s.activeSince, 'en-GB')}. Since then ${real.n} real trades, net ${sgn(real.net, 4, n2)} USDT${real.n ? `, PF ${n2(real.pf)}` : ''}.`);
  if (h && h.ev == null) {
    tr.push(`Geçiş gerekçesi: ${h.why || h.to}.`);
    en.push(`Why it switched: ${h.from} was replaced by ${h.to} (wallet gate).`);
  } else if (h) {
    tr.push(`Geçiş gerekçesi: ${h.from} yerine EV ${trN(h.ev, 4)} USDT/işlem, PF ${trN(h.pf)} ve ${h.n} gölge işlemle geldi.`);
    en.push(`Why it switched: replaced ${h.from} with EV ${n2(h.ev, 4)} USDT/trade, PF ${n2(h.pf)} over ${h.n} shadow trades.`);
  }
  tr.push(`${act} gölge defterde ${shAct.n} işlemde PF ${trN(shAct.pf)}, son 20 işlem EV'si ${sgn(evA, 4, trN)} USDT/işlem.${real.n >= 5 && shAct.n ? (real.pf < shAct.pf * 0.7 ? ' Gerçek sonuç gölgenin belirgin gerisinde; gerçek örneklem küçük, fark henüz anlamlı olmayabilir.' : ' Gerçek sonuç gölgeyle uyumlu.') : ''}`);
  en.push(`${act} in the shadow book: PF ${n2(shAct.pf)} over ${shAct.n} trades, last-20 EV ${sgn(evA, 4, n2)} USDT/trade.${real.n >= 5 && shAct.n ? (real.pf < shAct.pf * 0.7 ? ' Real results trail the shadow clearly; the real sample is small, so the gap may not be meaningful yet.' : ' Real results are in line with the shadow.') : ''}`);
  if (lead) {
    const gap = lead.ev - (evA + 0.02);
    tr.push(`En güçlü aday ${lead.id}: EV ${sgn(lead.ev, 4, trN)} USDT/işlem (${lead.n} işlem). ${gap >= 0 && lead.ev > 0 ? 'Geçiş şartını sağlıyor; sıradaki değerlendirmede aktif olabilir.' : `Geçiş için ${trN(-gap, 4)} USDT/işlem daha gerekiyor.`}`);
    en.push(`Strongest candidate is ${lead.id}: EV ${sgn(lead.ev, 4, n2)} USDT/trade (${lead.n} trades). ${gap >= 0 && lead.ev > 0 ? 'It meets the switch bar and may take over at the next evaluation.' : `It needs ${n2(-gap, 4)} USDT/trade more to switch.`}`);
  } else {
    tr.push(`${minN} işlem eşiğini geçmiş aday yok; geçiş için örneklem birikmesi bekleniyor.`);
    en.push(`No candidate has passed the ${minN}-trade bar yet; a switch waits for more samples.`);
  }
  if (edge.length) {
    tr.push(`Kenar gösterenler (n ≥ 10, PF ≥ 1,3, WSR > BSR): ${edge.slice(0, 5).map((x) => `${x.id} (PF ${trN(x.pf)})`).join(', ')}.`);
    en.push(`Showing an edge (n ≥ 10, PF ≥ 1.3, WSR > BSR): ${edge.slice(0, 5).map((x) => `${x.id} (PF ${n2(x.pf)})`).join(', ')}.`);
  } else {
    tr.push('Şu an n ≥ 10, PF ≥ 1,3 ve WSR > BSR şartını birlikte sağlayan strateji yok.');
    en.push('No strategy currently meets n ≥ 10, PF ≥ 1.3 and WSR > BSR together.');
  }
  if (byPnl.length) {
    const b = byPnl[0], w = byPnl[byPnl.length - 1];
    tr.push(`Toplam gölge PnL'de lider ${b.id} (${sgn(b.pnl_usdt, 4, trN)} USDT), en zayıf canlı strateji ${w.id} (${sgn(w.pnl_usdt, 4, trN)} USDT).`);
    en.push(`Shadow PnL leader is ${b.id} (${sgn(b.pnl_usdt, 4, n2)} USDT); the weakest live strategy is ${w.id} (${sgn(w.pnl_usdt, 4, n2)} USDT).`);
  }
  if (retired.length) {
    const cat = { 'Stop gürültüye': ['stop gürültüye takılıyor', 'stops caught by noise'], 'Yön hatalı': ['yön hatalı', 'wrong direction'], 'Fiyat hedefe': ['fiyat hedefe yaklaşıp döndü', 'price neared target then reversed'], 'Kazançlar küçük': ['kazançlar küçük, kayıplar büyük', 'small wins, big losses'] };
    const cnt = {};
    for (const r of retired) for (const k of Object.keys(cat)) if (r.why.includes(k)) cnt[k] = (cnt[k] || 0) + 1;
    const top = Object.entries(cnt).sort((a, b) => b[1] - a[1])[0];
    tr.push(`${retired.length} strateji emekli${top ? `; en sık neden: ${cat[top[0]][0]} (${top[1]} strateji)` : ''}.`);
    en.push(`${retired.length} strategies retired${top ? `; most common reason: ${cat[top[0]][1]} (${top[1]} strategies)` : ''}.`);
  }
  tr.push(n30 ? `${n30} strateji 30 işlemi geçti (en fazla ${maxN}); diğerleri için sonuçlar hâlâ hipotez.` : `Hiçbir strateji 30 işleme ulaşmadı (en fazla ${maxN}); tablo hipotezdir, kanıt değil.`);
  en.push(n30 ? `${n30} strategies passed 30 trades (max ${maxN}); for the rest results are still hypotheses.` : `No strategy has reached 30 trades (max ${maxN}); treat the table as hypotheses, not proof.`);

  return { key: `${act}|${s.activeSince}|${VER}`, at: Date.now(), active: act, since: s.activeSince, maxN, tr, en };
}

function opinion(s, tried, trades, strades, evBy, minN) {
  const key = `${s.active}|${s.activeSince}|${VER}`;
  const cur = db.read('opinion.json', null);
  if (cur && cur.key === key) return cur;
  const o = generate(s, tried, trades, strades, evBy, minN);
  db.write('opinion.json', o);
  return o;
}

module.exports = { opinion, generate };
