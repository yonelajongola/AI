# AI

This repository includes a hands-on Azure security project runbook for AZ-500 style practice and real-world implementation:

- [FoodieBar AZ-500 + APISEC Security Integration](FOODIEBAR_AZ500_APISEC_SECURITY.md)
- [CLI Bootstrap Script](scripts/azure-secure-project-cli.sh)
- [Azure Auth Config Script](scripts/configure-dashboard-azure-auth.sh)
- [CLI Destroy Script](scripts/azure-secure-project-destroy.sh)

## Restaurant Dashboard Prototype

- [Architecture Specification](ARCHITECTURE.md)
- [Dashboard Portal](dashboard/index.html)
- [Owner Dashboard](dashboard/owner.html)
- [Worker Dashboard](dashboard/worker.html)

To run locally:

```bash
cd /workspaces/AI
npm install
npm start
```

Then open: http://localhost:8000/

## Free Azure preview

Use the dedicated preview script to deploy only the dashboard to an Azure App
Service F1 plan. It intentionally does **not** provision Azure OpenAI, Key
Vault, SQL, Storage, Application Insights, Defender, or Log Analytics, because
those services can incur charges. The result is a public UI preview; it does
not include the Key Vault-backed staff records, sign-in flow, database, backups,
or AI features.

```bash
cd /workspaces/AI
bash scripts/deploy-free-preview.sh
```

The script requires an Azure sign-in and creates a resource group, F1 Linux App
Service plan, and web app only. App Service F1 has 60 shared CPU minutes/day,
1 GB storage, no SLA, and is intended for trials and learning—not production.
You are responsible for keeping within any Azure free allowance. Delete the
resource group when finished:

```bash
az group delete --name foodiebar-free-rg --yes --no-wait
```

For a unique app name or another supported region:

```bash
APP_NAME=foodiebar-preview-12345 LOCATION=eastus bash scripts/deploy-free-preview.sh
```

For local development with the checked-in `.env.local` file:

```bash
cd /workspaces/AI
npm install
npm run dev
```

For local direct Azure OpenAI testing without Key Vault DNS or private networking, use the example file below and copy its values into `.env.local`:

```bash
cp /workspaces/AI/.env.azure-openai.direct.example /workspaces/AI/.env.local
npm run dev
```

## Azure OpenAI Setup

The dashboards now support live Azure OpenAI responses for these FoodieBar roles:

- manager
- assistant-manager
- worker profiles: waiter, cashier, cook, grill operator, fryer operator, driver, marketing

Server routes:

- `GET /api/ai/status` returns role eligibility, configuration state, and setup guidance
- `POST /api/ai/role-insight` returns a role-scoped live AI response
- `POST /api/ai/powerbi-summary` returns Power BI-friendly narrative JSON

You can configure Azure OpenAI either directly through environment variables or through Azure Key Vault-backed secret names.

Environment variables:

```bash
AZURE_OPENAI_ENDPOINT=https://<resource>.openai.azure.com
AZURE_OPENAI_DEPLOYMENT=<deployment-name>
AZURE_OPENAI_API_VERSION=2024-10-21
AZURE_OPENAI_KEY=<api-key>
```

Local direct-env template:

```bash
cp /workspaces/AI/.env.azure-openai.direct.example /workspaces/AI/.env.local
```

Key Vault-backed option:

```bash
KEY_VAULT_NAME=<your-key-vault-name>
AZURE_OPENAI_ENDPOINT_SECRET_NAME=AzureOpenAIEndpoint
AZURE_OPENAI_DEPLOYMENT_SECRET_NAME=AzureOpenAIDeployment
AZURE_OPENAI_KEY_SECRET_NAME=AzureOpenAIKey
```

Example secret setup:

```bash
KV_NAME=<your-key-vault-name>

az keyvault secret set \
	--vault-name "$KV_NAME" \
	--name AzureOpenAIEndpoint \
	--value "https://<resource>.openai.azure.com"

az keyvault secret set \
	--vault-name "$KV_NAME" \
	--name AzureOpenAIDeployment \
	--value "<deployment-name>"

az keyvault secret set \
	--vault-name "$KV_NAME" \
	--name AzureOpenAIKey \
	--value "<api-key>"
```

Runtime flow:

- dashboard -> `/api/ai/role-insight` -> Express backend -> Azure OpenAI -> role-specific response
- dashboard -> `/api/ai/powerbi-summary` -> Express backend -> Azure OpenAI -> Power BI-friendly JSON narrative

## Power BI Integration

The dashboards expose a Power BI-oriented AI summary endpoint. The response includes:

- `roleProfile`
- `narrative`
- `smartNarrative`
- `textCard`
- `bullets`
- `generatedAt`

You can call it from Power Query with the same authenticated session pattern used by the app backend. Example shape:

```json
{
	"roleProfile": "Marketing",
	"narrative": "Campaign ROI is strongest in the lunch window. Returning customer growth is stable. Shift more spend into the top-performing channel.",
	"smartNarrative": "Campaign ROI is strongest in the lunch window. Returning customer growth is stable. Shift more spend into the top-performing channel.",
	"textCard": "Campaign ROI is strongest in the lunch window.",
	"bullets": [
		"Campaign ROI is strongest in the lunch window.",
		"Returning customer growth is stable.",
		"Shift more spend into the top-performing channel."
	],
	"generatedAt": "2026-05-05T12:00:00.000Z"
}
```

Recommended usage in Power BI:

- bind `smartNarrative` to a Smart Narrative visual
- bind `textCard` to a Card or text visual
- flatten `bullets` into a table for operational briefing panels
- refresh through Power Query after the upstream FoodieBar dashboard data refresh

## Sensitive Dashboard Data (Azure)

Sensitive staff directory data is no longer stored in JavaScript source files.

The owner dashboard calls the server endpoint `/api/secure/staff`. The server reads staff data from Azure Key Vault using Managed Identity.

Authentication is app-managed (email/password). Credential validation is fetched from Azure Key Vault, not from local files.

Supported credential formats in `StaffLoginPasswordMapJson`:

- plaintext legacy values: `user@example.com: "temporary-password"`
- PBKDF2 hashes: `pbkdf2$<iterations>$<salt>$<hexDigest>`
- scrypt hashes: `scrypt$<salt>$<hexDigest>`

Plaintext is only for migration compatibility and should be phased out in favor of hashed values.

1. Put your staff JSON in Key Vault:

```bash
KV_NAME=<your-key-vault-name>

az keyvault secret set \
	--vault-name "$KV_NAME" \
	--name StaffDirectoryJson \
	--value "$(cat /workspaces/AI/dashboard/secure-data.example.json)"
```

2. Put your login credential map in Key Vault:

```bash
KV_NAME=<your-key-vault-name>

cat > /tmp/staff-login-map.json <<'JSON'
{
	"thabo.mokoena@foodiebar.co.za": "FoodieBar@123",
	"lerato.nkosi@foodiebar.co.za": "FoodieBar@123"
}
JSON

az keyvault secret set \
	--vault-name "$KV_NAME" \
	--name StaffLoginPasswordMapJson \
	--value "$(cat /tmp/staff-login-map.json)"
```

3. Configure App Service settings for Key Vault-backed data and login credentials:

```bash
RG=<your-resource-group>
APP_NAME=<your-web-app-name>
KV_NAME=<your-key-vault-name>
AAD_CLIENT_ID=<your-entra-app-client-id>

./scripts/configure-dashboard-azure-auth.sh
```

4. Run the dashboard server:

```bash
npm install
npm start
```

Notes:
- Production path: browser -> `/api/secure/staff` -> server -> Azure Key Vault via managed identity.
- Authentication path: browser -> `/api/auth/login` -> server -> Azure Key Vault secret `StaffLoginPasswordMapJson`.
- App Service auth can remain enabled in `AllowAnonymous` mode; the application itself enforces login and route protection.
- The app fails closed when Key Vault data or login credential secret is unavailable.
- Local sample fallback now requires explicit opt-in (`LOCAL_DEV_DATA_FALLBACK_ENABLED=true`).
- Legacy quick-login endpoints are permanently disabled (`/api/auth/dev-login` and `/api/auth/dev-logout`).
- The backend now emits baseline security headers including CSP, HSTS (when secure), `X-Frame-Options`, and `X-Content-Type-Options`.

Internal health endpoint:

```bash
curl -H "x-health-api-key: <INTERNAL_HEALTH_API_KEY>" http://localhost:8000/api/internal/health
```

Expected response:
- HTTP 200 with `status: ok` when Key Vault and login credential secrets are reachable.
- HTTP 503 when dependencies are unavailable.
- HTTP 401 when the API key is missing or invalid.

## Automation Commands

```bash
npm run validate
npm run automation:run
```

Optional stages for full automation run:

```bash
RUN_PROVISION=true RUN_MIGRATION=true RUN_BACKUP=true npm run automation:run
```

Individual automation scripts:

```bash
npm run automation:provision
npm run automation:migrate
npm run automation:backup
npm run automation:e2e
```

Health check endpoint:

```bash
curl -H "Cookie: <authenticated-session-cookie>" http://localhost:8000/api/secure/health
```

Expected responses:
- `status: ok` with `source: keyvault`, `keyVaultReachable: true`, and `loginCredentialsReachable: true` when managed identity and Key Vault secrets are working.
- HTTP 503 with `status: error` when Key Vault is unavailable or not configured.
