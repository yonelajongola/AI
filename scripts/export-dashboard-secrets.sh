#!/usr/bin/env bash
set -euo pipefail

echo "This script is disabled. Sensitive dashboard data must remain in Azure Key Vault and be read only by the server via managed identity."
echo "Use the /api/secure/staff endpoint with KEY_VAULT_NAME configured on Azure App Service instead of exporting secrets to local files."
exit 1
