import React from 'react';
import { Lock, ShieldCheck, Sparkles } from 'lucide-react';
import type { CleanerProfile } from '../types/linx';

interface InsuranceBondingBadgeProps {
  profile?: Partial<CleanerProfile> | null;
  size?: 'xs' | 'sm' | 'md';
  showDetailsOnHover?: boolean;
  onClick?: () => void;
  className?: string;
}

export function InsuranceBondingBadge({
  profile,
  size = 'sm',
  onClick,
  className = '',
}: InsuranceBondingBadgeProps) {
  if (!profile) return null;

  const isVerified = profile.insuranceStatus === 'verified';
  const isPending = profile.insuranceStatus === 'pending';

  if (!isVerified && !isPending) {
    return null;
  }

  const isBonded = Boolean(profile.insuranceBonded);
  const limit = profile.insuranceCoverageLimit || '$1,000,000';
  const carrier = profile.insuranceCarrier || 'Verified Carrier';

  // Extract short limit for compact display (e.g. "$1M" from "$1,000,000 / $2,000,000")
  const shortLimit = limit.includes('2,000,000')
    ? '$2M'
    : limit.includes('1,000,000')
      ? '$1M'
      : limit.includes('500,000')
        ? '$500k'
        : limit.split(' ')[0] || '$1M';

  const badgeText = isPending
    ? 'Insurance Pending Review'
    : isBonded
      ? `Insured (${shortLimit}) & Bonded`
      : `Insured (${shortLimit})`;

  const sizeClasses = {
    xs: 'text-[10px] px-1.5 py-0.5 gap-1',
    sm: 'text-[11px] px-2 py-0.5 gap-1.5',
    md: 'text-xs px-2.5 py-1 gap-1.5',
  };

  const iconSizes = {
    xs: 'w-3 h-3',
    sm: 'w-3.5 h-3.5',
    md: 'w-4 h-4',
  };

  const interactiveClasses = onClick
    ? 'cursor-pointer hover:border-emerald-500/60 hover:bg-emerald-500/10 active:scale-[0.98] transition-all'
    : '';

  return (
    <button
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      disabled={!onClick}
      title={
        isPending
          ? 'Certificate of Insurance uploaded and pending verification review'
          : `Verified ${carrier} policy (${limit}) ${isBonded ? '+ Surety Bond' : ''}. Click to inspect proof of coverage.`
      }
      className={`inline-flex items-center font-medium rounded-lg border ${sizeClasses[size]} ${
        isPending
          ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30'
          : 'bg-[#059669]/10 text-[#059669] dark:text-emerald-400 border-[#059669]/30'
      } ${interactiveClasses} ${className}`}
    >
      <ShieldCheck className={`${iconSizes[size]} shrink-0`} aria-hidden="true" />
      <span className="font-semibold tracking-tight whitespace-nowrap">{badgeText}</span>
      {isBonded && isVerified && (
        <span
          className="text-[9px] font-mono uppercase tracking-wider text-emerald-600/80 dark:text-emerald-400/80 hidden sm:inline"
          aria-hidden="true"
        >
          · COI
        </span>
      )}
    </button>
  );
}
