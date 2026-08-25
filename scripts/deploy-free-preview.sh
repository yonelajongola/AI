#!/usr/bin/env bash
# Deploy the FoodieBar dashboard as a no-cost Azure App Service F1 preview.
#
# This path intentionally creates only a resource group, an F1 Linux App
# Service plan, and a web app. Do not add Key Vault, SQL, Storage, Azure
# OpenAI, Application Insights, Defender, or Log Analytics here: those can
# incur charges. It is suitable for a public UI preview, not production.

set -euo pipefail

RESOURCE_GROUP="${RESOURCE_GROUP:-foodiebar-free-rg}"
LOCATION="${LOCATION:-eastus}"
APP_PLAN_NAME="${APP_PLAN_NAME:-foodiebar-free-plan}"
APP_NAME="${APP_NAME:-foodiebar-free-$RANDOM$RANDOM}"
ARCHIVE_PATH="${ARCHIVE_PATH:-/tmp/foodiebar-free-preview.zip}"

require_command() {
  command -v "$1" >/dev/null 2>&1 || {
    echo "$1 is required."
    exit 1
  }
}

require_command az
require_command zip
require_command openssl

if [[ ! "$APP_NAME" =~ ^[a-z0-9-]{2,60}$ ]]; then
  echo "APP_NAME must contain only lowercase letters, numbers, and hyphens (2-60 characters)."
  exit 1
fi

if [[ ! "$RESOURCE_GROUP" =~ ^[A-Za-z0-9._()-]{1,90}$ ]]; then
  echo "RESOURCE_GROUP has invalid characters."
  exit 1
fi

echo "Packaging the application..."
if [[ -e "$ARCHIVE_PATH" ]]; then
  echo "ARCHIVE_PATH already exists: $ARCHIVE_PATH"
  echo "Choose a new ARCHIVE_PATH or remove that archive yourself."
  exit 1
fi
zip -qr "$ARCHIVE_PATH" . \
  -x '.git/*' 'node_modules/*' 'backend/node_modules/*' '.env' '.env.*' '.automation.env' 'deploy.zip' '*.xlsx' '*.log' '.state/*'

echo "Checking Azure sign-in..."
az account show >/dev/null

echo "Creating resource group: $RESOURCE_GROUP"
az group create --name "$RESOURCE_GROUP" --location "$LOCATION" >/dev/null

echo "Creating the free F1 App Service plan..."
az appservice plan create \
  --name "$APP_PLAN_NAME" \
  --resource-group "$RESOURCE_GROUP" \
  --location "$LOCATION" \
  --sku F1 \
  --is-linux >/dev/null

echo "Creating web app: $APP_NAME"
az webapp create \
  --name "$APP_NAME" \
  --resource-group "$RESOURCE_GROUP" \
  --plan "$APP_PLAN_NAME" \
  --runtime "NODE:20-lts" >/dev/null

# The free preview intentionally has no Key Vault. The server stays up but
# does not expose the Key Vault-backed staff data or local-development login.
PAYSLIP_SECRET="$(openssl rand -hex 48)"
az webapp config appsettings set \
  --name "$APP_NAME" \
  --resource-group "$RESOURCE_GROUP" \
  --settings \
    NODE_ENV=production \
    REQUIRE_KEY_VAULT_SECRETS=false \
    PAYSLIP_AUTH_SECRET="$PAYSLIP_SECRET" \
    SCM_DO_BUILD_DURING_DEPLOYMENT=true >/dev/null

echo "Deploying preview package..."
az webapp deploy \
  --name "$APP_NAME" \
  --resource-group "$RESOURCE_GROUP" \
  --src-path "$ARCHIVE_PATH" \
  --type zip \
  --async false >/dev/null

echo
echo "Free preview deployed: https://${APP_NAME}.azurewebsites.net"
echo "This F1 plan is limited to 60 CPU minutes/day and is not for production."
echo "To remove all resources when finished:"
echo "  az group delete --name $RESOURCE_GROUP --yes --no-wait"
