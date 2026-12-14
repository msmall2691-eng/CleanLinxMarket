# LINX launch checklist

Do these in order. Steps marked **(you)** need your logins or decisions. Nothing here
touches Turn Board: LINX has its own Firestore database
(`ai-studio-10a1e06c-…`), and `firebase.json` now deploys rules and indexes only there.

## 0. Decide first (you)

- [ ] **Which legal entity takes the money.** Your old linx rule still applies: do not run live
      payments under your personal SSN or The Maine Cleaning Company's EIN. Open a new Stripe
      account under the LINX entity. Keep it separate from Turn Board's Stripe account too.
- [ ] **Your domain** (for example `linxcleaning.com`, which `.env.example` assumes). Until you
      have one, the Cloud Run URL works.
- [ ] **Background checks.** The app only stores the "verified" badge an admin sets by hand.
      If you run real consumer-report checks (Checkr and similar), FCRA rules apply before you
      turn anyone down. Your old linx has the full adverse-action flow if you need it.

## 1. Stripe, in TEST mode first (you)

1. In the new LINX Stripe account, go to **Connect → Get started** and choose **Express**
   accounts.
2. Under **Connect → Settings → Tax reporting**, turn on 1099 filing **before the first live
   payout**. LINX is the payer of record for destination charges, so the 1099-NEC filing falls
   on you, not on Stripe. Check this with whoever does your books.
3. Create two subscription products and copy each **Price ID** (`price_…`):
   - STR Pro → `STRIPE_STR_PRICE_ID`
   - Home Pass → `STRIPE_HOME_PASS_PRICE_ID`
4. Get the **secret key** (`sk_test_…` for now) from Developers → API keys.
5. Create the webhooks after step 3 below, once you have the Cloud Run URL.

## 2. Twilio, Resend, storage (you)

- Twilio: Account SID, Auth Token, and the sending number. Toll-free numbers need
  verification before texts deliver.
- Resend: API key, plus a verified sending domain for `EMAIL_FROM_ADDRESS`
  (for example `LINX <notifications@yourdomain.com>`).
- Storage: create a bucket for job photos, for example `gsutil mb -l us-east1 gs://linx-media-prod`.

## 3. Put the keys in Secret Manager (you, in Google Cloud Shell)

Open https://shell.cloud.google.com and run each line, pasting the real value in place of
`VALUE`. Skip any you don't have yet. The deploy script attaches the secrets that exist and
leaves the rest switched off.

```bash
gcloud config set project northern-dialect-p8spf
add() { printf '%s' "$2" | gcloud secrets create "$1" --data-file=- 2>/dev/null \
  || printf '%s' "$2" | gcloud secrets versions add "$1" --data-file=-; }

add linx-stripe-secret-key        'VALUE'
add linx-stripe-str-price-id      'VALUE'
add linx-stripe-home-pass-price-id 'VALUE'
add linx-twilio-account-sid       'VALUE'
add linx-twilio-auth-token        'VALUE'
add linx-twilio-from-number       'VALUE'
add linx-resend-api-key           'VALUE'
add linx-email-from-address       'LINX <notifications@yourdomain.com>'
add linx-gcs-media-bucket         'linx-media-prod'
```

## 4. Deploy (Cloud Shell)

```bash
git clone https://github.com/msmall2691-eng/CleanLinxMarket.git && cd CleanLinxMarket
npm install -g firebase-tools && firebase login --no-localhost
# optional: export APP_URL=https://yourdomain.com  VITE_GOOGLE_MAPS_API_KEY=...
bash scripts/deploy-production.sh
```

The script prints your service URL and the two webhook addresses. Open
`<service URL>/api/health`. `integrations` shows which of stripe/sms/email/storage are on.

## 5. Webhooks (you)

**Stripe → Developers → Webhooks**: create **two** endpoints, both pointing at
`<service URL>/api/webhooks/stripe`:

| Endpoint | "Listen to" | Events | Secret goes in |
|---|---|---|---|
| Platform | Your account | `checkout.session.completed`, `payment_intent.payment_failed`, `charge.dispute.created`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted` | `linx-stripe-webhook-secret` |
| Connect | Connected accounts | `account.updated` | `linx-stripe-connect-webhook-secret` |

Copy each signing secret (`whsec_…`), add it with `add <name> 'whsec_…'`, then re-run
`bash scripts/deploy-production.sh` so the service picks the new secrets up.

**Twilio → your number → Messaging → "A message comes in"**: Webhook, POST,
`<service URL>/api/webhooks/twilio/sms` (this handles STOP/START opt-outs).

## 6. Test the whole loop in test mode

- [ ] Sign up as a cleaner and finish Stripe Express onboarding (test data). The profile should
      show payouts ready. That proves the Connect webhook works.
- [ ] Sign up as a customer, book that cleaner, complete the job, pay with `4242 4242 4242 4242`.
- [ ] Stripe dashboard: one payment, application fee on the platform, transfer to the cleaner.
- [ ] Refund it from the admin console. The transfer **and** the fee should both be reversed.
- [ ] Leave a tip and subscribe to STR Pro once each.
- [ ] Get a text and an email notification; reply STOP to the text.

## 7. Go live (you)

1. Finish Stripe account activation under the LINX entity, with tax reporting on (step 1.2).
2. Replace the test values with live ones: `sk_live_…`, live Price IDs, and live webhook
   endpoints and secrets.
3. Re-run the deploy script.
4. Map your domain: Cloud Run → `linx-api` → Integrations/Custom domains (or Firebase Hosting).
   Re-run with `APP_URL=https://yourdomain.com` so Stripe sends people back to the right place.
5. Add the domain to Firebase **Authentication → Settings → Authorized domains**, or sign-in
   will fail there.

## Later

- Move LINX to its own Firebase project. Today, sign-in accounts are shared with Turn Board
  and Kestrel in `northern-dialect-p8spf`.
- Rules emulator tests need Java + `firebase emulators:exec`; CI runs them
  (`.github/workflows/phase25-verification.yml`).
