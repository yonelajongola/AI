# FoodieBar Full Automation Guide

This document outlines the complete automation setup for the FoodieBar platform across CI/CD, infrastructure, data, security, and operations.

## 1. CI/CD Pipeline Automation

**File**: `azure-pipelines-full.yml`

The pipeline automatically:
- Triggers on commits to `main` and `develop` branches
- Builds and tests the backend
- Runs security scans (npm audit)
- Deploys to Azure App Service

**Stages**:
1. **Build**: Installs dependencies, lints code, runs tests
2. **SecurityScan**: Checks for vulnerabilities
3. **Deploy**: Pushes to Azure App Service (production)

**To Enable**:
```bash
# Copy pipeline to root
cp azure-pipelines-full.yml azure-pipelines.yml

# Push to Azure DevOps
git push origin main
```

---

## 2. Infrastructure Provisioning Automation

**File**: `scripts/provision-infrastructure.sh`

Automatically provisions:
- Azure Resource Group
- Azure Key Vault (for secrets)
- Azure SQL Server and Database
- Azure Storage Account (for backups)

**To Run**:
```bash
bash scripts/provision-infrastructure.sh
```

**Output**: Creates all necessary resources and stores SQL connection string in Key Vault.

---

## 3. Automated Data Migration

**File**: `scripts/migrate-data.sh`

Migrates all user data from local `.env.local` to Azure SQL Database.

**To Run**:
```bash
bash scripts/migrate-data.sh
```

**What it does**:
- Reads users from .env.local
- Creates Users table in Azure SQL if not exists
- Inserts all users into Azure SQL
- Validates migration

---

## 4. Automated Backup and Restore

**File**: `scripts/backup-restore.sh`

Handles database backups to Azure Blob Storage and restore on demand.

**To Backup**:
```bash
bash scripts/backup-restore.sh backup
```

**To Restore**:
```bash
bash scripts/backup-restore.sh restore [backup-filename]
```

**Recommended**: Set up Azure Automation to run backups daily.

---

## 5. Automated Secret Rotation

**File**: `backend/security/autoSecretRotation.js`

Automatically rotates secrets in Azure Key Vault every 90 days.

**Features**:
- Scheduled rotation every 90 days
- On-demand rotation via `rotateSecret(secretName)`
- Audit logging of all rotations

**Integration**: Enabled in `backend/server.js` when `AZURE_KEY_VAULT_URL` is set.

---

## 6. Automated Health Checks and Monitoring

**File**: `backend/services/healthMonitor.js`

Continuously monitors:
- API health
- Database connectivity
- System performance

**Features**:
- Checks run every 60 seconds
- Logs results to Application Insights
- Integrated into main server startup

**Endpoints**:
- `GET /health` - Returns health status

---

## 7. Automated Testing

**Files**:
- `backend/tests/unit.test.js` - Unit tests
- `scripts/e2e-tests.sh` - End-to-end tests

**To Run**:
```bash
# Unit tests
npm test

# Watch mode
npm run test:watch

# E2E tests
bash scripts/e2e-tests.sh
```

**Automation**: Integrated into CI/CD pipeline (runs before deployment).

---

## 8. Blue/Green Deployment

**File**: `scripts/blue-green-deploy.sh`

Enables zero-downtime style deployments.

**Process**:
1. Build a lean deployment artifact.
2. Deploy to staging target.
3. Run smoke tests.
4. Promote to production.

On paid SKUs with slot support, this uses deployment slots and swap.
On Linux Free (`F1`) where slots are not available, it automatically uses a dedicated staging app fallback.

Current production target:
- Resource group: `foodiebar-appsvc-prof-weu`
- Production app: `foodiebar-app-22864`
- Staging app fallback: `foodiebar-app-22864-staging`
- Region: `westeurope`

**To Execute**:
```bash
bash scripts/blue-green-deploy.sh
```

**Benefits**:
- Zero downtime
- Instant rollback if needed
- Production data never at risk

---

## 9. Environment Variables Required

Set these in Azure Key Vault or `.env.local`:

```
# Azure Services
AZURE_SUBSCRIPTION_ID=<your-subscription-id>
AZURE_RESOURCE_GROUP=foodiebar-rg
AZURE_SQL_SERVER=<your-sql-server>
AZURE_SQL_DB=foodiebardb
AZURE_SQL_USER=sqladmin
AZURE_SQL_PASSWORD=<generated-password>
AZURE_STORAGE_ACCOUNT=<your-storage>
AZURE_STORAGE_KEY=<your-key>
AZURE_KEY_VAULT_URL=https://<your-vault>.vault.azure.net/
APP_NAME=foodiebar-app-22864
STAGING_APP_NAME=foodiebar-app-22864-staging
RESOURCE_GROUP=foodiebar-appsvc-prof-weu

# Backend
NODE_ENV=production
SESSION_SECRET=<your-session-secret>
API_KEY=<your-api-key>
LOG_LEVEL=info
```

---

## 10. Monitoring and Alerting

**Integrated with Azure Monitor and Application Insights**:

1. Structured logging in `backend/logger.js` sends to Application Insights
2. Health checks log to Application Insights
3. Secret rotation events logged
4. Deployment events tracked

**Set up alerts** for:
- Health check failures
- High API error rates
- Database connection failures
- Secret rotation failures

---

## 11. Disaster Recovery Plan

**Automated Backup Schedule**:
```bash
# Daily backup (set up in Azure Automation)
0 2 * * * bash /workspaces/AI/scripts/backup-restore.sh backup
```

**Restore Procedure**:
1. Identify backup file to restore
2. Run: `bash scripts/backup-restore.sh restore <backup-file>`
3. Validate data integrity
4. Monitor application logs

**RTO**: < 1 hour  
**RPO**: 24 hours (daily backups)

---

## 12. Complete Automation Workflow

**Daily**:
- Automated backup to Blob Storage
- Health checks every 60 seconds
- Secret rotation check (if due)

**Per Commit**:
- Automated CI/CD pipeline triggers
- Tests and security scans run
- Deployment to staging if tests pass

**On Merge to Main**:
- Blue/green deployment to production
- Smoke tests verify health
- Rollback automatic if tests fail

**Per Quarter**:
- Manual review of logs and alerts
- Update disaster recovery procedures
- Plan infrastructure scaling

---

## Quick Start for Full Automation

```bash
# 1. Provision infrastructure
bash scripts/provision-infrastructure.sh

# 2. Migrate data
bash scripts/migrate-data.sh

# 3. Set up CI/CD
cp azure-pipelines-full.yml azure-pipelines.yml
git push origin main

# 4. Deploy with blue/green
bash scripts/blue-green-deploy.sh

# 5. Verify health
curl http://localhost:8001/health

# 6. Monitor logs
# Open Azure Application Insights in Azure Portal
```

## App Service Identity and Key Vault Wiring

The production app is configured with system-assigned managed identity and Key Vault access.

Configured app settings:
- `KEY_VAULT_NAME=foodiebar-kv-24796`
- `STAFF_SECRET_NAME=StaffDirectoryJson`
- `LOGIN_PASSWORD_SECRET_NAME=StaffLoginPasswordMapJson`
- `LOCAL_DEV_AUTH_ENABLED=false`
- `LOCAL_DEV_DATA_FALLBACK_ENABLED=false`

Key Vault RBAC:
- Role: `Key Vault Secrets User`
- Scope: `foodiebar-kv-24796`
- Assigned to: production and staging app managed identities

Security hardening notes:
- Safe environments (production/App Service) now require Key Vault by default (`REQUIRE_KEY_VAULT_SECRETS=true`).
- Local fallback password defaults were removed; credential login uses Key Vault or explicit local map only.
- `.automation.env` no longer stores SQL admin password or storage key, and is permission-restricted when generated.

---

## Troubleshooting

**Secret rotation fails**:
- Check Azure Key Vault permissions
- Verify AZURE_KEY_VAULT_URL is set

**Backup fails**:
- Verify AZURE_STORAGE_KEY is correct
- Check SQL Server firewall rules

**Health checks failing**:
- Check database connectivity
- Review logs in Application Insights

**Deployment fails**:
- Review CI/CD logs in Azure DevOps
- Run tests locally: `npm test`
- Check Azure App Service logs

---

## Next Steps

- [ ] Enable Azure DevOps CI/CD pipeline
- [ ] Provision Azure infrastructure
- [ ] Migrate production data
- [ ] Set up monitoring and alerts
- [ ] Configure backup schedule
- [ ] Document runbooks for on-call team
- [ ] Set up incident response procedures
