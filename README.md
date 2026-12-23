# TabTally — Smart Group Expense Splitter

**Every outing. Every expense. Fairly split.**

TabTally is a full-stack group expense management application that replaces manual spreadsheet bill-splitting with itemized consumption tracking, separate payer/consumer attribution, deterministic integer-paise financial math, secure authentication, read-only share links, PDF/CSV exports, and Turso Cloud (libSQL) persistence.

## Architecture

- **Frontend (`frontend/`)**: React 18, TypeScript, Vite, Tailwind CSS, React Router, Lucide icons, Zod.
  - Design system built with the exact Color Hunt palette: Primary Burgundy `#810B38`, Warm Cream `#F1E2D1`, Muted Beige `#DCC3AA`, Deep Brown `#541A1A`.
  - Typography: `Newsreader` (display) + `Plus Jakarta Sans` (body/UI, tabular numerals).
  - Desktop sidebar + mobile bottom navigation bar with 44px+ touch targets.
- **Backend (`backend/`)**: Python 3.12+, FastAPI, Pydantic v2, Argon2id (`argon2-cffi`), JWT (`PyJWT`), ReportLab (PDF), `libsql-client` (Turso Cloud).
- **Financial Engine (`backend/app/calculations/engine.py`)**: Pure, independently testable calculation module using integer minor currency units (paise for INR) and largest-remainder deterministic rounding.
- **Database**: Turso Cloud (libSQL) in production (`TURSO_DATABASE_URL` required when `APP_ENV=production`). Local SQLite file fallback is strictly for development and automated testing.

## Quick Start (Local Development)

### 1. Backend

```bash
cd backend
python -m venv .venv
# Windows:
.venv\Scripts\activate
# macOS/Linux:
source .venv/bin/activate

pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

- Health check: `http://localhost:8000/health`
- Readiness check (verifies DB): `http://localhost:8000/ready`
- OpenAPI docs (dev only): `http://localhost:8000/docs`

### 2. Frontend

```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173`. Vite proxies `/api` and `/health` to `http://localhost:8000`.

### 3. Running Tests

Backend (calculation engine + auth + security + API integration):
```bash
cd backend
.venv\Scripts\python.exe -m pytest -v
```

Frontend:
```bash
cd frontend
npm test
npm run build
```

## Authentication & Security

- **Registration** with unique username, email, strong password validation, and 6-digit email verification code (10-minute expiry, HMAC-SHA256 hashed storage, attempt limit, resend cooldown, one-time use).
- **Two login methods**:
  1. Username **or** Email + Password (Argon2id hashing).
  2. Passwordless Email OTP (6-digit hashed code, replay prevention, rate limiting).
- **Session management**: Short-lived JWT access token (in-memory on frontend, never `localStorage`) + rotating HttpOnly refresh cookie backed by server-side `sessions` table for instant revocation on logout or password reset.
- **Authorization**: Every outing, participant, expense, payment, share link, and export enforces backend ownership checks (`owner_id == current_user.id`).
- **Headers**: `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, and `Strict-Transport-Security` (in production).

## Required Environment Variables

Copy `.env.example` to `.env` for local development (never commit `.env`).

| Variable | Description | Required in Production |
| --- | --- | --- |
| `APP_ENV` | `development`, `test`, or `production` | Yes (`production`) |
| `TURSO_DATABASE_URL` | Turso libSQL database URL (`libsql://...`) | Yes |
| `TURSO_AUTH_TOKEN` | Turso database auth token | Yes |
| `SECRET_KEY` | Random secret for HMAC hashing (OTPs, refresh & share tokens) | Yes |
| `ACCESS_TOKEN_SECRET` | Random secret for JWT signing | Yes |
| `EMAIL_PROVIDER` | `auto`, `resend`, `brevo`, or `dev` | Recommended (`auto`) |
| `EMAIL_PROVIDER_API_KEY` | Resend (`re_...`) or Brevo (`xkeysib-...`) API key | Yes for real email |
| `EMAIL_FROM` | Verified sender address, e.g. `TabTally <noreply@yourdomain.com>` | Yes for real email |
| `FRONTEND_URL` | Allowed CORS origin(s), e.g. `https://tabtally-web.onrender.com` | Yes |
| `BACKEND_URL` | Public backend URL | Recommended |
| `VITE_API_URL` | Frontend build-time API base URL | Yes (frontend) |

> **Dev email mode**: When `EMAIL_PROVIDER_API_KEY` is empty in `development`, verification/OTP codes are returned in a dev-only banner and logged locally. In `production` (and `test`), codes are **never** returned in API responses or logged.

## Deployment on Render + Turso

### 1. Create a Turso Database
1. Install the Turso CLI (`turso`) or use the Turso web dashboard.
2. Create a database: `turso db create tabtally`
3. Retrieve the URL: `turso db show tabtally --url`
4. Create an auth token: `turso db tokens create tabtally`

### 2. Configure Email Provider
Create a free-tier account on **Resend** or **Brevo**, verify a sender domain/address, and generate an API key. (Check current free-tier limits on the provider's pricing page before production use.)

### 3. Deploy Using `render.yaml` Blueprint
1. Push this repository to GitHub/GitLab.
2. In Render, choose **New + → Blueprint** and select the repository.
3. Render reads `render.yaml` and creates:
   - `tabtally-api` (Python Web Service running `uvicorn app.main:app --host 0.0.0.0 --port $PORT`)
   - `tabtally-web` (Static Site serving `frontend/dist` with SPA rewrite `/* -> /index.html`)
4. Supply the secret environment variables marked `sync: false`:
   - On `tabtally-api`: `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`, `EMAIL_PROVIDER_API_KEY`, `EMAIL_FROM`, `FRONTEND_URL`, `BACKEND_URL`.
   - On `tabtally-web`: `VITE_API_URL` (set to the `tabtally-api` HTTPS URL).
5. Database migrations run automatically on backend startup inside FastAPI's lifespan hook.
6. Verify deployment:
   - `GET https://<tabtally-api>/health` returns `{"status":"ok"}`.
   - `GET https://<tabtally-api>/ready` returns `{"status":"ready","database":"connected","backend":"turso"}`.
