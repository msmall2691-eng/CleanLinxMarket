import { useState, type ReactNode } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, Search, SlidersHorizontal } from 'lucide-react';
import {
  activeStatuses,
  dueStatus,
  followUpLimit,
  queueNames,
  type AdminQueue,
  type FollowUp,
} from '../../lib/adminFollowUps';
import { JOB_STATUS_LABELS } from '../../types/linx';
import { auth } from '../../lib/firebase';
import type { AdminSchedule } from './useAdminSchedule';
import './operations.css';

export interface RecordRow {
  id: string;
  name: string;
  description: string;
  status: string;
  tags: string[];
  detail: ReactNode;
  actions: ReactNode;
  priority?: boolean;
}

const titles = {
  active: 'Active jobs',
  users: 'Users & account health',
  verifications: 'Cleaner verification',
  disputes: 'Disputes & payments',
};
const types = {
  active: activeStatuses.map((s) => JOB_STATUS_LABELS[s]),
  users: ['Homeowner', 'Rental host', 'Cleaner'],
  verifications: ['ID submitted', 'Missing ID', 'Background pending', 'Insurance pending'],
  disputes: ['Disputed', 'Failed', 'Captured', 'Partially refunded'],
};
const flags = {
  active: ['Overdue', 'Today', 'Upcoming', 'Missing date'],
  users: [
    'Needs attention',
    'Healthy',
    'Suspended',
    'Setup incomplete',
    'Active jobs',
    'iCal linked',
    'Payouts incomplete',
  ],
  verifications: ['ID verified', 'ID unverified', 'Listed', 'Hidden'],
  disputes: ['Needs attention', 'Scheduled today', 'Upcoming', 'Past'],
};
const scheduleOptions = ['Overdue', 'Due today', 'Scheduled', 'Unscheduled'];
const sorts = ['Priority', 'Name', 'Follow-up date', 'Status'];

function loadFilters(queue: AdminQueue, key: string) {
  let filters: unknown;
  try {
    filters = key ? JSON.parse(localStorage.getItem(key) || 'null') : null;
  } catch {}
  return [types[queue], flags[queue], scheduleOptions, sorts].map((choices, i) =>
    Array.isArray(filters) && choices.includes(filters[i]) ? (filters[i] as string) : '',
  );
}

type Selected = { id: string; version: string | null };

export function OperationsTable({
  queue,
  rows,
  schedule,
  initialSearch,
}: {
  queue: AdminQueue;
  rows: RecordRow[];
  schedule: AdminSchedule;
  initialSearch: string;
}) {
  const Heading = queue === 'active' ? 'h3' : 'h1';
  const uid = auth.currentUser?.uid;
  const key = uid ? 'linx:admin:view:1:' + uid + ':' + queue : '';
  const [filters, setFilters] = useState<string[]>(() =>
    initialSearch ? [] : loadFilters(queue, key),
  );
  const [search, setSearch] = useState(initialSearch);
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<Selected[]>([]);
  const [due, setDue] = useState('');
  const [edit, setEdit] = useState<(Selected & { date: string }) | null>(null);
  const [type, flag, when, sort] = filters;
  const { today, data, pending, find } = schedule;

  function resetSelection(next = 0) {
    setPage(next);
    setSelected([]);
    setEdit(null);
    setDue('');
  }
  function update(next: string[]) {
    setFilters(next);
    resetSelection();
    // Only fixed enum values persist. Search terms and record IDs stay in memory.
    try {
      if (key) localStorage.setItem(key, JSON.stringify(next));
    } catch {}
  }
  const words = search.trim().toLowerCase().split(/\s+/);
  const matched = rows
    .map((row) => ({ ...row, reminder: find(queue, row.id) }))
    .filter((row) => {
      if (type && !row.tags.includes(type)) return false;
      if (flag && !row.tags.includes(flag)) return false;
      if (when && data && dueStatus(row.reminder?.due, today) !== when) return false;
      const text = [row.name, row.description, row.id, row.status, ...row.tags]
        .join(' ')
        .toLowerCase();
      return words.every((word) => text.includes(word));
    });
  if (sort === 'Name') matched.sort((a, b) => a.name.localeCompare(b.name));
  if (sort === 'Status') matched.sort((a, b) => a.status.localeCompare(b.status));
  if (sort === 'Follow-up date')
    matched.sort((a, b) => (a.reminder?.due || '~').localeCompare(b.reminder?.due || '~'));
  const index = Math.min(page, Math.max(0, Math.ceil(matched.length / followUpLimit) - 1));
  const offset = index * followUpLimit;
  const visible = matched.slice(offset, offset + followUpLimit);
  const active = selected.filter((s) => visible.some((r) => r.id === s.id));
  const disabled = pending || !data;
  async function apply(targets: Selected[], date: string | null) {
    if (!targets.length || disabled) return;
    if (
      targets.length > 1 &&
      !window.confirm(
        (date ? 'Set staff follow-up to ' + date + ' for ' : 'Complete staff follow-up for ') +
          targets.length +
          ' records?',
      )
    )
      return;
    if (await schedule.save({ queue, targets, due: date })) {
      setSelected([]);
      setEdit(null);
      setDue('');
    }
  }
  const selector = (i: number, title: string, options: string[]) => (
    <select
      value={filters[i] || ''}
      aria-label={title}
      onChange={(e) => {
        const next = [...filters];
        next[i] = e.target.value;
        update(next);
      }}
    >
      <option value="">{title}</option>
      {options.map((option) => (
        <option key={option}>{option}</option>
      ))}
    </select>
  );
  return (
    <section className="ops" data-queue={queue}>
      <div className="ws-row">
        <Heading className="font-semibold">
          {titles[queue]}{' '}
          <span className="text-sm text-ink-muted">
            {matched.length} of {rows.length}
          </span>
        </Heading>
        <small>Staff follow-ups use Eastern time. Cleaning dates stay unchanged.</small>
      </div>
      <div className="ops-filters">
        <label>
          <Search size={15} />
          <input
            type="search"
            aria-label="Search records"
            placeholder="Search records"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              resetSelection();
            }}
          />
        </label>
        {selector(
          0,
          queue === 'active'
            ? 'All job statuses'
            : queue === 'users'
              ? 'All roles'
              : queue === 'disputes'
                ? 'All payments'
                : 'All checks',
          types[queue],
        )}
        {selector(1, queue === 'active' ? 'All dates' : 'All statuses', flags[queue])}
        {selector(2, 'All follow-ups', scheduleOptions)}
        {selector(3, 'Sort by', sorts)}
        <button
          className="ws-small"
          onClick={() => {
            setSearch('');
            update([]);
          }}
        >
          <SlidersHorizontal />
          Reset
        </button>
      </div>
      {active.length > 0 && (
        <div className="ops-bulk">
          <strong>{active.length} selected</strong>
          <input
            aria-label="Follow-up date for selection"
            type="date"
            min={today}
            value={due}
            onChange={(e) => setDue(e.target.value)}
          />
          <button
            className="ws-primary"
            disabled={disabled || !due || due < today}
            onClick={() => void apply(active, due)}
          >
            Schedule
          </button>
          <button
            className="ws-small"
            disabled={disabled || active.some((s) => !s.version)}
            onClick={() => void apply(active, null)}
          >
            Mark done
          </button>
          <button className="ws-small" onClick={() => resetSelection(index)}>
            Clear selection
          </button>
        </div>
      )}
      {!visible.length ? (
        <div className="glass-panel rounded-xl p-5 text-sm" role="status">
          {rows.length ? 'No matches. Adjust or reset your filters.' : 'No records in this queue.'}
        </div>
      ) : (
        <div className="ops-sheet">
          <table aria-label={titles[queue]}>
            <thead>
              <tr>
                <th>
                  <input
                    type="checkbox"
                    aria-label="Select current page"
                    disabled={disabled}
                    checked={active.length === visible.length}
                    onChange={(e) => {
                      setEdit(null);
                      setSelected(
                        e.target.checked
                          ? visible.map((r) => ({ id: r.id, version: r.reminder?.version ?? null }))
                          : [],
                      );
                    }}
                  />
                </th>
                <th>{queueNames[queue]}</th>
                <th>Status</th>
                <th>{queue === 'active' ? 'Cleaning date' : 'Details'}</th>
                <th>Staff follow-up</th>
                {queue !== 'active' && <th>Actions</th>}
              </tr>
            </thead>
            <tbody key={JSON.stringify(filters)}>
              {visible.map((row) => {
                const selectedRow = active.some((s) => s.id === row.id);
                const target = { id: row.id, version: row.reminder?.version ?? null };
                const status = dueStatus(row.reminder?.due, today);
                return (
                  <tr key={row.id} data-selected={selectedRow}>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={'Select ' + row.name}
                        checked={selectedRow}
                        disabled={disabled}
                        onChange={(e) => {
                          setEdit(null);
                          setSelected(
                            e.target.checked
                              ? [...active, target]
                              : active.filter((s) => s.id !== row.id),
                          );
                        }}
                      />
                    </td>
                    <td>
                      <strong>{row.name}</strong>
                      <small className="ops-description">{row.description}</small>
                    </td>
                    <td>
                      <span className="ops-pill" data-alert={row.priority}>
                        {row.status}
                      </span>
                    </td>
                    <td>{row.detail}</td>
                    <td>
                      {edit?.id === row.id ? (
                        <div className="ops-edit">
                          <input
                            type="date"
                            min={today}
                            value={edit.date}
                            onChange={(e) => setEdit({ ...edit, date: e.target.value })}
                            aria-label={'Staff follow-up for ' + row.name}
                          />
                          <button
                            disabled={disabled || !edit.date || edit.date < today}
                            onClick={() =>
                              void apply([{ id: edit.id, version: edit.version }], edit.date)
                            }
                          >
                            Save
                          </button>
                          {edit.version && (
                            <button
                              disabled={disabled}
                              onClick={() =>
                                void apply([{ id: edit.id, version: edit.version }], null)
                              }
                            >
                              Done
                            </button>
                          )}
                          <button onClick={() => setEdit(null)}>Cancel</button>
                        </div>
                      ) : (
                        <button
                          className="ops-schedule"
                          data-due={status}
                          disabled={disabled}
                          onClick={() => {
                            setSelected([]);
                            setEdit({ ...target, date: row.reminder?.due || today });
                          }}
                        >
                          <CalendarDays size={14} /> {!data ? '—' : row.reminder?.due || 'Schedule'}
                          {row.reminder && <small>{status}</small>}
                        </button>
                      )}
                    </td>
                    {queue !== 'active' && <td>{row.actions}</td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <div className="ws-row">
        <small>
          {visible.length
            ? offset + 1 + '–' + (offset + visible.length) + ' of ' + matched.length
            : '0 matches'}{' '}
          · Queue limit {queue === 'users' ? 300 : queue === 'verifications' ? 150 : 100}
        </small>
        {matched.length > followUpLimit && (
          <div className="flex gap-2">
            <button
              className="ws-small"
              disabled={!index}
              onClick={() => resetSelection(index - 1)}
            >
              <ChevronLeft /> Previous
            </button>
            <button
              className="ws-small"
              disabled={offset + visible.length >= matched.length}
              onClick={() => resetSelection(index + 1)}
            >
              Next <ChevronRight />
            </button>
          </div>
        )}
      </div>
    </section>
  );
}

export function FollowUpSummary({
  schedule,
  name,
  review,
}: {
  schedule: AdminSchedule;
  name: (row: FollowUp) => string;
  review: (row: FollowUp) => void;
}) {
  const { data, today, pending } = schedule;
  if (!data) return null;
  const overdue = data.items.filter((row) => row.due < today).length;
  const due = data.items.filter((row) => row.due === today).length;
  return (
    <details className="ops ops-summary" open={overdue + due > 0}>
      <summary>
        Staff follow-ups{' '}
        <span aria-live="polite">
          {overdue} overdue · {due} today · {data.items.length} total
        </span>
      </summary>
      {data.items.length === 0 ? (
        <p>Set a reminder from Active schedule, Users, Verifications or Disputes.</p>
      ) : (
        <ul>
          {data.items.map((row) => (
            <li key={row.queue + ':' + row.id}>
              <span data-due={dueStatus(row.due, today)}>
                {row.due} · {dueStatus(row.due, today)}
              </span>
              <button onClick={() => review(row)}>
                {queueNames[row.queue]} · {name(row) || row.id}
              </button>
              <button
                className="ws-small"
                disabled={pending}
                onClick={() =>
                  void schedule.save({
                    queue: row.queue,
                    targets: [{ id: row.id, version: row.version }],
                    due: null,
                  })
                }
              >
                Mark done
              </button>
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}
