#!/usr/bin/env bash
# How long PatchCore takes to be ready after a cold start, with and without the preload.
#   bash deploy/measure_cold_start.sh [runs, 3 by default]
#
# It runs the deployed image in two temporary private services and deletes them at the end.
# They get no secrets and a false API key, so they cannot call Claude or touch the database.
# Each run is a new revision, so a new instance with nothing loaded. Cloud Run may start it a few
# seconds before the first request: only then is the time of the API not the one of a cold start.
set -euo pipefail
runs=${1:-3}
region=us-central1
project=$(gcloud config get-value project 2>/dev/null)
image=$(gcloud run services describe inspector --region $region --format 'value(spec.template.spec.containers[0].image)')
account=inspector-run@$project.iam.gserviceaccount.com
token=$(gcloud auth print-identity-token)
echo "image: $image"

cleanup() {
  for name in cold-start-on cold-start-off; do
    gcloud run services delete $name --region $region --quiet 2>/dev/null && echo "deleted $name"
  done
}
trap cleanup EXIT

measure() { # <on|off> <true|false>
  local name=cold-start-$1 url start load
  for run in $(seq "$runs"); do
    gcloud run deploy "$name" --quiet --image "$image" --region $region --service-account "$account" \
      --no-allow-unauthenticated --no-deploy-health-check --cpu 2 --memory 4Gi --min-instances 0 \
      --max-instances 1 --concurrency 16 --timeout 300 --cpu-throttling --cpu-boost \
      --set-env-vars "INSPECTOR_ANOMALY_BACKEND=patchcore,INSPECTOR_VLM_BACKEND=anthropic,ANTHROPIC_API_KEY=not-a-key,INSPECTOR_STORAGE_DIR=/tmp/storage,OMP_NUM_THREADS=2,INSPECTOR_PRELOAD_ON_START=$2,RUN=$run" \
      >/dev/null 2>&1
    url=$(gcloud run services describe "$name" --region $region --format 'value(status.url)')
    # As a visitor does: the site wakes the API, and then the models are needed.
    start=$(curl -fsS -o /dev/null -w '%{time_total}' --max-time 300 -H "Authorization: Bearer $token" "$url/health")
    load=$(curl -fsS -X POST -w ' %{time_total}' --max-time 300 -H "Authorization: Bearer $token" "$url/api/v1/warmup")
    echo "preload $1, run $run: API answers in ${start}s, then models: $load s"
  done
}

measure on true &
on=$!
measure off false &
off=$!
wait $on
wait $off
