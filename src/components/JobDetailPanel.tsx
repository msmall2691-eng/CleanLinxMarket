import React, { useEffect, useState } from 'react';
import {
  collection,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
} from 'firebase/firestore';
import {
  AlertCircle,
  Calendar,
  Check,
  Clock,
  Copy,
  CreditCard,
  ExternalLink,
  KeyRound,
  Lock,
  MessageSquare,
  Repeat,
  Send,
  ShieldCheck,
  Smartphone,
  X,
} from 'lucide-react';
import { createJobStripeCheckout } from '../services/linxSaaS';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  addJobPhoto,
  cancelHostJob,
  cleanerAcceptBooking,
  cleanerDeclineBooking,
  deleteJobPhoto,
  fetchJobAccessDetails,
  markBookingOrOfferExpired,
  releaseJobPayment,
  rescheduleJob,
  sendJobMessage,
  sendJobTip,
  sendOfferToApplicant,
  submitCleanerReview,
  submitJobBid,
  updateJobAccessDetails,
  updateJobExecutionStatus,
  updateJobPhotoMeta,
  withdrawJobBid,
} from '../services/linxFirestore';
import {
  CLEAN_TYPE_LABELS,
  FIELD_LIMITS,
  JOB_BOOKING_TYPE_LABELS,
  JOB_PAYMENT_STATUS_LABELS,
  JOB_RECURRENCE_LABELS,
  JOB_STATUS_LABELS,
  URGENCY_LABELS,
  getEffectiveJobPaymentStatus,
  type ActiveView,
  type CleanerProfile,
  type CleanerRatingSummary,
  type CleanerReview,
  type HostType,
  type Job,
  type JobAccessDetails,
  type JobBid,
  type JobMessage,
  type JobPhoto,
  type JobPhotoDraft,
} from '../types/linx';
import { PREVIEW_JOB_PHOTOS } from '../data/maineSeed';
import { formatReadableDate } from '../lib/ical';
import { estimateCleanMinutes, formatDurationMinutes } from '../lib/turnoverPricing';
import { formatExpirationCountdown, isTimestampExpired } from '../lib/slotReservation';
import {
  CleanerReviewForm,
  ReviewCard,
  StarRatingDisplay,
  type ReviewFormSubmission,
} from './ReviewWidgets';
import {
  formatSmsEventLabel,
  type SimulatedSmsNotification,
  type SmsPreferences,
  type SmsTriggerEvent,
} from '../lib/smsSimulation';
import { formatMessageTime } from '../lib/jobMessaging';
import { JobPhotoGallery } from './JobPhotoGallery';
import { PropertyPhotoGalleryViewer } from './PropertyPhotoGalleryViewer';
import { PostJobTipPanel, TIP_PRESET_AMOUNTS } from './PostJobTipPanel';
import { JobAccessSecurityModal } from './JobAccessSecurityModal';
import { InsuranceBondingBadge } from './InsuranceBondingBadge';
import { InsuranceBondingModal } from './InsuranceBondingModal';

export interface SandboxJobActions {
  accessDetails: JobAccessDetails | null;
  bids: JobBid[];
  messages: JobMessage[];
  photos: JobPhoto[];
  submitBid: (
    job: Job,
    bidAmount: number,
    bidType: 'take_posted' | 'custom_bid',
    message: string
  ) => Promise<void>;
  sendOffer: (jobId: string, bid: JobBid) => Promise<void>;
  cleanerAccept: (
    job: Job,
    agreedPrice: number,
    bidId?: string
  ) => Promise<void>;
  cleanerDecline: (job: Job, bidId?: string) => Promise<void>;
  markExpired: (job: Job, bidId?: string) => Promise<void>;
  withdrawBid: (jobId: string, bidId: string) => Promise<void>;
  updateStatus: (jobId: string, next: 'on_the_way' | 'arrived' | 'completed') => Promise<void>;
  releasePayment: (jobId: string, tip?: { amount: number; note?: string }) => Promise<void>;
  sendTip: (jobId: string, tipAmount: number, tipNote?: string) => Promise<void>;
  reschedule: (
    jobId: string,
    input: {
      scheduledDate: string;
      timeWindow: string;
      guestCheckoutNote: string;
      notes: string;
      postedPrice: number;
    }
  ) => Promise<void>;
  cancelJob: (jobId: string, slotReservationIds?: string[]) => Promise<void>;
  sendMessage: (jobId: string, senderRole: 'host' | 'cleaner', text: string) => Promise<void>;
  addPhoto: (jobId: string, draft: JobPhotoDraft) => Promise<void>;
  updatePhoto: (
    jobId: string,
    photoId: string,
    patch: { roomLabel: string; focusArea: string; sortOrder: number }
  ) => Promise<void>;
  deletePhoto: (jobId: string, photoId: string) => Promise<void>;
  submitReview: (submission: ReviewFormSubmission) => Promise<CleanerReview>;
  updateAccessDetails?: (jobId: string, details: Partial<JobAccessDetails>) => Promise<void>;
}

interface JobDetailPanelProps {
  job: Job;
  currentUid: string;
  currentUserName: string;
  activeView: ActiveView;
  hostType?: HostType;
  cleanerProfile: CleanerProfile | null;
  availableCleaners: CleanerProfile[];
  existingReview?: CleanerReview | null;
  cleanerSummariesByUid?: Record<string, CleanerRatingSummary>;
  smsNotifications?: SimulatedSmsNotification[];
  smsPrefs?: SmsPreferences;
  isPendingServerSync?: boolean;
  onStatusSmsTriggered?: (job: Job, event: SmsTriggerEvent) => void;
  onOpenSmsSettings?: () => void;
  onSimulateJobSms?: (job: Job, event: SmsTriggerEvent) => void;
  onOpenGoogleCalendarForJob?: (jobId: string) => void;
  onOpenMessagingDrawer?: (jobId: string) => void;
  sandboxActions?: SandboxJobActions;
  onClose: () => void;
  onRebookJob: (job: Job, access: JobAccessDetails | null, photos?: JobPhoto[]) => void;
  onJobUpdated: () => void;
}

const TIMELINE_STEPS = [
  { key: 'hired', label: 'Hired' },
  { key: 'on_the_way', label: 'On the way' },
  { key: 'arrived', label: 'Arrived' },
  { key: 'completed', label: 'Finished' },
  { key: 'paid', label: 'Paid' },
] as const;

function stepRank(status: Job['status']): number {
  switch (status) {
    case 'open':
      return -1;
    case 'hired':
      return 0;
    case 'on_the_way':
      return 1;
    case 'arrived':
      return 2;
    case 'completed':
      return 3;
    case 'paid':
      return 4;
    default:
      return -1;
  }
}

export function JobDetailPanel({
  job,
  currentUid,
  currentUserName,
  activeView,
  hostType = 'str_host',
  cleanerProfile,
  availableCleaners,
  existingReview = null,
  cleanerSummariesByUid = {},
  smsNotifications = [],
  smsPrefs,
  isPendingServerSync = false,
  onStatusSmsTriggered,
  onOpenSmsSettings,
  onSimulateJobSms,
  onOpenGoogleCalendarForJob,
  onOpenMessagingDrawer,
  sandboxActions,
  onClose,
  onRebookJob,
  onJobUpdated,
}: JobDetailPanelProps) {
  const isHost = job.hostId === currentUid;
  const isAssignedCleaner = job.assignedCleanerId === currentUid;
  const isInvitedCleaner = job.invitedCleanerId === currentUid;
  const isStrHost = hostType === 'str_host';
  const canSeeAccess =
    (activeView === 'host' && isHost) ||
    (isAssignedCleaner &&
      ['hired', 'on_the_way', 'arrived', 'completed', 'paid'].includes(job.status));
  const canMessage =
    isHost ||
    (isAssignedCleaner && job.status !== 'cancelled' && job.status !== 'expired') ||
    (isInvitedCleaner && (job.status === 'open' || job.status === 'pending_acceptance'));

  const [accessDetails, setAccessDetails] = useState<JobAccessDetails | null>(null);
  const [loadingAccess, setLoadingAccess] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [showAccessSecurityModal, setShowAccessSecurityModal] = useState(false);
  const [isConfirmationAccessFlow, setIsConfirmationAccessFlow] = useState(false);
  const [selectedInsuranceCleaner, setSelectedInsuranceCleaner] = useState<CleanerProfile | null>(null);

  const [bids, setBids] = useState<JobBid[]>([]);
  const [messages, setMessages] = useState<JobMessage[]>([]);
  const [photos, setPhotos] = useState<JobPhoto[]>([]);
  const [loadingPhotos, setLoadingPhotos] = useState(false);
  const [chatText, setChatText] = useState('');
  const [sendingMsg, setSendingMsg] = useState(false);

  // Cleaner bid form state
  const [bidMode, setBidMode] = useState<'take_posted' | 'custom_bid'>('take_posted');
  const [bidAmount, setBidAmount] = useState<string>(String(job.postedPrice));
  const [bidMessage, setBidMessage] = useState('');
  const [submittingAction, setSubmittingAction] = useState(false);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Host reschedule form state
  const [showReschedule, setShowReschedule] = useState(false);
  const [editDate, setEditDate] = useState(job.scheduledDate);
  const [editWindow, setEditWindow] = useState(job.timeWindow);
  const [editPrice, setEditPrice] = useState(String(job.postedPrice));
  const [editNotes, setEditNotes] = useState(job.notes);
  const [editGuestNote, setEditGuestNote] = useState(job.guestCheckoutNote);

  // Optional direct tip during Pay & Release
  const [releaseTipChoice, setReleaseTipChoice] = useState<'none' | 10 | 20 | 35 | 'custom'>('none');
  const [releaseCustomTip, setReleaseCustomTip] = useState<string>('15');
  const [releaseTipNote, setReleaseTipNote] = useState<string>('');
  const [stripeCheckoutUrl, setStripeCheckoutUrl] = useState<string | null>(null);
  const [creatingStripeCheckout, setCreatingStripeCheckout] = useState(false);

  useEffect(() => {
    setBidAmount(String(job.postedPrice));
    setEditDate(job.scheduledDate);
    setEditWindow(job.timeWindow);
    setEditPrice(String(job.postedPrice));
    setEditNotes(job.notes);
    setEditGuestNote(job.guestCheckoutNote);
    setShowReschedule(false);
    setActionNotice(null);
    setActionError(null);
    setReleaseTipChoice('none');
    setReleaseCustomTip('15');
    setReleaseTipNote('');
  }, [job.id, job.postedPrice, job.scheduledDate, job.timeWindow, job.notes, job.guestCheckoutNote]);

  // Fetch isolated street address & gate code only when authorized
  useEffect(() => {
    if (sandboxActions) {
      setAccessDetails(canSeeAccess ? sandboxActions.accessDetails : null);
      setLoadingAccess(false);
      return;
    }
    let active = true;
    if (!canSeeAccess || job.isPreviewOnly || isPendingServerSync) {
      setAccessDetails(null);
      return;
    }
    setLoadingAccess(true);
    fetchJobAccessDetails(job.id)
      .then((details) => {
        if (active) setAccessDetails(details);
      })
      .finally(() => {
        if (active) setLoadingAccess(false);
      });
    return () => {
      active = false;
    };
  }, [job.id, canSeeAccess, job.status, job.isPreviewOnly, isPendingServerSync, sandboxActions]);

  // Live subscription to bids for this job
  useEffect(() => {
    if (sandboxActions) {
      setBids(sandboxActions.bids);
      return;
    }
    if (!currentUid || job.isPreviewOnly || isPendingServerSync) return;
    const path = `jobs/${job.id}/bids`;
    const filterField = isHost ? 'hostId' : 'cleanerId';
    const q = query(
      collection(db, 'jobs', job.id, 'bids'),
      where(filterField, '==', currentUid),
      limit(30)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setBids(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<JobBid, 'id'>) })));
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, path);
      }
    );
    return unsub;
  }, [job.id, currentUid, isHost, job.isPreviewOnly, isPendingServerSync, sandboxActions]);

  // Live subscription to messages for this job
  useEffect(() => {
    if (sandboxActions) {
      setMessages(canMessage ? sandboxActions.messages : []);
      return;
    }
    if (!currentUid || !canMessage || job.isPreviewOnly || isPendingServerSync) {
      setMessages([]);
      return;
    }
    const path = `jobs/${job.id}/messages`;
    const q = query(
      collection(db, 'jobs', job.id, 'messages'),
      orderBy('createdAt', 'asc'),
      limit(60)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setMessages(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<JobMessage, 'id'>) })));
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, path);
      }
    );
    return unsub;
  }, [job.id, currentUid, canMessage, job.isPreviewOnly, isPendingServerSync, sandboxActions]);

  // Live subscription / lookup for room & cleaning focus-area photos
  useEffect(() => {
    if (sandboxActions) {
      setPhotos(sandboxActions.photos);
      setLoadingPhotos(false);
      return;
    }
    if (job.isPreviewOnly) {
      setPhotos(PREVIEW_JOB_PHOTOS[job.id] || []);
      setLoadingPhotos(false);
      return;
    }
    if (!currentUid || isPendingServerSync) {
      setPhotos([]);
      setLoadingPhotos(false);
      return;
    }
    const isParticipant = isHost || isAssignedCleaner;
    if (!isParticipant && job.status !== 'open' && job.status !== 'pending_acceptance') {
      setPhotos([]);
      setLoadingPhotos(false);
      return;
    }
    setLoadingPhotos(true);
    const path = `jobs/${job.id}/photos`;
    const q = isParticipant
      ? query(
          collection(db, 'jobs', job.id, 'photos'),
          orderBy('sortOrder', 'asc'),
          limit(FIELD_LIMITS.jobPhotosMax)
        )
      : query(
          collection(db, 'jobs', job.id, 'photos'),
          where('photoRole', '==', 'focus_area'),
          limit(FIELD_LIMITS.jobPhotosMax)
        );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<JobPhoto, 'id'>) }))
          .sort((a, b) => (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0));
        setPhotos(list);
        setLoadingPhotos(false);
      },
      (err) => {
        setLoadingPhotos(false);
        handleFirestoreError(err, OperationType.LIST, path);
      }
    );
    return unsub;
  }, [job.id, job.status, isHost, isAssignedCleaner, currentUid, job.isPreviewOnly, isPendingServerSync, sandboxActions]);

  const myExistingBid = bids.find((b) => b.cleanerId === currentUid);

  const handleBidSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmittingAction(true);
    setActionNotice(null);
    try {
      const amount =
        bidMode === 'take_posted'
          ? job.postedPrice
          : Math.max(30, Number(bidAmount) || job.postedPrice);
      const msg =
        bidMessage ||
        (bidMode === 'take_posted'
          ? 'Available during your posted window at the posted price.'
          : `Offering $${amount} for this scope.`);

      if (sandboxActions) {
        await sandboxActions.submitBid(job, amount, bidMode, msg);
      } else {
        await submitJobBid(
          job,
          {
            uid: currentUid,
            displayName: cleanerProfile?.displayName || currentUserName,
            idVerified: cleanerProfile?.idVerified ?? false,
            backgroundChecked: cleanerProfile?.backgroundCheckStatus === 'verified',
            isInsured: cleanerProfile?.insuranceStatus === 'verified',
            insuranceBonded: Boolean(cleanerProfile?.insuranceBonded),
            insuranceCarrier: cleanerProfile?.insuranceCarrier,
            insuranceCoverageLimit: cleanerProfile?.insuranceCoverageLimit,
            yearsExperience: cleanerProfile?.yearsExperience ?? 1,
            bringsSupplies: cleanerProfile?.bringsSupplies ?? true,
          },
          amount,
          bidMode,
          msg
        );
      }
      setBidMessage('');
      setActionNotice(
        bidMode === 'take_posted'
          ? 'Application sent at posted price. Street address unlocks as soon as the homeowner hires you.'
          : 'Custom bid sent. The homeowner can compare your profile and accept.'
      );
      onJobUpdated();
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleSendOfferToApplicant = async (bid: JobBid) => {
    setSubmittingAction(true);
    setActionNotice(null);
    setActionError(null);
    try {
      if (sandboxActions) {
        await sandboxActions.sendOffer(job.id, bid);
      } else {
        await sendOfferToApplicant(job.id, bid, job.scheduledDate);
      }
      setActionNotice(
        `Offer sent to ${bid.cleanerName} ($${bid.bidAmount}). Your job stays open until they accept—if they decline or it expires, other applicants remain eligible.`
      );
      onJobUpdated();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to send offer.');
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleCleanerAcceptBooking = async () => {
    setSubmittingAction(true);
    setActionNotice(null);
    setActionError(null);
    try {
      const offerBid = myExistingBid?.status === 'offer_sent' ? myExistingBid : undefined;
      const agreedPrice = offerBid ? offerBid.bidAmount : job.postedPrice;
      const cleanerDisplayName = cleanerProfile?.displayName || currentUserName;
      if (sandboxActions) {
        await sandboxActions.cleanerAccept(job, agreedPrice, offerBid?.id);
      } else {
        await cleanerAcceptBooking(
          job,
          currentUid,
          cleanerDisplayName,
          agreedPrice,
          offerBid?.id,
          []
        );
      }
      setActionNotice(
        `Booking confirmed at $${agreedPrice}. Your calendar slot is reserved and property entry details are now unlocked.`
      );
      onJobUpdated();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to accept booking.');
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleCleanerDeclineBooking = async () => {
    setSubmittingAction(true);
    setActionNotice(null);
    setActionError(null);
    try {
      const offerBid = myExistingBid?.status === 'offer_sent' ? myExistingBid : undefined;
      if (sandboxActions) {
        await sandboxActions.cleanerDecline(job, offerBid?.id);
      } else {
        await cleanerDeclineBooking(job, offerBid?.id);
      }
      setActionNotice(
        job.status === 'pending_acceptance'
          ? 'Direct booking request declined.'
          : 'Offer declined. The marketplace job remains open for other cleaners.'
      );
      onJobUpdated();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to decline booking.');
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleMarkExpired = async (bidId?: string) => {
    setSubmittingAction(true);
    setActionNotice(null);
    setActionError(null);
    try {
      if (sandboxActions) {
        await sandboxActions.markExpired(job, bidId);
      } else {
        await markBookingOrOfferExpired(job, bidId);
      }
      setActionNotice(
        job.status === 'pending_acceptance'
          ? 'Request marked as expired.'
          : 'Expired offer cleared. Your open job remains live for other applicants.'
      );
      onJobUpdated();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to expire request.');
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleWithdrawBid = async (bidId: string) => {
    setSubmittingAction(true);
    setActionNotice(null);
    setActionError(null);
    try {
      if (sandboxActions) {
        await sandboxActions.withdrawBid(job.id, bidId);
      } else {
        await withdrawJobBid(job.id, bidId);
      }
      setActionNotice('Your application has been withdrawn.');
      onJobUpdated();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to withdraw application.');
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleStatusStep = async (next: 'on_the_way' | 'arrived' | 'completed') => {
    setSubmittingAction(true);
    setActionNotice(null);
    try {
      if (sandboxActions) {
        await sandboxActions.updateStatus(job.id, next);
      } else {
        await updateJobExecutionStatus(job.id, next);
      }
      if (next === 'on_the_way' || next === 'arrived') {
        onStatusSmsTriggered?.(job, next);
      }
      const smsWillSend =
        smsPrefs?.enabled &&
        ((next === 'on_the_way' && smsPrefs.notifyOnTheWay) ||
          (next === 'arrived' && smsPrefs.notifyArrived));
      const labelMap = {
        on_the_way: smsWillSend
          ? `Marked On My Way — simulated SMS sent to homeowner (${smsPrefs.phoneNumber}).`
          : 'Marked On My Way — homeowner sees the live update.',
        arrived: smsWillSend
          ? `Checked in at property — simulated arrival SMS sent to homeowner (${smsPrefs.phoneNumber}).`
          : 'Checked in at property.',
        completed: 'Checked out as Finished — homeowner notified to release payout.',
      };
      setActionNotice(labelMap[next]);
      onJobUpdated();
    } finally {
      setSubmittingAction(false);
    }
  };

  const existingTip = Math.round(Math.max(0, Number(job.tipAmount || 0)) * 100) / 100;
  const resolvedReleaseTip =
    existingTip > 0 || releaseTipChoice === 'none'
      ? 0
      : releaseTipChoice === 'custom'
        ? Math.round(
            Math.max(0, Math.min(FIELD_LIMITS.tipMax, Number(releaseCustomTip) || 0)) * 100
          ) / 100
        : releaseTipChoice;

  const handleReleasePayment = async () => {
    setSubmittingAction(true);
    setActionNotice(null);
    try {
      const tipPayload =
        existingTip === 0 && resolvedReleaseTip >= FIELD_LIMITS.tipMin
          ? { amount: resolvedReleaseTip, note: releaseTipNote }
          : undefined;
      if (sandboxActions) {
        await sandboxActions.releasePayment(job.id, tipPayload);
      } else {
        await releaseJobPayment(job.id, tipPayload, job);
      }
      setActionNotice(
        tipPayload
          ? `Payment released with a $${tipPayload.amount.toFixed(2)} direct tip (100% to ${job.assignedCleanerName || 'your cleaner'}) and logged to payment history.`
          : 'Payment released and logged to both payment history and year-end tax records.'
      );
      onJobUpdated();
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleStartStripeCheckout = async () => {
    setCreatingStripeCheckout(true);
    setActionError(null);
    setActionNotice(null);
    setStripeCheckoutUrl(null);
    try {
      const res = await createJobStripeCheckout(job.id);
      setStripeCheckoutUrl(res.checkoutUrl);
      setActionNotice(
        'Stripe Checkout link is ready below. Open it in a new tab to complete card payment and trigger cleaner payout.'
      );
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Unable to create Stripe Checkout session.'
      );
    } finally {
      setCreatingStripeCheckout(false);
    }
  };

  const handleSendStandaloneTip = async (amount: number, note: string) => {
    setSubmittingAction(true);
    setActionNotice(null);
    try {
      if (sandboxActions) {
        await sandboxActions.sendTip(job.id, amount, note);
      } else {
        await sendJobTip(job.id, amount, note, job);
      }
      setActionNotice(
        `Sent $${amount.toFixed(2)} direct tip to ${job.assignedCleanerName || 'your cleaner'} ($0 Linx fee).`
      );
      onJobUpdated();
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleSaveReschedule = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmittingAction(true);
    setActionError(null);
    setActionNotice(null);
    try {
      const payload = {
        scheduledDate: editDate,
        timeWindow: editWindow,
        guestCheckoutNote: editGuestNote,
        notes: editNotes,
        postedPrice: Number(editPrice) || job.postedPrice,
      };
      if (sandboxActions) {
        await sandboxActions.reschedule(job.id, payload);
      } else {
        await rescheduleJob(job.id, payload, job.status);
      }
      setShowReschedule(false);
      setActionNotice(
        job.status === 'hired'
          ? 'Confirmed appointment rescheduled and cleaner calendar slots updated atomically.'
          : 'Job schedule updated.'
      );
      onJobUpdated();
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : 'Unable to reschedule appointment. Your original schedule was preserved.'
      );
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleCancelJob = async () => {
    setSubmittingAction(true);
    setActionError(null);
    try {
      if (sandboxActions) {
        await sandboxActions.cancelJob(job.id, job.slotReservationIds);
      } else {
        await cancelHostJob(job.id, job.slotReservationIds || []);
      }
      setActionNotice('Job cancelled and any reserved calendar slots were released.');
      onJobUpdated();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to cancel job.');
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatText.trim()) return;
    setSendingMsg(true);
    try {
      const role: 'host' | 'cleaner' =
        activeView === 'cleaner' && isAssignedCleaner ? 'cleaner' : isHost ? 'host' : 'cleaner';
      if (sandboxActions) {
        await sandboxActions.sendMessage(job.id, role, chatText);
      } else {
        await sendJobMessage(
          job.id,
          currentUid,
          role === 'cleaner' ? cleanerProfile?.displayName || currentUserName : currentUserName,
          role,
          chatText
        );
      }
      setChatText('');
    } finally {
      setSendingMsg(false);
    }
  };

  const handleCopyGateCode = async () => {
    if (!accessDetails?.gateCode) return;
    try {
      await navigator.clipboard.writeText(accessDetails.gateCode);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // Clipboard blocked in sandbox
    }
  };

  const handleSaveAccessDetails = async (updated: {
    streetAddress: string;
    gateCode: string;
    accessNotes: string;
    notifyInChat?: boolean;
    chatMessageText?: string;
  }) => {
    if (sandboxActions?.updateAccessDetails) {
      await sandboxActions.updateAccessDetails(job.id, {
        streetAddress: updated.streetAddress,
        gateCode: updated.gateCode,
        accessNotes: updated.accessNotes,
      });
    } else {
      await updateJobAccessDetails(job.id, {
        streetAddress: updated.streetAddress,
        gateCode: updated.gateCode,
        accessNotes: updated.accessNotes,
      });
    }

    setAccessDetails((prev) => ({
      ...(prev || {
        hostId: job.hostId,
        streetAddress: updated.streetAddress,
        gateCode: updated.gateCode,
        accessNotes: updated.accessNotes,
      }),
      streetAddress: updated.streetAddress,
      gateCode: updated.gateCode,
      accessNotes: updated.accessNotes,
    }));

    if (updated.notifyInChat && updated.chatMessageText) {
      if (sandboxActions) {
        await sandboxActions.sendMessage(job.id, 'host', updated.chatMessageText);
      } else {
        await sendJobMessage(
          job.id,
          currentUid,
          currentUserName,
          'host',
          updated.chatMessageText
        );
      }
    }

    setActionNotice('Key handover and gate access details securely saved.');
    onJobUpdated();
  };

  const handleReviewSubmit = async (submission: ReviewFormSubmission) => {
    setSubmittingAction(true);
    setActionNotice(null);
    try {
      if (sandboxActions) {
        await sandboxActions.submitReview(submission);
      } else {
        await submitCleanerReview({
          job,
          hostId: currentUid,
          hostName: currentUserName,
          hostType,
          rating: submission.rating,
          thoroughnessRating: submission.thoroughnessRating,
          punctualityRating: submission.punctualityRating,
          communicationRating: submission.communicationRating,
          wouldRebook: submission.wouldRebook,
          comment: submission.comment,
        });
      }
      setActionNotice(
        `Verified ${submission.rating}-star review published for ${job.assignedCleanerName}.`
      );
      onJobUpdated();
    } finally {
      setSubmittingAction(false);
    }
  };

  const canEditHostPhotos =
    activeView === 'host' &&
    isHost &&
    !job.isPreviewOnly &&
    ['open', 'pending_acceptance', 'hired'].includes(job.status);

  const handleAddGalleryPhotos = async (drafts: JobPhotoDraft[]) => {
    if (!canEditHostPhotos) return;
    let nextSort = photos.reduce((max, p) => Math.max(max, p.sortOrder + 1), 0);
    let runningTotal = photos.length;
    for (const draft of drafts) {
      if (runningTotal >= FIELD_LIMITS.jobPhotosMax) break;
      runningTotal += 1;
      if (sandboxActions) {
        await sandboxActions.addPhoto(job.id, draft);
      } else {
        await addJobPhoto(job.id, currentUid, draft, nextSort, runningTotal);
      }
      nextSort += 1;
    }
    onJobUpdated();
  };

  const handleUpdateGalleryPhoto = async (
    photoId: string,
    patch: { roomLabel: string; focusArea: string; sortOrder: number }
  ) => {
    if (!canEditHostPhotos) return;
    if (sandboxActions) {
      await sandboxActions.updatePhoto(job.id, photoId, patch);
    } else {
      await updateJobPhotoMeta(job.id, photoId, patch);
    }
    onJobUpdated();
  };

  const handleDeleteGalleryPhoto = async (photoId: string) => {
    if (!canEditHostPhotos) return;
    const nextTotal = Math.max(0, photos.length - 1);
    if (sandboxActions) {
      await sandboxActions.deletePhoto(job.id, photoId);
    } else {
      await deleteJobPhoto(job.id, photoId, nextTotal);
    }
    onJobUpdated();
  };

  const currentRank = stepRank(job.status);
  const finalPrice = job.agreedPrice > 0 ? job.agreedPrice : job.postedPrice;
  const cleanerFee = Math.round(finalPrice * (job.platformFeePct / 100) * 100) / 100;
  const cleanerNet = Math.round((finalPrice - cleanerFee + existingTip) * 100) / 100;
  const hostTotalPaid = Math.round((finalPrice + existingTip) * 100) / 100;
  const estMinutes = estimateCleanMinutes(job.beds, job.baths, job.sqft, job.cleanType);
  const estDurationLabel = formatDurationMinutes(estMinutes);
  const estHourlyNet = Math.round((finalPrice - cleanerFee) / Math.max(1, estMinutes / 60));

  const effectivePaymentStatus = getEffectiveJobPaymentStatus(job);
  const acceptanceExpired = isTimestampExpired(job.acceptanceExpiresAt);
  const acceptanceCountdown = formatExpirationCountdown(job.acceptanceExpiresAt);
  const isConfirmedLifecycle = ['hired', 'on_the_way', 'arrived', 'completed', 'paid'].includes(
    job.status
  );
  const isCleanerPendingDecision =
    activeView === 'cleaner' &&
    isInvitedCleaner &&
    !job.isPreviewOnly &&
    (job.status === 'pending_acceptance' ||
      (job.status === 'open' &&
        (Boolean(job.selectedBidId) || myExistingBid?.status === 'offer_sent')));

  return (
    <div className="glass-panel rounded-3xl overflow-hidden flex flex-col">
      {/* Header */}
      <div className="px-6 py-5 border-b border-line flex items-start justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-muted">
            <span className="font-semibold text-ink">{job.town}</span>
            <span aria-hidden="true">·</span>
            <span>{CLEAN_TYPE_LABELS[job.cleanType]}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              {job.beds} bd / {job.baths} ba / {job.sqft.toLocaleString()} sqft
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums text-ink">
              Est. ~{estDurationLabel}
            </span>
            <span aria-hidden="true">·</span>
            <span
              className={
                job.status === 'paid'
                  ? 'text-[#059669] dark:text-emerald-400 font-medium'
                  : job.status === 'cancelled' || job.status === 'expired'
                    ? 'text-[#DC2626] dark:text-red-400 font-medium'
                    : 'text-accent font-medium'
              }
            >
              {JOB_STATUS_LABELS[job.status]}
            </span>
            <span aria-hidden="true">·</span>
            <span className="text-ink-secondary font-medium">
              Payment: {JOB_PAYMENT_STATUS_LABELS[effectivePaymentStatus]}
            </span>
          </div>
          <h2 className="font-display text-xl font-semibold text-ink truncate">
            {job.propertyName}
          </h2>
          <p className="text-xs font-mono tabular-nums text-ink-muted flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
            <span>
              {formatReadableDate(job.scheduledDate)} · {job.timeWindow} ·{' '}
              {URGENCY_LABELS[job.urgency]}
            </span>
            {job.bookingType && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-sans text-ink-secondary">
                  {JOB_BOOKING_TYPE_LABELS[job.bookingType]}
                </span>
              </>
            )}
            {job.recurrence && job.recurrence !== 'one_time' ? (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-sans inline-flex items-center gap-1 text-accent font-medium">
                  <Repeat className="w-3 h-3" aria-hidden="true" />
                  {JOB_RECURRENCE_LABELS[job.recurrence]}
                  {job.occurrenceIndex ? ` (#${job.occurrenceIndex})` : ''}
                </span>
              </>
            ) : (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-sans">
                  {job.source === 'airbnb_ical' ? 'STR Calendar Sync' : 'One-Time Clean'}
                </span>
              </>
            )}
          </p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {canMessage && !job.isPreviewOnly && onOpenMessagingDrawer && (
            <button
              type="button"
              onClick={() => onOpenMessagingDrawer(job.id)}
              title="Open real-time coordination drawer for this job"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-ink bg-surface-subtle border border-line rounded-lg hover:border-accent-line transition-colors whitespace-nowrap cursor-pointer"
            >
              <MessageSquare className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
              <span className="hidden sm:inline">Chat</span>
            </button>
          )}
          {onOpenGoogleCalendarForJob &&
            job.status !== 'cancelled' &&
            job.status !== 'expired' && (
              <button
                type="button"
                onClick={() => onOpenGoogleCalendarForJob(job.id)}
                title="Add or manage this job in Google Calendar"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-ink bg-surface-subtle border border-line rounded-lg hover:border-accent-line transition-colors whitespace-nowrap cursor-pointer"
              >
                <Calendar className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
                <span className="hidden sm:inline">GCal</span>
              </button>
            )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close job panel"
            className="p-2 text-ink-muted hover:text-ink rounded-lg hover:bg-surface-muted transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="p-6 space-y-6 overflow-y-auto max-h-[calc(100vh-190px)]">
        {actionNotice && (
          <div className="bg-accent-soft border border-accent-line rounded-lg px-4 py-3 text-xs text-accent font-medium">
            {actionNotice}
          </div>
        )}

        {actionError && (
          <div className="bg-[#FEF2F2] dark:bg-red-950/50 border border-[#FECACA] dark:border-red-800/60 rounded-xl px-4 py-3 text-xs text-[#B91C1C] dark:text-red-300 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{actionError}</span>
          </div>
        )}

        {/* Live Progress Strip (shown ONLY once confirmed/hired) */}
        {isConfirmedLifecycle && (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-xs text-ink-muted">
              <span>Live status</span>
              <span>Cleaner: <strong className="text-ink">{job.assignedCleanerName}</strong></span>
            </div>
            <div className="grid grid-cols-5 gap-1.5">
              {TIMELINE_STEPS.map((step, idx) => {
                const done = currentRank >= idx;
                return (
                  <div key={step.key} className="space-y-1.5">
                    <div
                      className={`h-1.5 rounded-full transition-colors ${
                        done ? 'bg-cta' : 'bg-line-strong/45'
                      }`}
                    />
                    <p
                      className={`text-[11px] leading-tight ${
                        done ? 'text-ink font-medium' : 'text-ink-muted'
                      }`}
                    >
                      {step.label}
                    </p>
                  </div>
                );
              })}
            </div>
            {(job.onTheWayAt || job.arrivedAt || job.completedAt || job.paidAt) && (
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] font-mono tabular-nums text-ink-muted">
                {job.onTheWayAt && <span>En route: {job.onTheWayAt}</span>}
                {job.arrivedAt && <span>Arrived: {job.arrivedAt}</span>}
                {job.completedAt && <span>Finished: {job.completedAt}</span>}
                {job.paidAt && <span>Paid: {job.paidAt}</span>}
              </div>
            )}
          </div>
        )}

        {/* PRIMARY ACTION: CLEANER DAY-OF CONTROLS */}
        {isAssignedCleaner && ['hired', 'on_the_way', 'arrived'].includes(job.status) && (
          <div className="bg-accent-soft/70 border border-accent-line rounded-2xl p-4 space-y-2.5">
            <p className="text-xs font-semibold text-ink">Day-Of Check-In</p>
            <div className="flex flex-wrap gap-2">
              {job.status === 'hired' && (
                <button
                  type="button"
                  disabled={submittingAction}
                  onClick={() => handleStatusStep('on_the_way')}
                  className="px-4 py-2 text-sm font-semibold text-cta-ink bg-cta rounded-full hover:bg-cta-hover disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
                >
                  Tap On My Way
                </button>
              )}
              {(job.status === 'hired' || job.status === 'on_the_way') && (
                <button
                  type="button"
                  disabled={submittingAction}
                  onClick={() => handleStatusStep('arrived')}
                  className="px-4 py-2 text-sm font-semibold text-ink bg-surface border border-cta rounded-full hover:bg-surface-muted disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
                >
                  Check In (Arrived)
                </button>
              )}
              {job.status === 'arrived' && (
                <button
                  type="button"
                  disabled={submittingAction}
                  onClick={() => handleStatusStep('completed')}
                  className="px-4 py-2 text-sm font-semibold text-white bg-[#059669] rounded-full hover:bg-[#047857] disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
                >
                  Check Out (Finished)
                </button>
              )}
            </div>
          </div>
        )}

        {/* PRIMARY ACTION: CLEANER INCOMING DIRECT REQUEST OR CUSTOMER OFFER */}
        {isCleanerPendingDecision && (
          <div className="bg-accent-soft/80 border border-accent-line rounded-2xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold text-ink">
                {job.status === 'pending_acceptance'
                  ? 'Direct Booking Request — Your Confirmation Needed'
                  : 'Booking Offer Received — Confirm to Reserve Slot'}
              </p>
              {acceptanceCountdown && (
                <span
                  className={`inline-flex items-center gap-1 text-[11px] font-mono tabular-nums font-semibold ${
                    acceptanceExpired
                      ? 'text-[#DC2626] dark:text-red-400'
                      : 'text-accent'
                  }`}
                >
                  <Clock className="w-3 h-3" aria-hidden="true" />
                  {acceptanceCountdown}
                </span>
              )}
            </div>
            <p className="text-xs text-ink-secondary leading-relaxed">
              {job.status === 'pending_acceptance'
                ? `${job.hostName} requested you for ${formatReadableDate(job.scheduledDate)} (${job.timeWindow}) at $${job.postedPrice}. Accepting checks your calendar for conflicts and unlocks the street address & door code.`
                : `${job.hostName} selected your application ($${myExistingBid?.bidAmount ?? job.postedPrice}). Accepting reserves your calendar slot; declining leaves the job open for other cleaners.`}
            </p>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {acceptanceExpired ? (
                <button
                  type="button"
                  disabled={submittingAction}
                  onClick={() => handleMarkExpired(myExistingBid?.id)}
                  className="px-4 py-2 text-xs font-semibold text-ink bg-surface border border-line-strong rounded-full hover:bg-surface-muted disabled:opacity-50 cursor-pointer"
                >
                  Mark Request Expired
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={submittingAction}
                    onClick={handleCleanerAcceptBooking}
                    className="px-4 py-2 text-xs font-semibold text-cta-ink bg-cta rounded-full hover:bg-cta-hover disabled:opacity-50 transition-colors cursor-pointer"
                  >
                    {submittingAction
                      ? 'Confirming...'
                      : `Accept Booking ($${myExistingBid?.status === 'offer_sent' ? myExistingBid.bidAmount : job.postedPrice})`}
                  </button>
                  <button
                    type="button"
                    disabled={submittingAction}
                    onClick={handleCleanerDeclineBooking}
                    className="px-4 py-2 text-xs font-semibold text-[#DC2626] dark:text-red-400 bg-surface border border-[#FECACA] dark:border-red-800/60 rounded-full hover:bg-[#FEF2F2] dark:hover:bg-red-950/40 disabled:opacity-50 transition-colors cursor-pointer"
                  >
                    Decline
                  </button>
                </>
              )}
            </div>
          </div>
        )}

        {/* PRIMARY ACTION: CLEANER BID / TAKE FORM ON OPEN JOBS */}
        {activeView === 'cleaner' &&
          job.status === 'open' &&
          !job.isPreviewOnly &&
          !isCleanerPendingDecision && (
          <div className="bg-surface-subtle/80 border border-line rounded-2xl p-4 space-y-3">
            {myExistingBid ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-ink">
                    Application (${myExistingBid.bidAmount}) ·{' '}
                    <span className="capitalize">{myExistingBid.status.replace('_', ' ')}</span>
                  </p>
                  {myExistingBid.status === 'pending' && (
                    <button
                      type="button"
                      disabled={submittingAction}
                      onClick={() => handleWithdrawBid(myExistingBid.id)}
                      className="text-xs font-medium text-[#DC2626] dark:text-red-400 hover:underline cursor-pointer"
                    >
                      Withdraw
                    </button>
                  )}
                </div>
                <p className="text-xs text-ink-muted">{myExistingBid.message}</p>
              </div>
            ) : (
              <form onSubmit={handleBidSubmit} className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-ink">
                      {job.allowBids ? 'Open to Quotes or Posted Rate' : 'Fixed-Price Job'}
                    </p>
                    <p className="text-[11px] text-ink-muted">
                      {job.allowBids
                        ? 'Accept the posted rate or submit your custom quote for customer review.'
                        : 'Fixed price set by the customer—apply directly at the posted rate.'}
                    </p>
                  </div>
                  {job.allowBids && (
                    <div className="flex items-center gap-1 p-0.5 bg-surface-muted/80 border border-line-soft rounded-full">
                      <button
                        type="button"
                        onClick={() => {
                          setBidMode('take_posted');
                          setBidAmount(String(job.postedPrice));
                        }}
                        className={`px-2.5 py-1 text-xs font-medium rounded-full cursor-pointer whitespace-nowrap ${
                          bidMode === 'take_posted'
                            ? 'bg-surface-solid text-ink shadow-xs'
                            : 'text-ink-muted hover:text-ink'
                        }`}
                      >
                        Posted (${job.postedPrice})
                      </button>
                      <button
                        type="button"
                        onClick={() => setBidMode('custom_bid')}
                        className={`px-2.5 py-1 text-xs font-medium rounded-full cursor-pointer whitespace-nowrap ${
                          bidMode === 'custom_bid'
                            ? 'bg-surface-solid text-ink shadow-xs'
                            : 'text-ink-muted hover:text-ink'
                        }`}
                      >
                        Custom Quote
                      </button>
                    </div>
                  )}
                </div>

                {/* Transparent Expected Cleaner Payout Summary */}
                <div className="px-3.5 py-2.5 rounded-xl bg-surface-solid border border-line flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="space-y-0.5">
                    <span className="text-ink-muted">
                      Est. duration: <strong className="font-mono text-ink">~{estDurationLabel}</strong>
                    </span>
                    <span className="text-ink-muted mx-1.5">·</span>
                    <span className="text-ink-muted">
                      Platform fee: <strong className="font-mono text-ink">{job.platformFeePct}%</strong>
                    </span>
                  </div>
                  <div className="font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400">
                    Your net: $
                    {(
                      (bidMode === 'custom_bid' && job.allowBids
                        ? Math.max(30, Number(bidAmount) || job.postedPrice)
                        : job.postedPrice) *
                      (1 - job.platformFeePct / 100)
                    ).toFixed(2)}{' '}
                    <span className="text-[11px] font-normal text-ink-muted">
                      (~${estHourlyNet}/hr)
                    </span>
                  </div>
                </div>

                {bidMode === 'custom_bid' && job.allowBids && (
                  <input
                    type="number"
                    min={30}
                    max={5000}
                    required
                    value={bidAmount}
                    onChange={(e) => setBidAmount(e.target.value)}
                    aria-label="Your quote amount (USD)"
                    placeholder="Quote amount ($)"
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-surface-solid border border-line-strong rounded-xl text-ink"
                  />
                )}

                <textarea
                  rows={2}
                  maxLength={FIELD_LIMITS.bidMessage}
                  value={bidMessage}
                  onChange={(e) => setBidMessage(e.target.value)}
                  placeholder="Optional note on timing, experience, or supplies..."
                  className="w-full px-3 py-2 text-sm bg-surface-solid border border-line-strong rounded-xl text-ink resize-none"
                />

                <button
                  type="submit"
                  disabled={submittingAction}
                  className="w-full px-4 py-2.5 text-sm font-semibold text-cta-ink bg-cta rounded-full hover:bg-cta-hover disabled:opacity-50 transition-colors cursor-pointer"
                >
                  {submittingAction
                    ? 'Sending...'
                    : bidMode === 'take_posted'
                      ? job.allowBids
                        ? `Apply at Posted Price ($${job.postedPrice})`
                        : `Claim Fixed-Price Job ($${job.postedPrice})`
                      : `Submit Quote ($${bidAmount || job.postedPrice})`}
                </button>
              </form>
            )}
          </div>
        )}

        {/* PRIMARY ACTION: HOST HIRE, PAY + TIP, REBOOK, RESCHEDULE */}
        {activeView === 'host' && isHost && (
          <div className="space-y-4">
            {/* Pay & Release when Completed (with optional direct tip) */}
            {job.status === 'completed' && (
              <div className="bg-accent-soft/80 backdrop-blur-md border border-accent-line rounded-2xl p-4 space-y-3.5 shadow-[0_0_24px_-8px_var(--linx-accent-line)]">
                <div>
                  <p className="text-sm font-semibold text-ink">
                    {job.assignedCleanerName} finished · Ready to pay
                  </p>
                  <p className="text-xs text-ink-muted mt-0.5 font-mono tabular-nums">
                    ${finalPrice} base · ${(finalPrice - cleanerFee).toFixed(2)} cleaner net
                  </p>
                </div>

                {existingTip === 0 && (
                  <div className="pt-2.5 border-t border-accent-line/60 space-y-2.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-ink">Add tip (optional)</span>
                      <span className="text-[11px] text-[#059669] dark:text-emerald-400 font-medium">
                        100% to cleaner · $0 fee
                      </span>
                    </div>

                    <div className="grid grid-cols-5 gap-1.5" role="group" aria-label="Optional tip at payout">
                      <button
                        type="button"
                        onClick={() => setReleaseTipChoice('none')}
                        className={`py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                          releaseTipChoice === 'none'
                            ? 'bg-cta text-cta-ink border-cta'
                            : 'bg-surface text-ink border-line hover:border-accent-line'
                        }`}
                      >
                        None
                      </button>
                      {TIP_PRESET_AMOUNTS.map((amt) => (
                        <button
                          key={amt}
                          type="button"
                          onClick={() => setReleaseTipChoice(amt)}
                          className={`py-1.5 text-xs font-mono tabular-nums font-semibold rounded-lg border transition-colors cursor-pointer ${
                            releaseTipChoice === amt
                              ? 'bg-cta text-cta-ink border-cta'
                              : 'bg-surface text-ink border-line hover:border-accent-line'
                          }`}
                        >
                          +${amt}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => setReleaseTipChoice('custom')}
                        className={`py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                          releaseTipChoice === 'custom'
                            ? 'bg-cta text-cta-ink border-cta'
                            : 'bg-surface text-ink border-line hover:border-accent-line'
                        }`}
                      >
                        Custom
                      </button>
                    </div>

                    {releaseTipChoice === 'custom' && (
                      <div className="relative">
                        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-mono text-ink-muted pointer-events-none">
                          $
                        </span>
                        <input
                          type="number"
                          min={FIELD_LIMITS.tipMin}
                          max={FIELD_LIMITS.tipMax}
                          step="1"
                          value={releaseCustomTip}
                          onChange={(e) => setReleaseCustomTip(e.target.value)}
                          placeholder="15"
                          aria-label="Custom tip amount"
                          className="w-full pl-6 pr-3 py-1.5 text-xs font-mono tabular-nums bg-surface-solid border border-line-strong rounded-lg text-ink"
                        />
                      </div>
                    )}

                    {resolvedReleaseTip >= FIELD_LIMITS.tipMin && (
                      <input
                        type="text"
                        maxLength={FIELD_LIMITS.tipNote}
                        value={releaseTipNote}
                        onChange={(e) => setReleaseTipNote(e.target.value)}
                        placeholder={`Optional note for ${job.assignedCleanerName || 'your cleaner'}...`}
                        className="w-full px-3 py-1.5 text-xs bg-surface-solid border border-line-strong rounded-lg text-ink"
                      />
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2.5">
                  {!sandboxActions && (
                    <button
                      type="button"
                      disabled={submittingAction || creatingStripeCheckout}
                      onClick={() => void handleStartStripeCheckout()}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-cta-ink bg-cta rounded-full hover:bg-cta-hover disabled:opacity-50 transition-colors cursor-pointer"
                    >
                      <CreditCard className="w-4 h-4" aria-hidden="true" />
                      <span>
                        {creatingStripeCheckout
                          ? 'Preparing Stripe Checkout...'
                          : `Pay by Card (Stripe · $${finalPrice})`}
                      </span>
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={submittingAction || creatingStripeCheckout}
                    onClick={handleReleasePayment}
                    className={`px-4 py-2 text-sm font-semibold rounded-full disabled:opacity-50 transition-colors cursor-pointer ${
                      sandboxActions
                        ? 'text-cta-ink bg-cta hover:bg-cta-hover'
                        : 'text-ink bg-surface-solid border border-line-strong hover:bg-surface-muted'
                    }`}
                  >
                    {resolvedReleaseTip >= FIELD_LIMITS.tipMin
                      ? `Record Manual Release $${(finalPrice + resolvedReleaseTip).toFixed(2).replace(/\.00$/, '')} (incl. $${resolvedReleaseTip.toFixed(2).replace(/\.00$/, '')} tip)`
                      : sandboxActions
                        ? `Pay & Release $${finalPrice}`
                        : `Record Manual Release $${finalPrice}`}
                  </button>
                </div>

                {stripeCheckoutUrl && (
                  <div className="bg-accent-soft border border-accent-line rounded-xl p-3 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-medium text-ink">
                      Secure Stripe Checkout session ready:
                    </span>
                    <a
                      href={stripeCheckoutUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-cta-ink bg-cta hover:bg-cta-hover rounded-full transition-colors"
                    >
                      <span>Open Stripe Checkout</span>
                      <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                    </a>
                  </div>
                )}
              </div>
            )}

            {/* 2-Click Rebook on Paid Job */}
            {job.status === 'paid' && (
              <div className="bg-surface-subtle/80 backdrop-blur-sm border border-line rounded-2xl p-4 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-ink truncate">
                    Book {job.assignedCleanerName} again
                  </p>
                  <p className="text-xs text-ink-muted">Same home, scope &amp; access codes</p>
                </div>
                <button
                  type="button"
                  onClick={() => onRebookJob(job, accessDetails, photos)}
                  className="px-4 py-2 text-xs font-semibold text-cta-ink bg-cta rounded-full hover:bg-cta-hover transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Book Again
                </button>
              </div>
            )}

            {/* Direct Booking Request awaiting cleaner acceptance */}
            {job.status === 'pending_acceptance' && (
              <div className="bg-accent-soft/70 border border-accent-line rounded-2xl p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-ink">
                    Awaiting Cleaner Acceptance
                  </p>
                  {acceptanceCountdown && (
                    <span
                      className={`inline-flex items-center gap-1 text-xs font-mono tabular-nums font-semibold ${
                        acceptanceExpired ? 'text-[#DC2626] dark:text-red-400' : 'text-accent'
                      }`}
                    >
                      <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                      {acceptanceCountdown}
                    </span>
                  )}
                </div>
                <p className="text-xs text-ink-secondary leading-relaxed">
                  {availableCleaners.find((c) => c.uid === job.invitedCleanerId)?.displayName ||
                    'Your selected cleaner'}{' '}
                  must review and accept this request before the appointment is confirmed. Private
                  street address and door codes remain locked until acceptance.
                </p>
                {acceptanceExpired && (
                  <button
                    type="button"
                    disabled={submittingAction}
                    onClick={() => handleMarkExpired()}
                    className="px-3.5 py-1.5 text-xs font-semibold text-ink bg-surface border border-line-strong rounded-full hover:bg-surface-muted cursor-pointer"
                  >
                    Mark Request Expired
                  </button>
                )}
              </div>
            )}

            {/* Expired Request banner */}
            {job.status === 'expired' && (
              <div className="bg-surface-subtle border border-line rounded-2xl p-4 space-y-2">
                <p className="text-sm font-semibold text-ink">Request Expired</p>
                <p className="text-xs text-ink-muted">
                  The cleaner did not respond before the acceptance deadline. You can rebook this
                  property or post it to the Open Jobs Marketplace.
                </p>
                <button
                  type="button"
                  onClick={() => onRebookJob(job, accessDetails, photos)}
                  className="px-4 py-1.5 text-xs font-semibold text-cta-ink bg-cta rounded-full hover:bg-cta-hover cursor-pointer"
                >
                  Rebook or Post Open Job
                </button>
              </div>
            )}

            {/* Applicants & Offers on Open Job */}
            {job.status === 'open' && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-ink">
                    Applicants &amp; Quotes ({bids.length})
                  </p>
                  {job.selectedBidId && (
                    <span className="text-[11px] font-medium text-accent">
                      Offer pending cleaner confirmation · Job stays open
                    </span>
                  )}
                </div>

                {job.selectedBidId && (
                  <div className="bg-accent-soft/70 border border-accent-line rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-ink-secondary">
                      Awaiting cleaner confirmation{' '}
                      {acceptanceCountdown ? `(${acceptanceCountdown})` : ''}. If declined or
                      expired, other applicants remain eligible.
                    </span>
                    {acceptanceExpired && (
                      <button
                        type="button"
                        disabled={submittingAction}
                        onClick={() => handleMarkExpired(job.selectedBidId)}
                        className="px-3 py-1 text-[11px] font-semibold text-ink bg-surface border border-line-strong rounded-full hover:bg-surface-muted cursor-pointer"
                      >
                        Clear Expired Offer
                      </button>
                    )}
                  </div>
                )}

                {bids.length > 0 ? (
                  <div className="space-y-2">
                    {bids.map((bid) => {
                      const bidRating = cleanerSummariesByUid[bid.cleanerId];
                      const cleanerObj = availableCleaners.find((c) => c.uid === bid.cleanerId);
                      const isInsured = bid.isInsured || cleanerObj?.insuranceStatus === 'verified';
                      const isBonded = bid.insuranceBonded || Boolean(cleanerObj?.insuranceBonded);
                      const effectiveCleaner: Partial<CleanerProfile> = cleanerObj || {
                        displayName: bid.cleanerName,
                        insuranceStatus: isInsured ? 'verified' : 'none',
                        insuranceCarrier: bid.insuranceCarrier || 'Verified Carrier',
                        insuranceCoverageLimit: bid.insuranceCoverageLimit || '$1,000,000 / $2,000,000',
                        insuranceBonded: isBonded,
                        insuranceExpiresAt: '2027-08-31',
                      };
                      const offerExpired =
                        bid.status === 'offer_sent' &&
                        isTimestampExpired(bid.offerExpiresAt || job.acceptanceExpiresAt);
                      return (
                        <div
                          key={bid.id}
                          className="border border-line rounded-2xl p-3.5 space-y-2 bg-surface-subtle/60"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div>
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                <p className="text-sm font-semibold text-ink">
                                  {bid.cleanerName}
                                </p>
                                {bidRating && bidRating.reviewCount > 0 && (
                                  <span className="inline-flex items-center gap-1 text-xs font-mono tabular-nums text-ink">
                                    <StarRatingDisplay rating={bidRating.averageRating} size="xs" />
                                    {bidRating.averageRating.toFixed(1)} ({bidRating.reviewCount})
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-ink-muted">
                                {bid.yearsExperience} yrs ·{' '}
                                {bid.bringsSupplies ? 'Supplies' : 'Home supplies'}
                                {bid.idVerified ? ' · ID verified' : ''}
                                {bid.backgroundChecked ? ' · BG verified' : ''}
                              </p>
                              {isInsured && (
                                <div className="pt-1">
                                  <InsuranceBondingBadge
                                    profile={effectiveCleaner}
                                    size="xs"
                                    onClick={() =>
                                      setSelectedInsuranceCleaner(effectiveCleaner as CleanerProfile)
                                    }
                                  />
                                </div>
                              )}
                            </div>
                            <p className="font-mono tabular-nums text-base font-semibold text-ink">
                              ${bid.bidAmount}
                            </p>
                          </div>
                          {bid.message && (
                            <p className="text-xs text-ink-muted">{bid.message}</p>
                          )}
                          <div className="flex flex-wrap items-center gap-2 pt-0.5">
                            {bid.status === 'pending' && (
                              <button
                                type="button"
                                disabled={submittingAction}
                                onClick={() => handleSendOfferToApplicant(bid)}
                                className="px-3.5 py-1.5 text-xs font-semibold text-cta-ink bg-cta rounded-full hover:bg-cta-hover disabled:opacity-50 transition-colors cursor-pointer"
                              >
                                Send Booking Offer (${bid.bidAmount})
                              </button>
                            )}
                            {bid.status === 'offer_sent' && !offerExpired && (
                              <span className="text-xs font-semibold text-accent">
                                Offer sent · Awaiting cleaner confirmation
                              </span>
                            )}
                            {bid.status === 'offer_sent' && offerExpired && (
                              <button
                                type="button"
                                disabled={submittingAction}
                                onClick={() => handleMarkExpired(bid.id)}
                                className="px-3 py-1 text-xs font-semibold text-ink bg-surface border border-line-strong rounded-full hover:bg-surface-muted cursor-pointer"
                              >
                                Clear Expired Offer
                              </button>
                            )}
                            {bid.status === 'declined' && (
                              <span className="text-xs text-ink-muted">Declined</span>
                            )}
                            {bid.status === 'withdrawn' && (
                              <span className="text-xs text-ink-muted">Withdrawn by cleaner</span>
                            )}
                            {bid.status === 'expired' && (
                              <span className="text-xs text-ink-muted">Offer expired</span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-xs text-ink-muted bg-surface-subtle border border-line rounded-xl px-3.5 py-3">
                    No applications yet. Local independent cleaners can apply at your posted price or
                    send a custom quote. To book a specific cleaner directly, use{' '}
                    <strong className="text-ink">Find a Cleaner</strong> so their instant or manual
                    booking preferences are respected.
                  </p>
                )}
              </div>
            )}

            {/* Reschedule / Cancel controls on Open, Pending Acceptance, or Hired jobs */}
            {['open', 'pending_acceptance', 'hired'].includes(job.status) && (
              <div className="space-y-3">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setShowReschedule((v) => !v)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-ink bg-surface border border-line-strong rounded-full hover:bg-surface-muted transition-colors cursor-pointer"
                  >
                    <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{showReschedule ? 'Close' : 'Reschedule'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={submittingAction}
                    onClick={handleCancelJob}
                    className="px-3 py-1.5 text-xs font-medium text-[#DC2626] dark:text-red-400 hover:underline cursor-pointer"
                  >
                    Cancel Job
                  </button>
                </div>

                {showReschedule && (
                  <form
                    onSubmit={handleSaveReschedule}
                    className="bg-surface-subtle/80 backdrop-blur-sm border border-line rounded-2xl p-4 space-y-3"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs text-ink-muted mb-1">New date</label>
                        <input
                          type="date"
                          required
                          value={editDate}
                          onChange={(e) => setEditDate(e.target.value)}
                          className="w-full px-3 py-1.5 text-sm bg-surface-solid border border-line-strong rounded-lg text-ink"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-ink-muted mb-1">Time window</label>
                        <input
                          type="text"
                          required
                          value={editWindow}
                          onChange={(e) => setEditWindow(e.target.value)}
                          className="w-full px-3 py-1.5 text-sm bg-surface-solid border border-line-strong rounded-lg text-ink"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs text-ink-muted mb-1">
                        {isStrHost ? 'Checkout / schedule note' : 'Schedule change note'}
                      </label>
                      <input
                        type="text"
                        maxLength={FIELD_LIMITS.guestCheckoutNote}
                        value={editGuestNote}
                        onChange={(e) => setEditGuestNote(e.target.value)}
                        placeholder={
                          isStrHost
                            ? 'e.g. Guest extended checkout to 11:30 AM'
                            : 'e.g. Moving to Thursday morning'
                        }
                        className="w-full px-3 py-1.5 text-sm bg-surface-solid border border-line-strong rounded-lg text-ink"
                      />
                    </div>
                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={submittingAction}
                        className="px-4 py-2 text-xs font-semibold text-cta-ink bg-cta rounded-full hover:bg-cta-hover cursor-pointer"
                      >
                        Save Schedule
                      </button>
                    </div>
                  </form>
                )}
              </div>
            )}
          </div>
        )}

        {/* POST-JOB DIRECT TIPPING */}
        {(job.status === 'completed' || job.status === 'paid') &&
          Boolean(job.assignedCleanerId) &&
          !job.isPreviewOnly && (
            <PostJobTipPanel
              job={job}
              activeView={activeView}
              isHost={isHost}
              isAssignedCleaner={isAssignedCleaner}
              submitting={submittingAction}
              onSendTip={handleSendStandaloneTip}
            />
          )}

        {/* Payout & Scope Summary */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 py-3.5 border-y border-line-soft">
          <div>
            <p className="text-xs text-ink-muted">
              {existingTip > 0
                ? 'Total paid'
                : job.agreedPrice > 0
                  ? 'Agreed price'
                  : 'Posted pay'}
            </p>
            <p className="font-mono tabular-nums text-lg font-semibold text-ink mt-0.5">
              ${existingTip > 0 ? hostTotalPaid.toFixed(2).replace(/\.00$/, '') : finalPrice}
            </p>
            {existingTip > 0 && (
              <p className="text-[11px] font-mono tabular-nums text-ink-muted">
                ${finalPrice} + ${existingTip.toFixed(2).replace(/\.00$/, '')} tip
              </p>
            )}
          </div>
          <div>
            <p className="text-xs text-ink-muted">
              Cleaner net ({100 - job.platformFeePct}%{existingTip > 0 ? ' + tip' : ''})
            </p>
            <p className="font-mono tabular-nums text-lg font-semibold text-[#059669] dark:text-emerald-400 mt-0.5">
              ${cleanerNet.toFixed(2)}
            </p>
          </div>
          <div className="col-span-2 sm:col-span-1">
            <p className="text-xs text-ink-muted">Source</p>
            <p className="text-sm font-medium text-ink mt-1">
              {job.source === 'airbnb_ical' ? 'Calendar sync' : 'Manual post'}
            </p>
          </div>
        </div>

        {/* Address & Gate Code Lock Box */}
        <div className="bg-surface-subtle/80 backdrop-blur-sm border border-line rounded-2xl p-4 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-ink inline-flex items-center gap-1.5">
              {canSeeAccess ? (
                <KeyRound className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
              ) : (
                <Lock className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
              )}
              Address &amp; Door Code
            </span>
            <span className="text-[11px] text-ink-muted">
              {canSeeAccess ? 'Unlocked' : 'Locked until hire'}
            </span>
          </div>

          {!canSeeAccess ? (
            <p className="text-xs text-ink-muted">
              Street address &amp; keypad code unlock on hire ({job.town}).
            </p>
          ) : loadingAccess ? (
            <p className="text-xs text-ink-muted">Loading entry details...</p>
          ) : accessDetails ? (
            <div className="space-y-1.5 text-sm">
              <p className="font-medium text-ink">{accessDetails.streetAddress}</p>
              {accessDetails.gateCode && (
                <div className="flex items-center justify-between gap-2 pt-1">
                  <p className="font-mono text-xs text-accent">
                    Code: {accessDetails.gateCode}
                  </p>
                  <button
                    type="button"
                    onClick={handleCopyGateCode}
                    className="inline-flex items-center gap-1 text-xs text-ink-muted hover:text-ink cursor-pointer"
                  >
                    {copiedCode ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedCode ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
              )}
              {accessDetails.accessNotes && (
                <p className="text-xs text-ink-muted pt-1">{accessDetails.accessNotes}</p>
              )}

              {/* Actionable Key Handover Modal Trigger */}
              {isHost ? (
                <button
                  type="button"
                  onClick={() => {
                    setIsConfirmationAccessFlow(false);
                    setShowAccessSecurityModal(true);
                  }}
                  className="mt-2.5 w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-accent bg-accent-soft/60 border border-accent-line rounded-xl hover:bg-accent-soft transition-colors cursor-pointer"
                >
                  <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Manage Gate Code &amp; Key Handover Notes</span>
                </button>
              ) : isAssignedCleaner ? (
                <button
                  type="button"
                  onClick={() => {
                    setIsConfirmationAccessFlow(false);
                    setShowAccessSecurityModal(true);
                  }}
                  className="mt-2.5 w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-accent bg-surface border border-line-strong rounded-xl hover:border-accent-line transition-colors cursor-pointer"
                >
                  <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>View Full Key Handover &amp; Entry Guide</span>
                </button>
              ) : null}
            </div>
          ) : (
            <p className="text-xs text-ink-muted">No street address saved.</p>
          )}
        </div>

        {/* Job Scope & Guest Turnover Notes */}
        {(job.guestCheckoutNote || job.notes) && (
          <div className="space-y-2">
            {job.guestCheckoutNote && (
              <p className="text-xs text-[#EA580C] dark:text-[#FB923C] font-medium bg-[#FFF7ED] dark:bg-orange-950/45 border border-[#FED7AA] dark:border-orange-800/60 rounded-lg px-3.5 py-2">
                {job.guestCheckoutNote}
              </p>
            )}
            {job.notes && (
              <p className="text-sm text-ink-secondary leading-relaxed">{job.notes}</p>
            )}
          </div>
        )}

        {/* Room & Cleaning Focus-Area Photo Gallery */}
        <div className="space-y-4 pt-2">
          <PropertyPhotoGalleryViewer
            photos={photos}
            propertyName={job.propertyName}
            town={job.town}
            interactive={canEditHostPhotos}
            onAddPhoto={() => {}}
            onDeletePhoto={handleDeleteGalleryPhoto}
          />
        </div>

        <JobPhotoGallery
          photos={photos}
          loading={loadingPhotos}
          canEditHost={canEditHostPhotos}
          jobId={job.id}
          onAddPhotos={handleAddGalleryPhotos}
          onUpdatePhoto={handleUpdateGalleryPhoto}
          onDeletePhoto={handleDeleteGalleryPhoto}
        />

        {/* Homeowner SMS Alerts (shown once confirmed/hired) */}
        {isConfirmedLifecycle && smsPrefs && (
          <div className="pt-3 border-t border-line-soft space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 font-medium text-ink">
                <Smartphone className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
                SMS Alerts
              </span>
              <div className="flex items-center gap-3 text-[11px]">
                <span className="font-mono tabular-nums text-ink-muted">
                  {smsPrefs.enabled ? smsPrefs.phoneNumber : 'Paused'}
                </span>
                {activeView === 'host' &&
                  isHost &&
                  smsPrefs.enabled &&
                  onSimulateJobSms &&
                  ['hired', 'on_the_way'].includes(job.status) && (
                    <button
                      type="button"
                      onClick={() =>
                        onSimulateJobSms(
                          job,
                          job.status === 'on_the_way' ? 'arrived' : 'on_the_way'
                        )
                      }
                      className="font-medium text-accent hover:underline cursor-pointer whitespace-nowrap"
                    >
                      {job.status === 'on_the_way' ? 'Test Arrived SMS' : 'Test En-Route SMS'}
                    </button>
                  )}
                {onOpenSmsSettings && (
                  <button
                    type="button"
                    onClick={onOpenSmsSettings}
                    className="text-accent font-medium hover:underline cursor-pointer"
                  >
                    Settings
                  </button>
                )}
              </div>
            </div>

            {smsNotifications.length > 0 && (
              <div className="space-y-1.5">
                {smsNotifications.slice(0, 2).map((sms) => (
                  <div
                    key={sms.id}
                    className="bg-surface-subtle border border-line rounded-lg px-3 py-2 space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-medium text-[#059669] dark:text-emerald-400">
                        {formatSmsEventLabel(sms.event)}
                      </span>
                      <span className="font-mono tabular-nums text-ink-muted">
                        {sms.sentAtLabel}
                      </span>
                    </div>
                    <p className="text-[11px] text-ink-secondary leading-snug">{sms.body}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* POST-COMPLETION RATING & REVIEW */}
        {(job.status === 'completed' || job.status === 'paid') &&
          job.assignedCleanerId &&
          !job.isPreviewOnly && (
            <div className="pt-4 border-t border-line-soft space-y-3">
              {existingReview ? (
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-ink">Verified Review</span>
                    <span className="text-ink-muted">{job.assignedCleanerName}</span>
                  </div>
                  <div className="border-t border-line-soft">
                    <ReviewCard review={existingReview} compact />
                  </div>
                </div>
              ) : activeView === 'host' && isHost ? (
                <CleanerReviewForm
                  cleanerName={job.assignedCleanerName || 'your cleaner'}
                  hostType={hostType}
                  submitting={submittingAction}
                  onSubmit={handleReviewSubmit}
                />
              ) : (
                <p className="text-xs text-ink-muted">Awaiting host review.</p>
              )}
            </div>
          )}

        {/* INTEGRATED LIVE MESSAGING */}
        {canMessage && !job.isPreviewOnly && (
          <div className="space-y-3 pt-4 border-t border-line-soft">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-ink inline-flex items-center gap-1.5">
                <MessageSquare className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
                Job Chat
              </p>
              {onOpenMessagingDrawer && (
                <button
                  type="button"
                  onClick={() => onOpenMessagingDrawer(job.id)}
                  className="text-[11px] font-semibold text-accent hover:underline cursor-pointer whitespace-nowrap"
                >
                  Full Drawer →
                </button>
              )}
            </div>

            {messages.length > 0 && (
              <div className="bg-surface-subtle/80 backdrop-blur-sm border border-line rounded-2xl p-3 space-y-2.5 max-h-48 overflow-y-auto">
                {messages.map((m) => {
                  const mine = m.senderId === currentUid;
                  return (
                    <div
                      key={m.id}
                      className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}
                    >
                      <span className="text-[10px] text-ink-muted mb-0.5">
                        {m.senderName} ·{' '}
                        <span className="font-mono tabular-nums">{formatMessageTime(m)}</span>
                      </span>
                      <div
                        className={`px-3 py-2 rounded-xl text-xs max-w-[85%] leading-relaxed ${
                          mine
                            ? 'bg-cta text-cta-ink'
                            : 'bg-surface-solid border border-line text-ink'
                        }`}
                      >
                        {m.text}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <form onSubmit={handleSendMessage} className="flex items-center gap-2">
              <input
                type="text"
                maxLength={FIELD_LIMITS.chatText}
                value={chatText}
                onChange={(e) => setChatText(e.target.value)}
                placeholder="Message..."
                className="flex-1 px-3 py-2 text-sm bg-surface-solid border border-line-strong rounded-xl text-ink"
              />
              <button
                type="submit"
                disabled={sendingMsg || !chatText.trim()}
                aria-label="Send message"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-cta-ink bg-cta rounded-xl hover:bg-cta-hover disabled:opacity-50 transition-colors cursor-pointer shrink-0"
              >
                <Send className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Send</span>
              </button>
            </form>
          </div>
        )}
      </div>

      {/* Dedicated Gate Code & Key-Handover Security Notes Modal */}
      <JobAccessSecurityModal
        isOpen={showAccessSecurityModal}
        onClose={() => {
          setShowAccessSecurityModal(false);
          setIsConfirmationAccessFlow(false);
        }}
        job={job}
        accessDetails={accessDetails}
        isHost={isHost}
        isAssignedCleaner={isAssignedCleaner}
        isConfirmationFlow={isConfirmationAccessFlow}
        assignedCleanerName={job.assignedCleanerName}
        onSaveAccess={handleSaveAccessDetails}
      />

      {/* Proof of Insurance & Bonding Modal for Homeowners & Cleaners */}
      {selectedInsuranceCleaner && (
        <InsuranceBondingModal
          isOpen={Boolean(selectedInsuranceCleaner)}
          onClose={() => setSelectedInsuranceCleaner(null)}
          cleanerName={selectedInsuranceCleaner.displayName || 'Solo Cleaner'}
          cleanerUid={selectedInsuranceCleaner.uid}
          isOwnerCleaner={false}
          profile={selectedInsuranceCleaner}
        />
      )}
    </div>
  );
}
