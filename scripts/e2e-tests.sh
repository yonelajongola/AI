#!/usr/bin/env bash
# End-to-end smoke tests for primary FoodieBar app routes.

set -euo pipefail

BASE_URL="${BASE_URL:-http://localhost:8000}"
SERVER_PID=""

cleanup() {
  if [[ -n "$SERVER_PID" ]]; then
    kill "$SERVER_PID" >/dev/null 2>&1 || true
  fi
}

trap cleanup EXIT

if [[ "$BASE_URL" == "http://localhost:8000" ]]; then
  if ! curl -fsS "$BASE_URL/login.html" >/dev/null 2>&1; then
    echo "Local server not detected; starting npm run dev"
    npm run dev >/tmp/foodiebar_e2e_server.log 2>&1 &
    SERVER_PID="$!"

    for _ in $(seq 1 30); do
      if curl -fsS "$BASE_URL/login.html" >/dev/null 2>&1; then
        break
      fi
      sleep 1
    done
  fi
fi

echo "Running E2E smoke tests against: $BASE_URL"

echo "[1/4] Bootstrap script"
curl -fsS "$BASE_URL/api/auth/bootstrap.js" >/dev/null

echo "[2/4] Login page"
curl -fsS "$BASE_URL/login.html" >/dev/null

echo "[3/4] Password login rejects bad credentials"
BAD_LOGIN_CODE="$(curl -s -o /tmp/foodiebar_bad_login.json -w "%{http_code}" \
  -X POST "$BASE_URL/api/auth/login" \
  -H "Content-Type: application/json" \
  -d '{"email":"invalid@example.com","password":"invalid","next":"/dashboard.html"}')"

if [[ "$BAD_LOGIN_CODE" != "400" && "$BAD_LOGIN_CODE" != "401" && "$BAD_LOGIN_CODE" != "403" && "$BAD_LOGIN_CODE" != "503" ]]; then
  echo "Unexpected login status: $BAD_LOGIN_CODE"
  cat /tmp/foodiebar_bad_login.json
  exit 1
fi

echo "[4/4] Internal health is protected"
HEALTH_CODE="$(curl -s -o /tmp/foodiebar_health.json -w "%{http_code}" "$BASE_URL/api/internal/health")"
if [[ "$HEALTH_CODE" != "401" && "$HEALTH_CODE" != "503" ]]; then
  echo "Unexpected internal health status: $HEALTH_CODE"
  cat /tmp/foodiebar_health.json
  exit 1
fi

echo "E2E smoke tests passed"
