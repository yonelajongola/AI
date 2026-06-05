#!/usr/bin/env bash
# Provision Azure infrastructure for FoodieBar using Bicep + Azure CLI.

set -euo pipefail

RESOURCE_GROUP="${RESOURCE_GROUP:-foodiebar-rg}"
LOCATION="${LOCATION:-eastus}"
APP_NAME="${APP_NAME:-foodiebar-app}"
APP_PLAN_NAME="${APP_PLAN_NAME:-foodiebar-plan}"
APP_PLAN_SKU_NAME="${APP_PLAN_SKU_NAME:-F1}"
APP_PLAN_SKU_TIER="${APP_PLAN_SKU_TIER:-Free}"
KEY_VAULT_NAME="${KEY_VAULT_NAME:-foodiebar-kv-$RANDOM}"
SQL_SERVER_NAME="${SQL_SERVER_NAME:-foodiebar-sql-$RANDOM}"
SQL_DB_NAME="${SQL_DB_NAME:-foodiebardb}"
SQL_ADMIN_USER="${SQL_ADMIN_USER:-foodiebaradmin}"
SQL_ADMIN_PASSWORD="${SQL_ADMIN_PASSWORD:-}"
STORAGE_ACCOUNT_NAME="${STORAGE_ACCOUNT_NAME:-foodiebar$RANDOM$RANDOM}"
REGION_FALLBACKS="${REGION_FALLBACKS:-$LOCATION centralus westus2 westeurope}"

if [[ -z "$SQL_ADMIN_PASSWORD" ]]; then
  SQL_ADMIN_PASSWORD="$(openssl rand -base64 36)"
fi

echo "[1/7] Ensuring Azure login"
az account show >/dev/null

echo "[2/7] Creating resource group: $RESOURCE_GROUP"
az group create --name "$RESOURCE_GROUP" --location "$LOCATION" >/dev/null

echo "[3/7] Deploying Bicep template"
DEPLOYED_REGION=""
WEB_DEPLOYED="false"
for TRY_REGION in $REGION_FALLBACKS; do
  echo "Trying region: $TRY_REGION"
  if az group create --name "$RESOURCE_GROUP" --location "$TRY_REGION" >/dev/null 2>&1 && \
    az deployment group create \
      --resource-group "$RESOURCE_GROUP" \
      --template-file "infra/main.bicep" \
      --parameters \
        location="$TRY_REGION" \
        appName="$APP_NAME" \
        appPlanName="$APP_PLAN_NAME" \
        keyVaultName="$KEY_VAULT_NAME" \
        appPlanSkuName="$APP_PLAN_SKU_NAME" \
        appPlanSkuTier="$APP_PLAN_SKU_TIER" >/dev/null 2>&1; then
    DEPLOYED_REGION="$TRY_REGION"
    WEB_DEPLOYED="true"
    break
  fi
done

if [[ -z "$DEPLOYED_REGION" ]]; then
  DEPLOYED_REGION="$LOCATION"
  echo "App Service deployment failed in all fallback regions; continuing with data-only provisioning mode."
  az group create --name "$RESOURCE_GROUP" --location "$DEPLOYED_REGION" >/dev/null
  az keyvault create \
    --name "$KEY_VAULT_NAME" \
    --resource-group "$RESOURCE_GROUP" \
    --location "$DEPLOYED_REGION" \
    --enable-rbac-authorization true >/dev/null
fi

LOCATION="$DEPLOYED_REGION"

echo "[4/7] Creating SQL server and database"
az sql server create \
  --name "$SQL_SERVER_NAME" \
  --resource-group "$RESOURCE_GROUP" \
  --location "$LOCATION" \
  --admin-user "$SQL_ADMIN_USER" \
  --admin-password "$SQL_ADMIN_PASSWORD" >/dev/null

az sql db create \
  --resource-group "$RESOURCE_GROUP" \
  --server "$SQL_SERVER_NAME" \
  --name "$SQL_DB_NAME" \
  --edition Basic >/dev/null

echo "[5/7] Allowing Azure service access to SQL"
az sql server firewall-rule create \
  --resource-group "$RESOURCE_GROUP" \
  --server "$SQL_SERVER_NAME" \
  --name "AllowAzureServices" \
  --start-ip-address 0.0.0.0 \
  --end-ip-address 0.0.0.0 >/dev/null

echo "[6/7] Creating storage account for backup exports"
az storage account create \
  --name "$STORAGE_ACCOUNT_NAME" \
  --resource-group "$RESOURCE_GROUP" \
  --location "$LOCATION" \
  --sku Standard_LRS >/dev/null

STORAGE_ACCOUNT_KEY="$(az storage account keys list --resource-group "$RESOURCE_GROUP" --account-name "$STORAGE_ACCOUNT_NAME" --query '[0].value' -o tsv)"

echo "[7/7] Writing connection secrets to Key Vault"
SQL_CONNECTION_STRING="Server=tcp:${SQL_SERVER_NAME}.database.windows.net,1433;Initial Catalog=${SQL_DB_NAME};Persist Security Info=False;User ID=${SQL_ADMIN_USER};Password=${SQL_ADMIN_PASSWORD};MultipleActiveResultSets=False;Encrypt=True;TrustServerCertificate=False;Connection Timeout=30;"

CURRENT_USER_OBJECT_ID="$(az ad signed-in-user show --query id -o tsv 2>/dev/null || true)"
if [[ -n "$CURRENT_USER_OBJECT_ID" ]]; then
  KV_SCOPE="$(az keyvault show --name "$KEY_VAULT_NAME" --resource-group "$RESOURCE_GROUP" --query id -o tsv 2>/dev/null || true)"
  if [[ -n "$KV_SCOPE" ]]; then
    az role assignment create \
      --assignee-object-id "$CURRENT_USER_OBJECT_ID" \
      --assignee-principal-type User \
      --role "Key Vault Secrets Officer" \
      --scope "$KV_SCOPE" >/dev/null 2>&1 || true
  fi
fi

set_secret_with_retry() {
  local secret_name="$1"
  local secret_value="$2"
  local attempts=0
  until az keyvault secret set --vault-name "$KEY_VAULT_NAME" --name "$secret_name" --value "$secret_value" >/dev/null 2>&1; do
    attempts=$((attempts + 1))
    if [[ $attempts -ge 5 ]]; then
      echo "Failed to set secret: $secret_name"
      return 1
    fi
  done
  return 0
}

set_secret_with_retry "sql-connection-string" "$SQL_CONNECTION_STRING"
set_secret_with_retry "sql-admin-user" "$SQL_ADMIN_USER"
set_secret_with_retry "sql-admin-password" "$SQL_ADMIN_PASSWORD"
set_secret_with_retry "sql-server-name" "$SQL_SERVER_NAME"
set_secret_with_retry "sql-database-name" "$SQL_DB_NAME"
set_secret_with_retry "storage-account-name" "$STORAGE_ACCOUNT_NAME"
set_secret_with_retry "storage-account-key" "$STORAGE_ACCOUNT_KEY"

cat > /workspaces/AI/.automation.env <<EOF
RESOURCE_GROUP=$RESOURCE_GROUP
LOCATION=$LOCATION
KEY_VAULT_NAME=$KEY_VAULT_NAME
AZURE_SQL_SERVER=${SQL_SERVER_NAME}.database.windows.net
AZURE_SQL_SERVER_NAME=$SQL_SERVER_NAME
AZURE_SQL_DB=$SQL_DB_NAME
AZURE_SQL_USER=$SQL_ADMIN_USER
AZURE_SQL_ADMIN_USER=$SQL_ADMIN_USER
AZURE_STORAGE_ACCOUNT=$STORAGE_ACCOUNT_NAME
EOF

chmod 600 /workspaces/AI/.automation.env

echo "Provisioning complete"
echo "WEB_DEPLOYED=$WEB_DEPLOYED"
echo "RESOURCE_GROUP=$RESOURCE_GROUP"
echo "APP_NAME=$APP_NAME"
echo "KEY_VAULT_NAME=$KEY_VAULT_NAME"
echo "SQL_SERVER_NAME=$SQL_SERVER_NAME"
echo "SQL_DB_NAME=$SQL_DB_NAME"
echo "STORAGE_ACCOUNT_NAME=$STORAGE_ACCOUNT_NAME"
echo "AUTOMATION_ENV=/workspaces/AI/.automation.env"
