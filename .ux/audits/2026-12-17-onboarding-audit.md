# LINX Onboarding & First-Run Audit — 2026-12-17

Auditor: Vigil (evaluation + fortification + inclusion)
Method: I read the code in `src/` (App, LandingOverview, AuthModal, WorkspaceShell, CockpitBentoStrip, PropertiesCalendarView, CleanerProfileView, AirbnbIcalSyncModal, AuthContext, linxFirestore, index.css, index.html, ThemeContext), `firestore.rules`, and `tests/`. I did not click through the live site and did not test with a screen reader. Contrast notes are estimates from token values and still need checking in a browser.
Measured against: the approved direction (no demo, 2-path homepage, 3-step sign-up, getting-started checklist, 2 fonts).

```
UX Health Score: 44 / 100
Anti-Pattern Verdict: Minor. Nothing looks deliberately manipulative, but 3 problems misrepresent things to real users (P0-2, P1-4, P1-5).
```

---

## 1. Every entry point into demo/sample data

**Root cause:** `App.tsx:99-103`. When nobody is signed in, `handleOpenPersona` sets `inWorkspace=true`, and then `WorkspaceShell.tsx:231` sets `isSandbox = !user`. Any call to `onOpenPersona` while signed out therefore opens the demo.
**One-line central fix:** at `App.tsx:182`, render `WorkspaceShell` only when `user && userAccount`. That closes every path below, including #18.

| # | Location | Label / trigger | Should do instead |
|---|---|---|---|
| 1 | LandingOverview.tsx:113 | Nav "Find a Cleaner" → `('residential','cleaners')` | `onOpenAuthModal('signup','residential')` (host path) |
| 2 | LandingOverview.tsx:120 | Nav "Browse Jobs" → `('cleaner')` | `onOpenAuthModal('signup','cleaner')`, or remove it (nav keeps How it works / Pricing / Sign in) |
| 3 | LandingOverview.tsx:292 | Hero "Find a Cleaner" | Host path: "I need a cleaner" → sign-up |
| 4 | LandingOverview.tsx:300 | Hero "Find Cleaning Jobs" | Cleaner path: "I'm a cleaner" → sign-up |
| 5 | LandingOverview.tsx:344 | Decision card "I need cleaning" | Merge with #3. This card is now the single 2-path chooser |
| 6 | LandingOverview.tsx:369 | Decision card "I'm a cleaner" | Merge with #4 |
| 7 | LandingOverview.tsx:336 | Copy: "Explore interactive sample workspaces right away—no sign-in required." | Delete. Replace with something like "Takes about 2 minutes. Sign up with Google." |
| 8 | LandingOverview.tsx:475 | "Get a quote →" `('residential','post_job')` | Host sign-up |
| 9 | LandingOverview.tsx:509 | "Open board →" | Cleaner sign-up |
| 10 | LandingOverview.tsx:584 | "Airbnb & iCal Turnovers" `('str_host','ical_sync')` | Remove, or link to host sign-up |
| 11 | LandingOverview.tsx:658 | Pricing "Book a Home Clean" | Host sign-up |
| 12 | LandingOverview.tsx:698 | Pricing "Set Up Rental Sync" | Host sign-up |
| 13 | LandingOverview.tsx:735 | Pricing "Browse Open Jobs" | Cleaner sign-up |
| 14 | LandingOverview.tsx:756 | Footer "Need Cleaning" | Host sign-up |
| 15 | LandingOverview.tsx:763 | Footer "Short-Term Rentals" | Host sign-up (or remove) |
| 16 | LandingOverview.tsx:770 | Footer "Cleaners" | Cleaner sign-up |
| 17 | AuthModal.tsx:461-479 → App.tsx:220-223 | Sign-in tab "Want to look around first? Open Interactive Preview →" (`onTryDemo`) | Delete the block, the `onTryDemo` prop (AuthModal.tsx:41,80) and the App handler |
| 18 | WorkspaceShell.tsx:2912 and :4569 (AccountRoleModal `onSignOut`) | **Signing out drops the user into the demo**: `inWorkspace` stays true and `user` becomes null | After logout call `onReturnHome()`. Also apply the central fix so an expired session lands on the homepage |
| 19 | WorkspaceShell.tsx:2704-2733, 2878-2887, 2926-2962 | Sandbox chrome: Customer/Cleaner toggle, "Sign In" button that actually opens **signup** mode (2882), "Sample preview mode" strip with "Reset demo" | Remove along with the sandbox |

**Signed-in side effect to fix at the same time:** App.tsx:95-97. A signed-in short-term-rental host who clicks any "residential" link on the landing page (#1, 5, 8, 11, 14) gets their `hostType` permanently changed through `setHostType`. Signed-in landing links should open the workspace only and never change account state.

### Demo-style artifacts that real signed-in users see (not gated by `isSandbox`)
| Sev | Location | Issue |
|---|---|---|
| **P0** | AirbnbIcalSyncModal.tsx:115-117, 138, 177-182, 290-313 | The modal pre-fills `generateSampleAirbnbIcs()` fake reservations, **auto-selects all of them**, and "Save & Import" posts them as **real turnover jobs** to the marketplace. It also pre-fills a made-up URL `airbnb.com/calendar/ical/{propertyId}.ics` (131, 203-207) that can be saved as the real feed. Line 128 `icalConnected \|\| true` always turns auto-sync on. Start with the input empty. |
| P1 | PropertiesCalendarView.tsx:445-450, 1510 | Same pattern in the inline sync panel: sample ICS pre-loaded and parsed. |
| P1 | WorkspaceShell.tsx:713; SmsNotificationCenter.tsx:66, 343, 360, 409-432 | Real accounts see a "Simulated SMS" inbox and toast. History is built from real jobs, and "Simulate On My Way" buttons are shown. Twilio is now verified, so homeowners will reasonably think they are getting real texts. Either wire it to real delivery or hide it until it is real. |
| P2 | JobPhotoGallery.tsx:254-265; RoomPhotoAttachmentEditor.tsx:145-180 | "Use sample room photo" lets real users attach stock photos to real jobs and checklists. |

---

## 2. Current sign-up and first-run flow

### Host (Customer), as it works today
1. **Landing** "Get Started" (LandingOverview.tsx:163) → `handleOpenAuthModal('signup','residential')` (App.tsx:61-70). The footer "Create Account" (806) passes no role, so it falls back to `selectedPersona`, which defaults to `'str_host'` (App.tsx:40).
2. **AuthModal signup tab** (AuthModal.tsx:268-427):
   - Header copy: "Choose Customer or Cleaner to keep account permissions cleanly separated." (193)
   - Role cards with pricing jargon (44-66, rendered 275-315): "Manage multiple properties · $0/mo home ($6/booking) · Optional $19/mo STR sync"
   - Optional name field (318-331), terms checkbox (349-397), "Continue with Google" (399-421), and a footnote about "marketplace permissions" (423-426)
   - **The user never chooses home vs rental.** `buildSignUpOptions` (129-140) derives `hostType` silently from the entry point: `'residential'` only if they came in through `'residential'`, otherwise `'str_host'`.
3. `signUpWithGoogle` (AuthContext.tsx:268-299) → Google popup → `verifyAuthenticatedSession` → `loadUserRecords` → `ensureUserAccount` (linxFirestore.ts:97-149) writes `users/{uid}`.
4. `handleSignUpSubmit` (App.tsx:107-117) → WorkspaceShell → `hostTab='jobs'` (WorkspaceShell.tsx:395-400) → full dashboard (3627-3982). **Nothing asks for a property.**

### Cleaner, as it works today
1-2. Same as the host flow. Picking "Cleaner" adds a "Home city" select (AuthModal.tsx:333-346) and the Contractor Agreement link (377-388).
3. `loadUserRecords` (AuthContext.tsx:177-199) **creates a public cleaner profile with made-up details**: `yearsExperience: 2`, `bringsSupplies: true`, `hourlyGuide: 48`, a canned bio ("consistent, reliable cleans"), default hours, and `marketplaceActive: true`. Hosts can see the new cleaner straight away, with claims the cleaner never made.
4. The cleaner lands on the Open Board (WorkspaceShell.tsx:2967+) with `CleanerCockpitBento`. On an empty marketplace the empty state says "No open jobs match your current filter… Widen your filters" (3229-3234), which wrongly suggests the filters are the problem.

### Hidden third path: "Sign In" with a new Google account
`signInWithGoogle` (AuthContext.tsx:301-334) → `ensureUserAccount` with no defaults → silently creates a **customer / str_host account with no `termsAcceptedAt`** (linxFirestore.ts:116-143). The role is locked after that (firestore.rules:281). A cleaner who clicks "Sign In" is stuck as a customer. **P1.**

### Where the approved 3-step flow hooks in
| Step | Hook point | Notes |
|---|---|---|
| 1. Pick path | LandingOverview 2-path cards → `onOpenAuthModal('signup', 'residential' \| 'cleaner')` | AuthModal: when a role is passed in, skip `ROLE_OPTIONS` (275-315) and show a one-line "Signing up as a host · change". Remove the pricing `meta` lines (56, 63). |
| 2. Continue with Google | Keep `signUpWithGoogle` unchanged | Keep consent here: `ensureUserAccount` writes `termsAcceptedAt` at create time, and the rules (firestore.rules:101-105, 284-286) don't allow adding it later from the client. Shorten it to one line under the Google button. Drop the optional name field (Google name is used; it can be edited in Account). Make the Sign In tab refuse to create accounts and send new users to step 1 (AuthContext.tsx:301-334 / linxFirestore.ts:116). |
| 3. One setup screen | New `OnboardingSetup` component rendered by App between `handleSignUpSubmit` (App.tsx:107-117) and `WorkspaceShell` | **Host, reuse:** the add-property form in PropertiesCalendarView.tsx:688-905 plus `handleAddProperty` 400-439. Extract it into a shared `PropertyForm`. Its "Property mode" select (724-740) is where home vs rental should be decided; then call `setHostType` (AuthContext.tsx:453) instead of guessing in AuthModal:130. `createProperty(hostId, payload)` from services already does the saving. **Cleaner, reuse:** fields from CleanerProfileView.tsx: home town (~422), rate `hourlyGuide` (~452), service-town chips (593-620), `serviceRadiusMiles`. Save through `saveCleanerProfile` (CleanerProfileView.tsx:268-290). Replace the made-up auto-profile at AuthContext.tsx:177-199 with one that starts `marketplaceActive: false` and has no invented fields. Setup turns it on. |
| Gate | Work out "needs setup" from existing data: host with 0 properties and 0 jobs; cleaner with `marketplaceActive === false` or no rate set | Avoid adding an `onboardingCompletedAt` field. That would mean editing three `hasOnly` lists in firestore.rules (101, 112, 284) plus the rules tests. |
| Checklist | Replace `HostCockpitBento` / `CleanerCockpitBento` (WorkspaceShell.tsx:3668-3731 / 2969-3001) while the checklist is incomplete | Host: Add a property ✓ → Post your first clean → (STR only) Connect your calendar. Cleaner: Set area & rate ✓ → Confirm weekly hours → Add payout account (StripeBillingPanel) → Claim a job. Show the cockpit once the first job exists. |

**Known gaps in the reusable pieces:**
- `handleAddProperty` has no `catch` (PropertiesCalendarView.tsx:403-438). A failed save shows no error and the form just stays open. Fix this before reusing it in setup.
- Street address is required (402). Decide whether setup asks for it now or at first booking. Route that decision to Wren.
- If beds, baths, sqft or price are blank, the form silently fills in 2/1/1200/185 (412-417), and the user never sees those values.

---

## 3. Typography

### Font families loaded (index.html:15, one Google Fonts request)
| Family | Role today | Where it is used |
|---|---|---|
| **Urbanist** 400-700 | Display font in the default preset `clean-spatial` (index.css:35) | All `h1-h4`, `.font-display`, `.linx-hero-title`, `.linx-wordmark`, `.linx-kpi` (index.css:246-340) |
| **Plus Jakarta Sans** 400-700 | Body font in the default preset (index.css:36); display font in `swiss-future` (44) | `html` (224), all body text, inputs, Google Maps info windows (267), `.gsi-material-button` (373) |
| **IBM Plex Mono** 400-600 | `--font-mono` in every preset (37, 46, 55) | **299 `font-mono` uses in 32 files**: eyebrows ("THE CLEANING MARKETPLACE", LandingOverview:255, 453, 466, 551, 618), prices, dates, counts, chart ticks (CleanerEarningsCharts:514, 592, 724) |
| DM Sans 400-600 | Body font, only in the non-default presets `swiss-future` and `precision-tech` (45, 54) | Only after a user changes the typography preset in ThemeCustomizer |
| IBM Plex Sans 400-600 | Display font, only in `precision-tech` (53) | Same as above |

The extra fonts exist because users can pick a font preset: `TYPOGRAPHY_PRESETS` (ThemeContext.tsx:38-57), the picker in ThemeCustomizer.tsx:~200-260 (shown in both the landing and workspace headers, LandingOverview:140 and WorkspaceShell:2821), and the boot script `validTypos` (index.html:21-31).

### Recommendation: keep Urbanist (headings) and Plus Jakarta Sans (body)
- This is the current default look, so the brand doesn't change. Urbanist's geometric shapes carry the "Cleaning, connected." hero, and Jakarta reads well at small sizes.
- Drop DM Sans, IBM Plex Sans and IBM Plex Mono. Remove the typography presets and the picker (keep color themes if wanted). Simplify the index.html script and `[data-typography]` blocks (index.css:32-59).
- Point `--font-mono` at the body font and keep `font-variant-numeric: tabular-nums` (index.css:255-258), so the 299 `font-mono` classes keep aligned digits without a third family. **Assumption to verify:** that Plus Jakarta Sans supports `tnum`. If it doesn't, numbers in tables will shift slightly. Check in a browser before you commit to this.
- Replace mono uppercase eyebrows with body font at 12px semibold with letter-spacing. Monospace eyebrows are a big part of the "technical tool" feel that makes the homepage harder to read.

### Ad-hoc font sizes that break the scale (276 occurrences in 35 files)
| Value | Count | Examples | Map to |
|---|---|---|---|
| `text-[11px]` | ~230 | AuthModal:302, 393, 423; LandingOverview:190, 466, 500, 635, 675, 712; CockpitBentoStrip:360, 374, 425, 429, 666; WorkspaceShell:3388, 4407, 4472, 4475, 4811 | `text-xs` (12px) |
| `text-[10px]` | ~30 | CockpitBentoStrip:676; WorkspaceShell:4842 (mobile tab labels); AuthFeedbackAlert:115-263; MessagingDrawer:547, 551, 779 | `text-xs`. 10px is below a readable minimum |
| `text-[9px]` | 1 | InsuranceBondingBadge.tsx:83 | `text-xs` |
| `text-[13px]` | 4 | LandingOverview:354, 379; LegalDocumentsModal:79; MessagingDrawer:791 | `text-sm` |
| `text-[15px]` | 6 | LandingOverview:274, 401, 413, 425, 437, 564 | `text-base` |
| `text-[1.15rem]` | 1 | LandingOverview:270 | `text-lg` |
| `text-[1.75rem]` | 1 | LandingOverview:331 | `text-2xl`/`3xl` |
| `text-[44px]`, `text-[38px]` | 2 | CockpitBentoStrip:169, 517 | one KPI token, e.g. `text-4xl` |
| `text-[clamp(...)]` | 2 | LandingOverview:264 (hero), 560 (second hero-sized H2) | keep one display size, for the hero only |

**Proposed scale (6 steps):** 12 / 14 / 16 / 20 / 30 / 48-72 (hero). Body copy should be at least 16px on the landing page. **Most landing body copy today is `text-xs` (12px)**: LandingOverview:335, 355, 380, 404, 416, 428, 440, 489, 523, 645-653, 685-693, 722-730. That hurts readability, especially for the older users noted in the Inclusion section.

---

## 4. Layout and visual clutter (severity-ranked)

### P0: blocks core tasks or causes harm
- **P0-1. Every path a visitor tries leads into the demo** (Section 1, #1-17). Visitors don't see a way to sign up as a host or cleaner. "Get Started" is the only real door, and it asks for the role again.
- **P0-2. Sample iCal reservations are auto-selected and importable as real jobs** (AirbnbIcalSyncModal.tsx:115-117, 177-182, 290-313). This can post fake turnovers that real cleaners might claim.
- **P0-3. Signing out drops the user into the fake demo** (WorkspaceShell.tsx:2912, 4569). They see someone else's ("Alex Morgan", sandboxData.ts:16) bookings straight after signing out.

### P1: major usability or trust issue
- **P1-1. The same host/cleaner choice appears three times with three different labels** in one viewport: nav "Find a Cleaner / Browse Jobs" (113-124), hero "Find a Cleaner / Find Cleaning Jobs" (290-304), card "I need cleaning / I'm a cleaner" (342-389). Keep one chooser, the card, and make the hero a single sentence plus that chooser.
- **P1-2. The hero stacks 4 lines that compete with each other** (LandingOverview:255-276): eyebrow "The Cleaning Marketplace", H1 "Cleaning, connected.", subline "Find cleaning. Find work. Connect directly.", then a 30-word paragraph. Keep the H1 and one plain sentence.
- **P1-3. Four pricing models with jargon appear before sign-up**: $6/booking, $19/property/mo, a "Home Pass" monthly price hidden in a bullet (648), and 10% (LandingOverview:613-742; AuthModal:56, 63; PropertiesCalendarView:649-680, 730-738). For the sign-up decision, cut it to one line per path ("Hosts pay $6 per booking" / "Cleaners keep 90%"). Move the rest to a pricing section and keep it out of forms.
- **P1-4. New cleaners are published with made-up profile claims** (AuthContext.tsx:181-197). This misleads hosts. Fix it as part of the setup screen.
- **P1-5. The simulated SMS UI is shown to real accounts** (Section 1 table).
- **P1-6. On first run the host dashboard shows about 15 actions before any property exists** (WorkspaceShell.tsx:3627-3982, CockpitBentoStrip.tsx:136-452), top to bottom:
  1. Header: 4 nav pills, theme picker, Chat, **Post Clean #1**, avatar, sign out (2737-2921)
  2. Focal card: "0 upcoming", **Post Clean #2** (177-184), then 6 chips: STR gets Auto-Schedule / Airbnb & iCal / Quote Calculator / Google Cal / SMS / **Chat #2** (209-317); residential gets Properties & Codes in place of Auto-Schedule
  3. 7-day grid of empty "—" tiles (341-389)
  4. "Calendar sync not connected · Connect calendar →" (392-449). This is **also shown to residential hosts**, because `onOpenIcalSync` is always passed (WorkspaceShell:3710, CockpitBentoStrip:220)
  5. Instant Quote Calculator (WorkspaceShell:3734-3747)
  6. Empty "Book Again" card (3750-3770)
  7. H1 "Scheduled Cleans" plus 3 filter tabs (3772-3797)
  8. Empty state with **Post a Clean #3** and Sync Airbnb Calendar (3806-3834)

  "Add a property" doesn't appear anywhere on this screen. "Auto-Schedule Turnover" with no properties sets `'__first__'` (3716), which PropertiesCalendarView never handles (193-209), so the button silently does nothing.
- **P1-7. New-account "Sign In" creates a locked customer account with no consent recorded** (Section 2).
- **P1-8. The cleaner first run is a cockpit of zeros**: "$0.00 Net payouts YTD", "0 open · 0 hired · 10% fee", 5 chips (CockpitBentoStrip:499-617), a header "Screening" button (WorkspaceShell:2839-2862), "Match my hours" on by default (302), and an empty state that blames the filters (3229-3234).

### P2: minor usability issue
- P2-1. The landing header includes a theme and typography picker for visitors (LandingOverview:140). Remove it from the landing page.
- P2-2. The landing page has a second hero-sized headline, "A marketplace built for you." (LandingOverview:560), at clamp 2.15-3.25rem. It competes with the H1. Reduce it to `text-3xl`, or cut the "community" section.
- P2-3. The value pillars and how-it-works copy use jargon ("locked door codes", "iCal", "release payout", "year-end payout logs", "fixed price or compare quotes") in 12px text (38-72, 395-445).
- P2-4. Heading order on the dashboard: `h2 "Next 7 days"` (CockpitBentoStrip:325) renders before the page `h1 "Scheduled Cleans"` (WorkspaceShell:3773). The same happens for the cleaner with "This week" (622) before "Open Jobs" (3004). Screen-reader users get the page title after the widgets.
- P2-5. Mobile hero contrast risk: below `lg` the photo spans full width (LandingOverview:225), and the gradient veil is only 14% opaque at 72% (238), so `text-ink-secondary` paragraph text may sit on the photo. Verify at 375px.
- P2-6. The sandbox header button says "Sign In" but opens **sign-up** (WorkspaceShell:2882). This goes away with the sandbox.
- P2-7. Signed-in landing links change `hostType` as a side effect (App.tsx:95-97).
- P2-8. Mobile tab labels are 10px (WorkspaceShell:4842), and the sync chips are about 28px tall (`py-1.5 text-xs`, CockpitBentoStrip:214 etc.). That passes the 24px minimum but is under the 44px recommendation.

### P3: cosmetic
- P3-1. Many hard-coded hex colours bypass the theme tokens (`#7DD3FC`, `#FB923C`, `#EA580C`, `#059669`: LandingOverview:674-699, CockpitBentoStrip throughout, WorkspaceShell:2833-2848, 3858-3935).
- P3-2. The cleaner side uses emerald and the host side uses blue on the landing page (500, 518, 709-730). That's fine if it's intentional, but it adds a second accent to a page that is already busy.
- P3-3. Button text sizes vary: header CTAs are `text-xs` (145, 156, 164), the hero CTA is `text-sm` (293), and pricing CTAs are `text-xs` (659).

---

## 5. What breaks if demo data is removed

| Dependency | Location | Impact if the sandbox is removed | Action |
|---|---|---|---|
| `FEATURED_MAINE_CLEANERS` | WorkspaceShell.tsx:82, 795-805 (`allCleaners`) | Only read inside `if (isSandbox)`. Signed-in users already get Firestore cleaners only (806-811). **Nothing breaks for real users.** | Delete the branch and import |
| `SEEDED_VERIFIED_REVIEWS` | WorkspaceShell.tsx:82, 817-821; sandboxData.ts:12, 1003 | Sandbox only | Delete |
| `PREVIEW_MAINE_JOBS` | maineSeed.ts:324 | **Not imported anywhere.** Already dead code | Delete |
| `PREVIEW_JOB_PHOTOS` | JobDetailPanel.tsx:70, 365-366 | Used only for `job.isPreviewOnly` jobs. No live data source sets that flag (sandboxData doesn't either) | Delete the import and branch. The `isPreviewOnly` guards (JobDetailPanel:287-2026, MessagingDrawer:205, PostJobTipPanel:82, jobMessaging.ts:92) are harmless and can be removed later |
| `createInitialSandboxState`, `SANDBOX_UID`, `SANDBOX_USER_NAME`, `SandboxState` | WorkspaceShell.tsx:84-88, 235-248, 241, 367, 440-444 | About 60 `isSandbox` branches: data selectors 513-549, SMS 705, messaging 878-911, favorites 1227-1232, property mutations 1281-1384, job mutations 1385-1880, create flows 2035-2650, rendering 2704-2962, and the `sandboxActions` / `onSandbox*` props at 3425, 3555, 3574-3597, 3973, 3992, 4518, 4618, 4681, 4687 | Remove systematically. `uid`/`displayName` (440-443) must stop falling back to sandbox values. With the central App guard in place, `user` is always set |
| `SandboxPropertyActions` / `sandboxActions` | PropertiesCalendarView.tsx:55-90, 387-422 | Optional prop. Removing it leaves the real paths (`createProperty`, `updatePropertyDefaultPrice`) | Remove the prop |
| `SandboxJobActions` | JobDetailPanel.tsx:101 and its many `sandboxActions` branches | Same, the prop is optional | Remove |
| `onSandboxSaveProfile` / `onSandboxConfirmHours` | CleanerProfileView.tsx:41, 200, 234-266 | Optional. The real path is `saveCleanerProfile` | Remove |
| `isSandbox` props | MessagingDrawer (`isSandbox`), JobAccessSecurityModal/other modals at WorkspaceShell:4618, 4681, 4687 | Will be constant `false` | Remove the prop |
| `isSignedIn={!isSandbox}` | WorkspaceShell:3615, 4500, 4544, 4656; AirbnbIcalSyncModal `isSignedIn` (39, 69, 218, 240) | Always true. The browser-fetch CORS fallback (AirbnbIcalSyncModal:229-251) becomes dead code | Simplify |
| **Tests** | tests/phase0-phase1-verification.test.ts:943-944 assert by regex that `if (isSandbox) { … FEATURED_MAINE_CLEANERS … }` exists | **These will fail** once the sandbox is removed | Change them to assert that `FEATURED_MAINE_CLEANERS` and `SEEDED_VERIFIED_REVIEWS` are **absent** from WORKSPACE_SRC. Lines 941-942 ("Load Sample") still pass |
| Still needed from maineSeed | `ASSETS` (LandingOverview:12, CleanerProfileView:21, jobPhotos.ts:1), `DEFAULT_WEEKLY_AVAILABILITY` (AuthContext:28, CleanerProfileView:21) | Real users depend on these | **Keep.** Move them to `src/data/assets.ts` and `src/data/defaults.ts` so `maineSeed.ts` can be deleted |
| Server | `server/**` | No references to seed or sandbox data | None |

---

## Heuristic scores (0 = no issue, 4 = catastrophic)
| | Score | Key evidence |
|---|---|---|
| H1 Visibility of system status | 2 | Simulated SMS shown as if real; empty states blame filters |
| H2 Match with real world | 3 | "Customer", "STR sync", "iCal", "platform fee" in the sign-up decision |
| H3 User control & freedom | 3 | Sign-out lands in the demo; role locked after an accidental "Sign In" |
| H4 Consistency & standards | 3 | Same choice under 3 labels; "Sign In" button opens sign-up; 5 fonts and 276 ad-hoc sizes |
| H5 Error prevention | 4 | Sample iCal events pre-selected for real import; made-up cleaner profile published |
| H6 Recognition over recall | 1 | Mostly fine |
| H7 Flexibility & efficiency | 1 | Power tools exist; they just shouldn't be shown first |
| H8 Aesthetic & minimalist | 3 | About 15 first-run actions, 3 "Post Clean" buttons, 4 hero lines |
| H9 Error recovery | 2 | `handleAddProperty` has no error handling |
| H10 Help & documentation | 2 | No guidance on what to do first |

## Cognitive walkthrough: "New host books first clean"
| Step | Result | Why |
|---|---|---|
| Land and choose a path | **Failure** | Q2/Q3: the hero CTA "Find a Cleaner" looks like sign-up but opens the demo |
| Realise it's a demo and find sign-up | Hesitation | Q4: the 12px strip "Sample preview mode" (2930) is easy to miss |
| Sign up | Hesitation | Q3: "Customer" role and pricing meta; home vs rental chosen silently |
| First dashboard | **Failure** | Q1/Q2: nothing says "add your property first"; 15 equal-weight actions |
| Post a clean | Pass | Post Clean works without a property (PostJobModal ad-hoc fields) |

## Positive findings (keep these)
- Signed-in users are already isolated from sample cleaners and reviews (WorkspaceShell.tsx:791-824), and a test protects that.
- Auth error handling is thorough: rate-limit countdown and retry/sign-out recovery (AuthModal.tsx:95-127, 248-266).
- Address and door code are hidden until a cleaner is hired, and the form says so in plain words (PropertiesCalendarView:746, 765, 433-434). That's a good trust pattern; keep it in the setup screen.
- The add-property form's live price estimate with "Use $X as default pay" (838-867) is the right kind of help at the right moment. Reuse it in setup.
- The role-migration gate (App.tsx:157-178) is solid and covered by tests.
- Theme tokens (index.css:4-30) make the typography and colour cleanup a token change rather than a rewrite.

## Recommended actions by owner
**Implementation (next build pass)**
1. App.tsx:182 central guard; logout → `onReturnHome` (P0-1, P0-3).
2. AirbnbIcalSyncModal / PropertiesCalendarView: empty iCal input, no made-up URL, auto-sync defaults off (P0-2).
3. Re-point all 16 landing/AuthModal entry points to `onOpenAuthModal('signup', role)`; delete `onTryDemo`.
4. Remove the sandbox (Section 5 table); update tests 943-944.
5. Fonts: drop 3 families and the preset picker; remap `--font-mono`; normalise ad-hoc sizes.

**Wren (flow, content, IA)**
- Design the 2-path hero (one chooser), the trimmed AuthModal, the single setup screen, and the getting-started checklist that replaces the cockpits until the first job.
- Rewrite pricing as one line per path; remove jargon from the landing copy.
- Decide: is street address required at setup or at first booking?

**Vigil (follow-up)**
- Write the state inventory for the setup screen and checklist (empty, error, partial-save, network loss).
- After the rebuild, check contrast in a browser (mobile hero, the focal card's `text-zinc-400` on `--linx-focal`), and run keyboard and screen-reader passes.

**Open questions**
- Should the simulated SMS UI be hidden, or wired to Twilio now that it's verified?
- What happens to existing live cleaners who already have the auto-generated bio and `yearsExperience: 2`? A one-time prompt to confirm their profile is recommended.

Not evaluated: live site behaviour, real Google sign-in timing, Stripe onboarding, the admin console, dark themes.
