#!/bin/bash
if [ ! -f .env.local ]; then
  exit 1
fi

MAP=$(grep '^LOCAL_DEV_LOGIN_PASSWORD_MAP=' .env.local | cut -d '=' -f2- | sed "s/^'//;s/'$//;s/^\"//;s/\"$//")

IFS=',' read -ra PAIRS <<< "$MAP"
for PAIR in "${PAIRS[@]}"; do
  EMAIL=$(echo "$PAIR" | cut -d ':' -f1)
  PASSWORD=$(echo "$PAIR" | cut -d ':' -f2)
  
  COOKIE_JAR=$(mktemp)
  
  # Login
  curl -s -X POST http://localhost:3000/api/auth/login \
    -H "Content-Type: application/json" \
    -d "{\"email\":\"$EMAIL\",\"password\":\"$PASSWORD\"}" \
    -c "$COOKIE_JAR" > /dev/null

  # Get Session
  SESSION=$(curl -s -X GET http://localhost:3000/api/auth/session -b "$COOKIE_JAR")
  
  PROFILE=$(echo "$SESSION" | sed -n 's/.*"workerProfile":"\([^"]*\)".*/\1/p')

  if [[ "$PROFILE" == "Supervisor" || "$PROFILE" == "Waiter" ]]; then
    echo "$EMAIL:$PASSWORD - $PROFILE"
  fi
  
  rm "$COOKIE_JAR"
done
