import { FieldValue } from 'firebase-admin/firestore';
import type { Firestore } from 'firebase-admin/firestore';

export type SyncDefaults = { sameDayBonus: number; allowBids: boolean; defaultTimeWindow: string };
export const profileRef = (db: Firestore, uid: string) => db.collection('ownerWorkflows').doc(uid);

export async function updateWorkflow(db: Firestore, uid: string, body: Record<string, unknown>) {
  const ref = profileRef(db, uid);
  // Existing clients keep the original draft field. A scoped null is a tombstone
  // so a discarded or published draft never falls back to the older copy.
  const mode = body.hostType;
  const draftFields = (value: string | null) => mode === 'residential' || mode === 'str_host'
    ? {drafts: {[mode]: value}} : {draft:value};
  const propertyId = body.propertyId;
  const savedAt = new Date().toISOString();
  if (body.action === 'draft') {
    // Opaque, private form state. Never queried as a marketplace listing.
    const data = JSON.stringify(body.data);
    if (!data || data.length > 24000 || !body.data || typeof body.data !== 'object') return false;
    await ref.set({...draftFields(data), state: 'Draft', savedAt}, {merge: true});
    return true;
  }
  if (body.action === 'discard') {
    await ref.set({...draftFields(null), state: null, savedAt}, {merge: true});
    return true;
  }
  if (body.action === 'published') {
    if (typeof body.jobId !== 'string' || !/^[\w-]+$/.test(body.jobId)) return false;
    const job = (await db.collection('jobs').doc(body.jobId).get()).data();
    if (!job || job.hostId !== uid) return false;
    const patch: Record<string, unknown> = {savedAt};
    if (body.fromDraft === true) Object.assign(patch, {...draftFields(null), state:'Published', jobId:body.jobId});
    if (job.propertyId) patch.cadences = {['p_'+job.propertyId]: job.recurrence || 'one_time'};
    await ref.set(patch, {merge:true});
    return true;
  }
  if (body.action !== 'sync' || typeof propertyId !== 'string' || !/^[\w-]+$/.test(propertyId)) return false;
  const {sameDayBonus, allowBids, defaultTimeWindow} = body;
  if (typeof sameDayBonus !== 'number' || sameDayBonus < 0 || sameDayBonus > 500 ||
      typeof allowBids !== 'boolean' || typeof defaultTimeWindow !== 'string' ||
      !defaultTimeWindow.trim() || defaultTimeWindow.length > 80) return false;
  const {icalUrl,icalConnected,turnoverRate,preferredCleanerId,preferredCleanerName} = body;
  if (typeof icalUrl !== 'string' || icalUrl.length > 500 || typeof icalConnected !== 'boolean' ||
      (icalConnected && !icalUrl.startsWith('https://')) || typeof turnoverRate !== 'number' ||
      turnoverRate < 40 || turnoverRate > 5000 || typeof preferredCleanerId !== 'string' ||
      !/^[\w-]{0,128}$/.test(preferredCleanerId) || preferredCleanerId === uid ||
      typeof preferredCleanerName !== 'string' || preferredCleanerName.length > 80) return false;
  const property = db.collection('properties').doc(propertyId);
  return db.runTransaction(async tx => {
    const p = (await tx.get(property)).data();
    if (p?.hostId !== uid || p.propertyType !== 'airbnb_str') return false;
    tx.update(property, {icalConnected, icalUrl, defaultPrice:turnoverRate, defaultCleanerId:preferredCleanerId,
      defaultCleanerName:preferredCleanerId ? preferredCleanerName : '', updatedAt:FieldValue.serverTimestamp()});
    tx.set(ref, {sync:{['p_'+propertyId]: {sameDayBonus, allowBids, defaultTimeWindow}}, savedAt}, {merge:true});
    return true;
  });
}
