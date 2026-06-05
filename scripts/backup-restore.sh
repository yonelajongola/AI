#!/usr/bin/env bash
# Backup or restore Azure SQL Database using Azure Blob Storage.

set -euo pipefail

ACTION="${1:-backup}"
BACKUP_FILE_INPUT="${2:-}"
TIMESTAMP="$(date +%Y%m%d_%H%M%S)"

RESOURCE_GROUP="${RESOURCE_GROUP:-foodiebar-rg}"
KEY_VAULT_NAME="${KEY_VAULT_NAME:-}"
AZURE_SQL_SERVER="${AZURE_SQL_SERVER:-}"
AZURE_SQL_DB="${AZURE_SQL_DB:-}"
AZURE_SQL_ADMIN_USER="${AZURE_SQL_ADMIN_USER:-}"
AZURE_SQL_PASSWORD="${AZURE_SQL_PASSWORD:-}"
AZURE_STORAGE_ACCOUNT="${AZURE_STORAGE_ACCOUNT:-}"
AZURE_STORAGE_KEY="${AZURE_STORAGE_KEY:-}"
BACKUP_CONTAINER="${BACKUP_CONTAINER:-backups}"

if [[ -n "$KEY_VAULT_NAME" ]]; then
  AZURE_SQL_SERVER="${AZURE_SQL_SERVER:-$(az keyvault secret show --vault-name "$KEY_VAULT_NAME" --name "sql-server-name" --query value -o tsv 2>/dev/null || true)}"
  AZURE_SQL_DB="${AZURE_SQL_DB:-$(az keyvault secret show --vault-name "$KEY_VAULT_NAME" --name "sql-database-name" --query value -o tsv 2>/dev/null || true)}"
  AZURE_SQL_ADMIN_USER="${AZURE_SQL_ADMIN_USER:-$(az keyvault secret show --vault-name "$KEY_VAULT_NAME" --name "sql-admin-user" --query value -o tsv 2>/dev/null || true)}"
  AZURE_SQL_PASSWORD="${AZURE_SQL_PASSWORD:-$(az keyvault secret show --vault-name "$KEY_VAULT_NAME" --name "sql-admin-password" --query value -o tsv 2>/dev/null || true)}"
  AZURE_STORAGE_ACCOUNT="${AZURE_STORAGE_ACCOUNT:-$(az keyvault secret show --vault-name "$KEY_VAULT_NAME" --name "storage-account-name" --query value -o tsv 2>/dev/null || true)}"
fi

AZURE_SQL_ADMIN_USER="${AZURE_SQL_ADMIN_USER:-$AZURE_SQL_USER}"
AZURE_SQL_SERVER_NAME="${AZURE_SQL_SERVER_NAME:-${AZURE_SQL_SERVER%%.*}}"

if [[ -n "$AZURE_STORAGE_ACCOUNT" && -z "$AZURE_STORAGE_KEY" ]]; then
  AZURE_STORAGE_KEY="$(az storage account keys list --account-name "$AZURE_STORAGE_ACCOUNT" --query "[0].value" -o tsv 2>/dev/null || true)"
fi

if [[ -z "$AZURE_SQL_SERVER" || -z "$AZURE_SQL_DB" || -z "$AZURE_STORAGE_ACCOUNT" || -z "$AZURE_STORAGE_KEY" ]]; then
  echo "Missing required env vars: AZURE_SQL_SERVER, AZURE_SQL_DB, AZURE_STORAGE_ACCOUNT, AZURE_STORAGE_KEY"
  exit 1
fi

if [[ -z "$AZURE_SQL_ADMIN_USER" || -z "$AZURE_SQL_PASSWORD" ]]; then
  echo "Missing required SQL admin credentials: AZURE_SQL_ADMIN_USER (or AZURE_SQL_USER) and AZURE_SQL_PASSWORD"
  exit 1
fi

if [[ "$ACTION" == "restore" && ( -z "$AZURE_SQL_ADMIN_USER" || -z "$AZURE_SQL_PASSWORD" ) ]]; then
  echo "Restore requires AZURE_SQL_ADMIN_USER and AZURE_SQL_PASSWORD"
  exit 1
fi

echo "Executing action: $ACTION"

case "$ACTION" in
  backup)
    BACKUP_FILE="foodiebar_backup_${TIMESTAMP}.bacpac"
    az storage container create \
      --name "$BACKUP_CONTAINER" \
      --account-name "$AZURE_STORAGE_ACCOUNT" \
      --account-key "$AZURE_STORAGE_KEY" >/dev/null
    az sql db export \
      --resource-group "$RESOURCE_GROUP" \
      --server "$AZURE_SQL_SERVER_NAME" \
      --name "$AZURE_SQL_DB" \
      --admin-user "$AZURE_SQL_ADMIN_USER" \
      --admin-password "$AZURE_SQL_PASSWORD" \
      --storage-key "$AZURE_STORAGE_KEY" \
      --storage-key-type StorageAccessKey \
      --storage-uri "https://${AZURE_STORAGE_ACCOUNT}.blob.core.windows.net/${BACKUP_CONTAINER}/${BACKUP_FILE}" >/dev/null
    echo "Backup completed: ${BACKUP_FILE}"
    ;;

  restore)
    BACKUP_TO_RESTORE="$BACKUP_FILE_INPUT"
    if [[ -z "$BACKUP_TO_RESTORE" ]]; then
      BACKUP_TO_RESTORE="$(az storage blob list \
        --container-name "$BACKUP_CONTAINER" \
        --account-name "$AZURE_STORAGE_ACCOUNT" \
        --account-key "$AZURE_STORAGE_KEY" \
        --query "[-1].name" -o tsv)"
    fi

    if [[ -z "$BACKUP_TO_RESTORE" ]]; then
      echo "No backup file found to restore."
      exit 1
    fi

    az sql db import \
      --resource-group "$RESOURCE_GROUP" \
      --server "$AZURE_SQL_SERVER_NAME" \
      --name "$AZURE_SQL_DB" \
      --admin-user "$AZURE_SQL_ADMIN_USER" \
      --admin-password "$AZURE_SQL_PASSWORD" \
      --storage-key "$AZURE_STORAGE_KEY" \
      --storage-key-type StorageAccessKey \
      --storage-uri "https://${AZURE_STORAGE_ACCOUNT}.blob.core.windows.net/${BACKUP_CONTAINER}/${BACKUP_TO_RESTORE}" >/dev/null
    echo "Restore completed from: ${BACKUP_TO_RESTORE}"
    ;;

  *)
    echo "Usage: $0 {backup|restore} [backup-file-for-restore]"
    exit 1
    ;;
esac
