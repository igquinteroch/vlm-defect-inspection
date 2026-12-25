#!/usr/bin/env bash
# How long the first inspection takes after a cold start: the verdict, and then the heatmap.
#   bash deploy/measure_first_inspection.sh [runs, 3 by default]
#
# IT CALLS CLAUDE: one inspection per run, about $0.01 each.
# It runs the deployed image in one temporary private service and deletes it at the end. The service
# reads the Anthropic key from Secret Manager, but has its own SQLite database and storage in /tmp,
# so it cannot touch the real ones. Its start includes creating them: do not read it as the start of
# the real service (deploy/measure_cold_start.sh measures that one).
set -euo pipefail
runs=${1:-3}
region=us-central1
name=cold-first-inspection
photo=web/public/samples/board-01-pcb1.jpg
project=$(gcloud config get-value project 2>/dev/null)
image=$(gcloud run services describe inspector --region $region --format 'value(spec.template.spec.containers[0].image)')
api=$(gcloud run services describe inspector --region $region --format 'value(status.url)')
token=$(gcloud auth print-identity-token)
work=$(mktemp -d)
echo "image: $image"

cleanup() {
  gcloud run services delete $name --region $region --quiet 2>/dev/null && echo "deleted $name"
  rm -r "$work"
}
trap cleanup EXIT

# The reference photos are public, but not in the image: the real service has them in its bucket.
references="import json,os,urllib.request as u
get=lambda p: u.urlopen('$api'+p if p[0]=='/' else p).read()
line=[l for l in json.loads(get('/api/v1/product-lines')) if l['id']=='pcb1'][0]
os.makedirs('/tmp/refs/pcb1')
[open(f'/tmp/refs/pcb1/{i}.jpg','wb').write(get(r['url'])) for i,r in enumerate(line['references'])]"
start="python -c \"$references\" && python -m inspector.db.migrate && python -m inspector.db.seed && exec uvicorn inspector.api.main:app --host 0.0.0.0 --port \$PORT"

for run in $(seq "$runs"); do
  gcloud run deploy $name --quiet --image "$image" --region $region \
    --service-account "inspector-run@$project.iam.gserviceaccount.com" \
    --no-allow-unauthenticated --no-deploy-health-check --cpu 2 --memory 4Gi --min-instances 0 \
    --max-instances 1 --concurrency 16 --timeout 300 --cpu-throttling --cpu-boost \
    --command sh --args "^|^-c|$start" --set-secrets ANTHROPIC_API_KEY=anthropic-api-key:latest \
    --set-env-vars "INSPECTOR_ANOMALY_BACKEND=patchcore,INSPECTOR_VLM_BACKEND=anthropic,INSPECTOR_DATABASE_URL=sqlite:////tmp/m.db,INSPECTOR_STORAGE_DIR=/tmp/storage,INSPECTOR_REFERENCE_IMAGES_DIR=/tmp/refs,OMP_NUM_THREADS=2,INSPECTOR_PRELOAD_ON_START=true,RUN=$run" \
    >"$work/deploy.log" 2>&1 || { cat "$work/deploy.log"; exit 1; }
  url=$(gcloud run services describe $name --region $region --format 'value(status.url)')
  call() { curl -sS --fail-with-body --max-time 300 -H "Authorization: Bearer $token" "$@"; }

  up=$(call -o /dev/null -w '%{time_total}' "$url/health")
  # What a visitor does who presses the button at once: both requests leave together.
  call -X POST -o /dev/null -w '%{time_total}' "$url/api/v1/warmup" >"$work/warmup" &
  warmup=$!
  verdict=$(call -o "$work/board.json" -w '%{time_total}' -F "image=@$photo" -F product_line_id=pcb1 "$url/api/v1/inspections")
  read -r id status answer latency cost heatmap < <(python3 -c "
import json,sys; b=json.load(open(sys.argv[1]))
print(b['id'], b['status'], b['verdict'], round(b['latency_ms']/1000,1), b['cost_usd'], b['heatmap_status'])" "$work/board.json")
  drawn=$(call -X POST -o "$work/heatmap.json" -w '%{time_total}' "$url/api/v1/inspections/$id/heatmap")
  wait "$warmup" || true # the inspection is already paid for: print it anyway
  echo "run $run: start ${up}s | verdict ${verdict}s ($status, $answer, Claude ${latency}s, \$$cost, heatmap $heatmap) | heatmap ${drawn}s later | models $(cat "$work/warmup")s"
done
