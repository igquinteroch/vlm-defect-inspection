#!/usr/bin/env bash
# Checks a deployed API without paying for an inspection: bash deploy/smoke.sh https://<service-url>
set -euo pipefail
url=${1%/}

status() { curl -s -o /dev/null -w '%{http_code}' --max-time 60 "$@"; }
expect() { # <expected status> <what it checks> <curl arguments>
  local want=$1 what=$2 got
  shift 2
  got=$(status "$@")
  if [ "$got" != "$want" ]; then
    echo "FAILED: $what (expected $want, got $got)"
    exit 1
  fi
  echo "ok: $what"
}

health=$(curl -fsS --max-time 60 --retry 5 --retry-all-errors --retry-delay 5 "$url/health")
echo "$health"
for backend in '"anomaly_backend":"patchcore"' '"vlm_backend":"anthropic"'; do
  case $health in *"$backend"*) ;; *) echo "FAILED: expected $backend" && exit 1 ;; esac
done

api=$url/api/v1
expect 200 "the database answers" "$api/product-lines"
expect 401 "visitors cannot change a line" -X PATCH -H 'Content-Type: application/json' -d '{}' "$api/product-lines/pcb1"
expect 401 "visitors cannot list what others upload" "$api/inspections?source=visitor"
expect 401 "a wrong token is refused" -H 'Authorization: Bearer wrong' "$api/access"
expect 200 "visitors have a daily limit" "$api/access"
curl -fsS --max-time 60 "$api/access" | grep -q '"admin":false' || { echo "FAILED: the API is open"; exit 1; }
echo "All good"
