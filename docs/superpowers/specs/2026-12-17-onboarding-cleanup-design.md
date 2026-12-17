# LINX onboarding, typography and first-run cleanup — design

Date: 2026-12-17 · Approved by Megan in chat ("yes that sounds great lets do that and number 5 please")

## Why
LINX now has live payments, texting and email. The next goal is getting the first real hosts and
cleaners signed up without getting lost. Today every homepage button sends logged-out visitors into
a demo full of fake bookings ("Sample preview mode"), the sign-up box asks for a role with pricing
jargon, the site loads five font families, and a brand-new host dashboard shows six feature buttons
before a single property exists. Visitors can't tell what is real or what to do next.

## Goals
1. **No demo for real visitors.** The homepage explains LINX and offers two clear paths:
   "I need a cleaner" and "I'm a cleaner". Each leads to sign-up, never to fake data.
2. **Three-step sign-up:** pick a path → continue with Google → one setup screen
   (hosts: add first property; cleaners: service area and rate).
3. **First-run checklist.** New accounts see a short getting-started checklist
   (host: Add a property → Post your first clean; cleaner: finish profile → verify ID → browse jobs)
   instead of every tool at once. Tools (Auto-schedule, Airbnb/iCal, Quote calculator, Google Cal,
   SMS, Chat) show up once they are relevant (e.g. after a property exists).
4. **Two fonts** (one heading, one body; a mono only where data needs it is NOT kept unless the audit
   shows it is essential), one type scale and consistent spacing across landing, sign-up and dashboards.
5. **Built and checked by agents:** a UX audit first, builder agent(s) for the changes, and a separate
   reviewer that has not seen the build checks desktop and phone before deploy.

## Non-goals
- No new features, pricing changes, or backend/payment changes.
- No change to Stripe, Twilio, Firebase rules or data model beyond what onboarding needs.
- Not a full rebrand: keep the existing colours, logo and overall look.

## Anti-goals (failure even if it "works")
- A logged-out visitor ever seeing fake bookings or fake cleaners presented as real.
- Sign-up getting longer than three steps, or asking for things not needed to start.
- Breaking an existing signed-in user's workspace or data.
- Legal pages, Terms/Privacy links and the SMS opt-in wording (used for carrier approval) changing meaning.

## Constraints
- React + Vite + Tailwind v4 app; WorkspaceShell.tsx is ~4,800 lines, so changes there stay surgical.
- Deploys from `main` on Railway; build must pass (`npm run build`) before push.
- Google sign-in only (no email/password).

## Approaches considered
- **A. Remove the demo and route CTAs to sign-up; add a first-run checklist inside the existing
  workspace (chosen).** Smallest change that fixes the confusion; reuses existing property/profile forms.
- B. Keep the demo as a clearly labelled read-only tour. Rejected: Megan chose removing it; a tour still
  splits attention before sign-up.
- C. Rebuild onboarding as separate routed pages. Rejected: much larger change to a big component for no
  extra benefit at launch.

## Left to the builder
Exact checklist copy, which existing components host the setup screen, which two fonts (guided by the
audit), and the precise type scale, all within the goals above.

## Visual direction (added 2026-12-17, Megan)
Megan likes the ProhostAI look (prohost.ai): "soft UI" SaaS style, but **not as much empty space**.
- Light warm-gray page background; content sits on white cards with large rounded corners (~16–20px) and very soft shadows instead of hard borders.
- **Bento grid** of feature cards on the homepage: icon, short title, one line of text; mixed card sizes.
- **Real product in the hero**: a real LINX screen (or short looping clip) instead of a stock photo. Never fake bookings presented as real; if a screenshot shows data, it is clearly an illustration.
- **One accent colour** (LINX's existing orange) for primary buttons and highlights; everything else neutral. Keep LINX's navy for dark surfaces.
- **Pill buttons**; one main action per section ("Get started"), repeated down the page.
- **Status chips** (small pill with a dot) where they mean something, e.g. "● Verified", "● Available today".
- **Density: tighter than Prohost.** Section padding about 48–64px desktop / 32–40px phone (not 120px+), card padding 16–20px, 12–16px gaps between cards. Pages should feel full and useful, not airy; no section that is just one sentence floating in white space.
- Fonts stay as decided: Urbanist headings, Plus Jakarta Sans body (both clean grotesques that suit this style).
