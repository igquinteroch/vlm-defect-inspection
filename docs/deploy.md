# Deploying to Google Cloud Run

How this project goes to production, written so the same setup works for the next one. Do the steps in order: each
one uses something from the previous ones. The commands are for zsh or bash on macOS.

| Part | Where | Expected cost |
|---|---|---|
| Web app | Vercel, Hobby plan | $0 |
| API and PatchCore | Cloud Run, `us-central1`, 2 vCPU, 4 GiB, 0 to 1 instances | $0 up to about 25 hours of active instance a month |
| Database | Neon, free plan, AWS `us-east-2` | $0 |
| Photos | Cloud Storage, `us-central1` | $0 up to 5 GB |
| Images | Artifact Registry, `us-central1` | About $0.10 a month: 0.5 GB is free and the image is larger |
| Secrets | Secret Manager | $0 up to 6 active versions |
| Claude | Anthropic API | About $5 a month if visitors use all 20 inspections every day |

**The free tiers belong to the billing account, not to the project.** A second project with the same account shares
the 25 hours, the 5 GB and the 6 secrets.

**What to reuse.** One Google Cloud project per app: permissions stay separate, and the spend cap is per project. The
billing account and `.github/workflows/deploy-cloud-run.yml` serve all of them. See
[Another project](#another-project).

## 1. Install the Google Cloud CLI

```bash
brew install --cask gcloud-cli
gcloud auth login
```

## 2. Create the project

Project ids are unique in all of Google Cloud and cannot change later.

```bash
export PROJECT_ID=<choose-an-id>          # 6 to 30: lowercase letters, numbers and hyphens
gcloud projects create "$PROJECT_ID"
gcloud config set project "$PROJECT_ID"
gcloud billing accounts list              # if it is empty: https://console.cloud.google.com/billing
export BILLING_ACCOUNT=<ACCOUNT_ID>       # looks like 0X0X0X-0X0X0X-0X0X0X
gcloud billing projects link "$PROJECT_ID" --billing-account "$BILLING_ACCOUNT"
```

Every new terminal needs these variables again:

```bash
export PROJECT_ID=$(gcloud config get-value project)
export REGION=us-central1
export PROJECT_NUMBER=$(gcloud projects describe "$PROJECT_ID" --format 'value(projectNumber)')
export RUN_SA=inspector-run@$PROJECT_ID.iam.gserviceaccount.com
export DEPLOY_SA=github-deploy@$PROJECT_ID.iam.gserviceaccount.com
```

## 3. Turn on the APIs

```bash
gcloud services enable run.googleapis.com artifactregistry.googleapis.com \
  secretmanager.googleapis.com storage.googleapis.com iamcredentials.googleapis.com \
  sts.googleapis.com billingbudgets.googleapis.com
```

## 4. Limit the spending

### The $5 alert

It sends an email to the billing administrators. **It does not stop anything.**

```bash
gcloud billing accounts describe "$BILLING_ACCOUNT" --format 'value(currencyCode)'
```

The budget uses the account's currency. If that is not USD, write the equivalent of $5 (for example `90MXN`).

```bash
gcloud billing budgets create --billing-account "$BILLING_ACCOUNT" \
  --display-name "Portfolio: alert" --budget-amount 5USD \
  --threshold-rule percent=0.5 --threshold-rule percent=0.9 --threshold-rule percent=1.0
```

It covers every project of the account, which is what an alert should do. In the console: **Billing → Budgets &
alerts → Create budget → Alerts only**.

### The $10 cap

A *spend cap* pauses one service of one project when it reaches an amount. There is no command here: use the console.

1. **Billing → Budgets & alerts → Create budget**.
2. Choose **Spend cap enforcement** instead of **Alerts only**.
3. Choose this project and the **Cloud Run** service.
4. Target amount: $10, or its equivalent.

Know this before relying on it:

- It counts list prices, **before the free tier**. The 25 free hours are about $5 of list price, so a $5 cap would
  pause the service in a month that costs nothing. That is why it is $10.
- When it is reached, the API answers with 5xx errors and the web app keeps its stored results. It resets on the first day
  of the next month, and can be lifted by hand.
- It is not immediate, so the bill can go somewhat over the amount.
- An alert cannot be turned into a cap: they are two budgets.

### If the cap option does not appear

The feature is recent, and Google's own pages disagree on whether it is still a preview. First check that you are an
administrator of the billing account. If the option is not there:

1. **Rely on the limits that are already in place.** One instance at most bounds the bill: running without a pause
   costs about $5 a day at list price. The daily limit of inspections and Anthropic's own limit bound Claude.
2. **Create a second alert at $1**, to find out on the first day:
   ```bash
   gcloud billing budgets create --billing-account "$BILLING_ACCOUNT" \
     --display-name "Portfolio: early alert" --budget-amount 1USD --threshold-rule percent=1.0
   ```
3. **When an alert arrives, close the API.** Requests are then refused before they reach the container, and the web
   app goes on with its stored results:
   ```bash
   gcloud run services remove-iam-policy-binding inspector --region us-central1 \
     --member allUsers --role roles/run.invoker
   ```
   The next deploy opens it again. To open it without a deploy, use `add-iam-policy-binding` with the same options.

## 5. Neon

1. Create a project in [Neon](https://console.neon.tech). Its region cannot change later. This one is in AWS
   `us-east-2` (Ohio).
2. In **Connect**, turn **Connection pooling** off and copy the connection string. The host must **not** contain
   `-pooler`: migrations need a direct connection, and with a single instance the pool adds nothing.

Keep it for step 7. Do not write it in a file of the repository.

## 6. Anthropic

In the [Claude Console](https://platform.claude.com):

1. Create a workspace only for this deploy, for example `inspector-demo`.
2. In the workspace's limits, set a **monthly spend limit of $10**. This is the hard limit on Claude's cost, whatever
   happens in the app.
   The organization has its own monthly limit (**Settings → Limits**), and what you spend in every other workspace
   counts towards it. If it is reached, this deploy stops too: leave room for these $10.
3. Create an API key in that workspace. Do not reuse the one from your computer: this one can then be revoked alone.

## 7. Accounts, bucket, image repository and secrets

The service and the deploy use different accounts, each with only what it needs.

```bash
gcloud iam service-accounts create inspector-run --display-name "Inspector API"
gcloud iam service-accounts create github-deploy --display-name "Deploys from GitHub Actions"
```

**Bucket for the photos.** Private. Files in `visitors/` are deleted after 7 days. Soft delete is off because it would
keep every deleted photo for 7 more days, and the site promises 7.

```bash
gcloud storage buckets create "gs://$PROJECT_ID-images" --location "$REGION" \
  --uniform-bucket-level-access --public-access-prevention --soft-delete-duration 0
gcloud storage buckets update "gs://$PROJECT_ID-images" --lifecycle-file deploy/bucket-lifecycle.json
gcloud storage buckets add-iam-policy-binding "gs://$PROJECT_ID-images" \
  --member "serviceAccount:$RUN_SA" --role roles/storage.objectUser
```

**Repository for the images.** Keeps the last 3 deploys and deletes the rest, about a day later.

```bash
gcloud artifacts repositories create inspector --repository-format docker --location "$REGION"
gcloud artifacts repositories set-cleanup-policies inspector --location "$REGION" \
  --policy deploy/artifact-cleanup.json --no-dry-run
```

**Secrets.** `read -rs` shows nothing while you paste and keeps the value out of the terminal's history. Run these one at
a time: each of the first two waits for you to paste the value and press Enter.

```bash
printf 'Neon connection string: '; read -rs V; echo; printf %s "$V" | gcloud secrets create database-url --data-file=-; unset V
```

```bash
printf 'Anthropic API key: '; read -rs V; echo; printf %s "$V" | gcloud secrets create anthropic-api-key --data-file=-; unset V
```

```bash
openssl rand -hex 32 | tr -d '\n' | gcloud secrets create admin-token --data-file=-
```

Then let the service, and only the service, read them:

```bash
for S in database-url anthropic-api-key admin-token; do
  gcloud secrets add-iam-policy-binding "$S" --member "serviceAccount:$RUN_SA" \
    --role roles/secretmanager.secretAccessor
done
```

Check them without showing them. It must print `1`, `0`, `sk-ant-` and `64`:

```bash
gcloud secrets versions access latest --secret database-url | grep -c '^postgres.*neon\.tech'
gcloud secrets versions access latest --secret database-url | grep -c -- '-pooler'
gcloud secrets versions access latest --secret anthropic-api-key | cut -c1-7
gcloud secrets versions access latest --secret admin-token | wc -c
```

To see the administration token, for the web app's Admin link (Settings, live data in Operations, batch upload):

```bash
gcloud secrets versions access latest --secret admin-token
```

## 8. Let GitHub deploy, without keys

Workload Identity Federation: GitHub signs a token that says which repository and branch is running, and Google
exchanges it for a short-lived credential. The condition admits **only the `main` branch of this repository**.

```bash
export REPO=igquinteroch/vlm-defect-inspection

gcloud iam workload-identity-pools create github --location global --display-name "GitHub Actions"
gcloud iam workload-identity-pools providers create-oidc github --location global \
  --workload-identity-pool github --issuer-uri "https://token.actions.githubusercontent.com" \
  --attribute-mapping "google.subject=assertion.sub,attribute.repository=assertion.repository" \
  --attribute-condition "assertion.repository == '$REPO' && assertion.ref == 'refs/heads/main'"
gcloud iam service-accounts add-iam-policy-binding "$DEPLOY_SA" \
  --role roles/iam.workloadIdentityUser \
  --member "principalSet://iam.googleapis.com/projects/$PROJECT_NUMBER/locations/global/workloadIdentityPools/github/attribute.repository/$REPO"
```

What the deploy account may do: manage Cloud Run, upload images to one repository, and run services as
`inspector-run`. It cannot read the secrets.

```bash
gcloud projects add-iam-policy-binding "$PROJECT_ID" --condition None \
  --member "serviceAccount:$DEPLOY_SA" --role roles/run.admin
gcloud artifacts repositories add-iam-policy-binding inspector --location "$REGION" \
  --member "serviceAccount:$DEPLOY_SA" --role roles/artifactregistry.writer
gcloud iam service-accounts add-iam-policy-binding "$RUN_SA" \
  --member "serviceAccount:$DEPLOY_SA" --role roles/iam.serviceAccountUser
```

Whoever can push to `main` can deploy code that reads the secrets. Protect that branch as if it were a password.

## 9. Tell GitHub where to deploy

These are not secrets: they are identifiers. In the repository, **Settings → Secrets and variables → Actions →
Variables**, or:

```bash
gh variable set GCP_PROJECT_ID --repo "$REPO" --body "$PROJECT_ID"
gh variable set GCP_WIF_PROVIDER --repo "$REPO" --body \
  "projects/$PROJECT_NUMBER/locations/global/workloadIdentityPools/github/providers/github"
```

Permissions take up to 5 minutes to reach every part of Google Cloud. Without `GCP_PROJECT_ID`, CI skips the deploy.

## 10. First deploy

Push to `main`. After the tests, the `deploy` job builds the image, applies the migrations in a Cloud Run job, deploys
and runs `deploy/smoke.sh`. The first build is the slowest: it downloads torch and the models.

```bash
export API_URL=$(gcloud run services describe inspector --region "$REGION" --format 'value(status.url)')
curl "$API_URL/health"
```

## 11. Load the product lines and the demo data

Once, from the computer that has the dataset, `data/references/`, the trained models and `results/`: none of them is in
the repository.

```bash
source .venv/bin/activate && pip install -e ".[gcs]"
gcloud auth application-default login     # lets the script write to the bucket as you

export INSPECTOR_DATABASE_URL=$(gcloud secrets versions access latest --secret database-url)
export INSPECTOR_STORAGE_BACKEND=gcs INSPECTOR_GCS_BUCKET="$PROJECT_ID-images"
export INSPECTOR_ANOMALY_BACKEND=patchcore TRUST_REMOTE_CODE=1   # for the heatmaps
python -m inspector.db.seed
python -m scripts.import_demo
```

**Close that terminal afterwards.** Its variables point at production.

## 12. Vercel

1. [vercel.com/new](https://vercel.com/new), sign in with GitHub and import the repository.
2. **Root Directory: `web`**. The framework, Next.js, is detected.
3. Environment variable `NEXT_PUBLIC_API_URL` with the API's address from step 10, without a final slash.
4. Deploy. From then on, Vercel publishes every push to `main` by itself.

The variable is written into the site when it is built: after changing it, deploy again. The Hobby plan is for
personal, non-commercial use.

## 13. Let the web app call the API

Browsers block the calls until the API names the site. Use the production address, without a final slash.

```bash
gh variable set WEB_ORIGIN --repo "$REPO" --body "https://<your-site>.vercel.app"
```

Run the last workflow on `main` again from the **Actions** tab, so the API gets the new value.

## 14. Final check

1. `bash deploy/smoke.sh "$API_URL"`.
2. Open the site. The first sample shows its stored result. Under it, "Starting the live backend…" changes to the number
   of inspections left.
3. Press **Run it live with Claude** on one sample. The verdict comes first and the heatmap follows. This is the only step that costs money, about $0.01.
4. **Check that the limit cannot be avoided with a forged header.** Both answers must have the same `remaining_today`,
   one less than the daily limit, because you have just used one:
   ```bash
   curl -s "$API_URL/api/v1/access"; echo
   curl -s -H 'X-Forwarded-For: 198.51.100.7' "$API_URL/api/v1/access"
   ```
   If the second one shows the full limit, `INSPECTOR_TRUSTED_PROXIES` in `deploy/env.yaml` is wrong.
   If both show the full limit, the browser used IPv6 and `curl` IPv4, or the other way round: they are two addresses.
   Try with `curl -4` and `curl -6`.
5. Open **Admin** in the footer and unlock Settings with the administration token.
6. Measure the real start and memory: wait 20 minutes without visits, load the site, and look at **Cloud Run →
   inspector → Metrics** (container startup latency, memory utilization).

## Day to day

**Measure the cold start** without calling Claude, in two temporary services that it deletes at the end:
`bash deploy/measure_cold_start.sh`. `deploy/measure_first_inspection.sh` does the same with real inspections, about $0.01 each.

**Roll back** to the previous revision. A migration is not undone, so migrations must work with the previous code too.

```bash
gcloud run revisions list --service inspector --region us-central1
gcloud run services update-traffic inspector --region us-central1 --to-revisions <REVISION>=100
gcloud run services update-traffic inspector --region us-central1 --to-latest   # back to normal
```

**Change the limits**: edit `deploy/env.yaml` and push. If the retention changes, change `bucket-lifecycle.json` too and
run its command from step 7 again.

**Change a secret.** The service reads it when an instance starts, so it needs a new revision. Destroy the old version:
only 6 are free.

```bash
printf 'New value: '; read -rs V; echo; printf %s "$V" | gcloud secrets versions add admin-token --data-file=-; unset V
gcloud run services update inspector --region us-central1 --update-labels "rotated=$(date +%s)"
gcloud secrets versions list admin-token
gcloud secrets versions destroy <OLD_VERSION> --secret admin-token
```

**Read the logs**: `gcloud run services logs read inspector --region us-central1 --limit 50`.

**Remove everything**: `gcloud projects delete "$PROJECT_ID"`. It can be undone for 30 days.

## If something fails

| What you see | Likely cause |
|---|---|
| `deploy` is skipped | `GCP_PROJECT_ID` is not set, or the push was not to `main` |
| `unauthorized_client` or `Permission 'iam.serviceAccounts.getAccessToken' denied` | Step 8 was done less than 5 minutes ago, or `REPO` does not match, capital letters included |
| The migration job fails | The connection string: it has `-pooler`, or lost characters when it was pasted. The job's logs say which |
| `allUsers` cannot be added | The project belongs to an organization that forbids public services |
| The container is killed, "memory limit exceeded" | Raise `--memory` in `ci.yml`. With 2 vCPU the maximum is 8 GiB |
| Live inspection is always off | `NEXT_PUBLIC_API_URL` or `WEB_ORIGIN` is wrong. The browser's console shows a CORS error in the second case |
| Inspections fail with "You have reached your specified API usage limits" | The organization's monthly limit at Anthropic. If the message says "workspace", it is the workspace's. Visitors see a general message; the log has this one |
| Settings show no product lines | Step 11 is missing |

## Another project

1. Repeat steps 2, 3, 7 and 8 with other names. Step 4: the alert already covers the account; create one cap per project.
2. Copy `.github/workflows/deploy-cloud-run.yml` and call it as the `deploy` job in `ci.yml` does. Everything specific is
   an input: service, Dockerfile, settings, secrets, migrations and flags.
3. Copy `deploy/artifact-cleanup.json`.

Memory is what decides the cost. A service of 1 vCPU and 512 MiB gets about 50 free hours a month, shared with this one.
