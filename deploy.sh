#!/usr/bin/env bash
set -euo pipefail

# ===========================================================================
# LINX Marketplace — Cloud Run Deployment Script
#
# NOTE: Production now runs on Railway (auto-deploys from main). Use this
# script only for Firestore rules/indexes and Cloud Scheduler on linx-marketplace.
#
# Prerequisites:
#   1. gcloud CLI authenticated: gcloud auth login
#   2. Project set: gcloud config set project linx-marketplace
#   3. APIs enabled: Cloud Run, Cloud Build, Cloud Scheduler, Firestore,
#      Secret Manager, Cloud Storage
#   4. A .env file with all production values (copy from .env.example)
#
# Usage:
#   chmod +x deploy.sh
#   ./deploy.sh               # Deploy everything
#   ./deploy.sh --build-only  # Just build & push the image
#   ./deploy.sh --rules-only  # Just deploy Firestore rules
# ===========================================================================

PROJECT_ID="${GOOGLE_CLOUD_PROJECT:-linx-marketplace}"
REGION="${CLOUD_RUN_REGION:-us-east1}"
SERVICE_NAME="${CLOUD_RUN_SERVICE:-linx-api}"
FIRESTORE_DB="${FIRESTORE_DATABASE_ID:-(default)}"
SCHEDULER_SA="linx-scheduler@${PROJECT_ID}.iam.gserviceaccount.com"

IMAGE="gcr.io/${PROJECT_ID}/${SERVICE_NAME}"

# ---- Helpers ----
log()  { echo "==> $*"; }
warn() { echo "WARN: $*" >&2; }

# ---- Parse flags ----
BUILD_ONLY=false
RULES_ONLY=false
for arg in "$@"; do
  case "$arg" in
    --build-only) BUILD_ONLY=true ;;
    --rules-only) RULES_ONLY=true ;;
  esac
done

# ---- Deploy Firestore Rules ----
deploy_rules() {
  log "Deploying Firestore security rules..."
  if command -v firebase &>/dev/null; then
    firebase deploy --only firestore:rules --project "$PROJECT_ID"
  else
    warn "Firebase CLI not installed. Install with: npm install -g firebase-tools"
    warn "Then run: firebase deploy --only firestore:rules --project $PROJECT_ID"
  fi
}

if $RULES_ONLY; then
  deploy_rules
  exit 0
fi

# ---- Build & Push ----
log "Building Docker image..."
TAG="$(git rev-parse --short HEAD 2>/dev/null || echo 'latest')"

docker build -t "${IMAGE}:${TAG}" -t "${IMAGE}:latest" .

log "Pushing image to Container Registry..."
docker push "${IMAGE}:${TAG}"
docker push "${IMAGE}:latest"

if $BUILD_ONLY; then
  log "Image pushed: ${IMAGE}:${TAG}"
  exit 0
fi

# ---- Load .env for Cloud Run env vars ----
# Write a YAML env-vars file to avoid comma-escaping issues with --set-env-vars
ENV_FILE=$(mktemp)
trap 'rm -f "$ENV_FILE"' EXIT
echo "NODE_ENV: production" > "$ENV_FILE"

if [ -f .env ]; then
  log "Loading environment variables from .env..."
  while IFS='=' read -r key value; do
    # Skip comments and empty lines
    [[ "$key" =~ ^#.*$ || -z "$key" ]] && continue
    # Strip surrounding quotes from value
    value="${value%\"}"
    value="${value#\"}"
    value="${value%\'}"
    value="${value#\'}"
    # Skip empty values and VITE_ vars (those are build-time only)
    [[ -z "$value" || "$value" == MY_* ]] && continue
    echo "${key}: \"${value}\"" >> "$ENV_FILE"
  done < .env
else
  warn "No .env file found — deploying with NODE_ENV=production only."
  warn "Set environment variables manually in Cloud Run console or with:"
  warn "  gcloud run services update $SERVICE_NAME --region=$REGION --update-env-vars=KEY=VALUE"
fi

# ---- Deploy to Cloud Run ----
log "Deploying ${SERVICE_NAME} to Cloud Run (${REGION})..."
gcloud run deploy "$SERVICE_NAME" \
  --image "${IMAGE}:${TAG}" \
  --region "$REGION" \
  --platform managed \
  --allow-unauthenticated \
  --port 8080 \
  --memory 512Mi \
  --cpu 1 \
  --min-instances 0 \
  --max-instances 10 \
  --concurrency 80 \
  --timeout 60s \
  --env-vars-file "$ENV_FILE" \
  --project "$PROJECT_ID"

# Get the deployed URL
SERVICE_URL=$(gcloud run services describe "$SERVICE_NAME" \
  --region "$REGION" \
  --project "$PROJECT_ID" \
  --format 'value(status.url)')

log "Deployed: ${SERVICE_URL}"

# ---- Create Cloud Scheduler Service Account (if needed) ----
log "Ensuring scheduler service account..."
if ! gcloud iam service-accounts describe "$SCHEDULER_SA" --project "$PROJECT_ID" &>/dev/null; then
  gcloud iam service-accounts create linx-scheduler \
    --display-name "LINX Cloud Scheduler Invoker" \
    --project "$PROJECT_ID"
fi

# Grant Cloud Run invoker role
gcloud run services add-iam-policy-binding "$SERVICE_NAME" \
  --region "$REGION" \
  --member "serviceAccount:${SCHEDULER_SA}" \
  --role roles/run.invoker \
  --project "$PROJECT_ID" \
  --quiet

# ---- Create Cloud Scheduler Jobs ----
log "Setting up Cloud Scheduler jobs..."

# Booking expiration sweep — runs every 15 minutes
gcloud scheduler jobs describe linx-expire-bookings \
  --location "$REGION" --project "$PROJECT_ID" &>/dev/null 2>&1 && \
  gcloud scheduler jobs update http linx-expire-bookings \
    --location "$REGION" \
    --schedule "*/15 * * * *" \
    --uri "${SERVICE_URL}/api/internal/expire-bookings" \
    --http-method POST \
    --oidc-service-account-email "$SCHEDULER_SA" \
    --oidc-token-audience "$SERVICE_URL" \
    --project "$PROJECT_ID" \
    --quiet \
  || \
  gcloud scheduler jobs create http linx-expire-bookings \
    --location "$REGION" \
    --schedule "*/15 * * * *" \
    --uri "${SERVICE_URL}/api/internal/expire-bookings" \
    --http-method POST \
    --oidc-service-account-email "$SCHEDULER_SA" \
    --oidc-token-audience "$SERVICE_URL" \
    --project "$PROJECT_ID" \
    --quiet

# iCal sync — runs every 30 minutes
gcloud scheduler jobs describe linx-sync-ical \
  --location "$REGION" --project "$PROJECT_ID" &>/dev/null 2>&1 && \
  gcloud scheduler jobs update http linx-sync-ical \
    --location "$REGION" \
    --schedule "*/30 * * * *" \
    --uri "${SERVICE_URL}/api/internal/sync-ical" \
    --http-method POST \
    --oidc-service-account-email "$SCHEDULER_SA" \
    --oidc-token-audience "$SERVICE_URL" \
    --project "$PROJECT_ID" \
    --quiet \
  || \
  gcloud scheduler jobs create http linx-sync-ical \
    --location "$REGION" \
    --schedule "*/30 * * * *" \
    --uri "${SERVICE_URL}/api/internal/sync-ical" \
    --http-method POST \
    --oidc-service-account-email "$SCHEDULER_SA" \
    --oidc-token-audience "$SERVICE_URL" \
    --project "$PROJECT_ID" \
    --quiet

# ---- Deploy Firestore Rules ----
deploy_rules

# ---- Summary ----
echo ""
echo "============================================"
echo "  LINX Deployment Complete"
echo "============================================"
echo "  Service URL:  ${SERVICE_URL}"
echo "  Project:      ${PROJECT_ID}"
echo "  Region:       ${REGION}"
echo "  Image:        ${IMAGE}:${TAG}"
echo ""
echo "  Next steps:"
echo "    1. Set up a custom domain:"
echo "       gcloud run domain-mappings create --service=$SERVICE_NAME --domain=app.linxcleaning.com --region=$REGION"
echo ""
echo "    2. Update CORS_ALLOWED_ORIGINS to include your domain:"
echo "       gcloud run services update $SERVICE_NAME --region=$REGION \\"
echo "         --update-env-vars=CORS_ALLOWED_ORIGINS=https://app.linxcleaning.com,APP_URL=https://app.linxcleaning.com"
echo ""
echo "    3. Configure Stripe webhook endpoint:"
echo "       ${SERVICE_URL}/api/webhooks/stripe"
echo ""
echo "    4. Update SCHEDULER_OIDC_AUDIENCE:"
echo "       gcloud run services update $SERVICE_NAME --region=$REGION \\"
echo "         --update-env-vars=SCHEDULER_OIDC_AUDIENCE=${SERVICE_URL}"
echo "============================================"
