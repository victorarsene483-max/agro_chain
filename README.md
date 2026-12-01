# AgroChain

Direct farm-to-buyer marketplace: phone + one-time-code sign-in, listings, bids, smart-contract-style escrow,
digital receipts, a hash-chained ledger and a USSD endpoint. Node + Express + SQLite, with the installable web app in `public/`.

## Run on your PC (Windows, macOS or Linux)
Requires Node.js 18+ (https://nodejs.org).

    npm install
    npm start

Open http://localhost:3000. Run the automated checks with `npm test`.

On first start (development only) it seeds three farmers and their listings.
To try both sides, open two browser profiles (or a normal and a private window):
1. Window A: Create **farmer** account, post a listing, then wait for bids.
2. Window B: Create **buyer** account, place a bid at or above the minimum.
3. Window A: Accept the bid (payment is locked). Window B: Confirm delivery and pay (money moves to the farmer's wallet, receipt issued).
4. Either window: Blockchain records, then Verify chain.

The one-time code is shown on screen while `DEV_OTP` is on (default in development).

## API
| Method | Path | Who | Purpose |
|---|---|---|---|
| POST | /api/auth/request-otp | public | Register or sign in; sends the code |
| POST | /api/auth/verify | public | Exchange code for a token (8h) |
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
Helmet headers and a strict CSP, JSON body limits, rate limits on the API and tighter ones on sign-in, hashed one-time codes with expiry,
3 attempts and a 30 second resend gap, signed 8-hour tokens, role checks on every action, input validation, parameterised SQL,
database transactions so money and ledger entries change together, double-accept and double-pay protection, and a tamper-evident ledger.

## Before going live
- SMS: replace `sendSms` in `server.js` with Africa's Talking, and set `NODE_ENV=production`, `DEV_OTP=false`, a long `JWT_SECRET`, and HTTPS.
- Payments: escrow is bookkeeping in the database. Real money needs M-Pesa Daraja (STK push in, B2C out) and callbacks.
- Ledger: a hash chain in your own database is tamper-evident, not decentralised. A real deployment would anchor it on a blockchain (for example an Ethereum smart contract).
- Tokens are kept in `localStorage`, which is fine here because the CSP blocks inline scripts, but consider httpOnly cookies for production.
- Database: SQLite suits a single server. For Postgres, port the SQL in `server.js` (it is plain SQL plus transactions).
- Disputes when quality is contested are not built yet.
- USSD: point your Africa's Talking callback at `https://your-host/api/ussd?token=YOUR_USSD_TOKEN`.
