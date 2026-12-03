# AgroChain

Direct farm-to-buyer marketplace: phone number + password sign-in, listings, bids, smart-contract-style escrow,
digital receipts, a hash-chained ledger and a USSD endpoint. Node + Express + SQLite, with the installable web app in `public/`.

## Run on your PC (Windows, macOS or Linux)
Requires Node.js 22.13 or newer (https://nodejs.org, choose the LTS version). The database uses Node's built-in SQLite, so nothing needs compiling.

    npm install
    npm start

Open http://localhost:3000. Run the automated checks with `npm test`.

On first start with an empty database it seeds seven starter farmers and their produce so the marketplace is never empty
(set `SEED=false` to skip). The starter farmers cannot be signed in to.

To try both sides, open two browser profiles (or a normal and a private window):
1. Window A: Create a **farmer** account, add a listing, then wait for bids.
2. Window B: Create a **buyer** account, place a bid at or above the minimum.
3. Window A: Accept the bid (payment is locked). Window B: Confirm delivery and pay (money moves to the farmer's wallet, receipt issued).
4. Either window: Blockchain records, then Verify chain.

## Sign-in
Accounts use a phone number and a password of the user's choice (at least 6 characters, no other rules; change `MIN_PASSWORD` in `server.js`).
"Keep me signed in" keeps the session for 30 days, otherwise 8 hours. There is no verification code.

## API
| Method | Path | Who | Purpose |
|---|---|---|---|
| POST | /api/auth/register | public | Create an account (name, phone, location, role, password) |
| POST | /api/auth/login | public | Sign in with phone and password (`remember:true` for 30 days) |
| GET | /api/me | any | Profile, wallet, amount spent |
| GET/POST | /api/listings | any / farmer | Browse / publish produce |
| GET/POST | /api/bids | any / buyer | My bids (or incoming for farmers) / place a bid |
| POST | /api/bids/:id/accept | farmer | Accept a bid and lock escrow |
| POST | /api/bids/:id/confirm-delivery | buyer | Release escrow to the farmer, issue receipt |
| GET | /api/receipts | buyer | Digital receipts |
| POST | /api/wallet/withdraw | farmer | Withdraw to M-Pesa (stub) |
| GET | /api/ledger, /api/ledger/verify | any | Records and integrity check |
| POST | /api/ussd | USSD gateway | Africa's Talking format (CON/END) |

## Security in this build
Helmet headers and a strict CSP, JSON body limits, rate limits on the API and tighter ones on sign-in, passwords hashed with scrypt and a random salt,
a 15 minute lock after 5 wrong passwords, identical error messages for wrong passwords and unknown numbers, signed tokens, role checks on every action,
input validation, parameterised SQL, database transactions so money and ledger entries change together, double-accept and double-pay protection,
and a tamper-evident ledger.

## Before going live
- Phone ownership is not verified: anyone can register any phone number, and USSD trusts the number the gateway reports.
  A live service should verify numbers (for example with an SMS code from Africa's Talking) before trusting them with money.
- Payments: escrow is bookkeeping in the database. Real money needs M-Pesa Daraja (STK push in, B2C out) and callbacks.
- Ledger: a hash chain in your own database is tamper-evident, not decentralised. A real deployment would anchor it on a blockchain (for example an Ethereum smart contract).
- Tokens are kept in `localStorage`, which is fine here because the CSP blocks inline scripts, but consider httpOnly cookies for production.
- Database: SQLite (Node's built-in `node:sqlite`) suits a single server. On Render's free plan the file is wiped on every restart, so use a paid disk (`DB_FILE=/var/data/agrochain.db`) or a hosted database.
- Set `NODE_ENV=production` and a long `JWT_SECRET`, and serve over HTTPS.
- Disputes when quality is contested are not built yet.
