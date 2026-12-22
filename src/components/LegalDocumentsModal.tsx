import { useState } from 'react';
import { useDialogA11y } from '../hooks/useDialogA11y';
import { FileText, Shield, Users, X, RotateCcw } from 'lucide-react';
import {
  CURRENT_LEGAL_VERSIONS,
  FIELD_LIMITS,
  type LegalDocumentKey,
} from '../types/linx';

interface LegalDocumentsModalProps {
  initialTab?: LegalDocumentKey;
  onClose: () => void;
}

const TABS: { key: LegalDocumentKey; label: string; icon: typeof FileText }[] = [
  { key: 'terms', label: 'Terms of Service', icon: FileText },
  { key: 'privacy', label: 'Privacy Policy', icon: Shield },
  { key: 'contractor', label: 'Independent Contractor', icon: Users },
  { key: 'cancellation', label: 'Cancellations & Refunds', icon: RotateCcw },
];

export function LegalDocumentsModal({
  initialTab = 'terms',
  onClose,
}: LegalDocumentsModalProps) {
  const dialogRef = useDialogA11y<HTMLDivElement>(onClose);
  const [activeTab, setActiveTab] = useState<LegalDocumentKey>(initialTab);

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label="LINX Legal Policies and Agreements"
      className="fixed inset-0 z-[60] linx-scrim flex items-center justify-center p-3 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="glass-modal rounded-3xl w-full max-w-3xl max-h-[calc(100dvh-1.5rem)] sm:max-h-[88vh] flex flex-col overflow-hidden">
        <div className="px-6 pt-5 pb-4 border-b border-line flex items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-bold text-ink">
              LINX Legal &amp; Marketplace Policies
            </h2>
            <p className="text-xs text-ink-muted mt-0.5">
              Effective version {CURRENT_LEGAL_VERSIONS.terms} · New England Cleaning Marketplace
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close legal policies modal"
            className="w-10 h-10 inline-flex items-center justify-center shrink-0 text-ink-muted hover:text-ink rounded-xl hover:bg-surface-muted transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-6 pt-3 pb-2 border-b border-line-soft flex flex-wrap gap-1.5">
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveTab(tab.key)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                  active
                    ? 'bg-cta text-cta-ink'
                    : 'bg-surface-muted text-ink-secondary hover:text-ink'
                }`}
              >
                <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <div className="px-6 py-5 min-h-0 overflow-y-auto overscroll-contain space-y-4 text-xs sm:text-sm text-ink-secondary leading-relaxed">
          {activeTab === 'terms' && (
            <>
              <h3 className="text-sm font-bold text-ink">1. Marketplace Role &amp; Accounts</h3>
              <p>
                LINX operates a technology marketplace connecting independent residential and
                short-term rental cleaning professionals (&ldquo;Cleaners&rdquo;) with homeowners,
                property managers, and rental hosts (&ldquo;Customers&rdquo;). LINX does not provide
                cleaning services and does not employ Cleaners. Customer and Cleaner accounts are
                kept strictly separated to protect property access codes and booking integrity.
              </p>

              <h3 className="text-sm font-bold text-ink">2. Transparent Platform Pricing</h3>
              <ul className="list-disc pl-5 space-y-1.5">
                <li>
                  <strong>Cleaners:</strong> $0/month to join. LINX deducts a flat{' '}
                  {FIELD_LIMITS.flatCleanerFeePct}% marketplace platform fee from the agreed base
                  clean amount upon payment capture. Cleaners retain 100% of direct customer tips
                  (0% LINX fee).
                </li>
                <li>
                  <strong>Residential Customers:</strong> $0/month subscription with a flat $
                  {FIELD_LIMITS.residentialPerJobFee} booking fee per clean, or optional $
                  {FIELD_LIMITS.residentialHomePassMonthly}/month Home Pass that waives the
                  per-booking customer fee.
                </li>
                <li>
                  <strong>Short-Term Rental Hosts:</strong> Optional $
                  {FIELD_LIMITS.strMonthlyFeePerProperty}/property/month STR Pro subscription
                  providing automated Airbnb/VRBO iCal turnover syncing, Google Calendar sync, and
                  $0 per-booking customer fees.
                </li>
              </ul>

              <h3 className="text-sm font-bold text-ink">3. Payments &amp; Payouts</h3>
              <p>
                Card payments and cleaner bank payouts are processed through Stripe and Stripe
                Connect. Cleaners must complete Stripe Connect identity and bank onboarding to
                receive automated direct payouts. Customers agree not to circumvent LINX payment
                processing for bookings originated on the platform.
              </p>

              <h3 className="text-sm font-bold text-ink">4. Property Access &amp; Safety</h3>
              <p>
                Customers are responsible for maintaining accurate entry instructions and safe
                working conditions. Street addresses, lockbox codes, and entry notes remain locked
                until a Cleaner is formally confirmed on the job.
              </p>

              <h3 className="text-sm font-bold text-ink">5. Account Enforcement &amp; Disputes</h3>
              <p>
                LINX may suspend or terminate accounts that violate marketplace safety, submit
                fraudulent verification records, or abuse messaging or booking workflows. All
                billing or service disputes must be submitted within 72 hours of scheduled completion.
              </p>
            </>
          )}

          {activeTab === 'privacy' && (
            <>
              <h3 className="text-sm font-bold text-ink">1. Data We Collect</h3>
              <p>
                We collect account authentication details (Google profile name, verified email),
                property details and access instructions, booking and messaging history, optional
                SMS notification preferences, and cleaner verification documents (insurance
                certificates and screening references). Payment card details are processed directly
                by Stripe and are never stored on LINX servers.
              </p>

              <h3 className="text-sm font-bold text-ink">2. Isolation of Sensitive Records</h3>
              <p>
                Property street addresses and door codes are stored in access-controlled sub-records
                and released strictly to the confirmed cleaner assigned to an active appointment.
                Private cleaner insurance certificates, policy numbers, and notification phone
                numbers are isolated from public marketplace profiles.
              </p>

              <h3 className="text-sm font-bold text-ink">3. SMS &amp; Email Communications</h3>
              <p>
                Transactional emails and optional SMS alerts (On My Way, Arrived, Completed, and
                booking status updates) are delivered via Resend and Twilio only when enabled by
                you. You may reply <strong>STOP</strong> to any LINX SMS message at any time to
                immediately opt out, or reply <strong>START</strong> to resume alerts.
              </p>

              <h3 className="text-sm font-bold text-ink">4. Data Retention &amp; Requests</h3>
              <p>
                Financial ledger records and audit logs are retained to support tax reporting and
                dispute resolution. To request account export or deletion, contact LINX support from
                your verified account email.
              </p>
            </>
          )}

          {activeTab === 'contractor' && (
            <>
              <h3 className="text-sm font-bold text-ink">1. Independent Business Relationship</h3>
              <p>
                Every Cleaner on LINX operates as an independent contractor and sole proprietor or
                business entity—not an employee, agent, or joint venturer of LINX or any Customer.
                Cleaners set their own rates, weekly hours, service towns, travel buffers, booking
                mode (instant vs. manual approval), and whether to accept or decline any job.
              </p>

              <h3 className="text-sm font-bold text-ink">2. Taxes &amp; 1099 Reporting</h3>
              <p>
                Cleaners are solely responsible for federal, state, and local self-employment and
                income taxes. Stripe Connect issues applicable 1099-K tax forms where required by
                law, and LINX provides downloadable tax-ready CSV income summaries separating gross
                clean totals, deductible {FIELD_LIMITS.flatCleanerFeePct}% platform fees, and
                0%-fee tips.
              </p>

              <h3 className="text-sm font-bold text-ink">3. Property Damage &amp; Liability</h3>
              <p>
                Accidental property damage during a cleaning job should be reported immediately
                through job messaging. Cleaners who carry general liability insurance or bonding
                may file a claim through their own coverage. LINX facilitates communication
                between both parties but does not provide insurance or assume liability for
                damages. Hosts are encouraged to document property condition before each clean.
              </p>

              <h3 className="text-sm font-bold text-ink">4. Verification &amp; Insurance</h3>
              <p>
                Cleaners may submit government ID, background screening references, and general
                liability insurance or bonding certificates for manual review by LINX Operations.
                Verified badges are granted solely after administrative review and may be revoked if
                coverage expires or documents cannot be validated.
              </p>
            </>
          )}

          {activeTab === 'cancellation' && (
            <>
              <h3 className="text-sm font-bold text-ink">1. Free Cancellation Window</h3>
              <p>
                Customers may cancel or reschedule an open or pending booking request at any time
                prior to cleaner confirmation at no charge. Confirmed bookings may be rescheduled
                or cancelled at least 24 hours before the scheduled start window without penalty.
              </p>

              <h3 className="text-sm font-bold text-ink">2. Late Cancellations &amp; No-Access</h3>
              <p>
                Cancellations within 24 hours of the scheduled start window, or situations where a
                cleaner arrives and cannot access the property due to invalid entry codes, may be
                subject to a partial payout to compensate the cleaner for reserved calendar time.
              </p>

              <h3 className="text-sm font-bold text-ink">3. Refunds &amp; Quality Disputes</h3>
              <p>
                If a completed clean does not match the agreed checklist, Customers should notify
                the cleaner via job messaging and open a dispute within 48 hours of completion.
                Verified refund determinations are processed directly back to the original Stripe
                payment method.
              </p>

              <h3 className="text-sm font-bold text-ink">4. Cleaner No-Shows</h3>
              <p>
                If a confirmed cleaner does not arrive within the scheduled service window
                and has not communicated a delay, the booking is marked as a no-show. The host
                is not charged, and the job is automatically re-opened so available cleaners
                in the area can claim it. Repeated no-shows may result in account review and
                removal from the platform.
              </p>

              <h3 className="text-sm font-bold text-ink">5. Subscriptions</h3>
              <p>
                STR Pro and Home Pass subscriptions renew monthly and can be updated or canceled at
                any time through the Stripe Billing Portal in the Payments tab. Access continues
                through the end of the active billing period.
              </p>
            </>
          )}
        </div>

        <div className="px-6 py-4 border-t border-line-soft flex items-center justify-between gap-3 bg-surface-subtle/60">
          <p className="text-xs text-ink-muted">
            Questions? Contact support through your verified LINX account.
          </p>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold text-cta-ink bg-cta rounded-full hover:bg-cta-hover transition-colors cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
