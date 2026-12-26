import { useEffect, useState } from 'react';
import { apiFetchJson } from '../lib/apiClient';
import { calculateInstantQuote, estimateCleanMinutes } from '../lib/turnoverPricing';
import type { CleanType } from '../types/linx';

interface Area {
  open?: number | null;
  capped?: boolean;
  zip: string;
  town: string;
  housing: string;
  count: number;
  hourly: number | null;
}
export function useMarket(
  address: string,
  town: string,
  beds: number,
  baths: number,
  sqft: number,
  cleanType: CleanType,
  preview = false,
) {
  const zip = address.trim().match(/\b(\d{5})(?:-\d{4})?$/)?.[1];
  const [result, set] = useState<Area>();
  useEffect(() => {
    if (!zip) return;
    let active = true;
    const timer = setTimeout(() => {
      apiFetchJson<Area>((preview ? '/api/public/market/' : '/api/market/') + zip, {
        method: 'GET',
        requireAuth: !preview,
        maxRetries: 0,
      })
        .then((data) => {
          if (active) set(data);
        })
        .catch(() => {
          if (active) set({ zip, town: '', housing: '', hourly: null, count: 0 });
        });
    }, 300);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [zip, preview]);
  const area = result?.zip === zip ? result : undefined;
  const hourly =
    area && (!town.trim() || town.trim().toLowerCase() === area.town.toLowerCase())
      ? area.hourly
      : null;
  const model = calculateInstantQuote({ beds, baths, sqft, cleanType });
  const price = hourly
    ? Math.max(
        30,
        Math.min(
          5000,
          Math.round((hourly * estimateCleanMinutes(beds, baths, sqft, cleanType)) / 54),
        ),
      )
    : model.recommendedUsd;
  const source = hourly
    ? '$' +
      hourly +
      '/hr median · ' +
      area!.count +
      ' verified cleaner profiles serving ' +
      area!.town
    : 'LINX size estimate · ' +
      (!zip ? 'Include ZIP for local data' : !area ? 'Checking ZIP…' : 'Local rate unavailable');
  return {
    price,
    area,
    source,
    duration: model.estimatedLabel,
    low: hourly ? Math.round(price * 0.9) : model.rangeLowUsd,
    high: hourly ? Math.round(price * 1.12) : model.rangeHighUsd,
  };
}
export function MarketGuide({
  guide: g,
  offer,
}: {
  guide: ReturnType<typeof useMarket>;
  offer?: number;
}) {
  return (
    <div aria-live="polite" className="rounded-xl border border-accent-line p-3 bg-accent-soft text-sm space-y-1">
      <div className="flex flex-wrap justify-between gap-1">
        <strong>Estimated market rate</strong>
        <strong className="tabular-nums">
          ${g.low} – ${g.high}
        </strong>
      </div>
      <p className="leading-relaxed">
        {g.source} · ~{g.duration} solo
      </p>
      {g.area?.housing && (
        <p>
          {g.area.zip} · {g.area.housing}
        </p>
      )}
      {!!offer && (
        <p className="font-semibold">
          {offer < g.low
            ? 'Below estimate · may attract fewer replies'
            : offer > g.high
              ? 'Above estimate'
              : 'Within estimated range'}
        </p>
      )}
    </div>
  );
}
