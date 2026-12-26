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
