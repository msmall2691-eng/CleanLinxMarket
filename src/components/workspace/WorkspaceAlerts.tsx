import { useEffect, useRef, useState } from 'react';
import { collection, limit, onSnapshot, orderBy, query, where } from 'firebase/firestore';
import { Bell, Settings2, X } from 'lucide-react';
import { db } from '../../lib/firebase';
import { markNotificationRead } from '../../services/linxFirestore';
import { JOB_STATUS_LABELS, type Job, type MarketplaceNotification } from '../../types/linx';
import { needsPayment } from '../../lib/jobState';
import { formatReadableDate } from '../../lib/ical';

interface Props {
  uid: string;
  jobs: Map<string, Job>;
  cleaner: boolean;
  inspect: (job: Job) => void;
  preferences: () => void;
}

function nextAction(job: Job, cleaner: boolean) {
  if (cleaner) {
    if (job.status === 'pending_acceptance' || job.selectedBidId && job.status === 'open') return 'Respond to request';
    if (job.status === 'hired') return 'View arrival details';
    if (job.status === 'arrived') return 'Open checklist';
  } else {
    if (needsPayment(job)) return 'Check photos and pay';
    if (job.status === 'open' && job.applicantCount) return 'Review applicants';
  }
  return 'View job';
}

export function WorkspaceAlerts({uid, jobs, cleaner, inspect, preferences}: Props) {
  const [inboxItems, setAlerts] = useState<MarketplaceNotification[] | null>(null);
  const [error, setError] = useState('');
  const [attempt, retry] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!uid) return;
    setError('');
    const inbox = query(collection(db, 'notifications'), where('recipientUid','==',uid), orderBy('createdAt', 'desc'), limit(40));
    return onSnapshot(inbox, snap => {
      setAlerts(snap.docs.map(doc => ({...doc.data(), id:doc.id} as MarketplaceNotification)));
    }, () => setError('Notifications couldn’t load.'));
  }, [uid, attempt]);
  const alerts = inboxItems?.filter(item => !item.jobId || jobs.has(item.jobId));
  const unread = alerts?.filter(alert => !alert.read).length ?? 0;
  function mark(alert: MarketplaceNotification) {
    if (alert.id && !alert.read) {
      void markNotificationRead(alert.id).catch(() => setError('Couldn’t mark this notification as read.'));
    }
  }
  return <>
    <button className="ws-icon ws-bell" type="button" title="Notifications" aria-label={`Notifications, ${unread} unread`}
      aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}><Bell/>{unread > 0 && <b>{unread}</b>}</button>
    <dialog ref={dialog} className="ws-alerts" aria-labelledby="updates-title" onClick={e => {if(e.target === dialog.current) dialog.current?.close();}}>
      <div>
        <header className="ws-row"><h2 id="updates-title">Notifications</h2>
          <button className="ws-icon ml-auto" type="button" aria-label="Notification settings" onClick={() => {dialog.current?.close(); preferences();}}><Settings2/></button>
          <button className="ws-icon" type="button" aria-label="Close notifications" onClick={() => dialog.current?.close()}><X/></button>
        </header>
        {error && <p role="alert">{error} <button type="button" className="text-accent" onClick={() => retry(n=>n+1)}>Retry</button></p>}
        {!error && !alerts && <p role="status">Checking for updates…</p>}
        {alerts?.length === 0 && <p>You're caught up. Booking and payment updates will appear here.</p>}
        {alerts?.map(alert => {
          const job = jobs.get(alert.jobId);
          return <article key={alert.id} data-read={alert.read}>
            <strong>{alert.title}</strong>
            <p>{alert.body}</p>
            {job && <p>{job.propertyName} · {formatReadableDate(job.scheduledDate)} · {JOB_STATUS_LABELS[job.status]}</p>}
            {job ? <button type="button" onClick={() => {mark(alert);dialog.current?.close();inspect(job);}}>{nextAction(job,cleaner)} →</button>
              : !alert.read && <button type="button" onClick={() => mark(alert)}>Mark as read</button>}
          </article>;
        })}
      </div>
    </dialog>
  </>;
}
