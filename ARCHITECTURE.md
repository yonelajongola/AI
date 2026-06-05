# Architecture: FoodieBar Dashboard Platform

## Overview

This repository runs a server-rendered dashboard platform for FoodieBar using a Node.js + Express backend and static HTML/CSS/JS clients under `dashboard/`.

The app is designed for Azure App Service with Easy Auth (Microsoft Entra ID) and role-based access controls enforced in backend route middleware.

## Runtime Stack

| Layer | Technology |
|-------|------------|
| Frontend | Static HTML/CSS/JavaScript (`dashboard/*.html`, `dashboard/*.js`) |
| Backend | Node.js, Express 4 (`server.js`) |
| Secret Management | Azure Key Vault via Managed Identity (`@azure/identity`, `@azure/keyvault-secrets`) |
| AI Integration | Azure OpenAI (`openai`) |
| Exports | ExcelJS for payslip workbook downloads |
| Realtime | Server-Sent Events from in-memory generator (`realtime-data.js`) |

## Repository Structure

```text
/
|-- server.js                         # Main API + auth + route orchestration
|-- realtime-data.js                  # Real-time snapshot and SSE data generator
|-- dashboard/                        # Role dashboards and browser scripts
|   |-- login.html, login.js
|   |-- dashboard.html, dashboard.js
|   |-- owner.html, owner.js
|   |-- manager.html, manager.js
|   |-- assistant-manager.html, assistant-manager.js
|   |-- hr-dashboard.html, hr-dashboard.js
|   |-- it-dashboard.html, it-dashboard.js
|   |-- marketing-dashboard.html, marketing-dashboard.js
|   |-- inventory-dashboard.html, inventory-dashboard.js
|   |-- cleaner-dashboard.html, cleaner-dashboard.js
|   |-- waiter-dashboard.html, waiter-dashboard.js
|   |-- supervisor-dashboard.html, supervisor-dashboard.js
|   |-- worker-profile-dashboard.html, worker-profile-dashboard.js
|   `-- styles.css
|-- scripts/
|   |-- azure-secure-project-cli.sh
|   `-- configure-dashboard-azure-auth.sh
|-- README.md
`-- ARCHITECTURE.md
```

## Authentication and Authorization

- Primary production auth source: App Service Easy Auth headers (`x-ms-client-principal`).
- Local auth options are explicitly opt-in and intended for local development only.
- Backend resolves app roles from claims using app settings:
  - `APP_ROLE_OWNER_MATCHES`
  - `APP_ROLE_MANAGER_MATCHES`
  - `APP_ROLE_ASSISTANT_MANAGER_MATCHES`
  - `APP_ROLE_WORKER_MATCHES`
- Worker profile is resolved from configurable claim names (`WORKER_PROFILE_CLAIMS`).
- Protected routes use backend middleware (`requireSession`, `requirePageSession`, `requireRole`).

## Data and Secret Flow

- Staff directory and login password map are read from Azure Key Vault secrets.
- Sensitive APIs are role-gated and return `Cache-Control: no-store`.
- Local sample fallback is disabled by default and requires explicit opt-in.

## Core API Groups

- Auth/session:
  - `POST /api/auth/login`
  - `GET /api/auth/session`
  - `GET /api/auth/bootstrap.js`
  - `GET /api/auth/logout`
- Dashboard data:
  - `GET /api/dashboard/view`
  - `GET /api/profile`
- AI:
  - `GET /api/ai/status`
  - `POST /api/ai/role-insight`
  - `POST /api/ai/powerbi-summary`
- Realtime:
  - `GET /api/realtime/snapshot`
  - `GET /api/realtime/stream`
- Role-specific operations:
  - Marketing actions/reports
  - Inventory actions/reports
  - Cleaner actions/state
  - IT actions
  - Employee CRUD/status/backfill (HR-admin scope)
  - Payslip auth-code/view/download

## Frontend Routing Model

- Protected HTML pages are served through session-enforcing routes.
- Client bootstrap script (`/api/auth/bootstrap.js`) provides session/auth state and auth URLs.
- Role pages call backend APIs with same-origin credentials and render role-scoped datasets.

## Deployment Notes

- Target host: Azure App Service (Node runtime).
- Easy Auth remains the identity control plane in production.
- Key Vault access is expected via managed identity + `Key Vault Secrets User` RBAC.
- `scripts/configure-dashboard-azure-auth.sh` configures app auth and role mapping settings.

