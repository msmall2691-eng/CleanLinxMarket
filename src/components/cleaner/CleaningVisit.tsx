import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Camera, Check, KeyRound, Navigation, MapPin } from 'lucide-react';
import { compressRoomPhotoFile } from '../../lib/jobPhotos';
import { formatReadableDate } from '../../lib/ical';
import { addJobPhoto, fetchJobAccessDetails } from '../../services/linxFirestore';
import { FIELD_LIMITS, type Job, type JobAccessDetails, type JobPhoto } from '../../types/linx';
import { SafeImage } from '../SafeImage';
import { directionsUrl, nextVisit, proofStage, proofStages, visitTasks, type ProofStage } from './visitPlan';
import './cleaningVisit.css';

interface Props {
  job: Job;
  uid: string;
  assignedJobs: Job[];
  access: JobAccessDetails | null;
  loadingAccess: boolean;
  photos: JobPhoto[];
  loadingPhotos: boolean;
  busy: boolean;
  onStatus: (step: 'on_the_way' | 'arrived' | 'completed') => Promise<void>;
  onEntry: () => void;
  children: ReactNode;
}

function Directions({ url }: { url: string }) {
  return (
    <a href={url} className="visit-button" rel="noopener noreferrer" target="_blank"
      aria-label="Get directions in Google Maps">
      <Navigation aria-hidden="true" size={16} /> Directions
    </a>
  );
}

function NextStop({ job, uid }: { job: Job; uid: string }) {
  const [access, setAccess] = useState<JobAccessDetails | null>();
  useEffect(() => {
    let active = true;
    fetchJobAccessDetails(job.id)
      .then(details => { if (active) setAccess(details); })
      .catch(() => { if (active) setAccess(null); });
    return () => { active = false; };
  }, [job.id]);
  const url = directionsUrl(job, uid, access ?? null);
  return (
    <div className="space-y-2">
      <p className="text-xs text-ink-secondary">Next stop · {formatReadableDate(job.scheduledDate)}</p>
      <p className="font-semibold">{job.propertyName} · {job.town}</p>
      <p>{job.timeWindow}</p>
      {url ? <Directions url={url} /> : (
        <p className="text-sm text-ink-secondary">{access === undefined ? 'Checking address…' : 'Open the next booking to confirm the address.'}</p>
      )}
    </div>
  );
}

// A private checklist for this cleaner in this tab. No notes or images in storage.
function readChecks(key: string): string[] {
  try {
    const ids = JSON.parse(sessionStorage.getItem(key) || '[]');
    if (Array.isArray(ids)) return ids.filter(id => typeof id === 'string');
  } catch { /* The checklist also works without storage. */ }
  return [];
}

export function CleaningVisit({
  job, uid, assignedJobs, access, loadingAccess, photos, loadingPhotos, busy, onStatus, onEntry, children,
}: Props) {
  const arrived = job.status === 'arrived';
  const finished = job.status === 'completed' || job.status === 'paid';
  const url = directionsUrl(job, uid, access);
  const next = finished ? nextVisit(job, assignedJobs, uid) : undefined;
  const storageKey = JSON.stringify(['linx-visit', uid, job.id, job.cleanType]);
  const [checks, setChecks] = useState(() => readChecks(storageKey));
  const [preview, setPreview] = useState<{ stage: ProofStage; src: string } | null>(null);
  const [working, setWorking] = useState('');
  const [error, setError] = useState('');
  const [uploaded, setUploaded] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [expandedPhoto, setExpandedPhoto] = useState('');
  const wasStarted = useRef(!finished);
  const tasks = visitTasks(job, photos);
  const count = tasks.filter(t => checks.includes(t.id)).length;
  const proof = photos.filter(p => p.photoRole === 'completion_proof');
  const full = proof.length >= FIELD_LIMITS.jobPhotosMax;
  const disabled = busy || !!working;
  const blocked = disabled || !!preview;

  useEffect(() => {
    try {
      if (finished || !checks.length) sessionStorage.removeItem(storageKey);
      else sessionStorage.setItem(storageKey, JSON.stringify(checks));
    } catch { /* Keep the in-memory state. */ }
  }, [checks, storageKey, finished]);

  async function preparePhoto(file: File, stage: ProofStage) {
    setWorking('Preparing photo…');
    setError('');
    setUploaded('');
    try {
      const src = await compressRoomPhotoFile(file);
      setPreview({ stage, src });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Choose a different photo.');
    } finally {
      setWorking('');
    }
  }

  async function upload() {
    if (!preview || disabled || full || (!arrived && !finished)) return;
    setWorking('Uploading photo…');
    setError('');
    try {
      const id = await addJobPhoto(job.id, uid, {
        roomLabel: preview.stage + ' cleaning',
        focusArea: '',
        imageDataUrl: preview.src,
      }, undefined, undefined, 'completion_proof');
      if (!id) throw new Error('Upload could not be confirmed. Check the photos below before retrying.');
      setPreview(null);
      setUploaded(preview.stage + ' photo saved');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed. Try again.');
    } finally {
      setWorking('');
    }
  }

  return (
    <section aria-label="Cleaning visit" className="visit text-sm text-ink">
      {finished ? (
        <>
          <p role="status" className="visit-success">
            <span className={wasStarted.current ? 'visit-ping' : ''}><Check size={20} aria-hidden="true" /></span>
            Cleaning complete
          </p>
          {next && <NextStop key={next.id} job={next} uid={uid} />}
        </>
      ) : (
        <>
          <div className="space-y-2">
            <p className="flex items-start gap-2 font-medium">
              <MapPin aria-hidden="true" className="mt-0.5 shrink-0 text-accent" size={16} />
              {loadingAccess ? 'Checking address…' : access?.streetAddress || 'Ask the owner to confirm the address.'}
            </p>
            <div className="flex flex-wrap gap-2">
              {url && <Directions url={url} />}
              {access && (
                <button type="button" className="visit-button" onClick={onEntry}>
                  <KeyRound size={16} aria-hidden="true" /> Entry guide
                </button>
              )}
            </div>
          </div>
          {!arrived && (
            <button type="button" disabled={disabled} className="visit-button visit-main"
              onClick={() => void onStatus(job.status === 'hired' ? 'on_the_way' : 'arrived')}>
              {busy ? 'Updating…' : job.status === 'hired' ? 'I’m on my way' : 'Check in at property'}
            </button>
          )}
          {(job.guestCheckoutNote || job.notes) && (
            <div className="space-y-1">
              <h3 className="font-semibold">Owner notes</h3>
              {job.guestCheckoutNote && <p className="whitespace-pre-line">{job.guestCheckoutNote}</p>}
              {job.notes && <p className="whitespace-pre-line">{job.notes}</p>}
            </div>
          )}
        </>
      )}

      {(arrived || finished) && (
        <div className="space-y-2">
          <div className="flex justify-between gap-2">
            <h3 className="font-semibold">Proof photos</h3>
            <span className="text-xs text-ink-secondary">{loadingPhotos ? 'Loading…' : proof.length + ' of ' + FIELD_LIMITS.jobPhotosMax}</span>
          </div>
          {!preview && !full && (
            <div className="grid grid-cols-2 gap-2">
              {proofStages.map(stage => (
                <label key={stage} className="visit-button relative">
                  <Camera size={16} aria-hidden="true" /> {stage}
                  <input type="file" accept="image/*" aria-label={'Add ' + stage.toLowerCase() + ' photo'}
                    className="absolute inset-0 w-full h-full opacity-0 cursor-pointer" disabled={disabled || loadingPhotos}
                    onChange={e => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (file) void preparePhoto(file, stage);
                    }} />
                </label>
              ))}
            </div>
          )}
          {preview && (
            <div className="space-y-2">
              <SafeImage src={preview.src} alt={preview.stage + ' photo preview'} className="w-full max-h-48 object-contain" />
              <p className="text-xs text-ink-secondary">Shared with the owner. Keep people and entry codes out of frame.</p>
              <div className="grid grid-cols-[auto_1fr] gap-2">
                <button type="button" className="visit-button" disabled={disabled}
                  onClick={() => { setPreview(null); setError(''); }}>Cancel</button>
                <button type="button" className="visit-button" disabled={disabled || full} onClick={() => void upload()}>
                  Upload {preview.stage.toLowerCase()} photo
                </button>
              </div>
            </div>
          )}
          {(working || uploaded) && (
            <p role="status" className="flex items-center gap-2 text-sm text-success">
              {uploaded && <Check className="visit-ping" aria-hidden="true" size={16} />} {working || uploaded}
            </p>
          )}
          {error && <p role="alert" className="text-sm text-danger">{error}</p>}
          {proof.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {proof.map(p => (
                <button key={p.id} type="button" aria-pressed={expandedPhoto === p.id}
                  onClick={() => setExpandedPhoto(expandedPhoto === p.id ? '' : p.id)}
                  className="text-xs text-ink-secondary cursor-pointer">
                  <SafeImage src={p.imageDataUrl} alt={p.roomLabel} className="size-14 rounded-lg object-cover mb-1" />
                  {proofStage(p) || 'Proof'}
                </button>
              ))}
            </div>
          )}
          {proof.filter(p => p.id === expandedPhoto).map(p => (
            <SafeImage key={p.id} src={p.imageDataUrl} alt={p.roomLabel} className="w-full rounded-xl" />
          ))}
        </div>
      )}

      {arrived && (
        <>
          <div>
            <div className="flex items-center justify-between gap-2 mb-2">
              <h3 className="font-semibold">My checklist</h3>
              <span className="text-xs text-ink-secondary" aria-live="polite">{count} of {tasks.length} done</span>
            </div>
            <progress aria-label="Checklist progress" className="block w-full h-1 mb-2" value={count} max={tasks.length} />
            {tasks.map(task => (
              <label key={task.id} className="visit-task">
                <input type="checkbox" disabled={busy} checked={checks.includes(task.id)}
                  onChange={() => {
                    setConfirming(false);
                    setChecks(prev => prev.includes(task.id) ? prev.filter(id => id !== task.id) : [...prev, task.id]);
                  }} />
                <span>{task.label}</span>
                {task.photo && <SafeImage src={task.photo.imageDataUrl} alt="" className="ml-auto size-10 shrink-0 object-cover rounded-lg" />}
              </label>
            ))}
            <p className="text-xs text-ink-secondary mt-2">Personal reminders for this tab. Follow the owner’s instructions.</p>
          </div>
          <details>
            <summary className="cursor-pointer py-3 font-medium">Flag low supplies</summary>
            {children}
          </details>
          {!confirming ? (
            <button type="button" className="visit-button visit-main" disabled={blocked}
              onClick={() => setConfirming(true)}>Mark complete</button>
          ) : (
            <div className="space-y-2">
              <p>{count < tasks.length ? 'Some reminders are unchecked. ' : ''}Finish this clean and notify the owner?</p>
              <div className="grid grid-cols-[auto_1fr] gap-2">
                <button type="button" className="visit-button" disabled={busy} onClick={() => setConfirming(false)}>Back</button>
                <button type="button" className="visit-button visit-main" disabled={blocked}
                  onClick={() => void onStatus('completed')}>{busy ? 'Finishing…' : 'Confirm completion'}</button>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
