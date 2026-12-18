import { describe, it } from 'node:test';
import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';

const APP_SRC = fs.readFileSync('src/App.tsx', 'utf8');
const LANDING_SRC = fs.readFileSync('src/components/LandingOverview.tsx', 'utf8');
const AUTH_MODAL_SRC = fs.readFileSync('src/components/AuthModal.tsx', 'utf8');
const WORKSPACE_SRC = fs.readFileSync('src/components/WorkspaceShell.tsx', 'utf8');
const AIRBNB_SRC = fs.readFileSync('src/components/AirbnbIcalSyncModal.tsx', 'utf8');
const PROPERTIES_CAL_SRC = fs.readFileSync('src/components/PropertiesCalendarView.tsx', 'utf8');
const AUTH_CTX_SRC = fs.readFileSync('src/context/AuthContext.tsx', 'utf8');
const LINX_FIRESTORE_SRC = fs.readFileSync('src/services/linxFirestore.ts', 'utf8');

// ─── Task 1: Close every path into the demo ───

describe('Task 1 – demo is unreachable', () => {
  it('WorkspaceShell only renders when user && userAccount', () => {
    // The guard before WorkspaceShell must require both user and userAccount
    assert.match(APP_SRC, /inWorkspace\s*&&\s*user\s*&&\s*userAccount/);
  });

  it('App does not expose onTryDemo', () => {
    assert.ok(
      !APP_SRC.includes('onTryDemo'),
      'App.tsx should not contain onTryDemo'
    );
  });

  it('landing CTAs do not call onOpenPersona when signed out', () => {
    // Every onOpenPersona call should be inside an isSignedIn ternary guard
    const lines = LANDING_SRC.split('\n');
    let outsideGuard = 0;
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].includes('onOpenPersona(')) {
        // Check nearby lines (5 before, same line) for isSignedIn guard
        const context = lines.slice(Math.max(0, i - 5), i + 1).join('\n');
        if (!context.includes('isSignedIn')) {
          outsideGuard++;
        }
      }
    }
    assert.ok(
      outsideGuard <= 0,
      `Found ${outsideGuard} onOpenPersona calls outside isSignedIn guards (expected 0)`
    );
  });

  it('auth modal has no preview link', () => {
    assert.ok(
      !AUTH_MODAL_SRC.includes('Interactive Preview'),
      'AuthModal should not contain "Interactive Preview"'
    );
  });

  it('auth modal has no onTryDemo prop', () => {
    assert.ok(
      !AUTH_MODAL_SRC.includes('onTryDemo'),
      'AuthModal should not contain onTryDemo'
    );
  });

  it('sign-out in header calls onReturnHome after logout', () => {
    // The header sign-out button should call onReturnHome after logout
    const logoutMatch = WORKSPACE_SRC.match(
      /onClick=\{?\(\)\s*=>\s*\{?\s*(?:void\s+)?logout\(\)/
    );
    assert.ok(logoutMatch, 'Should have a logout() onClick handler');

    // Check that onReturnHome is called near logout
    const logoutIdx = WORKSPACE_SRC.indexOf('void logout()');
    if (logoutIdx >= 0) {
      const nearby = WORKSPACE_SRC.slice(logoutIdx, logoutIdx + 200);
      assert.ok(
        nearby.includes('onReturnHome'),
        'onReturnHome should be called near the header logout button'
      );
    }
  });

  it('account modal sign-out calls onReturnHome after logout', () => {
    // The AccountRoleModal onSignOut should include onReturnHome
    const accountModalMatch = WORKSPACE_SRC.match(
      /onSignOut=\{[^}]*\}/
    );
    assert.ok(accountModalMatch, 'AccountRoleModal should have onSignOut prop');
    const onSignOutValue = accountModalMatch![0];
    assert.ok(
      onSignOutValue.includes('onReturnHome'),
      'onSignOut should include onReturnHome'
    );
  });

  it('handleOpenPersona never changes host type', () => {
    const handleStart = APP_SRC.indexOf('const handleOpenPersona');
    assert.ok(handleStart >= 0, 'handleOpenPersona should exist');
    const handleEnd = APP_SRC.indexOf('\n  };', handleStart);
    const handleBody = APP_SRC.slice(handleStart, handleEnd);
    assert.ok(
      !handleBody.includes('setHostType'),
      'handleOpenPersona should not call setHostType'
    );
  });
});

// ─── Task 4: Three-step sign-up ───

describe('Task 4 – simplified sign-up', () => {
  it('sign-up cards have no pricing', () => {
    assert.ok(!AUTH_MODAL_SRC.includes('/mo'), 'AuthModal should not mention monthly pricing');
    assert.ok(!AUTH_MODAL_SRC.includes('/booking'), 'AuthModal should not mention per-booking pricing');
    assert.ok(!AUTH_MODAL_SRC.includes('platform fee'), 'AuthModal should not mention platform fee');
    assert.ok(!AUTH_MODAL_SRC.includes('Free to join'), 'AuthModal should not mention free to join');
  });

  it('unknown account on sign-in is asked for a path', () => {
    // linxFirestore should export a way to check if account exists without creating
    assert.ok(
      LINX_FIRESTORE_SRC.includes('checkUserAccountExists') ||
        LINX_FIRESTORE_SRC.includes('getUserAccount'),
      'linxFirestore should have a check-only account lookup'
    );
    // AuthContext should return 'needs_signup' for unknown accounts
    assert.ok(
      AUTH_CTX_SRC.includes("'needs_signup'"),
      "AuthContext should handle 'needs_signup' flow"
    );
    // App should react to 'needs_signup'
    assert.ok(
      APP_SRC.includes('needs_signup'),
      "App should handle 'needs_signup' by opening signup modal"
    );
  });

  it('terms checkbox still gates Google', () => {
    // The submit handler should still check termsAccepted
    assert.ok(
      AUTH_MODAL_SRC.includes('termsAccepted'),
      'AuthModal should still require terms acceptance'
    );
    assert.ok(
      AUTH_MODAL_SRC.includes('setTermsError(true)'),
      'AuthModal should show error when terms not accepted'
    );
  });
});

// ─── Task 3: Airbnb import starts empty ───

describe('Task 3 – airbnb import starts empty', () => {
  it('no hardcoded airbnb.com/calendar/ical URL used as default value', () => {
    const lines = AIRBNB_SRC.split('\n');
    const nonPlaceholderHits = lines.filter(
      (l) => l.includes('airbnb.com/calendar/ical/') && !l.includes('placeholder')
    );
    assert.equal(
      nonPlaceholderHits.length,
      0,
      'AirbnbIcalSyncModal should not use hardcoded airbnb ical URL as a value (placeholder text is OK)'
    );
  });

  it('no hardcoded vrbo/example ical URLs in modal', () => {
    assert.ok(
      !AIRBNB_SRC.includes('vrbo.com/icalendar/'),
      'AirbnbIcalSyncModal should not contain hardcoded vrbo ical URL'
    );
    assert.ok(
      !AIRBNB_SRC.includes('calendar.example.com/'),
      'AirbnbIcalSyncModal should not contain hardcoded example ical URL'
    );
  });

  it('no sample ICS data pre-filled', () => {
    assert.ok(
      !AIRBNB_SRC.includes('generateSampleAirbnbIcs'),
      'AirbnbIcalSyncModal should not call generateSampleAirbnbIcs'
    );
  });

  it('auto-sync defaults to saved value not always true', () => {
    assert.ok(
      !AIRBNB_SRC.includes('|| true'),
      'AirbnbIcalSyncModal should not force auto-sync to true'
    );
  });

  it('PropertiesCalendarView does not pre-fill sample ICS', () => {
    assert.ok(
      !PROPERTIES_CAL_SRC.includes('generateSampleAirbnbIcs'),
      'PropertiesCalendarView should not call generateSampleAirbnbIcs'
    );
  });

  it('PropertiesCalendarView does not use hardcoded ical URL', () => {
    assert.ok(
      !PROPERTIES_CAL_SRC.includes('airbnb.com/calendar/ical/'),
      'PropertiesCalendarView should not contain hardcoded airbnb ical URL'
    );
  });
});

// ─── Task 4: Three-step sign-up ───

describe('Task 4 – three-step sign-up', () => {
  it('sign-up cards have no pricing', () => {
    assert.ok(
      !AUTH_MODAL_SRC.includes('/mo'),
      'AuthModal should not contain "/mo" pricing'
    );
    assert.ok(
      !AUTH_MODAL_SRC.includes('/booking'),
      'AuthModal should not contain "/booking" pricing'
    );
    assert.ok(
      !AUTH_MODAL_SRC.toLowerCase().includes('platform fee'),
      'AuthModal should not contain "platform fee"'
    );
  });

  it('unknown account on sign-in is asked for a path', () => {
    // signInWithGoogle should return 'needs_signup' when no account exists
    assert.ok(
      AUTH_CTX_SRC.includes("'needs_signup'"),
      'AuthContext should contain needs_signup return value'
    );
    // App.tsx should handle needs_signup by opening signup mode
    assert.ok(
      APP_SRC.includes('needs_signup'),
      'App.tsx should handle needs_signup from signInWithGoogle'
    );
    // The sign-in path in linxFirestore should NOT auto-create a user doc
    // ensureUserAccount should have a way to check-only without creating
    assert.ok(
      LINX_FIRESTORE_SRC.includes('checkUserAccountExists') ||
      LINX_FIRESTORE_SRC.includes('userAccountExists'),
      'linxFirestore should expose a check-only function for account existence'
    );
  });

  it('terms checkbox still gates Google', () => {
    // The signup form should disable submit when terms not accepted
    assert.ok(
      AUTH_MODAL_SRC.includes('termsAccepted'),
      'AuthModal should check termsAccepted'
    );
    assert.ok(
      AUTH_MODAL_SRC.includes('setTermsError'),
      'AuthModal should show terms error when not accepted'
    );
  });

  it('new cleaners start hidden with no invented claims', () => {
    // Cleaner starter profile should NOT have invented claims
    assert.ok(
      !AUTH_CTX_SRC.includes('yearsExperience: 2'),
      'AuthContext should not set yearsExperience to 2 for new cleaners'
    );
    assert.ok(
      !AUTH_CTX_SRC.includes('hourlyGuide: 48'),
      'AuthContext should not set hourlyGuide to 48 for new cleaners'
    );
    assert.ok(
      !AUTH_CTX_SRC.includes('Independent solo cleaner based in'),
      'AuthContext should not generate a fake bio for new cleaners'
    );
    // New cleaners should start inactive
    assert.ok(
      AUTH_CTX_SRC.includes('marketplaceActive: false'),
      'New cleaner profiles should start with marketplaceActive: false'
    );
  });
});

// ─── Task 5: One setup screen ───

const ONBOARDING_SRC = fs.readFileSync('src/lib/onboarding.ts', 'utf8');
const HOST_SETUP_SRC = fs.readFileSync('src/components/onboarding/HostSetupScreen.tsx', 'utf8');
const CLEANER_SETUP_SRC = fs.readFileSync('src/components/onboarding/CleanerSetupScreen.tsx', 'utf8');

describe('Task 5 – one setup screen', () => {
  it('getOnboardingStep table', async () => {
    const { getOnboardingStep } = await import('../src/lib/onboarding.js');

    // customer cases
    assert.equal(
      getOnboardingStep({ role: 'customer', propertyCount: 0, jobCount: 0, cleanerActive: false, cleanerHasRate: false }),
      'host_setup'
    );
    assert.equal(
      getOnboardingStep({ role: 'customer', propertyCount: 1, jobCount: 0, cleanerActive: false, cleanerHasRate: false }),
      'checklist'
    );
    assert.equal(
      getOnboardingStep({ role: 'customer', propertyCount: 0, jobCount: 3, cleanerActive: false, cleanerHasRate: false }),
      'ready'
    );
    assert.equal(
      getOnboardingStep({ role: 'customer', propertyCount: 2, jobCount: 5, cleanerActive: false, cleanerHasRate: false }),
      'ready'
    );

    // cleaner cases
    assert.equal(
      getOnboardingStep({ role: 'cleaner', propertyCount: 0, jobCount: 0, cleanerActive: false, cleanerHasRate: false }),
      'cleaner_setup'
    );
    assert.equal(
      getOnboardingStep({ role: 'cleaner', propertyCount: 0, jobCount: 0, cleanerActive: true, cleanerHasRate: false }),
      'cleaner_setup'
    );
    assert.equal(
      getOnboardingStep({ role: 'cleaner', propertyCount: 0, jobCount: 0, cleanerActive: true, cleanerHasRate: true }),
      'checklist'
    );
    assert.equal(
      getOnboardingStep({ role: 'cleaner', propertyCount: 0, jobCount: 2, cleanerActive: true, cleanerHasRate: true }),
      'ready'
    );
  });

  it('host setup shows save errors', () => {
    assert.ok(
      HOST_SETUP_SRC.includes('catch'),
      'HostSetupScreen should have error handling with try/catch'
    );
    assert.ok(
      HOST_SETUP_SRC.includes('setError'),
      'HostSetupScreen should render error state'
    );
  });

  it('cleaner setup sets marketplaceActive true on save', () => {
    assert.ok(
      CLEANER_SETUP_SRC.includes('marketplaceActive: true'),
      'CleanerSetupScreen should activate the cleaner on save'
    );
  });

  it('WorkspaceShell imports and uses onboarding gate', () => {
    assert.ok(
      WORKSPACE_SRC.includes("getOnboardingStep"),
      'WorkspaceShell should import getOnboardingStep'
    );
    assert.ok(
      WORKSPACE_SRC.includes("HostSetupScreen"),
      'WorkspaceShell should import HostSetupScreen'
    );
    assert.ok(
      WORKSPACE_SRC.includes("CleanerSetupScreen"),
      'WorkspaceShell should import CleanerSetupScreen'
    );
    assert.ok(
      WORKSPACE_SRC.includes("onboardingStep === 'host_setup'"),
      'WorkspaceShell should gate on host_setup step'
    );
    assert.ok(
      WORKSPACE_SRC.includes("onboardingStep === 'cleaner_setup'"),
      'WorkspaceShell should gate on cleaner_setup step'
    );
  });
});

// ─── Task 6: Getting-started checklist and calmer dashboard ───

const CHECKLIST_SRC = fs.readFileSync('src/components/onboarding/GettingStartedChecklist.tsx', 'utf8');

describe('Task 6 – getting-started checklist and calmer dashboard', () => {
  it('checklist replaces cockpit for new accounts', () => {
    assert.ok(
      WORKSPACE_SRC.includes('GettingStartedChecklist'),
      'WorkspaceShell should render GettingStartedChecklist'
    );
    assert.ok(
      WORKSPACE_SRC.includes("onboardingStep === 'checklist'"),
      'WorkspaceShell should gate checklist on onboardingStep === checklist'
    );
  });

  it('one Post Clean button in header', () => {
    const headerBlock = WORKSPACE_SRC.slice(0, WORKSPACE_SRC.indexOf('</header>') + 9);
    const matches = headerBlock.match(/Post Clean/g) || [];
    assert.ok(matches.length <= 1, `Expected at most 1 "Post Clean" in header, found ${matches.length}`);
  });

  it('no silent auto-schedule with __first__', () => {
    assert.ok(
      !WORKSPACE_SRC.includes("'__first__'"),
      'Auto-Schedule should not silently no-op with __first__ fallback'
    );
  });

  it('empty job board says "No open jobs near you yet"', () => {
    assert.ok(
      WORKSPACE_SRC.includes('No open jobs near you yet'),
      'Cleaner empty job board should use friendly copy'
    );
  });

  it('simulated SMS hidden in production', () => {
    const smsSrc = fs.readFileSync('src/lib/smsSimulation.ts', 'utf8');
    assert.ok(
      /SMS_SIMULATION_ENABLED[\s\S]*env\?\.DEV/.test(smsSrc),
      'smsSimulation should export SMS_SIMULATION_ENABLED tied to the dev build'
    );
    assert.ok(
      WORKSPACE_SRC.includes('if (!SMS_SIMULATION_ENABLED) return;'),
      'simulated texts should never be created outside the dev build'
    );
    assert.ok(
      WORKSPACE_SRC.includes('{SMS_SIMULATION_ENABLED && (\n        <SmsSimulationToast'),
      'the simulated SMS toast should only render in the dev build'
    );
    assert.ok(
      WORKSPACE_SRC.includes('showSimulation={SMS_SIMULATION_ENABLED}'),
      'the alerts modal should hide the simulation tools for real users'
    );
    assert.strictEqual(
      (WORKSPACE_SRC.match(/smsPrefs=\{SMS_SIMULATION_ENABLED \? smsPrefs : undefined\}/g) || []).length,
      3,
      'job panels should not get simulated SMS settings outside the dev build'
    );
  });

  it('checklist is a card inside the workspace, not a screen that hides it', () => {
    assert.ok(
      !/return \(\s*<GettingStartedChecklist/.test(WORKSPACE_SRC),
      'WorkspaceShell should not return the checklist as a full screen'
    );
    assert.ok(
      WORKSPACE_SRC.includes('variant="card"') && WORKSPACE_SRC.includes('onDismiss={hideChecklist}'),
      'checklist should render as a dismissible card in the workspace'
    );
    assert.ok(
      WORKSPACE_SRC.includes('done: Boolean(cleanerProfile?.idVerified)'),
      'cleaner verify step should track the ID approval that gates booking'
    );
  });

  it('GettingStartedChecklist component exists with correct interface', () => {
    assert.ok(
      CHECKLIST_SRC.includes("persona: 'host' | 'cleaner'"),
      'GettingStartedChecklist should accept persona prop'
    );
    assert.ok(
      CHECKLIST_SRC.includes('done: boolean'),
      'Checklist items should have done boolean'
    );
    assert.ok(
      CHECKLIST_SRC.includes('action: () => void'),
      'Checklist items should have action callback'
    );
  });
});

// ─── Task 7: Two fonts, one type scale, calmer homepage ───

const INDEX_HTML = fs.readFileSync('index.html', 'utf8');
const THEME_CTX_SRC = fs.readFileSync('src/context/ThemeContext.tsx', 'utf8');

describe('Task 7 – two fonts, one type scale, calmer homepage', () => {
  it('only two font families load', () => {
    assert.ok(INDEX_HTML.includes('Urbanist'), 'index.html should load Urbanist');
    assert.ok(INDEX_HTML.includes('Plus+Jakarta+Sans'), 'index.html should load Plus Jakarta Sans');
    assert.ok(!INDEX_HTML.includes('DM+Sans'), 'index.html should not load DM Sans');
    assert.ok(!INDEX_HTML.includes('IBM+Plex'), 'index.html should not load IBM Plex');
  });

  it('no one-off font sizes in tsx files', () => {
    const tsxFiles = (fs.readdirSync('src/components', { recursive: true }) as string[])
      .filter((f) => f.endsWith('.tsx'))
      .map((f) => `src/components/${f}`);
    tsxFiles.push(
      ...fs.readdirSync('src/context').filter((f: string) => f.endsWith('.tsx')).map((f: string) => `src/context/${f}`)
    );
    const oneOffPattern = /text-\[(\d+px|[\d.]+rem)\]/g;
    const clampPattern = /text-\[clamp\(/g;
    let oneOffCount = 0;
    let clampCount = 0;
    for (const file of tsxFiles) {
      const src = fs.readFileSync(file, 'utf8');
      oneOffCount += (src.match(oneOffPattern) || []).length;
      clampCount += (src.match(clampPattern) || []).length;
    }
    assert.strictEqual(oneOffCount, 0, `Found ${oneOffCount} one-off font sizes in tsx files`);
    assert.ok(clampCount <= 1, `Expected at most 1 clamp() font size, found ${clampCount}`);
  });

  it('theme picker has no font option', () => {
    assert.ok(!THEME_CTX_SRC.includes('DM Sans'), 'ThemeContext should not reference DM Sans');
    assert.ok(!THEME_CTX_SRC.includes('IBM Plex'), 'ThemeContext should not reference IBM Plex');
  });
});
