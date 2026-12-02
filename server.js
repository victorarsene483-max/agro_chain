'use strict';
const express = require('express');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const path = require('path');
const { DatabaseSync } = require('node:sqlite'); // built into Node 22.13+, no native build needed

/* ---------- config ---------- */
const PROD = process.env.NODE_ENV === 'production';
const SECRET = process.env.JWT_SECRET || (PROD ? null : 'dev-only-secret-change-me');
if (!SECRET) { console.error('JWT_SECRET must be set in production.'); process.exit(1); }
const DEV_OTP = process.env.DEV_OTP ? process.env.DEV_OTP === 'true' : !PROD; // returns the OTP in the API response
const PORT = process.env.PORT || 3000;
const USSD_TOKEN = process.env.USSD_TOKEN || '';
const SMS_READY = !!(process.env.AT_USERNAME && process.env.AT_API_KEY); // Africa's Talking credentials

/* ---------- database ---------- */
const db = new DatabaseSync(process.env.DB_FILE || path.join(__dirname, 'agrochain.db'));
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
/** Run fn inside a transaction; any thrown error rolls everything back. */
db.transaction = fn => (...args) => {
  db.exec('BEGIN IMMEDIATE');
  try { const r = fn(...args); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
};
db.exec(`
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, phone TEXT UNIQUE NOT NULL, name TEXT NOT NULL, county TEXT NOT NULL,
  language TEXT NOT NULL DEFAULT 'English', role TEXT NOT NULL CHECK(role IN('buyer','farmer')), verified INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS otps(phone TEXT PRIMARY KEY, code_hash TEXT NOT NULL, expires_at INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, sent_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS listings(id INTEGER PRIMARY KEY, farmer_id INTEGER NOT NULL REFERENCES users(id), crop TEXT NOT NULL,
  kg INTEGER NOT NULL CHECK(kg>=0), grade TEXT NOT NULL, min_price INTEGER NOT NULL CHECK(min_price>0), distance_km INTEGER NOT NULL DEFAULT 10,
  expires_at INTEGER NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS bids(id INTEGER PRIMARY KEY, listing_id INTEGER NOT NULL REFERENCES listings(id), buyer_id INTEGER NOT NULL REFERENCES users(id),
  kg INTEGER NOT NULL CHECK(kg>0), price INTEGER NOT NULL CHECK(price>0), status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN('pending','accepted','paid')), created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS wallets(user_id INTEGER PRIMARY KEY REFERENCES users(id), balance INTEGER NOT NULL DEFAULT 0 CHECK(balance>=0));
CREATE TABLE IF NOT EXISTS receipts(id INTEGER PRIMARY KEY, bid_id INTEGER UNIQUE NOT NULL REFERENCES bids(id), code TEXT NOT NULL, total INTEGER NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS ledger(n INTEGER PRIMARY KEY, type TEXT NOT NULL, data TEXT NOT NULL, ts TEXT NOT NULL, prev TEXT NOT NULL, hash TEXT NOT NULL);
`);

/* ---------- helpers ---------- */
class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
const now = () => new Date().toISOString();
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const normPhone = p => String(p || '').replace(/[\s-]/g, '').replace(/^\+254/, '0');
const phoneOk = p => /^0[17]\d{8}$/.test(p);
const clean = (s, n = 40) => String(s || '').replace(/[<>"'`]/g, '').replace(/\s+/g, ' ').trim().slice(0, n);
const int = (v, min, max) => { const n = Number(v); return Number.isInteger(n) && n >= min && n <= max ? n : null; };
const kes = n => 'KSh ' + Number(n).toLocaleString('en-KE');
const maskPhone = p => p.slice(0, 2) + '•• ••• ' + p.slice(-3);
const pub = u => ({ id: u.id, name: u.name, phone: u.phone, county: u.county, role: u.role, language: u.language });
async function sendSms(phone, msg) {
  if (!SMS_READY) { console.log(`[sms] to ${maskPhone(phone)}: ${PROD ? '(hidden)' : msg}`); return; }
  const host = process.env.AT_USERNAME === 'sandbox' ? 'api.sandbox.africastalking.com' : 'api.africastalking.com';
  const r = await fetch(`https://${host}/version1/messaging`, {
    method: 'POST',
    headers: { apiKey: process.env.AT_API_KEY, Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ username: process.env.AT_USERNAME, to: '+254' + phone.slice(1), message: msg })
  });
  if (!r.ok) { console.error('SMS provider error', r.status); throw new HttpError(502, 'We could not send the SMS. Please try again.'); }
}

/** Append a block to the hash-chained ledger. Call inside a transaction. */
function addBlock(type, data) {
  const last = db.prepare('SELECT n, hash FROM ledger ORDER BY n DESC LIMIT 1').get();
  const b = { n: last ? last.n + 1 : 1, type, data, ts: now(), prev: last ? last.hash : 'GENESIS' };
  b.hash = sha([b.prev, b.n, b.type, b.data, b.ts].join('|'));
  db.prepare('INSERT INTO ledger(n,type,data,ts,prev,hash) VALUES(@n,@type,@data,@ts,@prev,@hash)').run(b);
  return b;
}
function verifyLedger() {
  let prev = 'GENESIS';
  for (const b of db.prepare('SELECT * FROM ledger ORDER BY n').iterate()) {
    if (b.prev !== prev || sha([b.prev, b.n, b.type, b.data, b.ts].join('|')) !== b.hash) return { ok: false, brokenAt: b.n };
    prev = b.hash;
  }
  return { ok: true, length: db.prepare('SELECT COUNT(*) c FROM ledger').get().c };
}
const listingRows = () => db.prepare(`
  SELECT l.id, l.farmer_id AS fid, l.crop, l.kg, l.grade, u.name AS farmer, u.county, l.distance_km AS km, l.min_price AS min, l.expires_at,
    (SELECT COUNT(*) FROM bids b WHERE b.listing_id = l.id) AS bids
  FROM listings l JOIN users u ON u.id = l.farmer_id WHERE l.kg > 0 AND l.expires_at > ? ORDER BY l.id`).all(Date.now())
  .map(({ expires_at, ...r }) => ({ ...r, days: Math.max(1, Math.ceil((expires_at - Date.now()) / 86400000)) }));

/* ---------- app ---------- */
const app = express();
app.disable('x-powered-by');
if (PROD) app.set('trust proxy', 1);
app.use(helmet({
  contentSecurityPolicy: { directives: {
    defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'", 'https://fonts.googleapis.com'], styleSrcAttr: ["'unsafe-inline'"],
    fontSrc: ['https://fonts.gstatic.com'], imgSrc: ["'self'", 'data:'], connectSrc: ["'self'"], objectSrc: ["'none'"],
    frameAncestors: ["'none'"], upgradeInsecureRequests: null } }
}));
app.use(express.json({ limit: '10kb' }));
app.use(express.urlencoded({ extended: false, limit: '10kb' }));
const wrap = fn => (req, res, next) => { try { const r = fn(req, res); if (r && r.catch) r.catch(next); } catch (e) { next(e); } };
const apiLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 600, standardHeaders: true, legacyHeaders: false });
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many attempts. Try again later.' } });
app.use('/api', apiLimiter);

function auth(req, res, next) {
  const h = req.headers.authorization || '';
  try {
    const p = jwt.verify(h.startsWith('Bearer ') ? h.slice(7) : '', SECRET);
    const u = db.prepare('SELECT * FROM users WHERE id=? AND verified=1').get(p.sub);
    if (!u) throw new Error('no user');
    req.user = u; next();
  } catch { res.status(401).json({ error: 'Please sign in.' }); }
}
const only = role => (req, res, next) => req.user.role === role ? next() : res.status(403).json({ error: `This action is for ${role} accounts.` });

/* ---------- auth (phone + one-time code) ---------- */
app.post('/api/auth/request-otp', authLimiter, wrap(async (req, res) => {
  const phone = normPhone(req.body.phone);
  if (!phoneOk(phone)) throw new HttpError(400, 'Use a Kenyan number, for example 0712 345 678.');
  if (!DEV_OTP && !SMS_READY) throw new HttpError(503, 'SMS verification is not set up on this server yet.');
  const prior = db.prepare('SELECT sent_at FROM otps WHERE phone=?').get(phone);
  if (prior && Date.now() - prior.sent_at < 30000) throw new HttpError(429, 'Wait 30 seconds before asking for another code.');
  const exists = db.prepare('SELECT id FROM users WHERE phone=?').get(phone);
  if (req.body.login && !exists) throw new HttpError(404, 'No account found for this number. Create one first.');
  if (!exists) {
    const name = clean(req.body.name), county = clean(req.body.county);
    if (name.length < 2) throw new HttpError(400, 'Enter your business or buyer name.');
    if (county.length < 2) throw new HttpError(400, 'Enter your location.');
    const language = req.body.language === 'Kiswahili' ? 'Kiswahili' : 'English';
    const role = req.body.role === 'farmer' ? 'farmer' : 'buyer';
    db.transaction(() => {
      const id = db.prepare('INSERT INTO users(phone,name,county,language,role,created_at) VALUES(?,?,?,?,?,?)').run(phone, name, county, language, role, now()).lastInsertRowid;
      db.prepare('INSERT INTO wallets(user_id) VALUES(?)').run(id);
    })();
  }
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  db.prepare('INSERT OR REPLACE INTO otps(phone,code_hash,expires_at,attempts,sent_at) VALUES(?,?,?,0,?)').run(phone, sha(code + phone), Date.now() + 5 * 60000, Date.now());
  try { await sendSms(phone, `Your AgroChain code is ${code}`); } catch (e) { db.prepare('DELETE FROM otps WHERE phone=?').run(phone); throw e; }
  res.json({ ok: true, ...(DEV_OTP ? { devCode: code } : {}) });
}));

app.post('/api/auth/verify', authLimiter, wrap((req, res) => {
  const phone = normPhone(req.body.phone), code = String(req.body.code || '');
  const o = db.prepare('SELECT * FROM otps WHERE phone=?').get(phone);
  if (!o || o.expires_at < Date.now()) throw new HttpError(400, 'Code expired. Request a new one.');
  if (o.attempts >= 3) { db.prepare('DELETE FROM otps WHERE phone=?').run(phone); throw new HttpError(429, 'Too many wrong codes. Request a new one.'); }
  if (!crypto.timingSafeEqual(Buffer.from(sha(code + phone)), Buffer.from(o.code_hash))) {
    db.prepare('UPDATE otps SET attempts=attempts+1 WHERE phone=?').run(phone);
    throw new HttpError(400, 'Wrong code. Try again.');
  }
  db.prepare('DELETE FROM otps WHERE phone=?').run(phone);
  const u = db.prepare('SELECT * FROM users WHERE phone=?').get(phone);
  db.prepare('UPDATE users SET verified=1 WHERE id=?').run(u.id);
  res.json({ token: jwt.sign({ sub: u.id }, SECRET, { expiresIn: req.body.remember ? '30d' : '8h' }), user: pub(u) });
}));

/* ---------- profile, listings ---------- */
app.get('/api/me', auth, wrap((req, res) => {
  const u = req.user;
  const wallet = db.prepare('SELECT balance FROM wallets WHERE user_id=?').get(u.id).balance;
  const spent = db.prepare('SELECT COALESCE(SUM(r.total),0) s FROM receipts r JOIN bids b ON b.id=r.bid_id WHERE b.buyer_id=?').get(u.id).s;
  res.json({ user: pub(u), wallet, spent });
}));

app.get('/api/listings', auth, wrap((req, res) => res.json(listingRows())));

app.post('/api/listings', auth, only('farmer'), wrap((req, res) => {
  const crop = clean(req.body.crop, 20), kg = int(req.body.kg, 1, 100000), min = int(req.body.min, 1, 1000000);
  if (!/^[A-Za-z ]{2,20}$/.test(crop)) throw new HttpError(400, 'Enter a crop name using letters only.');
  if (!kg) throw new HttpError(400, 'Quantity must be between 1 and 100,000 kg.');
  if (!min) throw new HttpError(400, 'Minimum price must be between 1 and 1,000,000.');
  const name = crop[0].toUpperCase() + crop.slice(1).toLowerCase();
  db.transaction(() => {
    db.prepare('INSERT INTO listings(farmer_id,crop,kg,grade,min_price,distance_km,expires_at,created_at) VALUES(?,?,?,?,?,?,?,?)')
      .run(req.user.id, name, kg, 'A', min, 10, Date.now() + 5 * 86400000, now());
    addBlock('LISTING', `${name} ${kg} kg listed by ${req.user.name}`);
  })();
  res.status(201).json({ ok: true });
}));

/* ---------- bids, escrow, receipts ---------- */
const bidShape = `SELECT b.id, b.listing_id AS l, l.crop, f.name AS farmer, bu.name AS buyer, b.kg, b.price, b.status AS st
  FROM bids b JOIN listings l ON l.id=b.listing_id JOIN users f ON f.id=l.farmer_id JOIN users bu ON bu.id=b.buyer_id`;
app.get('/api/bids', auth, wrap((req, res) => {
  const rows = req.user.role === 'buyer'
    ? db.prepare(`${bidShape} WHERE b.buyer_id=? ORDER BY b.id`).all(req.user.id)
    : db.prepare(`${bidShape} WHERE l.farmer_id=? ORDER BY b.id`).all(req.user.id);
  res.json(rows);
}));

app.post('/api/bids', auth, only('buyer'), wrap((req, res) => {
  const listing = db.prepare('SELECT l.*, u.name AS farmer FROM listings l JOIN users u ON u.id=l.farmer_id WHERE l.id=?').get(int(req.body.listing_id, 1, 1e9));
  if (!listing || listing.kg <= 0 || listing.expires_at < Date.now()) throw new HttpError(404, 'That listing is no longer available.');
  const kg = int(req.body.kg, 1, listing.kg), price = int(req.body.price, 1, 1000000);
  if (!kg) throw new HttpError(400, `Quantity must be between 1 and ${listing.kg} kg.`);
  if (!price || price < listing.min_price) throw new HttpError(400, `Your price must be at least ${kes(listing.min_price)}/kg.`);
  db.transaction(() => {
    db.prepare('INSERT INTO bids(listing_id,buyer_id,kg,price,created_at) VALUES(?,?,?,?,?)').run(listing.id, req.user.id, kg, price, now());
    addBlock('BID', `${listing.crop} ${kg} kg at ${kes(price)}/kg to ${listing.farmer}`);
  })();
  res.status(201).json({ ok: true });
}));

app.post('/api/bids/:id/accept', auth, only('farmer'), wrap((req, res) => {
  const b = db.prepare('SELECT b.*, l.farmer_id, l.kg AS avail, l.crop FROM bids b JOIN listings l ON l.id=b.listing_id WHERE b.id=?').get(int(req.params.id, 1, 1e9));
  if (!b || b.farmer_id !== req.user.id) throw new HttpError(404, 'Bid not found.');
  if (b.status !== 'pending') throw new HttpError(409, 'This bid was already handled.');
  if (b.kg > b.avail) throw new HttpError(409, 'Not enough stock left for this bid.');
  db.transaction(() => {
    db.prepare("UPDATE bids SET status='accepted' WHERE id=?").run(b.id);
    db.prepare('UPDATE listings SET kg=kg-? WHERE id=?').run(b.kg, b.listing_id);
    addBlock('ACCEPT', `Bid #${b.id} on ${b.crop} accepted by ${req.user.name}`);
    addBlock('ESCROW_LOCK', `${kes(b.kg * b.price)} locked for ${req.user.name} (bid #${b.id})`);
  })();
  res.json({ ok: true });
}));

app.post('/api/bids/:id/confirm-delivery', auth, only('buyer'), wrap((req, res) => {
  const b = db.prepare('SELECT b.*, l.farmer_id, l.crop, f.name AS farmer FROM bids b JOIN listings l ON l.id=b.listing_id JOIN users f ON f.id=l.farmer_id WHERE b.id=?').get(int(req.params.id, 1, 1e9));
  if (!b || b.buyer_id !== req.user.id) throw new HttpError(404, 'Bid not found.');
  if (b.status === 'paid') throw new HttpError(409, 'This delivery is already paid.');
  if (b.status !== 'accepted') throw new HttpError(409, 'The farmer has not accepted this bid yet.');
  const total = b.kg * b.price, code = 'AGC-' + crypto.randomInt(10000, 100000);
  db.transaction(() => {
    db.prepare("UPDATE bids SET status='paid' WHERE id=?").run(b.id);
    db.prepare('UPDATE wallets SET balance=balance+? WHERE user_id=?').run(total, b.farmer_id);
    db.prepare('INSERT INTO receipts(bid_id,code,total,created_at) VALUES(?,?,?,?)').run(b.id, code, total, now());
    addBlock('ESCROW_RELEASE', `${kes(total)} released to ${b.farmer} on delivery (${code})`);
  })();
  res.json({ ok: true, receipt: code, total });
}));

app.get('/api/receipts', auth, only('buyer'), wrap((req, res) => res.json(db.prepare(`
  SELECT l.crop, b.kg, f.name AS farmer, r.total, r.code AS rc FROM receipts r JOIN bids b ON b.id=r.bid_id
  JOIN listings l ON l.id=b.listing_id JOIN users f ON f.id=l.farmer_id WHERE b.buyer_id=? ORDER BY r.id DESC`).all(req.user.id))));

app.post('/api/wallet/withdraw', auth, only('farmer'), wrap((req, res) => {
  const amount = int(req.body.amount, 1, 10000000);
  if (!amount) throw new HttpError(400, 'Enter a whole amount above zero.');
  db.transaction(() => {
    const r = db.prepare('UPDATE wallets SET balance=balance-? WHERE user_id=? AND balance>=?').run(amount, req.user.id, amount);
    if (!r.changes) throw new HttpError(400, 'Amount is more than your balance.');
    addBlock('WITHDRAW', `${kes(amount)} sent to M-Pesa ${maskPhone(req.user.phone)}`); // real M-Pesa B2C call goes here
  })();
  res.json({ ok: true });
}));

/* ---------- ledger ---------- */
app.get('/api/ledger', auth, wrap((req, res) => res.json(db.prepare('SELECT * FROM ledger ORDER BY n').all())));
app.get('/api/ledger/verify', auth, wrap((req, res) => res.json(verifyLedger())));

/* ---------- USSD (Africa's Talking format) ---------- */
app.post('/api/ussd', authLimiter, (req, res) => {
  res.type('text/plain');
  if (USSD_TOKEN && req.query.token !== USSD_TOKEN) return res.status(403).send('END Not allowed.');
  const phone = normPhone(req.body.phoneNumber);
  const u = db.prepare('SELECT * FROM users WHERE phone=? AND verified=1').get(phone);
  if (!u) return res.send('END Register in the AgroChain app first.');
  const parts = String(req.body.text || '').split('*').filter(Boolean);
  const first = parts[0];
  if (!first) return res.send('CON AgroChain\n1. Check prices\n2. My bids\n3. Wallet');
  if (first === '1') {
    const rows = listingRows();
    return res.send('END Minimum prices (KSh/kg)\n' + (rows.map(l => `${l.crop}: ${l.min}`).join('\n') || 'No listings'));
  }
  if (first === '2') {
    const rows = db.prepare(`${bidShape} WHERE ${u.role === 'buyer' ? 'b.buyer_id' : 'l.farmer_id'}=? ORDER BY b.id DESC LIMIT 3`).all(u.id);
    return res.send('END My bids\n' + (rows.map(b => `${b.crop} ${b.kg}kg ${b.st}`).join('\n') || 'None yet'));
  }
  if (first === '3') {
    const w = db.prepare('SELECT balance FROM wallets WHERE user_id=?').get(u.id).balance;
    return res.send(`END Wallet: ${kes(w)}`);
  }
  res.send('END Invalid choice.');
});

/* ---------- static app + errors ---------- */
app.use(express.static(path.join(__dirname, 'public')));
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));
app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid request.' });
  console.error(err);
  res.status(500).json({ error: 'Something went wrong. Try again.' });
});

/* ---------- starter marketplace (seeded into an empty database; set SEED=false to skip) ---------- */
function seed() {
  if (process.env.SEED === 'false' || db.prepare('SELECT COUNT(*) c FROM users').get().c) return;
  // Starter farmers use non-dialable placeholder phones, so nobody can sign in as them.
  const farmers = [
    ['seed-1', 'Amara Diallo', 'Nyandarua', 'Tomatoes', 120, 'A', 80, 18, 3],
    ['seed-2', 'John Kamau', 'Trans Nzoia', 'Maize', 200, 'B', 55, 31, 2],
    ['seed-3', 'Mary Wanjiku', 'Nakuru', 'Onions', 80, 'A', 65, 44, 4],
    ['seed-4', 'Wanjiru Farm', 'Nakuru', 'Beans', 300, 'A', 120, 44, 5],
    ['seed-5', 'Mwangi Growers', 'Nyandarua', 'Potatoes', 800, 'B', 90, 35, 4],
    ['seed-6', 'Njeri Farm', 'Murang\u2019a', 'Carrots', 350, 'A', 60, 28, 3],
    ['seed-7', 'Kinoti Orchard', 'Meru', 'Mangoes', 200, 'A', 110, 60, 5]];
  db.transaction(() => {
    for (const [phone, name, county, crop, kg, grade, min, km, days] of farmers) {
      const id = db.prepare('INSERT INTO users(phone,name,county,role,verified,created_at) VALUES(?,?,?,?,1,?)').run(phone, name, county, 'farmer', now()).lastInsertRowid;
      db.prepare('INSERT INTO wallets(user_id) VALUES(?)').run(id);
      db.prepare('INSERT INTO listings(farmer_id,crop,kg,grade,min_price,distance_km,expires_at,created_at) VALUES(?,?,?,?,?,?,?,?)').run(id, crop, kg, grade, min, km, Date.now() + days * 86400000, now());
      addBlock('LISTING', `${crop} ${kg} kg listed by ${name}`);
    }
  })();
}
seed();

if (require.main === module) app.listen(PORT, () => console.log(`AgroChain running at http://localhost:${PORT}`));
module.exports = app;