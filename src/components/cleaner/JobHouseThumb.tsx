import { useEffect, useRef, useState } from 'react';
import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import type { Job } from '../../types/linx';
import { HouseTile } from '../landing/AppScreens';

// One photo per job, fetched once per visit and shared between rows.
const coverCache = new Map<string, string | null>();
const inflight = new Map<string, Promise<string | null>>();

async function loadCover(jobId: string): Promise<string | null> {
  if (coverCache.has(jobId)) return coverCache.get(jobId) ?? null;
  const running = inflight.get(jobId);
  if (running) return running;
  const task = (async () => {
    try {
      // Cleaners who are not on the job may only read the host's focus-area
      // photos while the job is open (see firestore.rules), so ask for those.
      const snap = await getDocs(
        query(
          collection(db, 'jobs', jobId, 'photos'),
          where('photoRole', '==', 'focus_area'),
          limit(1)
        )
      );
      const url = snap.docs[0]?.data()?.imageDataUrl;
      const cover = typeof url === 'string' && url.length > 0 ? url : null;
      coverCache.set(jobId, cover);
      return cover;
    } catch {
      coverCache.set(jobId, null);
      return null;
    } finally {
      inflight.delete(jobId);
    }
  })();
  inflight.set(jobId, task);
  return task;
}

function variantFor(id: string): number {
  let sum = 0;
  for (let i = 0; i < id.length; i += 1) sum += id.charCodeAt(i);
  return sum % 3;
}

/**
 * A small picture of the house for a job row. It shows the host's own photo
 * when the job has one (free, it is already in LINX), and a drawn house
 * otherwise. Photos only load once the row scrolls into view.
 */
export function JobHouseThumb({ job, className = '' }: { job: Pick<Job, 'id' | 'photoCount'>; className?: string }) {
  const hasPhotos = (job.photoCount || 0) > 0;
  const [cover, setCover] = useState<string | null>(() => coverCache.get(job.id) ?? null);
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!hasPhotos || coverCache.has(job.id)) {
      setCover(coverCache.get(job.id) ?? null);
      return;
    }
    const node = ref.current;
    if (!node) return;
    let cancelled = false;
    const start = () => {
      void loadCover(job.id).then((url) => {
        if (!cancelled) setCover(url);
      });
    };
    if (typeof IntersectionObserver === 'undefined') {
      start();
      return () => {
        cancelled = true;
      };
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          io.disconnect();
          start();
        }
      },
      { rootMargin: '200px' }
    );
    io.observe(node);
    return () => {
      cancelled = true;
      io.disconnect();
    };
  }, [job.id, hasPhotos]);

  return (
    <span ref={ref} className={`relative block shrink-0 overflow-hidden rounded-2xl ${className}`}>
      {cover ? (
        <img src={cover} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
      ) : (
        <HouseTile variant={variantFor(job.id)} className="h-full w-full" />
      )}
    </span>
  );
}
