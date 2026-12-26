# CleanLinxMarket journey and release audit

## Findings addressed

| Journey | Finding | Change |
|---|---|---|
| First visit | Claiming a job sounded immediate, before verification. | Use “Find cleaning jobs” and explain the service area, rate and ID check before Google signup. |
| Google sign-in | An unknown account could stay on the sign-in tab. Closing a popup could launch another sign-in. | Switch to signup when required, honor cancellation and guard terms on retry. Preserve existing profile settings when returning through signup. |
| Home and rental | Signup always sent residential while first-property setup always defaulted to Airbnb. | Offer separate home, vacation rental and cleaner choices. Use the saved owner preference on setup. Both owner paths retain the customer account role. |
| Property changes | A prior address, access notes or cleaner could carry into manual entry. | Clear sensitive details and previous assignments. Confirm before discarding job photos or notes. Keep a direct request private if no replacement is selected. |
| Cleaner setup | Entering the same town twice and an unclear rate limit added friction. | Offer a home town shortcut, associate labels with form controls and show the allowed hourly range. |
| Admin | Refresh missed the traffic panel. Loading and errors resembled zero traffic. Active jobs stopped counting at 300. | Refresh traffic with the dashboard, show loading and unavailable states, compare signup events by role and aggregate open, pending and active work across jobs. |

## Reading the dashboard

Landing views count page loads. A path pick records the entry action, while starts reflect the choice submitted to Google. People can change paths, retry, decline analytics or return through signup. Ratios are event comparisons and can exceed 100%. Use actual account records for membership. Earlier records retain the previous residential default.

Account, property and completed-job metrics still use bounded queries of up to 300 records each. Job value includes unpaid completed work. Reconcile money against Stripe. Use server-side aggregate reporting before treating these figures as lifetime totals.

## Verification and remaining work

The local checks cover TypeScript, production bundles, mobile Chromium signup choices, marketplace lifecycle and role restrictions, Firestore rules and a seeded dashboard count test. The CI workflow runs test files serially with emulated Firestore to keep test data separate from production.

Live Google authentication, mobile Safari, real ID uploads, payment settlement, delivery of alerts and Railway rollout still need environment-specific verification. The app uses Google authentication. Confirm the Railway domain is authorized by Firebase. Verify the deployed commit and inspect both the HTTP response and db.reachable on /api/health. The endpoint can return HTTP 200 while Firestore is unavailable.

The production build warns about large Firebase and workspace chunks. Profile authenticated navigation on a slow connection before splitting more code. Test keyboard and screen reader workflows with real users before claiming accessibility conformance.

## Owner posting workflow

Owners choose home cleaning or rental turnover at signup. Setup collects the address and dimensions once, then opens the first job for review. Rental owners can choose checkout sync instead. With multiple properties, select a property before publishing. Private access details are separate from the job description.

- **My Jobs** opens the job list. A new manual post defaults to the open board. The secondary assignment option targets an existing cleaner. Direct requests, offers, instant bookings and backup requests use email only for external delivery and retain in-app notices. The recipient's preferences and Resend configuration control delivery. Nearby open-job notifications and other lifecycle alerts retain their existing settings.
- **Active Schedule** lists properties and repeating plans. Weekly, every-other-week and monthly plans require the owner to post the next visit. Review the price and date first. Checkout sync is automatic for enabled calendars. The scheduled sweep looks ahead 60 days. Previewing a feed does not enable posting. Newly saved private sync rules keep requests private when the preferred cleaner is unavailable. Older feeds retain their existing public fallback until their settings are saved again.
- **Cleaner Chat** keeps unsent text by job. Insert requirements or up to eight active assignments for the same property and cleaner, review, then send. This is a snapshot. Use Google Calendar sharing for a calendar view.
- **Save draft** keeps one private form per owner in the server-managed Firestore collection ownerWorkflows. Photos need to be attached again. Drafts never enter the job feed. Publishing a resumed draft clears its form and records the published job ID. Cadence and iCal preferences are keyed by property. The existing booking and job status values continue to govern publication, acceptance and payment.

The Railway deployment requires the existing Firebase Admin credentials and Resend configuration. No client access to the new collection is needed. Check production delivery using a consenting test cleaner before relying on email. Firestore emulator tests use synthetic records and mock provider calls.
