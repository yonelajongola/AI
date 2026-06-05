#!/usr/bin/env bash
# Full automation pipeline: validate, provision, migrate, backup, and smoke test.

set -uo pipefail

RUN_PROVISION="${RUN_PROVISION:-false}"
RUN_MIGRATION="${RUN_MIGRATION:-false}"
RUN_BACKUP="${RUN_BACKUP:-false}"
RUN_E2E="${RUN_E2E:-true}"
AUTOMATION_ENV_FILE="${AUTOMATION_ENV_FILE:-/workspaces/AI/.automation.env}"

print_step() {
  echo ""
  echo "==> $1"
}

FAILED_STAGES=()

run_stage() {
  local stage_name="$1"
  shift

  if "$@"; then
    echo "[PASS] ${stage_name}"
  else
    echo "[FAIL] ${stage_name}"
    FAILED_STAGES+=("${stage_name}")
  fi
}

print_step "Validation checks"
run_stage "Validation checks" npm run validate

if [[ "$RUN_PROVISION" == "true" ]]; then
  print_step "Provision infrastructure"
  run_stage "Provision infrastructure" bash scripts/provision-infrastructure.sh
fi

if [[ -f "$AUTOMATION_ENV_FILE" ]]; then
  set -a
  # shellcheck disable=SC1090
  source "$AUTOMATION_ENV_FILE"
  set +a
fi

if [[ "$RUN_MIGRATION" == "true" ]]; then
  print_step "Migrate data to Azure SQL"
  run_stage "Migrate data to Azure SQL" bash scripts/migrate-data.sh
fi

if [[ "$RUN_BACKUP" == "true" ]]; then
  print_step "Run backup"
  run_stage "Backup export" bash scripts/backup-restore.sh backup
fi

if [[ "$RUN_E2E" == "true" ]]; then
  print_step "Run smoke E2E checks"
  run_stage "Smoke E2E checks" bash scripts/e2e-tests.sh
fi

echo ""
if [[ "${#FAILED_STAGES[@]}" -gt 0 ]]; then
  echo "Automation run complete with failures: ${FAILED_STAGES[*]}"
  exit 1
fi

echo "Automation run complete"
