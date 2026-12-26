import { useEffect, useState } from 'react';
import { listRecurringPlans, scheduleNextRecurringOccurrence, toggleRecurringPlanActive } from '../../services/linxFirestore';
import { JOB_RECURRENCE_LABELS, type Property, type RecurringServicePlan } from '../../types/linx';

export function RepeatVisits({uid, name, properties, onCreated}: {
  uid: string;
  name: string;
  properties: Property[];
  onCreated: (id:string) => void;
}) {
  const [plans,setPlans] = useState<RecurringServicePlan[]>([]);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  useEffect(() => {
    let current = true;
    listRecurringPlans(uid).then(items => {
      if (current) setPlans(items.sort((a,b) => a.nextOccurrenceDate.localeCompare(b.nextOccurrenceDate)));
    }).catch(() => { if (current) setError('Could not load repeating plans.'); });
    return () => { current = false; };
  }, [uid]);

  async function act(plan: RecurringServicePlan, post: boolean) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      if (!post) {
        await toggleRecurringPlanActive(plan.id,!plan.active);
        setPlans(items => items.map(p => p.id === plan.id ? {...p, active:!p.active} : p));
        return;
      }
      const property = properties.find(p => p.id === plan.propertyId);
      if (!property?.streetAddress) {
        setError('This plan needs a saved property address. Use Post New Cleaning Job to review the details.');
        return;
      }
      const result = await scheduleNextRecurringOccurrence(uid,name,plan,property,
        {requirePreferredCleaner:!!plan.preferredCleanerId});
      onCreated(result.jobId);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Check My Jobs before trying again.');
    } finally { setBusy(false); }
  }

  if (!plans.length && !error) return null;
  return <section className="rounded-2xl border border-line bg-surface-solid p-4 mb-5">
    <h2 className="font-semibold text-ink">Repeating cleanings</h2>
    <p className="text-xs text-ink-muted mt-1">Review and post each next visit here. Pausing keeps existing jobs.</p>
    {error && <p role="alert" className="text-danger text-sm">{error}</p>}
    {plans.map(p => <div key={p.id} className="flex flex-wrap gap-3 items-center justify-between border-t border-line mt-3 pt-3 text-sm">
      <div><strong>{p.propertyName} · {JOB_RECURRENCE_LABELS[p.recurrence]}</strong>
        <p>{p.nextOccurrenceDate} · {p.timeWindow} · ${p.pricePerVisit}</p>
        <p className="text-xs text-ink-muted">{p.preferredCleanerId ? 'Private booking with '+(p.preferredCleanerName || 'your cleaner')+' · May confirm instantly' : 'Open to local cleaners'}</p>
      </div>
      <div className="flex gap-3">
        <button disabled={busy} onClick={()=>act(p,false)}>{p.active?'Pause':'Resume'}</button>
        {p.active && <button disabled={busy} className="rounded-full bg-cta text-cta-ink px-4 py-2" onClick={()=>act(p,true)}>
          {p.preferredCleanerId?'Book next visit':'Post next visit'}
        </button>}
      </div>
    </div>)}
  </section>;
}
