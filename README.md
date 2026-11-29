# StockFlow

**Stock and cash-on-delivery (COD) order management for small retail shops that sell through social media.**

[![CI](https://github.com/oukim/stockflow/actions/workflows/ci.yml/badge.svg)](https://github.com/oukim/stockflow/actions/workflows/ci.yml) ![Python](https://img.shields.io/badge/Python-3.12-blue) ![FastAPI](https://img.shields.io/badge/FastAPI-0.115+-009688) ![React](https://img.shields.io/badge/React-19-61dafb) ![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178c6) ![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-336791) ![License: MIT](https://img.shields.io/badge/License-MIT-green)

## Overview

StockFlow is a full-stack web app for a shop that takes orders on Instagram, TikTok, Snapchat, WhatsApp, its website or by phone, and gets paid on delivery.

- **Catalogue and stock:** products, variants and stock levels, with a full movement history.
- **Order tracking:** each order moves through a **Kanban pipeline** (pending → confirmed → delivered, or cancelled / returned). Stock is reserved and released automatically at each step.
- **Two roles:** a **manager** sees everything, including costs, margins and revenue. A **seller** works only with the permissions the manager grants.

The user interface is in French.

![Manager dashboard](docs/screenshots/dashboard.png)

## Screenshots

| Orders: Kanban pipeline | Product catalogue with stock per variant |
|---|---|
| ![Orders Kanban board](docs/screenshots/orders-kanban.png) | ![Product catalogue](docs/screenshots/products.png) |

| New COD order |
|---|
| <img src="docs/screenshots/new-order.png" alt="New order form" width="420"> |

_All data shown is generated demo data (`scripts/seed.py`)._

## Features

**Orders (COD pipeline)**
- **Kanban board** with 5 columns (pending, confirmed, delivered, cancelled, returned). Every move is checked against the allowed status changes. There's also a filterable table view.
- **Order sources:** Instagram, TikTok, Snapchat, WhatsApp, website, phone, other.
- **Follow-up timeline per order:** missed confirmation calls, scheduled calls, notes and edits.
- **Automatic expiry:** pending orders that aren't confirmed within 24 hours are cancelled by a background job.
- **CSV export** and **global search**.
- **Deletion with limits:** an order entered by mistake can be deleted only while it's pending or cancelled. The deletion is recorded in the activity log.

**Products and stock**
- **Catalogue:** categories, products with variants and optional SKUs, and archiving (deleted products keep their history).
- **Stock history:** every stock change is recorded (initial stock, manual adjustment, confirmed / released / returned order). Low stock below a configurable threshold triggers an alert.
- **Photo upload from phones**, including HEIC from iPhones. Photos are resized, rotated to the correct orientation and stripped of EXIF / GPS metadata.

**Sales, customers and analytics**
- **Manager dashboard:**
  - Monthly KPIs, compared with the previous period.
  - Confirmation rate, low-stock list, top products and orders waiting for action.
  - Customer stats: new vs. returning customers, top customers, top cities.
- **Sales history:** revenue, average basket and margins are visible to the manager only. The API returns them as `null` to sellers.
- **Customer list without a separate customers table:** the list is built from order data, and a customer is identified by a normalised phone number.

**Team and security**
- **Accounts:** the manager creates seller accounts and controls each permission (edit products, delete products, manage orders). Accounts can be suspended, and passwords reset.
- **Authentication:**
  - JWT login with an optional "remember me", a forced password change on first login, and a "log out everywhere" button.
  - Brute-force protection: per-account lockout plus a per-IP rate limit. The response is the same whether the account exists or not, so usernames can't be guessed.
- **Activity log** and **seller performance** statistics.
- **SMS hook** for sending credentials to new sellers. No SMS provider is connected yet: the message goes to the logs, and the temporary password is shown to the manager instead.

## Tech stack

| Layer | Technologies |
|---|---|
| Backend | Python 3.12, FastAPI, SQLAlchemy 2, Pydantic 2, Alembic, PostgreSQL 16, PyJWT, bcrypt, Pillow (+ pillow-heif) |
| Frontend | React 19, TypeScript, Vite, TanStack Query, React Router, openapi-fetch (types generated from the OpenAPI schema), Lucide icons |
| Testing | pytest, httpx (FastAPI TestClient) |
| Deployment | Docker, Docker Compose, Caddy (automatic HTTPS, serves the built frontend, reverse-proxies the API) |

## Architecture

```
stockflow/
├── backend/                 FastAPI application
│   ├── app/
│   │   ├── routers/         HTTP endpoints (auth, products, orders, sales, customers, stats, users, settings, misc)
│   │   ├── services/        business logic (orders & stock, stats, images, login throttling, notifications)
│   │   ├── schemas/         Pydantic request/response models
│   │   ├── models.py        SQLAlchemy models
│   │   ├── deps.py          auth & permission dependencies (manager / seller rights)
│   │   └── jobs.py          background job (expiry of unconfirmed orders)
│   ├── alembic/             database migrations
│   ├── scripts/             seed (demo data), init_prod, create_manager, export_openapi
│   ├── tests/               pytest suite
│   └── docs/                database documentation, OpenAPI schema
├── frontend/                React + TypeScript SPA (Vite)
│   └── src/features/        dashboard, products, orders, sales, customers, team
└── deploy/                  production Docker Compose, Caddy config, backup/restore scripts
```

How a request flows:
- In development, the React app calls the API at `VITE_API_ORIGIN`. The API types are generated from `backend/docs/openapi.json`.
- In production, Caddy serves the built frontend, proxies `/api` and `/media` to the FastAPI container, and handles TLS certificates.

## Getting started

### Prerequisites
Docker with Docker Compose, and Node.js 22+ for the frontend.

### Backend (API + PostgreSQL)

```bash
cd backend
cp .env.example .env
# set JWT_SECRET to a long random value:
python -c "import secrets; print(secrets.token_urlsafe(48))"

docker compose up -d --build                    # PostgreSQL + API (migrations run on startup)
docker compose exec api python -m scripts.seed  # load demo data (--reset to reload)
```

The API runs at http://localhost:8000, with interactive docs at http://localhost:8000/docs.

### Frontend

```bash
cd frontend
cp .env.example .env.local    # VITE_API_ORIGIN=http://localhost:8000
npm install
npm run dev                   # http://localhost:5173
```

### Demo accounts (created by `scripts.seed`)

All demo accounts use the password `demo1234`.

| Role | Username |
|---|---|
| Manager | `yassine.b` |
| Seller | `sara.idrissi`, `mehdi.alaoui`, `rim.haddad` |
| Seller (suspended) | `walid.naciri` |

### Production

`deploy/` holds a production stack: PostgreSQL, the API and Caddy with automatic HTTPS, configured from `deploy/.env.production.example`. It also has `backup.sh` / `restore.sh` scripts. For a fresh install, `python -m scripts.init_prod` creates the shop settings and a first manager account. The full step-by-step guide is in [`deploy/DEPLOIEMENT.md`](deploy/DEPLOIEMENT.md) (French).

## API overview

Every route is under `/api`. The full schema is in [`backend/docs/openapi.json`](backend/docs/openapi.json) and at `/docs` when the API runs in development.

| Router | Prefix | Main endpoints |
|---|---|---|
| Auth | `/auth` | login, `GET /me`, change password, log out all sessions |
| Products | `/products`, `/categories` | catalogue CRUD, variants, stock adjustment, movement history, photo upload |
| Orders | `/orders` | list, Kanban `GET /board`, CSV export, create / edit / delete, status change, timeline events |
| Sales | `/sales` | sales history, summary KPIs |
| Customers | `/customers` | customer list (built from orders), cities |
| Stats | `/stats` | manager dashboard, team performance |
| Users | `/users` | seller accounts, permissions, suspension, password reset (manager only) |
| Settings | `/settings` | shop settings (currency, low-stock threshold, …) |
| Misc | `/meta`, `/activity`, `/search` | reference data and labels, activity log, global search |

## Testing

The backend has a pytest suite: 128 test functions, which run as 194 cases once parametrised variants are counted. It covers auth and lockout, permissions, cost visibility, orders and status changes, expiry, stock, images, CSV export, stats and the setup scripts. The tests run against a dedicated PostgreSQL test database (`TEST_DATABASE_URL`), which the dev Compose file creates.

```bash
cd backend
docker compose exec api pytest
# or, in a local virtualenv: pip install -r requirements-dev.txt && pytest
```

Frontend checks: `npm run typecheck` and `npm run lint`.

### Continuous integration

[GitHub Actions](.github/workflows/ci.yml) runs on every push and pull request:
- **Backend:**
  - Applies the Alembic migrations to an empty PostgreSQL 16 database.
  - Runs `alembic check` to fail if the models and migrations diverge. The tests build their schema with `create_all`, so on their own they would miss a forgotten migration.
  - Runs the full pytest suite.
- **Frontend:** type-check, lint and production build.

## Roadmap

- [ ] Suppliers and restocking (purchase orders)
- [ ] PDF invoices / delivery slips
- [ ] Integration with delivery companies (shipment creation and tracking)
- [x] CI pipeline (migrations, tests, type checks, lint and build on every push)
- [ ] Backend linting with Ruff in CI (the existing findings need cleaning up first)
- [ ] Internationalisation (English UI alongside French)

## License

[MIT](LICENSE) © 2026 Aboubaker Oukim
