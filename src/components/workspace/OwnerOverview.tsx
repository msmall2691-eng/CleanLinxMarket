import { useMemo, useRef, useState, type PointerEvent } from 'react';
import { ArrowDown, ArrowUp, CalendarDays, CircleCheck, GripVertical, Receipt, Repeat2 } from 'lucide-react';
import { formatReadableDate, todayIsoDate } from '../../lib/ical';
import { JOB_STATUS_LABELS, type Job, type Property } from '../../types/linx';
import { moveTile, ownerInsights, readTileOrder, type Reviewed, type TileId } from './ownerInsights';
import './OwnerOverview.css';

interface Props {
  uid: string;
  properties: Property[];
  jobs: Job[];
  isRental: boolean;
  reviewed?: Reviewed;
  onOpen: (jobId: string) => void;
  onSchedule: () => void;
  onLedger: () => void;
  onRepeat: (job: Job, date: string) => void;
}

const dollars = new Intl.NumberFormat('en-US', {
  currency: 'USD',
  style: 'currency',
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

export function OwnerOverview(props: Props) {
  if (!props.uid || !props.jobs.length) return null;
  return <Overview key={props.uid} {...props} />;
}

function Overview({
  uid,
  jobs,
  properties,
  isRental,
  reviewed,
  onOpen,
  onSchedule,
  onLedger,
  onRepeat,
}: Props) {
  const today = todayIsoDate();
  const data = useMemo(
    () => ownerInsights(jobs, properties, today, reviewed),
    [jobs, properties, today, reviewed],
  );
  const { action, suggestion, next, weekCount, sites, feeds, spent, paidCount } = data;
  const storageKey = 'linx.owner.overview.v1.' + uid + (isRental ? '.rental' : '.home');
  const [order, setOrder] = useState(() => {
    try {
      return readTileOrder(localStorage.getItem(storageKey));
    } catch {
      return readTileOrder(null);
    }
  });
  const [editing, setEditing] = useState<TileId | null>(null);
  const [target, setTarget] = useState<TileId | null>(null);
  const [announcement, announce] = useState('');
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const skipClick = useRef(false);
  const name = (job: Job) => job.propertyName || job.town || 'Cleaning';
  const repeat = suggestion && {
    icon: Repeat2,
    label: 'Repeat weekly · ' + formatReadableDate(suggestion.date),
    value: name(suggestion.job),
    title: 'Prepare a weekly job based on three consecutive visits',
    open: () => onRepeat(suggestion.job, suggestion.date),
  };

  const focus = action
    ? {
        icon: CircleCheck,
        label: action.label,
        value: name(action.job),
        open: () => onOpen(action.job.id),
      }
    : repeat ||
      (next
        ? {
            icon: CircleCheck,
            label: JOB_STATUS_LABELS[next.status] + ' · ' + formatReadableDate(next.scheduledDate),
            value: name(next),
            open: () => onOpen(next.id),
          }
        : {
            icon: CircleCheck,
            label: 'Next cleaning',
            value: 'None scheduled',
            open: onSchedule,
          });
  const count = weekCount + (weekCount === 1 ? ' job' : ' jobs');
  const activity = sites
    ? sites + (sites === 1 ? ' property' : ' properties')
    : isRental && feeds
      ? feeds + (feeds === 1 ? ' iCal feed' : ' iCal feeds')
      : '';
  const tiles = {
    focus,
    schedule: {
      icon: CalendarDays,
      label: 'Next 7 days',
      value: [count, activity].filter(Boolean).join(' · '),
      open: onSchedule,
    },
    expenses: {
      icon: Receipt,
      label: 'Cleaning spend',
      title: 'Settled cleanings including tips, across your job history',
      value: dollars.format(spent) + ' · ' + paidCount + ' paid',
      open: onLedger,
    },
  };

  function move(id: TileId, to: number) {
    const updated = moveTile(order, id, to);
    setEditing(null);
    if (updated === order) return;
    setOrder(updated);
    announce(tiles[id].label + ' moved to position ' + (to + 1) + ' of ' + order.length);
    try {
      localStorage.setItem(storageKey, JSON.stringify(updated));
    } catch {
      /* Still allow reordering when the browser blocks storage. */
    }
  }

  function tileAt(event: PointerEvent<HTMLButtonElement>) {
    const el = document
      .elementFromPoint(event.clientX, event.clientY)
      ?.closest<HTMLElement>('[data-owner-tile]');
    return (el?.dataset.ownerTile as TileId) || null;
  }

  if (!next && !paidCount && !action && !suggestion) return null;

  return (
    <section className="owner-overview" aria-label="Cleaning overview">
      <span role="status" className="sr-only">
        {announcement}
      </span>
      {order.map((id, index) => {
        const tile = tiles[id];
        const Icon = tile.icon;
        const label = tile.label + ' · ' + tile.value;
        const title = 'title' in tile && typeof tile.title === 'string' ? tile.title + ' · ' + label : label;
        return (
          <div
            className="overview-tile"
            key={id}
            data-owner-tile={id}
            data-target={target === id}
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget)) setEditing(null);
            }}
          >
            {id === 'schedule' && action && repeat ? (
              <div className="overview-dual">
                <button type="button" onClick={onSchedule}>
                  {tile.label} · {tile.value}
                </button>
                <button type="button" onClick={repeat.open} title={repeat.title + ' · ' + repeat.value}>
                  {repeat.label} · {repeat.value}
                </button>
              </div>
            ) : (
              <button type="button" className="overview-action" title={title} onClick={tile.open}>
                <Icon aria-hidden="true" />
                <span>
                  <span>{tile.label}</span>
                  <strong>{tile.value}</strong>
                </span>
              </button>
            )}
            <button
              type="button"
              className="overview-grip"
              aria-expanded={editing === id}
              title="Drag to reorder, or use the arrow keys"
              aria-label={'Reorder ' + tile.label}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  drag.current = null;
                  setTarget(null);
                  setEditing(null);
                }
                if (['ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown'].includes(event.key)) {
                  event.preventDefault();
                  move(id, index + (['ArrowLeft', 'ArrowUp'].includes(event.key) ? -1 : 1));
                }
              }}
              onClick={(event) => {
                if (event.detail && skipClick.current) return;
                setEditing(editing === id ? null : id);
                event.currentTarget.focus();
              }}
              onPointerDown={(event) => {
                if (!event.isPrimary || event.button !== 0) return;
                skipClick.current = false;
                drag.current = { x: event.clientX, y: event.clientY, moved: false };
                event.currentTarget.setPointerCapture(event.pointerId);
              }}
              onPointerMove={(event) => {
                const from = drag.current;
                if (
                  !from ||
                  !event.isPrimary ||
                  Math.hypot(event.clientX - from.x, event.clientY - from.y) < 5
                )
                  return;
                from.moved = true;
                setEditing(null);
                setTarget(tileAt(event));
              }}
              onPointerUp={(event) => {
                if (!event.isPrimary) return;
                const over = tileAt(event);
                skipClick.current = !!drag.current?.moved;
                if (over && drag.current?.moved) move(id, order.indexOf(over));
                drag.current = null;
                setTarget(null);
              }}
              onPointerCancel={() => {
                drag.current = null;
                setTarget(null);
              }}
            >
              <GripVertical aria-hidden="true" />
            </button>
            {editing === id && (
              <div
                className="overview-move"
                onPointerDown={(e) => e.preventDefault()}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') setEditing(null);
                }}
              >
                <button
                  type="button"
                  aria-label="Move earlier"
                  disabled={!index}
                  onClick={() => move(id, index - 1)}
                >
                  <ArrowUp />
                </button>
                <button
                  type="button"
                  aria-label="Move later"
                  disabled={index === order.length - 1}
                  onClick={() => move(id, index + 1)}
                >
                  <ArrowDown />
                </button>
              </div>
            )}
          </div>
        );
      })}
    </section>
  );
}
