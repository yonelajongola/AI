#!/usr/bin/env bash
set -euo pipefail

# Azure Secure Lab destroy script.
# Deletes only the target resource group used by the secure lab.

RG="${RG:-rg-sec-lab}"
DRY_RUN="${DRY_RUN:-false}"
FORCE="${FORCE:-false}"

if ! command -v az >/dev/null 2>&1; then
  echo "Azure CLI (az) is required."
  exit 1
fi

if [[ "$DRY_RUN" == "true" ]]; then
  echo "[DRY-RUN] az group delete --name \"$RG\" --yes --no-wait"
  exit 0
fi

if [[ "$FORCE" != "true" ]]; then
  echo "This will delete resource group: $RG"
  read -r -p "Type the resource group name to confirm: " CONFIRM
  if [[ "$CONFIRM" != "$RG" ]]; then
    echo "Confirmation did not match. Aborting."
    exit 1
  fi
fi

if ! az group exists --name "$RG" | grep -qi true; then
  echo "Resource group '$RG' does not exist. Nothing to delete."
  exit 0
fi

az group delete --name "$RG" --yes --no-wait

echo "Deletion started for resource group: $RG"
