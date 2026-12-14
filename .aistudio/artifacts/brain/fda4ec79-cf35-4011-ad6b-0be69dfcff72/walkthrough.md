# Security Summary

**Reviewed Files**: 26
**Issues Resolved**: 1

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Dependency Advisory | `package.json` | 42 | Transitive `@grpc/grpc-js` (<1.13.6) pulled by firebase SDK was flagged for potential auth context certificate handling (GHSA-m9gg-hp2v-232j). | High | Fixed | Enforced patched `@grpc/grpc-js` release via package overrides; verified 0 vulnerabilities across 487 packages. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Address & Gate Code Isolation | `firestore.rules` | Confidential property access codes (`streetAddress`, `gateCode`, `accessNotes`) reside strictly in `/jobs/{jobId}/access/{docId}`, readable only by the verified host or the hired cleaner once job status is `hired` or later. Bulk directory enumeration is unconditionally blocked (`list: if false`). |
| In-Memory OAuth Token Isolation | `src/lib/googleCalendar.ts` | Google Workspace OAuth tokens are maintained strictly in JavaScript execution memory during active sessions; never persisted to `localStorage` or `sessionStorage`. |
| Cleaner Profile & Metric Integrity | `firestore.rules` | Profile updates enforce strict `isOwner(cleanerId)` validation. Reputation metrics (`completedJobsCount`, `onTimeRate`) are locked from client self-escalation. |
| Strict Field & Size Bounds | `firestore.rules` | Every collection enforces `keys().hasOnly(...)` schema constraints, string length limits, numeric bounds, and server timestamp verification (`request.time`). |
| DOM Security & XSS Prevention | `src/**/*.tsx` | Zero `dangerouslySetInnerHTML`, `innerHTML`, or `document.write` sinks; all dynamic content uses safe React framework bindings. |
| Financial Ledger Immobility | `firestore.rules` | `/ledgerEntries/{entryId}` entries are append-only by authenticated hosts at payment completion; updates and deletions are unconditionally blocked. |

## PoC Verification

### Transitive Package Vulnerability Remediation

#### Summary
| Field | Value |
|---|---|
| Issue Type | Transitive Package Security Advisory |
| Impact | High |
| Affected File | `package.json:42` |
| Test Scenario | Transitive `@grpc/grpc-js` < 1.13.6 present in lockfile |

#### How It Was Fixed
Added `"overrides": { "@grpc/grpc-js": "^1.13.6" }` to `package.json` to enforce modern patched release, followed by dependency update.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `bun audit` executed against initial lockfile | Flagged `@grpc/grpc-js` advisories |
| 2 | Added dependency overrides to enforce patched release | Package resolver selects `@grpc/grpc-js@1.14.7` |
| 3 | Re-ran `bun audit` | **Handled Safely (0 vulnerabilities found)** |

#### Conclusion
**Fix Verified** - All project dependencies pass security audit with zero known vulnerabilities.

## Presentation & Structure Improvements

1. **Dashboard De-cluttering**: The Instant Cleaning Cost Estimator widget on the host dashboard now supports a compact, single-row summary ticker (`~56px`) by default, preventing vertical page bloat and keeping upcoming scheduled cleans front and center.
2. **Instant Expand Affordance**: Clicking the "Quote Calculator" button in the Cockpit toolbar smoothly expands the full interactive widget and scrolls to it instantly.
3. **Properties Management Integration**: Added an "Instant Cost Estimator" toggle directly on the Properties page, as well as live cost estimates and one-click default pay adoption inside the Add Property form.
4. **Unit Benchmarks**: Included cost-per-square-foot and cost-per-room metrics alongside the estimated total quote, providing transparent, industry-standard pricing metrics.
