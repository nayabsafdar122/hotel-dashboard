# Hotel Management Dashboard

**Live demo:** the `demo/` folder is a self-contained preview (made-up data, runs fully in the browser, resets on reload). It is what's deployed on Vercel. Sign in with the "Try as Admin" / "Try as Manager" buttons.

A secure, animated, fully responsive hotel management system with two roles: **Admin** and **Manager**. Nobody else can sign in.

## Run it

Requires **Node.js 22.5 or newer** (https://nodejs.org).

```bash
npm install
cp .env.example .env      # Windows: copy .env.example .env
npm start
```

Open http://localhost:3000.

On first start the terminal prints the **admin** and **manager** passwords once. Each user must set a new password at first sign-in. (Or set `ADMIN_PASSWORD` / `MANAGER_PASSWORD` in `.env` before the first start.)

Set your hotel's name with `HOTEL_NAME` in `.env`.

The database is created with **sample data** (fictional guests and bookings) so you can try everything. To start fresh: stop the server, run `npm run reset`, then `npm start`. Before going live, delete the sample data this way, or ask for a version that starts empty.

## What's inside

| Area | Admin | Manager |
|---|:-:|:-:|
| Dashboard (occupancy, arrivals, room status) | ✓ | ✓ |
| Revenue, expenses and money figures on dashboard | ✓ | — |
| Front desk room grid, housekeeping status | ✓ | ✓ |
| New booking, check-in, payments, check-out, invoice | ✓ | ✓ |
| Delete bookings | ✓ | — |
| Guest directory | ✓ | ✓ (CNIC & email partly hidden) |
| Export guest list (CSV) | ✓ | — |
| Restaurant POS, menu, sales history | ✓ | ✓ |
| Delete menu items / assets | ✓ | — |
| Assets / inventory | ✓ | ✓ |
| Change room rates | ✓ | — |
| Accounts: cash/cheque receive & pay, cash book | ✓ | — |
| Reports: P&L, cash flow, expense breakdown | ✓ | — |
| Users & access, reset passwords, active sessions | ✓ | — |
| Audit log | ✓ | — |

## How the data is protected

- **Server-side permissions.** Every API call checks the user's role. Hiding a menu item is cosmetic; a manager calling an admin URL directly gets `403` and the attempt is written to the audit log.
- **Passwords** are hashed with bcrypt (cost 12). They are never stored or logged in plain text.
- **Sessions** use an `HttpOnly`, `SameSite=Strict` cookie that page scripts cannot read. Sessions end after 30 minutes of inactivity (with a 60-second warning), after 10 hours, on sign-out, or immediately when an admin disables the user or changes their role.
- **Brute-force protection:** 5 wrong passwords lock the account for 15 minutes, and sign-in requests are rate-limited per IP.
- **CSRF protection:** a same-site cookie, a required request header and an origin check.
- **Strict security headers** (Content-Security-Policy, no framing, no-referrer). API responses are never cached.
- **Field masking:** managers see guests' CNIC and email partly hidden.
- **Audit log** of sign-ins, failed and blocked attempts, bookings, payments, deletions, user changes and exports.
- **Input validation** on every field. All SQL is parameterized. Amounts are calculated on the server, never trusted from the browser.

## Going live (important)

1. Serve it over **HTTPS** (for example behind nginx or Caddy with a certificate). Then set `NODE_ENV=production` (secure cookies) and `TRUST_PROXY=1` in `.env`.
2. Back up the `data/` folder regularly. It holds the database and the session signing key. Keep it private.
3. Don't expose it on a public IP without HTTPS. If only the hotel's PCs use it, keep it on the local network.

## About the demo vs the real app

The demo replaces the server with an in-browser stand-in (`demo/mock.js`) so it can be hosted as a static page. **Don't use the demo for real guest data**: anyone can open it and the passwords are printed on the login screen. The real app (`server/` + `public/`) needs a host that keeps a running Node process and a persistent disk (a VPS, Railway, Render, Fly.io, or a PC at the hotel). Vercel's serverless functions don't keep the SQLite database between requests.

Rebuild the demo after changing the app: `python3 demo/build.py`.

## Project layout

```
server/   server.js (API + security), auth.js (login, sessions, permissions), db.js (schema + sample data)
public/   index.html, css/app.css, js/core.js (shell, router, charts, UI), js/pages.js (all screens)
data/     created on first run: hotel.db + secret key (do not share)
```
