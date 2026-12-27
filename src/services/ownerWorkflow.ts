import { auth } from '../lib/firebase';
import type { JobRecurrence } from '../types/linx';
export interface OwnerWorkflow {
  drafts?: Partial<Record<'str_host' | 'residential', string | null>>;
  draft?: string | null;
  cadences?: Record<string, JobRecurrence>;
  sync?: Record<string, { sameDayBonus: number; allowBids: boolean; defaultTimeWindow: string }>;
}
export async function ownerWorkflow(body?: object): Promise<OwnerWorkflow> {
  const user = auth.currentUser;
  if (!user) throw new Error('Sign in to access saved settings.');
  const res = await fetch('/api/owner-workflow', {
    method: body ? 'POST' : 'GET',
    headers: {Authorization: 'Bearer ' + await user.getIdToken(), 'Content-Type':'application/json'},
    cache: 'no-store',
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error('Could not access saved settings. Please try again.');
  return res.json();
}
