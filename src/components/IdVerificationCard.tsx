import React, { useRef, useState } from 'react';
import { Clock, ShieldCheck, Upload } from 'lucide-react';
import { uploadCleanerIdDocument } from '../services/linxSaaS';

interface IdVerificationCardProps {
  idVerified: boolean;
  idReviewPending: boolean;
  idRejectionNote: string;
  /** Called after an upload succeeds, so screens outside this card can update too. */
  onSubmitted?: () => void;
}

const ACCEPTED = 'image/jpeg,image/png,image/webp,application/pdf';
const MAX_BYTES = 5 * 1024 * 1024;

/**
 * Required step for cleaners: a photo of a government ID that a LINX admin reviews.
 * Until it is approved the cleaner cannot apply to, accept, or be booked for jobs.
 */
export function IdVerificationCard({
  idVerified,
  idReviewPending,
  idRejectionNote,
  onSubmitted,
}: IdVerificationCardProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [justSubmitted, setJustSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pending = !idVerified && (idReviewPending || justSubmitted);
  const rejected = !idVerified && !pending && Boolean(idRejectionNote);

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    if (!ACCEPTED.split(',').includes(file.type)) {
      setError('Please choose a JPEG, PNG, WebP, or PDF file.');
      return;
    }
    if (file.size > MAX_BYTES) {
      setError('That file is over 5 MB. Try a smaller photo.');
      return;
    }
    setUploading(true);
    try {
      await uploadCleanerIdDocument(file);
      setJustSubmitted(true);
      onSubmitted?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed. Please try again.');
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  return (
    <div
      id="linx-id-verification"
      className="scroll-mt-24 bg-surface-subtle/75 border border-line rounded-2xl p-4 flex flex-col justify-between gap-3"
    >
      <div>
        <p className="text-sm font-bold text-ink">
          Government ID <span className="text-xs font-semibold text-accent">Required</span>
        </p>
        <p className="text-xs text-ink-secondary mt-0.5">
          {idVerified
            ? 'Approved. You can apply to and accept jobs.'
            : "Upload a clear photo of your driver's license, state ID, or passport. LINX reviews it before you can apply to or accept jobs. Only LINX staff can see it."}
        </p>
        {rejected && (
          <p className="text-xs text-danger mt-2" role="status">
            Not approved: {idRejectionNote}
          </p>
        )}
        {error && (
          <p className="text-xs text-danger mt-2" role="alert">
            {error}
          </p>
        )}
      </div>
      <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-line">
        <span
          className={`text-xs font-semibold inline-flex items-center gap-1 ${
            idVerified
              ? 'text-success'
              : pending
                ? 'text-warning'
                : 'text-ink-muted'
          }`}
        >
          {idVerified && <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />}
          {pending && <Clock className="w-3.5 h-3.5" aria-hidden="true" />}
          {idVerified ? 'ID verified' : pending ? 'Under review' : 'Not submitted'}
        </span>
        {!idVerified && (
          <>
            <input
              ref={inputRef}
              type="file"
              accept={ACCEPTED}
              className="hidden"
              onChange={(e) => void handleFile(e.target.files?.[0])}
            />
            <button
              type="button"
              disabled={uploading}
              onClick={() => inputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-full bg-accent text-white disabled:opacity-60 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              {uploading ? 'Uploading…' : pending || rejected ? 'Upload a new photo' : 'Upload ID'}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
