import type { ParsedTurnoverEvent } from '../types/linx';

function formatIcalDate(raw: string): string | null {
  const digits = raw.replace(/[^0-9]/g, '');
  if (digits.length < 8) return null;
  return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`;
}

function addDaysIso(baseDate: Date, offsetDays: number): string {
  const d = new Date(baseDate);
  d.setDate(d.getDate() + offsetDays);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function generateSampleAirbnbIcs(propertyName: string): string {
  const today = new Date();
  const stay1Start = addDaysIso(today, 1).replace(/-/g, '');
  const stay1End = addDaysIso(today, 4).replace(/-/g, '');
  const stay2Start = addDaysIso(today, 4).replace(/-/g, '');
  const stay2End = addDaysIso(today, 8).replace(/-/g, '');
  const stay3Start = addDaysIso(today, 10).replace(/-/g, '');
  const stay3End = addDaysIso(today, 14).replace(/-/g, '');

  return [
    'BEGIN:VCALENDAR',
    'PRODID:-//Airbnb Inc//Hosting Calendar 1.0//EN',
    'VERSION:2.0',
    'BEGIN:VEVENT',
    `UID:abnb-${stay1End}-01@airbnb.com`,
    `DTSTART;VALUE=DATE:${stay1Start}`,
    `DTEND;VALUE=DATE:${stay1End}`,
    `SUMMARY:Reserved (${propertyName})`,
    'END:VEVENT',
    'BEGIN:VEVENT',
    `UID:abnb-${stay2End}-02@airbnb.com`,
    `DTSTART;VALUE=DATE:${stay2Start}`,
    `DTEND;VALUE=DATE:${stay2End}`,
    `SUMMARY:Reserved (${propertyName})`,
    'END:VEVENT',
    'BEGIN:VEVENT',
    `UID:abnb-${stay3End}-03@airbnb.com`,
    `DTSTART;VALUE=DATE:${stay3Start}`,
    `DTEND;VALUE=DATE:${stay3End}`,
    `SUMMARY:Reserved (${propertyName})`,
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\n');
}

/**
 * Parses standard RFC 5545 .ics (Airbnb / VRBO) text into checkout turnover jobs.
 * Detects back-to-back check-ins on the same day automatically.
 */
export function parseAirbnbIcs(icsText: string): ParsedTurnoverEvent[] {
  const blocks = icsText.split('BEGIN:VEVENT').slice(1);
  const rawBookings: { uid: string; start: string; end: string; summary: string }[] = [];

  for (const block of blocks) {
    const endIdx = block.indexOf('END:VEVENT');
    const body = endIdx >= 0 ? block.slice(0, endIdx) : block;
    const lines = body.replace(/\r\n[ \t]/g, '').split(/\r?\n/);

    let uid = '';
    let start = '';
    let end = '';
    let summary = 'Guest Reservation';

    for (const line of lines) {
      if (line.startsWith('UID:')) uid = line.slice(4).trim();
      else if (line.startsWith('DTSTART')) {
        const val = line.split(':').slice(1).join(':').trim();
        start = formatIcalDate(val) ?? '';
      } else if (line.startsWith('DTEND')) {
        const val = line.split(':').slice(1).join(':').trim();
        end = formatIcalDate(val) ?? '';
      } else if (line.startsWith('SUMMARY:')) {
        summary = line.slice(8).trim();
      }
    }

    if (end && !summary.toLowerCase().includes('not available')) {
      rawBookings.push({
        uid: uid || `ical_${end}`,
        start,
        end,
        summary,
      });
    }
  }

  rawBookings.sort((a, b) => a.end.localeCompare(b.end));
  const checkInDates = new Set(rawBookings.map((b) => b.start));

  return rawBookings.map((booking) => {
    const sameDayFlip = checkInDates.has(booking.end);
    return {
      uid: booking.uid,
      summary: booking.summary,
      checkoutDate: booking.end,
      nextCheckinDate: sameDayFlip ? booking.end : undefined,
      sameDayFlip,
      timeWindow: sameDayFlip ? '10:30 AM – 3:30 PM' : '11:00 AM – 4:00 PM',
      note: sameDayFlip
        ? 'Airbnb guest checks out 10:00 AM · Next guest checks in 4:00 PM (same-day flip)'
        : 'Airbnb guest checks out 10:00 AM · Open afternoon window',
    };
  });
}

export function getDayKeyFromDate(dateStr: string): 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun' {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  const map: ('sun' | 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat')[] = [
    'sun',
    'mon',
    'tue',
    'wed',
    'thu',
    'fri',
    'sat',
  ];
  return map[dt.getDay()] ?? 'mon';
}

export function formatReadableDate(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

export function todayIsoDate(offsetDays = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}
