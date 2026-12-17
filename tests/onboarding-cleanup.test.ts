import { describe, it } from 'node:test';
import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';

const APP_SRC = fs.readFileSync('src/App.tsx', 'utf8');
const LANDING_SRC = fs.readFileSync('src/components/LandingOverview.tsx', 'utf8');
const AUTH_MODAL_SRC = fs.readFileSync('src/components/AuthModal.tsx', 'utf8');
const WORKSPACE_SRC = fs.readFileSync('src/components/WorkspaceShell.tsx', 'utf8');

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
