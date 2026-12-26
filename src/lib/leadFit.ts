import type { CleanerProfile, Job } from '../types/linx.ts';
import {
  parseAvailabilityWindow,
  isTownInCleanerServiceArea,
  getDayKeyFromIsoDate,
  mapCleanTypeToServiceKey,
} from './bookingEligibility.ts';
import { parseTimeWindowStrict } from './slotReservation.ts';
import { estimateCleanMinutes } from './turnoverPricing.ts';

export function fitsWindow(
  window: string,
  a: {
    dayAvailable: boolean;
    weeklyHours: string;
    travelBufferMinutes: number;
    busyIntervals: { startMinute: number; endMinute: number; slotType: string }[];
  },
) {
  const w = parseTimeWindowStrict(window),
    hours = parseAvailabilityWindow(a.weeklyHours);
  return (
    !!w &&
    a.dayAvailable &&
    hours.available &&
    w.startMinutes >= hours.startMinutes &&
    w.endMinutes <= hours.endMinutes &&
    !a.busyIntervals.some((b) => {
      const extra = b.slotType === 'appointment' ? a.travelBufferMinutes : 0;
      return w.startMinutes < b.endMinute + extra && w.endMinutes > b.startMinute - extra;
    })
  );
}
export function leadFit(c: CleanerProfile, j: Job, scheduled: Job[] = []) {
  const day = getDayKeyFromIsoDate(j.scheduledDate);
  const { covered } = isTownInCleanerServiceArea(c, j.town);
  const hourly =
    (j.postedPrice * (1 - (j.platformFeePct ?? 10) / 100) * 60) /
    estimateCleanMinutes(j.beds, j.baths, j.sqft, j.cleanType);
  const available =
    day &&
    fitsWindow(j.timeWindow, {
      dayAvailable: !c.blockedDates?.includes(j.scheduledDate),
      weeklyHours: c.availability?.[day] || 'Off',
      travelBufferMinutes: 0,
      busyIntervals: scheduled.flatMap(other => {
        if (other.id === j.id || other.scheduledDate !== j.scheduledDate) return [];
        const window = parseTimeWindowStrict(other.timeWindow);
        return window ? [{startMinute: window.startMinutes, endMinute: window.endMinutes, slotType: 'appointment'}] : [];
      }),
    });
  const local =
    covered &&
    (!c.servicesOffered?.length ||
      c.servicesOffered.includes(mapCleanTypeToServiceKey(j.cleanType)));
  return {
    local,
    available: Boolean(available),
    score: Number(local) * 4 + Number(!!available) * 2 + Number(hourly >= c.hourlyGuide),
    hourly,
  };
}
