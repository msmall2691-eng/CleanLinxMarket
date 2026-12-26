import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetchJson } from '../../lib/apiClient';
import {
  followUpKey,
  type AdminQueue,
  type FollowUp,
  type ScheduleChange,
} from '../../lib/adminFollowUps';
import { getTodayIsoDateInTimezone } from '../../lib/timezone';

const endpoint = '/api/admin/follow-ups';
type Schedule = { items: FollowUp[]; truncated: boolean };

export function useAdminSchedule(refreshKey: number) {
  const [data, setData] = useState<Schedule>();
  const [today, setToday] = useState(getTodayIsoDateInTimezone());
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const sequence = useRef(0);
  const saving = useRef(false);

  const refresh = useCallback(async () => {
    if (saving.current) return;
    const token = ++sequence.current;
    try {
      const response = await apiFetchJson<Schedule>(endpoint, { method: 'GET', maxRetries: 0 });
      if (token !== sequence.current) return;
      if (!Array.isArray(response?.items)) throw new Error('Missing reminder list');
      setData(response);
      setError('');
    } catch {
      if (token !== sequence.current) return;
      setData(undefined);
      setError('Staff reminders unavailable. Refresh to retry.');
    }
  }, []);

  useEffect(() => {
    void refresh();
    let last = Date.now();
    // The Eastern day rolls over even when a staff dashboard stays open overnight.
    function check() {
      if (document.hidden) return;
      setToday(getTodayIsoDateInTimezone());
      if (Date.now() - last >= 120000) {
        last = Date.now();
        void refresh();
      }
    }
    const timer = window.setInterval(check, 30000);
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    return () => {
      ++sequence.current;
      clearInterval(timer);
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', check);
    };
  }, [refreshKey, refresh]);

  const byId = new Map(data?.items.map((item) => [followUpKey(item.queue, item.id), item]));
  function find(queue: AdminQueue, id: string) {
    return byId.get(followUpKey(queue, id));
  }

  async function save(change: ScheduleChange) {
    if (!data || saving.current) return false;
    saving.current = true;
    ++sequence.current;
    setPending(true);
    setNotice('');
    setError('');
    let success = false;
    try {
      await apiFetchJson(endpoint, { method: 'POST', body: change, maxRetries: 0 });
      success = true;
      setNotice(
        (change.due ? 'Scheduled' : 'Completed') +
          ' ' +
          change.targets.length +
          ' staff follow-up' +
          (change.targets.length === 1 ? '.' : 's.'),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save reminders. Refresh and retry.');
    } finally {
      saving.current = false;
      if (success) await refresh();
      setPending(false);
    }
    return success;
  }

  return { data, today, pending, error, notice, save, find, refresh };
}
export type AdminSchedule = ReturnType<typeof useAdminSchedule>;
