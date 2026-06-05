#!/usr/bin/env bash
set -euo pipefail

# Configure Azure App Service Authentication plus dashboard app settings.
# This keeps the public shell reachable while protected pages and APIs enforce Azure sign-in in app code.

RG="${RG:-}"
APP_NAME="${APP_NAME:-}"
KV_NAME="${KV_NAME:-}"
STAFF_SECRET_NAME="${STAFF_SECRET_NAME:-StaffDirectoryJson}"
TENANT_ID="${TENANT_ID:-$(az account show --query tenantId -o tsv 2>/dev/null || true)}"
AAD_CLIENT_ID="${AAD_CLIENT_ID:-}"
AAD_CLIENT_SECRET="${AAD_CLIENT_SECRET:-}"
APP_ROLE_OWNER_MATCHES="${APP_ROLE_OWNER_MATCHES:-owner}"
APP_ROLE_MANAGER_MATCHES="${APP_ROLE_MANAGER_MATCHES:-manager}"
APP_ROLE_ASSISTANT_MANAGER_MATCHES="${APP_ROLE_ASSISTANT_MANAGER_MATCHES:-assistant-manager,assistant_manager}"
APP_ROLE_WORKER_MATCHES="${APP_ROLE_WORKER_MATCHES:-worker}"
WORKER_PROFILE_CLAIMS="${WORKER_PROFILE_CLAIMS:-extension_workerprofile,workerprofile,worker_profile,jobtitle}"
ASSIGN_KEY_VAULT_ROLE="${ASSIGN_KEY_VAULT_ROLE:-true}"
DRY_RUN="${DRY_RUN:-false}"

run_cmd() {
  if [[ "$DRY_RUN" == "true" ]]; then
    echo "[DRY-RUN] $*"
  else
    eval "$@"
  fi
}

require_bin() {
  local name="$1"
  if ! command -v "$name" >/dev/null 2>&1; then
    echo "$name is required."
    exit 1
  fi
}

require_env() {
  local name="$1"
  local value="$2"
  if [[ -z "$value" ]]; then
    echo "$name is required."
    exit 1
  fi
}

require_bin az
require_bin curl
require_bin jq

require_env RG "$RG"
require_env APP_NAME "$APP_NAME"
require_env KV_NAME "$KV_NAME"
require_env TENANT_ID "$TENANT_ID"
require_env AAD_CLIENT_ID "$AAD_CLIENT_ID"

if [[ -z "$AAD_CLIENT_SECRET" && "$DRY_RUN" != "true" ]]; then
  read -r -s -p "Enter the Microsoft Entra app client secret: " AAD_CLIENT_SECRET
  echo
fi
require_env AAD_CLIENT_SECRET "$AAD_CLIENT_SECRET"

ACTIVE_DIRECTORY_ENDPOINT="$(az cloud show --query endpoints.activeDirectory -o tsv)"
OPENID_CONFIG_URL="${ACTIVE_DIRECTORY_ENDPOINT%/}/${TENANT_ID}/.well-known/openid-configuration"
ISSUER_URL="$(curl -fsSL "$OPENID_CONFIG_URL" | jq -r '.issuer')"
ALLOWED_AUDIENCES="${AAD_ALLOWED_TOKEN_AUDIENCES:-https://${APP_NAME}.azurewebsites.net/.auth/login/aad/callback,api://${AAD_CLIENT_ID},${AAD_CLIENT_ID}}"

APP_PRINCIPAL_ID="$(az webapp identity assign --resource-group "$RG" --name "$APP_NAME" --query principalId -o tsv)"
KV_ID="$(az keyvault show --name "$KV_NAME" --query id -o tsv)"

if [[ "$ASSIGN_KEY_VAULT_ROLE" == "true" ]]; then
  run_cmd "az role assignment create --assignee-object-id '$APP_PRINCIPAL_ID' --assignee-principal-type ServicePrincipal --role 'Key Vault Secrets User' --scope '$KV_ID' >/dev/null || true"
fi

run_cmd "az webapp config appsettings set --resource-group '$RG' --name '$APP_NAME' --settings KEY_VAULT_NAME='$KV_NAME' STAFF_SECRET_NAME='$STAFF_SECRET_NAME' APP_ROLE_OWNER_MATCHES='$APP_ROLE_OWNER_MATCHES' APP_ROLE_MANAGER_MATCHES='$APP_ROLE_MANAGER_MATCHES' APP_ROLE_ASSISTANT_MANAGER_MATCHES='$APP_ROLE_ASSISTANT_MANAGER_MATCHES' APP_ROLE_WORKER_MATCHES='$APP_ROLE_WORKER_MATCHES' WORKER_PROFILE_CLAIMS='$WORKER_PROFILE_CLAIMS' >/dev/null"

run_cmd "az webapp auth update --resource-group '$RG' --name '$APP_NAME' --enabled true --action AllowAnonymous --token-store true --aad-client-id '$AAD_CLIENT_ID' --aad-client-secret '$AAD_CLIENT_SECRET' --aad-token-issuer-url '$ISSUER_URL' --aad-allowed-token-audiences '$ALLOWED_AUDIENCES' >/dev/null"

printf '\nConfigured Azure auth for %s in %s\n' "$APP_NAME" "$RG"
printf 'Key Vault: %s\n' "$KV_NAME"
printf 'Staff secret name: %s\n' "$STAFF_SECRET_NAME"
printf 'Tenant ID: %s\n' "$TENANT_ID"
printf 'Allowed audiences: %s\n' "$ALLOWED_AUDIENCES"
printf '\nRole mapping app settings\n'
printf '  APP_ROLE_OWNER_MATCHES=%s\n' "$APP_ROLE_OWNER_MATCHES"
printf '  APP_ROLE_MANAGER_MATCHES=%s\n' "$APP_ROLE_MANAGER_MATCHES"
printf '  APP_ROLE_ASSISTANT_MANAGER_MATCHES=%s\n' "$APP_ROLE_ASSISTANT_MANAGER_MATCHES"
printf '  APP_ROLE_WORKER_MATCHES=%s\n' "$APP_ROLE_WORKER_MATCHES"
printf '  WORKER_PROFILE_CLAIMS=%s\n' "$WORKER_PROFILE_CLAIMS"
printf '\nNext check\n'
printf '  az webapp auth show --resource-group %q --name %q\n' "$RG" "$APP_NAME"
printf '  az webapp config appsettings list --resource-group %q --name %q --query "[?name==\`KEY_VAULT_NAME\` || name==\`APP_ROLE_OWNER_MATCHES\` || name==\`APP_ROLE_WORKER_MATCHES\`]"\n' "$RG" "$APP_NAME"
