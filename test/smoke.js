'use strict';
// End-to-end smoke test: starts the server on a temp database and walks the full flow.
const { spawn } = require('child_process');
const os = require('os'), path = require('path'), fs = require('fs');
const PORT = 3999, BASE = `http://localhost:${PORT}`;
const DB = path.join(os.tmpdir(), `agrochain-test-${Date.now()}.db`);
const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT, DB_FILE: DB, NODE_ENV: 'development' }, stdio: 'ignore' });
let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const call = async (p, o = {}, tok) => {
  const r = await fetch(BASE + p, { method: o.body ? 'POST' : (o.method || 'GET'), headers: { 'Content-Type': 'application/json', ...(tok ? { Authorization: 'Bearer ' + tok } : {}) }, body: o.body ? JSON.stringify(o.body) : undefined });
  const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; } return { s: r.status, j };
};
async function login(body) {
  const a = await call('/api/auth/request-otp', { body });
  const v = await call('/api/auth/verify', { body: { phone: body.phone, code: a.j.devCode } });
  return v.j.token;
}
(async () => {
  for (let i = 0; i < 50; i++) { try { await fetch(BASE + '/'); break; } catch { await new Promise(r => setTimeout(r, 200)); } }
  try {
    ok((await call('/api/listings')).s === 401, 'listings require sign-in');
    ok((await call('/api/auth/request-otp', { body: { phone: '123', name: 'X' } })).s === 400, 'bad phone rejected');
    const farmer = await login({ name: 'Test Farm', phone: '0711111111', county: 'Kiambu', role: 'farmer' });
    const buyer = await login({ name: 'Test Buyer', phone: '0722222222', county: 'Nairobi', role: 'buyer' });
    ok(!!farmer && !!buyer, 'farmer and buyer sign in with OTP');
    const wrong = await call('/api/auth/request-otp', { body: { phone: '0733333333', name: 'Z Co', county: 'Nairobi' } });
    let r; for (let i = 0; i < 3; i++) r = await call('/api/auth/verify', { body: { phone: '0733333333', code: '000000' } });
    ok(wrong.j.devCode && r.s >= 400, 'wrong OTP rejected');
    ok((await call('/api/listings', { body: { crop: 'Kale', kg: 50, min: 40 } }, buyer)).s === 403, 'buyer cannot post listings');
    ok((await call('/api/listings', { body: { crop: 'Kale', kg: 50, min: 40 } }, farmer)).s === 201, 'farmer posts listing');
    const l = (await call('/api/listings', {}, buyer)).j.find(x => x.crop === 'Kale');
    ok(!!l, 'buyer sees the listing');
    ok((await call('/api/bids', { body: { listing_id: l.id, kg: 10, price: 30 } }, buyer)).s === 400, 'bid below minimum rejected');
    ok((await call('/api/bids', { body: { listing_id: l.id, kg: 999, price: 50 } }, buyer)).s === 400, 'bid above stock rejected');
    ok((await call('/api/bids', { body: { listing_id: l.id, kg: 10, price: 50 } }, buyer)).s === 201, 'valid bid accepted');
    const bid = (await call('/api/bids', {}, farmer)).j[0];
    ok(bid && bid.st === 'pending' && bid.buyer === 'Test Buyer', 'farmer sees incoming bid');
    ok((await call(`/api/bids/${bid.id}/confirm-delivery`, { method: 'POST', body: {} }, buyer)).s === 409, 'cannot pay before acceptance');
    ok((await call(`/api/bids/${bid.id}/accept`, { body: {} }, buyer)).s === 403, 'buyer cannot accept');
    ok((await call(`/api/bids/${bid.id}/accept`, { body: {} }, farmer)).s === 200, 'farmer accepts bid');
    ok((await call(`/api/bids/${bid.id}/accept`, { body: {} }, farmer)).s === 409, 'double accept blocked');
    const pay = await call(`/api/bids/${bid.id}/confirm-delivery`, { body: {} }, buyer);
    ok(pay.s === 200 && pay.j.total === 500, 'buyer confirms delivery, 500 released');
    ok((await call(`/api/bids/${bid.id}/confirm-delivery`, { body: {} }, buyer)).s === 409, 'double payment blocked');
    ok((await call('/api/me', {}, farmer)).j.wallet === 500, 'farmer wallet credited');
    ok((await call('/api/me', {}, buyer)).j.spent === 500, 'buyer spent updated');
    ok((await call('/api/receipts', {}, buyer)).j.length === 1, 'receipt issued');
    ok((await call('/api/wallet/withdraw', { body: { amount: 9999 } }, farmer)).s === 400, 'overdraw blocked');
    ok((await call('/api/wallet/withdraw', { body: { amount: 200 } }, farmer)).s === 200, 'withdrawal ok');
    ok((await call('/api/me', {}, farmer)).j.wallet === 300, 'wallet reduced');
    const v = await call('/api/ledger/verify', {}, buyer);
    ok(v.j.ok === true, `ledger verifies (${v.j.length} blocks)`);
    const ussd = await fetch(BASE + '/api/ussd', { method: 'POST', body: new URLSearchParams({ phoneNumber: '0711111111', text: '3' }) });
    ok((await ussd.text()).includes('KSh 300'), 'USSD wallet shows KSh 300');
    ok((await (await fetch(BASE + '/api/ussd', { method: 'POST', body: new URLSearchParams({ phoneNumber: '0711111111', text: '' }) })).text()).startsWith('CON'), 'USSD main menu');
    // tamper test
    const { DatabaseSync } = require('node:sqlite'); const d = new DatabaseSync(DB);
    d.prepare("UPDATE ledger SET data='tampered' WHERE n=2").run(); d.close();
    ok((await call('/api/ledger/verify', {}, buyer)).j.ok === false, 'tampering is detected');
  } catch (e) { console.error(e); fails++; }
  srv.kill(); try { fs.rmSync(DB, { force: true }); } catch {}
  console.log(fails ? `\n${fails} test(s) failed` : '\nAll tests passed');
  process.exit(fails ? 1 : 0);
})();