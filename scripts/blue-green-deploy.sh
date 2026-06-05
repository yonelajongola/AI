#!/usr/bin/env bash
# Blue/green deployment automation.
# Uses deployment slots when supported, otherwise falls back to a staging app.

set -euo pipefail

RESOURCE_GROUP="${RESOURCE_GROUP:-foodiebar-appsvc-prof-weu}"
APP_NAME="${APP_NAME:-foodiebar-app-22864}"
STAGING_SLOT="${STAGING_SLOT:-staging}"
STAGING_APP_NAME="${STAGING_APP_NAME:-${APP_NAME}-staging}"
ARTIFACT_PATH="${ARTIFACT_PATH:-/tmp/foodiebar-deploy.zip}"

build_artifact() {
  echo "Building lean deployment artifact at ${ARTIFACT_PATH}"
  rm -rf /tmp/foodiebar-deploy-src "$ARTIFACT_PATH"
  mkdir -p /tmp/foodiebar-deploy-src
  rsync -a --delete \
    --exclude '.git' \
    --exclude 'node_modules' \
    --exclude 'backend/node_modules' \
    --exclude 'backend' \
    --exclude '.env*' \
    --exclude 'deploy.zip' \
    --exclude '*.py' \
    --exclude '__pycache__' \
    /workspaces/AI/ /tmp/foodiebar-deploy-src/
  (
    cd /tmp/foodiebar-deploy-src
    zip -rq "$ARTIFACT_PATH" .
  )
}

smoke_test() {
  local url="$1"
  echo "Running smoke test on ${url}"
  curl -fsS "${url}/login.html" >/dev/null
}

ensure_staging_app() {
  if ! az webapp show --resource-group "$RESOURCE_GROUP" --name "$STAGING_APP_NAME" >/dev/null 2>&1; then
    echo "Creating staging app ${STAGING_APP_NAME}"
    local plan
    plan="$(az webapp show --resource-group "$RESOURCE_GROUP" --name "$APP_NAME" --query appServicePlanId -o tsv | awk -F/ '{print $NF}')"
    az webapp create --resource-group "$RESOURCE_GROUP" --plan "$plan" --name "$STAGING_APP_NAME" --runtime 'NODE:22-lts' >/dev/null
  fi
}

if [[ ! -f "$ARTIFACT_PATH" ]]; then
  build_artifact
fi

echo "Starting blue/green deployment for ${APP_NAME}"

SLOT_MODE="true"
if ! az webapp deployment slot create --resource-group "$RESOURCE_GROUP" --name "$APP_NAME" --slot "$STAGING_SLOT" >/dev/null 2>&1; then
  SLOT_MODE="false"
fi

if [[ "$SLOT_MODE" == "true" ]]; then
  echo "Slot mode available, deploying to slot ${STAGING_SLOT}"
  az webapp deploy \
    --resource-group "$RESOURCE_GROUP" \
    --name "$APP_NAME" \
    --slot "$STAGING_SLOT" \
    --src-path "$ARTIFACT_PATH" \
    --type zip \
    --restart true >/dev/null

  smoke_test "https://${APP_NAME}-${STAGING_SLOT}.azurewebsites.net"

  echo "Swapping slot ${STAGING_SLOT} into production"
  az webapp deployment slot swap \
    --resource-group "$RESOURCE_GROUP" \
    --name "$APP_NAME" \
    --slot "$STAGING_SLOT" >/dev/null

  smoke_test "https://${APP_NAME}.azurewebsites.net"
  echo "Blue/green deployment completed in slot mode"
  exit 0
fi

echo "Slots unavailable on current plan, using staging app fallback"
ensure_staging_app

az webapp deploy \
  --resource-group "$RESOURCE_GROUP" \
  --name "$STAGING_APP_NAME" \
  --src-path "$ARTIFACT_PATH" \
  --type zip \
  --restart true >/dev/null

smoke_test "https://${STAGING_APP_NAME}.azurewebsites.net"

echo "Promoting by deploying verified artifact to production app"
az webapp deploy \
  --resource-group "$RESOURCE_GROUP" \
  --name "$APP_NAME" \
  --src-path "$ARTIFACT_PATH" \
  --type zip \
  --restart true >/dev/null

smoke_test "https://${APP_NAME}.azurewebsites.net"
echo "Blue/green deployment completed using staging app fallback"
