#!/usr/bin/env bash
# Migrate credential data into Azure SQL from Key Vault or local env.

set -euo pipefail

KEY_VAULT_NAME="${KEY_VAULT_NAME:-}"
LOGIN_PASSWORD_SECRET_NAME="${LOGIN_PASSWORD_SECRET_NAME:-StaffLoginPasswordMapJson}"

load_env_var_from_file() {
  local key="$1"
  local file="$2"
  local value
  value="$(grep -E "^${key}=" "$file" | tail -n1 | cut -d'=' -f2- || true)"
  if [[ -n "$value" ]]; then
    printf '%s' "$value"
  fi
}

if [[ -n "$KEY_VAULT_NAME" ]]; then
  echo "Loading login credential map from Key Vault secret: $LOGIN_PASSWORD_SECRET_NAME"
  if MAP_VALUE="$(az keyvault secret show --vault-name "$KEY_VAULT_NAME" --name "$LOGIN_PASSWORD_SECRET_NAME" --query value -o tsv 2>/dev/null)"; then
    export LOCAL_DEV_LOGIN_PASSWORD_MAP="$MAP_VALUE"
  elif [[ -f ".env.local" ]]; then
    echo "Key Vault map not found, falling back to .env.local"
    export LOCAL_DEV_LOGIN_PASSWORD_MAP="${LOCAL_DEV_LOGIN_PASSWORD_MAP:-$(load_env_var_from_file LOCAL_DEV_LOGIN_PASSWORD_MAP .env.local)}"
    export AZURE_SQL_USER="${AZURE_SQL_USER:-$(load_env_var_from_file AZURE_SQL_USER .env.local)}"
    export AZURE_SQL_PASSWORD="${AZURE_SQL_PASSWORD:-$(load_env_var_from_file AZURE_SQL_PASSWORD .env.local)}"
    export AZURE_SQL_SERVER="${AZURE_SQL_SERVER:-$(load_env_var_from_file AZURE_SQL_SERVER .env.local)}"
    export AZURE_SQL_DB="${AZURE_SQL_DB:-$(load_env_var_from_file AZURE_SQL_DB .env.local)}"
  fi
elif [[ -f ".env.local" ]]; then
  echo "Loading local environment from .env.local"
  export LOCAL_DEV_LOGIN_PASSWORD_MAP="${LOCAL_DEV_LOGIN_PASSWORD_MAP:-$(load_env_var_from_file LOCAL_DEV_LOGIN_PASSWORD_MAP .env.local)}"
  export AZURE_SQL_USER="${AZURE_SQL_USER:-$(load_env_var_from_file AZURE_SQL_USER .env.local)}"
  export AZURE_SQL_PASSWORD="${AZURE_SQL_PASSWORD:-$(load_env_var_from_file AZURE_SQL_PASSWORD .env.local)}"
  export AZURE_SQL_SERVER="${AZURE_SQL_SERVER:-$(load_env_var_from_file AZURE_SQL_SERVER .env.local)}"
  export AZURE_SQL_DB="${AZURE_SQL_DB:-$(load_env_var_from_file AZURE_SQL_DB .env.local)}"
  if [[ -z "$KEY_VAULT_NAME" ]]; then
    export KEY_VAULT_NAME="${KEY_VAULT_NAME:-$(load_env_var_from_file KEY_VAULT_NAME .env.local)}"
  fi
fi

if [[ -n "$KEY_VAULT_NAME" ]]; then
  export AZURE_SQL_USER="${AZURE_SQL_USER:-$(az keyvault secret show --vault-name "$KEY_VAULT_NAME" --name "sql-admin-user" --query value -o tsv 2>/dev/null || true)}"
  export AZURE_SQL_PASSWORD="${AZURE_SQL_PASSWORD:-$(az keyvault secret show --vault-name "$KEY_VAULT_NAME" --name "sql-admin-password" --query value -o tsv 2>/dev/null || true)}"
  export AZURE_SQL_SERVER="${AZURE_SQL_SERVER:-$(az keyvault secret show --vault-name "$KEY_VAULT_NAME" --name "sql-server-name" --query value -o tsv 2>/dev/null || true)}"
  export AZURE_SQL_DB="${AZURE_SQL_DB:-$(az keyvault secret show --vault-name "$KEY_VAULT_NAME" --name "sql-database-name" --query value -o tsv 2>/dev/null || true)}"
fi

if [[ -n "${AZURE_SQL_SERVER:-}" && "$AZURE_SQL_SERVER" != *.* ]]; then
  export AZURE_SQL_SERVER="${AZURE_SQL_SERVER}.database.windows.net"
fi

if [[ -z "${AZURE_SQL_USER:-}" || -z "${AZURE_SQL_PASSWORD:-}" || -z "${AZURE_SQL_SERVER:-}" || -z "${AZURE_SQL_DB:-}" ]]; then
  echo "Missing Azure SQL settings. Required: AZURE_SQL_USER, AZURE_SQL_PASSWORD, AZURE_SQL_SERVER, AZURE_SQL_DB"
  exit 1
fi

if [[ -z "${LOCAL_DEV_LOGIN_PASSWORD_MAP:-}" ]]; then
  echo "Missing LOCAL_DEV_LOGIN_PASSWORD_MAP or Key Vault secret payload for migration."
  exit 1
fi

echo "Running backend migration module"
(
  cd backend
  node data/migrate.js
)

echo "Data migration completed successfully"
