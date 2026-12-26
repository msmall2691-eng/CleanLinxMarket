import { useMemo, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, MessageSquare } from 'lucide-react';
import type { Job } from '../../types/linx';
import { JOB_STATUS_LABELS } from '../../types/linx';
import { todayIsoDate } from '../../lib/ical';

interface Props {
  jobs: Job[];
  open: (id: string) => void;
  message: (id: string) => void;
  chatJobs: Job[];
  create?: (date: string) => void;
}

function plusDays(date: string, days: number) {
  const value = new Date(date + 'T12:00:00Z');
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function minutes(job: Job) {
  const parsed = job.timeWindow.match(/^(\d{1,2}):(\d\d)\s*(am|pm)?/i);
  if (!parsed) return 1440;
  const hour = parsed[3] ? +parsed[1] % 12 + (parsed[3].toLowerCase() === 'pm' ? 12 : 0) : +parsed[1];
  return hour * 60 + +parsed[2];
}

export function JobSchedule({ jobs, open, message, chatJobs, create }: Props) {
  const today = todayIsoDate();
  const [start, setStart] = useState(today);
  const [selected, setSelected] = useState<string | null>(null);
  const week = Array.from({ length: 7 }, (_, index) => plusDays(start, index));
  const dateLabel = (iso: string, options: Intl.DateTimeFormatOptions) =>
    new Date(iso + 'T12:00:00').toLocaleDateString('en-US', options);
  const scheduled = useMemo(() => jobs.filter(j => !['cancelled','expired'].includes(j.status))
    .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate) || minutes(a) - minutes(b)), [jobs]);
  const day = selected || week.find(date => scheduled.some(job => job.scheduledDate === date)) || start;
  const onDay = scheduled.filter(job => job.scheduledDate === day);
  function move(date: string) { setStart(date); setSelected(null); }
  return (
    <section className="ws-week glass-panel" aria-label="Cleaning schedule">
      <div className="ws-row">
        <h2><CalendarDays />{dateLabel(day, { month:'long', year:'numeric' })}</h2>
        <div className="flex items-center gap-1">
          <button type="button" className="ws-small" onClick={() => { move(today); setSelected(today); }}>Today</button>
          <button type="button" className="ws-icon" aria-label="Previous week" onClick={() => move(plusDays(start,-7))}><ChevronLeft /></button>
          <button type="button" className="ws-icon" aria-label="Next week" onClick={() => move(plusDays(start,7))}><ChevronRight /></button>
        </div>
      </div>
      <div className="ws-days">
        {week.map(iso => {
          const count = scheduled.filter(job => job.scheduledDate === iso).length;
          return <button type="button" key={iso} onClick={() => setSelected(iso)} aria-pressed={day === iso}
            aria-label={dateLabel(iso, {dateStyle:'full'}) + ', ' + count + (count === 1 ? ' job' : ' jobs')}>
            <span>{dateLabel(iso,{weekday:'short'})}</span>
            <strong>{Number(iso.slice(-2))}</strong>
            <i data-busy={!!count} />
          </button>;
        })}
      </div>
      <div className="ws-row ws-day-title" aria-live="polite">
        <b>{dateLabel(day, {weekday:'short', month:'short', day:'numeric'})}</b>
        {create && day >= today && <button type="button" onClick={() => create(day)}>+ Post for this day</button>}
      </div>
      {!onDay.length && <p className="text-sm text-ink-muted pb-2">No cleanings scheduled.</p>}
      {onDay.map(job => <div key={job.id} className="ws-appointment">
        <button type="button" onClick={() => open(job.id)}>
          <strong>{job.timeWindow}</strong><span>{job.propertyName}</span>
          <small>{JOB_STATUS_LABELS[job.status]}</small>
        </button>
        {chatJobs.some(j => j.id === job.id) && <button type="button" className="ws-icon" aria-label={'Open chat for '+ job.propertyName} onClick={() => message(job.id)}><MessageSquare /></button>}
      </div>)}
    </section>
  );
}
