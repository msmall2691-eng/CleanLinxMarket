import React from 'react';
import { Award, Check, Leaf, Shield, Sparkles } from 'lucide-react';
import { type CleanerProfile } from '../types/linx';

export interface CleanerCertificationsBadgeProps {
  cleaner: CleanerProfile;
  onClick?: () => void;
  size?: 'sm' | 'md' | 'lg';
}

export function CleanerCertificationsBadge({
  cleaner,
  onClick,
  size = 'md',
}: CleanerCertificationsBadgeProps) {
  const hasEco = Boolean(cleaner.ecoCertified);
  const hasDeep = Boolean(cleaner.deepCertified);
  const hasOsha = Boolean(cleaner.oshaCertified);

  if (!hasEco && !hasDeep && !hasOsha) {
    return null;
  }

  const paddingClass = size === 'sm' ? 'px-2 py-0.5 text-[10px]' : size === 'lg' ? 'px-3 py-1.5 text-xs' : 'px-2.5 py-1 text-[11px]';
  const iconSize = size === 'sm' ? 'w-3 h-3' : size === 'lg' ? 'w-4 h-4' : 'w-3.5 h-3.5';

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {hasEco && (
        <button
          type="button"
          onClick={onClick}
          className={`inline-flex items-center gap-1 font-semibold rounded-full bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border border-emerald-500/25 ${paddingClass} ${onClick ? 'cursor-pointer hover:bg-emerald-500/20' : 'cursor-default'}`}
          title="Self-reported eco-friendly cleaning training (not independently verified by Linx)"
        >
          <Leaf className={iconSize} aria-hidden="true" />
          <span>Eco-Friendly (Self-Reported)</span>
        </button>
      )}

      {hasDeep && (
        <button
          type="button"
          onClick={onClick}
          className={`inline-flex items-center gap-1 font-semibold rounded-full bg-sky-500/12 text-sky-700 dark:text-sky-300 border border-sky-500/25 ${paddingClass} ${onClick ? 'cursor-pointer hover:bg-sky-500/20' : 'cursor-default'}`}
          title="Self-reported deep clean & turnover specialty (not independently verified by Linx)"
        >
          <Sparkles className={iconSize} aria-hidden="true" />
          <span>Deep Clean (Self-Reported)</span>
        </button>
      )}

      {hasOsha && (
        <button
          type="button"
          onClick={onClick}
          className={`inline-flex items-center gap-1 font-semibold rounded-full bg-amber-500/12 text-amber-700 dark:text-amber-400 border border-amber-500/25 ${paddingClass} ${onClick ? 'cursor-pointer hover:bg-amber-500/20' : 'cursor-default'}`}
          title="Self-reported OSHA safety training (not independently verified by Linx)"
        >
          <Shield className={iconSize} aria-hidden="true" />
          <span>OSHA Safety (Self-Reported)</span>
        </button>
      )}
    </div>
  );
}

