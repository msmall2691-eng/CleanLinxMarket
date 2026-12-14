import { randomUUID } from 'node:crypto';
import { getStorage } from 'firebase-admin/storage';
import type { Firestore } from 'firebase-admin/firestore';
import type { Job } from '../src/types/linx.ts';
import { getAdminApp } from './firebaseAdmin.ts';
import { InstantBookingError } from './instantBookingService.ts';
import { fromAdminSnapshot } from './adminAdapters.ts';

export type SignedUploadPurpose =
  | 'job_photo'
  | 'completion_proof'
  | 'insurance_certificate'
  | 'profile_avatar'
  | 'id_document';

const IMAGE_MIMES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

const INSURANCE_MIMES: Record<string, string> = {
  ...IMAGE_MIMES,
  'application/pdf': 'pdf',
};

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB

export function getStorageReadiness(): { configured: boolean } {
  return {
    configured: Boolean((process.env.GCS_MEDIA_BUCKET || '').trim()),
  };
}

function sanitizeSegment(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80) || 'item';
}

export async function createSignedMediaUploadUrl(params: {
  db: Firestore;
  uid: string;
  purpose: SignedUploadPurpose;
  contentType: string;
  byteSize: number;
  jobId?: string;
}): Promise<{
  uploadUrl: string;
  objectPath: string;
  expiresAt: string;
  contentType: string;
}> {
  const bucketName = (process.env.GCS_MEDIA_BUCKET || '').trim();
  if (!bucketName) {
    throw new InstantBookingError(
      503,
      'STORAGE_BUCKET_NOT_CONFIGURED',
      'Cloud Storage media bucket (GCS_MEDIA_BUCKET) is not configured yet on this server.'
    );
  }

  const allowedMimes =
    params.purpose === 'insurance_certificate' || params.purpose === 'id_document'
      ? INSURANCE_MIMES
      : IMAGE_MIMES;
  const ext = allowedMimes[params.contentType.trim().toLowerCase()];
  if (!ext) {
    throw new InstantBookingError(
      400,
      'UNSUPPORTED_MEDIA_TYPE',
      params.purpose === 'insurance_certificate' || params.purpose === 'id_document'
        ? 'Upload a JPEG, PNG, WebP, or PDF file.'
        : 'Photos must be JPEG, PNG, or WebP images.'
    );
  }

  const size = Number(params.byteSize);
  if (!Number.isFinite(size) || size <= 0 || size > MAX_UPLOAD_BYTES) {
    throw new InstantBookingError(
      400,
      'INVALID_FILE_SIZE',
      'Upload size must be between 1 byte and 5 MB.'
    );
  }

  let resourceKey = sanitizeSegment(params.uid);
  if (params.purpose === 'job_photo' || params.purpose === 'completion_proof') {
    const jobId = String(params.jobId || '').trim();
    if (!jobId) {
      throw new InstantBookingError(400, 'MISSING_JOB_ID', 'jobId is required for job photo uploads.');
    }
    const jobSnap = await params.db.collection('jobs').doc(jobId).get();
    const job = fromAdminSnapshot<Job>(jobSnap);
    if (!job) {
      throw new InstantBookingError(404, 'JOB_NOT_FOUND', 'Cleaning job not found.');
    }
    if (params.purpose === 'job_photo' && job.hostId !== params.uid) {
      throw new InstantBookingError(403, 'FORBIDDEN', 'Only the job owner can upload focus-area photos.');
    }
    if (params.purpose === 'completion_proof' && job.assignedCleanerId !== params.uid) {
      throw new InstantBookingError(
        403,
        'FORBIDDEN',
        'Only the assigned cleaner can upload completion proof photos.'
      );
    }
    resourceKey = sanitizeSegment(jobId);
  }

  const safeOwner = sanitizeSegment(params.uid);
  const objectPath = `linx-media/${params.purpose}/${safeOwner}/${resourceKey}/${randomUUID()}.${ext}`;
  const expiresMs = Date.now() + 10 * 60 * 1000;

  const bucket = getStorage(getAdminApp()).bucket(bucketName);
  const file = bucket.file(objectPath);
  const [uploadUrl] = await file.getSignedUrl({
    version: 'v4',
    action: 'write',
    expires: expiresMs,
    contentType: params.contentType.trim().toLowerCase(),
  });

  return {
    uploadUrl,
    objectPath,
    expiresAt: new Date(expiresMs).toISOString(),
    contentType: params.contentType.trim().toLowerCase(),
  };
}

/** Folder every ID upload for this cleaner must live under; nothing else is accepted as their ID. */
export function idDocumentPrefixFor(uid: string): string {
  return `linx-media/id_document/${sanitizeSegment(uid)}/`;
}

export async function mediaObjectExists(objectPath: string): Promise<boolean> {
  const bucketName = (process.env.GCS_MEDIA_BUCKET || '').trim();
  if (!bucketName) return false;
  const [exists] = await getStorage(getAdminApp()).bucket(bucketName).file(objectPath).exists();
  return exists;
}

/** Five-minute read link for an admin reviewing an ID. The bucket itself stays private. */
export async function createSignedMediaReadUrl(objectPath: string): Promise<string> {
  const bucketName = (process.env.GCS_MEDIA_BUCKET || '').trim();
  if (!bucketName) {
    throw new InstantBookingError(
      503,
      'STORAGE_BUCKET_NOT_CONFIGURED',
      'Cloud Storage media bucket (GCS_MEDIA_BUCKET) is not configured yet on this server.'
    );
  }
  const [url] = await getStorage(getAdminApp())
    .bucket(bucketName)
    .file(objectPath)
    .getSignedUrl({ version: 'v4', action: 'read', expires: Date.now() + 5 * 60 * 1000 });
  return url;
}
