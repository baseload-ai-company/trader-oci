// Telefon bildirimi (Ali, 1 Oca 2027): kasada pozisyon açılınca yüklü uygulamaya (PWA) Web Push gönderir. npm paketi yok.
// Anahtar: VAPID çifti sunucuda üretilir (push-key.json, yalnız sunucuda); açık anahtar data.json `push.key` ile sayfaya gider.
// Kayıt: sayfadaki 🔔 düğmesi abonelik adresini ntfy.sh/TOPIC'e yazar (statik sayfanın sunucuya tek yolu), sunucu 5 dk'da bir okur.
// Konu adı herkese açıktır; sızan abonelik zararsızdır, çünkü push servisleri yalnız bu sunucunun anahtarıyla imzalı mesajı kabul eder.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const db = require('./store');

const TOPIC = 'https://ntfy.sh/ct-trader-oci-sub-v1';
const PAGE = 'https://baseload-ai-company.github.io/trader-oci/';
const HOSTS = /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)+notify\.windows\.com)$/;
const MAX = 30, b64 = (b) => Buffer.from(b).toString('base64url'), un = (s) => Buffer.from(String(s), 'base64url');

function keys() {
  let k = db.read('push-key.json', null);
  if (!k) {
    const e = crypto.createECDH('prime256v1'); e.generateKeys();
    const d = Buffer.concat([Buffer.alloc(32), e.getPrivateKey()]).subarray(-32);
    k = { pub: b64(e.getPublicKey()), d: b64(d) };
    db.write('push-key.json', k); fs.chmodSync(path.join(db.DIR, 'push-key.json'), 0o600);
  }
  return k;
}

const valid = (s) => { try {
  const u = new URL(s.endpoint);
  return u.protocol === 'https:' && !u.port && !u.username && HOSTS.test(u.hostname) && s.endpoint.length < 1000 && un(s.keys.p256dh).length === 65 && un(s.keys.auth).length === 16;
} catch { return false; } };

// RFC 8291 (aes128gcm)
function encrypt(sub, text, salt = crypto.randomBytes(16), e = null) {
  if (!e) { e = crypto.createECDH('prime256v1'); e.generateKeys(); }
  const ua = un(sub.keys.p256dh), as = e.getPublicKey(), hk = (ikm, s, info, n) => Buffer.from(crypto.hkdfSync('sha256', ikm, s, info, n));
  const ikm = hk(e.computeSecret(ua), un(sub.keys.auth), Buffer.concat([Buffer.from('WebPush: info\0'), ua, as]), 32);
  const c = crypto.createCipheriv('aes-128-gcm', hk(ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16), hk(ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
  const rs = Buffer.alloc(4); rs.writeUInt32BE(4096);
  return Buffer.concat([salt, rs, Buffer.from([as.length]), as, c.update(Buffer.concat([Buffer.from(text), Buffer.from([2])])), c.final(), c.getAuthTag()]);
}

// RFC 8292 (VAPID)
function auth(endpoint, k = keys(), now = Date.now()) {
  const p = un(k.pub), key = crypto.createPrivateKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: b64(p.subarray(1, 33)), y: b64(p.subarray(33)), d: k.d } });
  const t = `${b64(JSON.stringify({ typ: 'JWT', alg: 'ES256' }))}.${b64(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: PAGE }))}`;
  return `vapid t=${t}.${b64(crypto.sign('sha256', Buffer.from(t), { key, dsaEncoding: 'ieee-p1363' }))}, k=${k.pub}`;
}

async function send(sub, msg) {
  const r = await fetch(sub.endpoint, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000), body: encrypt(sub, JSON.stringify(msg)),
    headers: { Authorization: auth(sub.endpoint), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '900', Urgency: 'high' } }); // 15 dk'dan eski sinyal teslim edilmez
  return r.status;
}

const px = (v) => String(+(+v).toPrecision(5));
function openMsg(p) {
  const till = new Date(p.openedAt + p.maxHoldMs).toLocaleTimeString('tr-TR', { timeZone: 'Europe/Istanbul', hour: '2-digit', minute: '2-digit' }), s = p.dir > 0 ? ['-', '+'] : ['+', '-'];
  return { title: `${p.symbol.replace('USDT', '')} ${p.side} açıldı`, tag: p.id,
    body: `Giriş ${px(p.entry)} USDT\nTP ${px(p.tp)} USDT (${s[1]}${p.tp_pct}%)\nSL ${px(p.sl)} USDT (${s[0]}${p.sl_pct}%)\nKaldıraç ${p.lev}x · en geç ${till}'de kapanır` };
}

async function run() {
  keys();
  const out = { yeni: 0, acilan: 0, giden: 0, hata: [] };
  let subs = db.read('push-subs.json', []);
  const push = async (list, msg) => { for (const s of list) { try {
    const c = await send(s, msg);
    if (c === 404 || c === 410) subs = subs.filter((x) => x.endpoint !== s.endpoint); else if (c >= 200 && c < 300) out.giden++; else out.hata.push(`push HTTP ${c}`);
  } catch (e) { out.hata.push(e.message); } } };
  // 1) açılan pozisyonlar: önce sinyal, sonra kayıt işleri
  const pos = db.read('pos.json', []), seen = db.read('push-seen.json', null);
  const fresh = seen ? pos.filter((p) => !seen.includes(p.id)) : [];
  db.write('push-seen.json', pos.map((p) => p.id)); // önce işaretle: aynı pozisyon iki kez bildirilmez
  for (const p of fresh) { out.acilan++; await push(subs, openMsg(p)); }
  // 2) yeni abonelikler
  try {
    const r = await fetch(`${TOPIC}/json?poll=1&since=1h`, { signal: AbortSignal.timeout(10000) });
    if (!r.ok) throw new Error(`kayıt HTTP ${r.status}`);
    for (const ln of (await r.text()).split('\n').filter(Boolean)) {
      let s; try { const m = JSON.parse(ln); if (m.event !== 'message') continue; s = JSON.parse(m.message); } catch { continue; }
      if (!valid(s) || subs.some((x) => x.endpoint === s.endpoint) || db.read('push-gone.json', []).includes(s.endpoint) || subs.length >= MAX) continue;
      s = { endpoint: s.endpoint, keys: { p256dh: s.keys.p256dh, auth: s.keys.auth }, at: Date.now() };
      subs.push(s); out.yeni++;
      await push([s], { title: 'Bildirimler açık ✓', tag: 'hello', body: 'Claude Trader kasada pozisyon açınca buraya düşecek.' });
      if (!subs.some((x) => x.endpoint === s.endpoint)) db.write('push-gone.json', [...db.read('push-gone.json', []), s.endpoint].slice(-100));
    }
  } catch (e) { out.hata.push(e.message); }
  db.write('push-subs.json', subs);
  return { ...out, abone: subs.length };
}
module.exports = { run, keys, encrypt, auth, valid, openMsg, TOPIC };
if (require.main === module) run().then((r) => console.log(JSON.stringify(r)));
