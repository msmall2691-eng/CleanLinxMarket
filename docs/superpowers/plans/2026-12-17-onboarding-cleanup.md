# LINX Onboarding Cleanup Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Real visitors never see demo data; sign-up is pick a path → Google → one setup screen; new accounts get a short checklist; the site uses two fonts and one type scale.

**Architecture:** Gate `WorkspaceShell` behind a signed-in account in `App.tsx`, delete demo/sandbox code paths, add a pure `src/lib/onboarding.ts` that decides which first-run screen a signed-in user sees, and add three small components (host setup, cleaner setup, checklist) that reuse existing save functions. Typography is a token change in `index.css`/`index.html` plus a mechanical replacement of one-off font sizes.

**Tech Stack:** React 19 + Vite + Tailwind v4, Firebase Auth/Firestore client, `node:test` via `npx tsx --test`.

**Spec:** `docs/superpowers/specs/2026-12-17-onboarding-cleanup-design.md`
**Audit (line-level findings this plan relies on):** `.ux/audits/2026-12-17-onboarding-audit.md`

## Global Constraints

- No logged-out visitor ever sees fake bookings, fake cleaners, fake reviews or a fake account ("Alex Morgan").
- Sign-up is at most three steps: path → Continue with Google (with the Terms/Privacy checkbox) → one setup screen.
- Fonts: Urbanist (headings) and Plus Jakarta Sans (body) only. Type scale: 12 / 14 / 16 / 20 / 30 px plus the hero headline.
- No changes to Stripe, Twilio, pricing, `firestore.rules` fields, or the `/legal/*` pages and SMS opt-in wording.
- Keep existing colours and logo. Keep `ASSETS` and `DEFAULT_WEEKLY_AVAILABILITY` (real screens use them).
- `npm run lint` and `npm run build` must pass; all existing suites stay green except the known pre-existing failure in `tests/phase25-backend.test.ts` (1 fail at baseline, not ours to fix).
- New tests live in `tests/onboarding-cleanup.test.ts`, run with `npx tsx --test tests/onboarding-cleanup.test.ts`, same source-scan + pure-function style as `tests/phase0-phase1-verification.test.ts`.

## Review Focus

1. A signed-in user signs out → they land on the homepage, not a workspace (Task 1 test `sign-out returns home`).
2. A brand-new Google account clicks **Sign In** instead of Create account → they get the path choice, not a silent customer account (Task 4 test `unknown account on sign-in is asked for a path`).
3. A host saves the setup screen and the save fails (offline) → an error message shows and they stay on the screen (Task 5 test `host setup shows save errors`).
4. An existing host who already has properties/jobs signs in → no setup screen, no checklist; dashboard as before (Task 5 `getOnboardingStep` cases).
5. A host opens Airbnb import with an empty calendar box → nothing is pre-filled or pre-selected and no jobs are created (Task 3 tests).

---

### Task 1: Close every path into the demo

**Files:**
- Modify: `src/App.tsx` (guard at ~:182; `handleOpenPersona` ~:81-105; remove `onTryDemo` ~:220)
- Modify: `src/components/LandingOverview.tsx` (15 CTAs listed in audit §1)
- Modify: `src/components/AuthModal.tsx` (remove "Open Interactive Preview", ~:461-479, and `onTryDemo` prop)
- Modify: `src/components/WorkspaceShell.tsx` (sign-out buttons ~:2912, ~:4569 call `onReturnHome()` after logout)
- Test: `tests/onboarding-cleanup.test.ts`

**Interfaces:**
- Produces: `WorkspaceShell` is only rendered when `user && userAccount`. Homepage CTAs call `onOpenAuthModal('signup', 'residential' | 'cleaner')`; signed-in CTAs still call `onOpenPersona`. `handleOpenPersona` no longer calls `setHostType` (audit: App.tsx:95-97 silently switched rental hosts to residential).

- [ ] **Step 1: Write failing tests** `demo is unreachable when signed out` (APP_SRC matches `/inWorkspace && user && userAccount/`; does not include `onTryDemo`; LANDING_SRC has no `onOpenPersona(` outside an `isSignedIn ?` branch — assert count of `onOpenPersona(` ≤ 2), `auth modal has no preview link` (AUTH_MODAL_SRC excludes `Interactive Preview`), `sign-out returns home` (WORKSPACE_SRC: each `logout()` call is followed within 120 chars by `onReturnHome()`), `opening a persona never changes host type` (APP_SRC `handleOpenPersona` body excludes `setHostType`).
- [ ] **Step 2:** `npx tsx --test tests/onboarding-cleanup.test.ts` → the four tests FAIL.
- [ ] **Step 3:** Make the edits above. Homepage nav "Find a Cleaner"/"Browse Jobs" become "I need a cleaner"/"I'm a cleaner" opening sign-up with the matching role.
- [ ] **Step 4:** Tests PASS; `npm run lint` clean.
- [ ] **Step 5:** Commit `Close every path into demo mode`.

### Task 2: Delete demo data and sandbox branches

**Files:**
- Modify: `src/components/WorkspaceShell.tsx` (`isSandbox` at :231 and ~60 branches, "Sample preview mode" bar ~:2930, `FEATURED_MAINE_CLEANERS`/`SEEDED_VERIFIED_REVIEWS` merges ~:791-824)
- Modify: demo-only optional props in `PropertiesCalendarView.tsx`, `JobDetailPanel.tsx`, `CleanerProfileView.tsx`, `MessagingDrawer.tsx` and modals that receive `isSandbox`/sample props
- Create: `src/data/assets.ts` (move `ASSETS`), `src/data/availability.ts` (move `DEFAULT_WEEKLY_AVAILABILITY`); update their importers
- Delete: `src/data/maineSeed.ts` once nothing imports it
- Modify: `tests/phase0-phase1-verification.test.ts:940-945`

**Interfaces:**
- Consumes: Task 1 guarantee that `WorkspaceShell` always has `user` and `userAccount`.
- Produces: `ASSETS` from `src/data/assets.ts`, `DEFAULT_WEEKLY_AVAILABILITY` from `src/data/availability.ts`.

- [ ] **Step 1:** Replace the two regex asserts at phase0 :942-943 with: WORKSPACE_SRC excludes `FEATURED_MAINE_CLEANERS`, `SEEDED_VERIFIED_REVIEWS`, `isSandbox`, `Sample preview mode`; `fs.existsSync('src/data/maineSeed.ts') === false`.
- [ ] **Step 2:** Run phase0 suite → that test FAILS.
- [ ] **Step 3:** Remove each `isSandbox` branch keeping the signed-in path; move the two kept exports; delete `maineSeed.ts`.
- [ ] **Step 4:** All suites (baseline counts) PASS, `npm run lint` and `npm run build` clean.
- [ ] **Step 5:** Commit `Remove demo data and sandbox mode`.

### Task 3: Stop the Airbnb import creating sample jobs

**Files:**
- Modify: `src/components/AirbnbIcalSyncModal.tsx` (:115-117, :128, :131, :138, :177-182, :203-207)
- Modify: `src/components/PropertiesCalendarView.tsx` (:445-450)
- Test: `tests/onboarding-cleanup.test.ts`

- [ ] **Step 1: Failing tests** `airbnb import starts empty`: AIRBNB_SRC excludes `|| true`, excludes any `airbnb.com/calendar/ical/` literal and any hard-coded `BEGIN:VCALENDAR` sample; PROPERTIES_CAL_SRC excludes the sample-iCal literal at :445-450. `airbnb import selects nothing by default`: initial selection state is an empty set (assert `useState<Set<string>>(new Set())` or equivalent present and the "select all on parse" effect removed).
- [ ] **Step 2:** FAIL. **Step 3:** Empty initial values; auto-sync defaults to the saved `icalConnected` value; user must tick reservations. **Step 4:** PASS + lint. **Step 5:** Commit `Airbnb import no longer pre-fills sample reservations`.

### Task 4: Three-step sign-up

**Files:**
- Modify: `src/components/AuthModal.tsx` (role cards :44-66, :275-315; home-town field :333-346; host type guess :130)
- Modify: `src/context/AuthContext.tsx` (`signInWithGoogle` ~:268-299)
- Modify: `src/lib/linxFirestore.ts` (:116-143 auto-create on sign-in)
- Test: `tests/onboarding-cleanup.test.ts`

**Interfaces:**
- Produces: `signInWithGoogle(): Promise<boolean | 'needs_signup'>` — returns `'needs_signup'` (and signs back out, creating nothing) when no account doc exists. `App.tsx` reacts by switching the open modal to `mode: 'signup'`.
- Step 1 of the modal: two cards only, "I need a cleaner" (home or rental) and "I'm a cleaner" (find cleaning work), no prices. Step 2: Terms/Privacy checkbox + Continue with Google (existing). The city field moves to the cleaner setup screen (Task 5). Host type defaults to `'residential'`; the setup screen sets the real one.

- [ ] **Step 1: Failing tests** `sign-up cards have no pricing` (AUTH_MODAL_SRC excludes `/mo`, `/booking`, `platform fee`), `unknown account on sign-in is asked for a path` (LINX_FIRESTORE_SRC sign-in path does not create a user doc; AUTH_CTX_SRC contains `'needs_signup'`; APP_SRC handles `'needs_signup'` by opening signup mode), `terms checkbox still gates Google` (AUTH_MODAL_SRC still disables Continue until terms are accepted).
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS + `tests/auth-error-handling.test.ts` still green + lint. **Step 5:** Commit `Simplify sign-up to path, Google, setup`.

### Task 5: One setup screen

**Files:**
- Create: `src/lib/onboarding.ts`
- Create: `src/components/onboarding/HostSetupScreen.tsx` (form extracted from `PropertiesCalendarView.tsx:688-905`, save via its `handleAddProperty` logic :400-439, now with try/catch)
- Create: `src/components/onboarding/CleanerSetupScreen.tsx` (fields from `CleanerProfileView.tsx` ~:422 home town, ~:452 rate, :593-620 service towns; saved with `saveCleanerProfile`)
- Modify: `src/context/AuthContext.tsx:177-199` (starter profile: `marketplaceActive: false`, `yearsExperience: 0`, `bringsSupplies: false`, `bio: ''`, `hourlyGuide: 0`)
- Modify: `src/components/WorkspaceShell.tsx` (render setup screen when step says so)
- Test: `tests/onboarding-cleanup.test.ts`

**Interfaces:**
- Produces:
  - `type OnboardingStep = 'host_setup' | 'cleaner_setup' | 'checklist' | 'ready'`
  - `getOnboardingStep(i: { role: 'customer' | 'cleaner'; propertyCount: number; jobCount: number; cleanerActive: boolean; cleanerHasRate: boolean }): OnboardingStep`
    - customer: 0 properties and 0 jobs → `host_setup`; ≥1 property and 0 jobs → `checklist`; any job → `ready`
    - cleaner: not active or no rate → `cleaner_setup`; active and 0 jobs ever → `checklist`; else `ready`
  - `HostSetupScreen({ onDone(): void })` — property type select sets host type via `setHostType` (`short_term_rental` → `'str_host'`, else `'residential'`). Street address is optional here (needed before first booking, not before setup).
  - `CleanerSetupScreen({ onDone(): void })` — home town (required), service towns (≥1), hourly rate (required, > 0); saving sets `marketplaceActive: true`.
  - Existing cleaners keep their current profile (no migration); only new sign-ups get the empty starter.

- [ ] **Step 1: Failing tests** `getOnboardingStep` table: `{customer,0,0}`→host_setup; `{customer,1,0}`→checklist; `{customer,0,3}`→ready (existing host with jobs but deleted properties); `{customer,2,5}`→ready; `{cleaner,inactive}`→cleaner_setup; `{cleaner,active,rate 0}`→cleaner_setup; `{cleaner,active,rate 40,jobs 0}`→checklist; `{cleaner,active,rate 40,jobs 2}`→ready. Source tests: `new cleaners start hidden with no invented claims` (AUTH_CTX_SRC excludes `yearsExperience: 2`, `hourlyGuide: 48`, `Independent solo cleaner based in`, and the starter has `marketplaceActive: false`); `host setup shows save errors` (HOST_SETUP_SRC contains `catch` and renders an error message state).
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS + lint + build. **Step 5:** Commit `Add one-screen setup for hosts and cleaners`.

### Task 6: Getting-started checklist and a calmer dashboard

**Files:**
- Create: `src/components/onboarding/GettingStartedChecklist.tsx`
- Modify: `src/components/WorkspaceShell.tsx` (host cockpit :3668, cleaner cockpit :2969, duplicate Post Clean/Chat buttons, calendar-sync bar, Auto-Schedule `'__first__'` :3716, cleaner empty state :3229-3234, SMS chip/center :713)
- Modify: `src/components/CockpitBentoStrip.tsx` as needed
- Test: `tests/onboarding-cleanup.test.ts`

**Interfaces:**
- Consumes: `getOnboardingStep` (Task 5).
- Produces: `GettingStartedChecklist({ persona: 'host' | 'cleaner'; items: { id: string; label: string; done: boolean; action(): void }[] })`.
  - Host items: Add a property · Post your first clean · Connect Airbnb calendar (rental hosts only, optional).
  - Cleaner items: Finish your profile · Verify your ID · Browse open jobs.
- Rules: while step is `checklist`, the checklist replaces the cockpit panel; the tool chips (Auto-Schedule, Airbnb & iCal, Quote Calculator, Google Cal, Chat) show only once ≥1 property exists; the calendar-sync bar shows only for `str_host`; one Post Clean button and one Chat button in the header; the simulated SMS chip and centre are hidden (texting is real via Twilio; the simulator stays dev-only); Auto-Schedule never silently no-ops (disabled with a reason when no property); cleaner empty job board says "No open jobs near you yet" rather than blaming filters.

- [ ] **Step 1: Failing tests** `checklist replaces cockpit for new accounts` (WORKSPACE_SRC renders `GettingStartedChecklist` under `onboardingStep === 'checklist'`), `one Post Clean in header` (count of `Post Clean` button labels in the header block ≤ 1), `no silent auto-schedule` (excludes `'__first__'`), `empty job board copy` (contains `No open jobs near you yet`), `simulated SMS hidden in production` (SmsNotificationCenter render guarded by `import.meta.env.DEV`).
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS + lint + build. **Step 5:** Commit `Add getting-started checklist and declutter dashboards`.

### Task 7: Two fonts, one type scale, calmer homepage

**Files:**
- Modify: `index.html:15` (load only Urbanist 500/600/700 and Plus Jakarta Sans 400/500/600/700)
- Modify: `src/index.css:35-45` (`--linx-font-mono` → Plus Jakarta Sans; add `font-variant-numeric: tabular-nums` where mono was used for numbers); add scale tokens if Tailwind defaults don't cover 30px (`text-3xl` = 30px, fine)
- Modify: `src/context/ThemeContext.tsx:38-57` and `src/components/ThemeCustomizer.tsx` (remove the font option)
- Modify: `src/components/LandingOverview.tsx` (hero = headline + one sentence + two path buttons; remove second hero-size headline ~:560; remove pricing jargon blocks, keep one plain "Pricing" section; remove theme picker from homepage header)
- Modify: all `src/**/*.tsx` one-off sizes: `text-[9px]|[10px]|[11px]` → `text-xs`; `[13px]` → `text-sm`; `[15px]` → `text-base`; `[1.15rem]` → `text-xl`; `[1.75rem]|[38px]|[44px]` → `text-3xl`; keep exactly one hero `clamp()`
- Test: `tests/onboarding-cleanup.test.ts`

- [ ] **Step 1: Failing tests** `only two font families load` (INDEX_HTML includes `Urbanist` and `Plus+Jakarta+Sans`, excludes `DM+Sans`, `IBM+Plex`), `no one-off font sizes` (glob `src/**/*.tsx`: zero matches of `/text-\[(\d+px|[\d.]+rem)\]/`; at most one `text-[clamp(`), `theme picker has no font option` (THEME_CTX_SRC excludes `DM Sans`, `IBM Plex`).
- [ ] **Step 2:** FAIL. **Step 3:** Implement; check in a browser that prices/dates still line up with tabular numbers. **Step 4:** PASS + lint + build. **Step 5:** Commit `Two fonts and one type scale; calmer homepage`.

### Task 8: Independent review, then deploy

- [ ] **Step 1:** Fresh reviewer agent (has not seen the build) reads spec + plan + diff, runs all suites, `npm run lint`, `npm run build`, and checks homepage, sign-up, host setup, cleaner setup, checklist on desktop (1440px) and phone (390px) against the Global Constraints and Review Focus.
- [ ] **Step 2:** Fix anything it rejects; re-review the fixed parts.
- [ ] **Step 3:** Megan approves; push `main` (Railway deploys). Verify `/api/health` and the homepage load, and that `/legal/terms.html`, `/legal/privacy.html`, `/legal/sms.html` still return 200.
