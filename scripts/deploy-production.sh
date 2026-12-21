#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# LINX production deploy: Cloud Run + Cloud Scheduler + Firestore
#
# NOTE: Production now runs on Railway (auto-deploys from main). Use this
# script only for Firestore rules/indexes and Cloud Scheduler on linx-marketplace.
#
# Safe to re-run. Run from the repo root in Google Cloud Shell or any machine
# with gcloud + firebase CLI logged in as the project owner.
#
# Optional overrides (export before running):
#   APP_URL=https://your-domain.com      # public site URL; defaults to the Cloud Run URL
#   ADMIN_EMAILS=you@example.com         # comma-separated admin emails
#   VITE_GOOGLE_MAPS_API_KEY=...         # browser Maps key (restrict it by HTTP referrer)
# ==============================================================================

PROJECT_ID="${GOOGLE_CLOUD_PROJECT:-linx-marketplace}"
REGION="us-east1"
SERVICE_NAME="linx-api"
FIRESTORE_DB="${FIRESTORE_DATABASE_ID:-(default)}"
SA_NAME="linx-backend"
SERVICE_ACCOUNT="${SA_NAME}@${PROJECT_ID}.iam.gserviceaccount.com"
ADMIN_EMAILS="${ADMIN_EMAILS:-msmall2691@gmail.com}"

# Secret Manager secret name -> env var the server reads.
# Create each secret once (see docs/LAUNCH-CHECKLIST.md). Missing ones are skipped,
# and that integration stays switched off until you add it and re-run this script.
SECRET_MAP=(
  "linx-stripe-secret-key:STRIPE_SECRET_KEY"
  "linx-stripe-webhook-secret:STRIPE_WEBHOOK_SECRET"
  "linx-stripe-connect-webhook-secret:STRIPE_CONNECT_WEBHOOK_SECRET"
  "linx-stripe-str-price-id:STRIPE_STR_PRICE_ID"
  "linx-stripe-home-pass-price-id:STRIPE_HOME_PASS_PRICE_ID"
  "linx-twilio-account-sid:TWILIO_ACCOUNT_SID"
  "linx-twilio-auth-token:TWILIO_AUTH_TOKEN"
  "linx-twilio-from-number:TWILIO_FROM_NUMBER"
  "linx-resend-api-key:RESEND_API_KEY"
  "linx-email-from-address:EMAIL_FROM_ADDRESS"
  "linx-gcs-media-bucket:GCS_MEDIA_BUCKET"
)

echo "1) Project + required APIs"
gcloud config set project "${PROJECT_ID}" >/dev/null
gcloud services enable run.googleapis.com cloudbuild.googleapis.com \
  artifactregistry.googleapis.com cloudscheduler.googleapis.com \
  secretmanager.googleapis.com iamcredentials.googleapis.com >/dev/null

echo "2) Backend service account (${SERVICE_ACCOUNT})"
if ! gcloud iam service-accounts describe "${SERVICE_ACCOUNT}" >/dev/null 2>&1; then
  gcloud iam service-accounts create "${SA_NAME}" --display-name="LINX backend"
fi
for ROLE in roles/datastore.user roles/firebaseauth.viewer roles/secretmanager.secretAccessor; do
  gcloud projects add-iam-policy-binding "${PROJECT_ID}" \
    --member="serviceAccount:${SERVICE_ACCOUNT}" --role="${ROLE}" \
    --condition=None >/dev/null
done
# Lets the backend sign short-lived upload URLs as itself (no key file needed).
gcloud iam service-accounts add-iam-policy-binding "${SERVICE_ACCOUNT}" \
  --member="serviceAccount:${SERVICE_ACCOUNT}" \
  --role="roles/iam.serviceAccountTokenCreator" >/dev/null

echo "3) Collecting secrets that exist in Secret Manager"
SECRET_FLAGS=""
for PAIR in "${SECRET_MAP[@]}"; do
  SECRET="${PAIR%%:*}"; ENV_NAME="${PAIR##*:}"
  if gcloud secrets describe "${SECRET}" >/dev/null 2>&1; then
    SECRET_FLAGS+="${ENV_NAME}=${SECRET}:latest,"
    echo "   + ${ENV_NAME}"
  else
    echo "   - ${ENV_NAME} (secret ${SECRET} not created yet; skipped)"
  fi
done
SECRET_FLAGS="${SECRET_FLAGS%,}"

echo "4) Deploying ${SERVICE_NAME} to Cloud Run (${REGION})"
DEPLOY_ARGS=(
  --source=.
  --region="${REGION}"
  --service-account="${SERVICE_ACCOUNT}"
  --allow-unauthenticated
  --min-instances=0 --max-instances=10
  --memory=512Mi --cpu=1
  --update-env-vars="NODE_ENV=production,FIREBASE_PROJECT_ID=${PROJECT_ID},FIRESTORE_DATABASE_ID=${FIRESTORE_DB},ADMIN_EMAILS=${ADMIN_EMAILS},SCHEDULER_SERVICE_ACCOUNT_EMAIL=${SERVICE_ACCOUNT}"
)
if [[ -n "${VITE_GOOGLE_MAPS_API_KEY:-}" ]]; then
  DEPLOY_ARGS+=(--set-build-env-vars="VITE_GOOGLE_MAPS_API_KEY=${VITE_GOOGLE_MAPS_API_KEY}")
fi
if [[ -n "${SECRET_FLAGS}" ]]; then
  DEPLOY_ARGS+=(--update-secrets="${SECRET_FLAGS}")
fi
gcloud run deploy "${SERVICE_NAME}" "${DEPLOY_ARGS[@]}"

SERVICE_URL="$(gcloud run services describe "${SERVICE_NAME}" --region="${REGION}" --format='value(status.url)')"
APP_URL="${APP_URL:-${SERVICE_URL}}"

echo "5) Pointing the app at its own URL (Stripe return links, CORS, scheduler checks)"
gcloud run services update "${SERVICE_NAME}" --region="${REGION}" \
  --update-env-vars="APP_URL=${APP_URL},CORS_ALLOWED_ORIGINS=${APP_URL},SCHEDULER_OIDC_AUDIENCE=${SERVICE_URL}" >/dev/null

echo "6) Scheduled jobs (booking expiry every 10 min, Airbnb/VRBO calendar sync every 30 min)"
upsert_job () {
  local NAME="$1" SCHEDULE="$2" PATH_="$3"
  local VERB=create
  if gcloud scheduler jobs describe "${NAME}" --location="${REGION}" >/dev/null 2>&1; then VERB=update; fi
  gcloud scheduler jobs "${VERB}" http "${NAME}" \
    --location="${REGION}" --schedule="${SCHEDULE}" \
    --uri="${SERVICE_URL}${PATH_}" --http-method=POST \
    --oidc-service-account-email="${SERVICE_ACCOUNT}" \
    --oidc-token-audience="${SERVICE_URL}" >/dev/null
}
upsert_job linx-expire-bookings "*/10 * * * *" /api/internal/expire-bookings
upsert_job linx-sync-ical       "*/30 * * * *" /api/internal/sync-ical

echo "7) Firestore rules + indexes -> LINX's own database only (${FIRESTORE_DB})"
firebase deploy --only firestore --project "${PROJECT_ID}"

cat <<EOF

Done.
  Site / API:       ${SERVICE_URL}
  APP_URL:          ${APP_URL}
  Stripe webhook:   ${SERVICE_URL}/api/webhooks/stripe
  Twilio SMS hook:  ${SERVICE_URL}/api/webhooks/twilio/sms
  Health check:     ${SERVICE_URL}/api/health   (shows which integrations are on)
EOF
