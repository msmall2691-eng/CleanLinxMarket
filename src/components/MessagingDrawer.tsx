import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  limitToLast,
  onSnapshot,
  orderBy,
  query,
} from 'firebase/firestore';
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  KeyRound,
  MessageSquare,
  Search,
  Send,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { fetchJobAccessDetails } from '../services/linxFirestore';
import {
  CLEAN_TYPE_LABELS,
  FIELD_LIMITS,
  JOB_STATUS_LABELS,
  type ActiveView,
  type Job,
  type JobAccessDetails,
  type JobMessage,
} from '../types/linx';
import { formatReadableDate } from '../lib/ical';
import {
  formatMessageTime,
  getMessageMillis,
  getQuickCoordinationPrompts,
  getUnreadCountForJob,
  isActiveCoordinationJob,
} from '../lib/jobMessaging';

interface MessagingDrawerProps {
  open: boolean;
  uid: string;
  userName: string;
  activeView: ActiveView;
  jobs: Job[];
  initialJobId?: string | null;
  messagesByJobId: Record<string, JobMessage[]>;
  readMap: Record<string, number>;
  pendingJobIds?: Set<string>;
  onMarkThreadRead: (jobId: string) => void;
  onSendMessage: (
    job: Job,
    senderRole: 'host' | 'cleaner',
    text: string
  ) => Promise<void>;
  onCleanerAdvanceStatus?: (
    job: Job,
    next: 'on_the_way' | 'arrived' | 'completed'
  ) => Promise<void>;
  onOpenJobPanel: (job: Job) => void;
  onClose: () => void;
}

type ThreadScopeFilter = 'active' | 'all';

export function MessagingDrawer({
  open,
  uid,
  activeView,
  jobs,
  initialJobId = null,
  messagesByJobId,
  readMap,
  pendingJobIds,
  onMarkThreadRead,
  onSendMessage,
  onCleanerAdvanceStatus,
  onOpenJobPanel,
  onClose,
}: MessagingDrawerProps) {
  const [threadScope, setThreadScope] = useState<ThreadScopeFilter>('active');
  const [threadSearch, setThreadSearch] = useState('');
  const [selectedJobId, setSelectedJobId] = useState<string | null>(initialJobId);
  const [mobileShowThreadList, setMobileShowThreadList] = useState<boolean>(!initialJobId);

  const [onDemandMessages, setOnDemandMessages] = useState<Record<string, JobMessage[]>>({});
  // A schedule prepared in one conversation must never carry into another.
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const threadKey = uid + ':' + selectedJobId;
  const chatText = drafts[threadKey] || '';
  const setChatText = (value: string) => {
    setDrafts(current => ({...current, [threadKey]:value}));
  };
  const [sending, setSending] = useState(false);
  const [advancingStatus, setAdvancingStatus] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  const [showAccessStrip, setShowAccessStrip] = useState(false);
  const [accessDetails, setAccessDetails] = useState<JobAccessDetails | null>(null);
  const [loadingAccess, setLoadingAccess] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  const mergedMessagesByJobId = useMemo(
    () => ({ ...onDemandMessages, ...messagesByJobId }),
    [onDemandMessages, messagesByJobId]
  );

  // Sort threads: active jobs & unread threads first, then most recent message or nearest scheduled date
  const sortedJobs = useMemo(() => {
    return [...jobs].sort((a, b) => {
      const aActive = isActiveCoordinationJob(a) ? 0 : 1;
      const bActive = isActiveCoordinationJob(b) ? 0 : 1;
      if (aActive !== bActive) return aActive - bActive;

      const aMsgs = mergedMessagesByJobId[a.id] || [];
      const bMsgs = mergedMessagesByJobId[b.id] || [];
      const aUnread = getUnreadCountForJob(aMsgs, uid, readMap[a.id] || 0) > 0 ? 0 : 1;
      const bUnread = getUnreadCountForJob(bMsgs, uid, readMap[b.id] || 0) > 0 ? 0 : 1;
      if (aUnread !== bUnread) return aUnread - bUnread;

      const aLastMs = aMsgs.length > 0 ? getMessageMillis(aMsgs[aMsgs.length - 1]) : 0;
      const bLastMs = bMsgs.length > 0 ? getMessageMillis(bMsgs[bMsgs.length - 1]) : 0;
      if (aLastMs !== bLastMs) return bLastMs - aLastMs;

      return a.scheduledDate.localeCompare(b.scheduledDate);
    });
  }, [jobs, mergedMessagesByJobId, uid, readMap]);

  const activeJobsCount = useMemo(
    () =>
      sortedJobs.filter(
        (j) => isActiveCoordinationJob(j) || j.invitedCleanerId === uid
      ).length,
    [sortedJobs, uid]
  );

  const filteredThreads = useMemo(() => {
    const q = threadSearch.trim().toLowerCase();
    return sortedJobs.filter((j) => {
      if (
        threadScope === 'active' &&
        !isActiveCoordinationJob(j) &&
        j.invitedCleanerId !== uid
      ) {
        return false;
      }
      if (!q) return true;
      return (
        j.propertyName.toLowerCase().includes(q) ||
        j.town.toLowerCase().includes(q) ||
        j.assignedCleanerName.toLowerCase().includes(q) ||
        j.hostName.toLowerCase().includes(q)
      );
    });
  }, [sortedJobs, threadScope, threadSearch, uid]);

  // Sync initial selection when drawer opens
  useEffect(() => {
    if (!open) return;
    if (initialJobId && jobs.some((j) => j.id === initialJobId)) {
      const target = jobs.find((j) => j.id === initialJobId);
      if (
        target &&
        !isActiveCoordinationJob(target) &&
        target.invitedCleanerId !== uid
      ) {
        setThreadScope('all');
      }
      setSelectedJobId(initialJobId);
      setMobileShowThreadList(false);
      return;
    }

    if (!selectedJobId || !jobs.some((j) => j.id === selectedJobId)) {
      const firstPreferred =
        sortedJobs.find((j) => isActiveCoordinationJob(j) || j.invitedCleanerId === uid) ||
        sortedJobs[0];
      setSelectedJobId(firstPreferred?.id || null);
      if (firstPreferred) {
        setMobileShowThreadList(false);
      }
    }
  }, [open, initialJobId, jobs, sortedJobs, selectedJobId, uid]);

  // Escape key dismissal
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const selectedJob = useMemo(
    () => jobs.find((j) => j.id === selectedJobId) || null,
    [jobs, selectedJobId]
  );

  // On-demand Firestore live listener for selected thread if not already tracked in parent active listeners
  useEffect(() => {
    if (!open || !uid || !selectedJob) return;
    if (pendingJobIds?.has(selectedJob.id)) return;
    if (messagesByJobId[selectedJob.id] !== undefined) return;

    const path = `jobs/${selectedJob.id}/messages`;
    const q = query(
      collection(db, 'jobs', selectedJob.id, 'messages'),
      orderBy('createdAt', 'asc'),
      limitToLast(80)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<JobMessage, 'id'>),
        }));
        setOnDemandMessages((prev) => ({ ...prev, [selectedJob.id]: list }));
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, path);
      }
    );
    return unsub;
  }, [open, uid, selectedJob, pendingJobIds, messagesByJobId]);

  const activeMessages = useMemo(
    () => (selectedJob ? mergedMessagesByJobId[selectedJob.id] || [] : []),
    [selectedJob, mergedMessagesByJobId]
  );

  // Mark selected thread read whenever viewed or new messages arrive while open
  useEffect(() => {
    if (!open || !selectedJob) return;
    const unread = getUnreadCountForJob(
      activeMessages,
      uid,
      readMap[selectedJob.id] || 0
    );
    if (unread > 0) {
      onMarkThreadRead(selectedJob.id);
    }
  }, [open, selectedJob, activeMessages, uid, readMap, onMarkThreadRead]);

  // Reset access drawer strip & scroll to newest message when switching threads
  useEffect(() => {
    setShowAccessStrip(false);
    setAccessDetails(null);
    setCopiedCode(false);
    setSendError(null);
  }, [selectedJobId]);

  useEffect(() => {
    if (!open || !selectedJobId) return;
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [open, selectedJobId, activeMessages.length]);

  // Determine active user's role in this thread
  const roleInThread: 'host' | 'cleaner' = useMemo(() => {
    if (!selectedJob) return activeView === 'cleaner' ? 'cleaner' : 'host';
    if (selectedJob.hostId === uid && selectedJob.assignedCleanerId === uid) {
      return activeView === 'cleaner' ? 'cleaner' : 'host';
    }
    if (selectedJob.hostId === uid) return 'host';
    return 'cleaner';
  }, [selectedJob, uid, activeView]);

  const canSeeAccess = Boolean(
    selectedJob &&
      ((selectedJob.hostId === uid && roleInThread === 'host' && selectedJob.assignedCleanerId) ||
        (selectedJob.assignedCleanerId === uid &&
          ['hired', 'on_the_way', 'arrived', 'completed', 'paid'].includes(
            selectedJob.status
          )))
  );

  // Load isolated access details only when user opens Door & Keypad drawer strip
  useEffect(() => {
    if (!open || !showAccessStrip || !selectedJob || !canSeeAccess) return;
    let active = true;
    setLoadingAccess(true);
    fetchJobAccessDetails(selectedJob.id)
      .then((details) => {
        if (active) setAccessDetails(details);
      })
      .finally(() => {
        if (active) setLoadingAccess(false);
      });
    return () => {
      active = false;
    };
  }, [open, showAccessStrip, selectedJob, canSeeAccess]);

  const quickPrompts = useMemo(
    () => (selectedJob ? getQuickCoordinationPrompts(roleInThread, selectedJob) : []),
    [roleInThread, selectedJob]
  );

  const handleSelectThread = (jobId: string) => {
    setSelectedJobId(jobId);
    setMobileShowThreadList(false);
    onMarkThreadRead(jobId);
  };

  const submitMessage = async () => {
    if (!selectedJob || !chatText.trim() || sending) return;
    setSending(true);
    setSendError(null);
    const body = chatText.trim();
    try {
      await onSendMessage(selectedJob, roleInThread, body);
      setChatText('');
      onMarkThreadRead(selectedJob.id);
    } catch (err) {
      setSendError(
        err instanceof Error ? err.message : 'Unable to send message right now.'
      );
    } finally {
      setSending(false);
    }
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void submitMessage();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void submitMessage();
    }
  };

  const handleAdvanceStatus = async (
    next: 'on_the_way' | 'arrived' | 'completed'
  ) => {
    if (!selectedJob || !onCleanerAdvanceStatus || advancingStatus) return;
    setAdvancingStatus(true);
    try {
      await onCleanerAdvanceStatus(selectedJob, next);
    } finally {
      setAdvancingStatus(false);
    }
  };

  const handleCopyGateCode = async () => {
    if (!accessDetails?.gateCode) return;
    try {
      await navigator.clipboard.writeText(accessDetails.gateCode);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // Clipboard blocked
    }
  };

  if (!open) return null;

  const isAssignedCleanerOnSelected = Boolean(
    selectedJob &&
      selectedJob.assignedCleanerId === uid &&
      roleInThread === 'cleaner' &&
      ['hired', 'on_the_way', 'arrived'].includes(selectedJob.status)
  );

  const counterpartyLabel = selectedJob
    ? roleInThread === 'host'
      ? selectedJob.assignedCleanerName
        ? `Cleaner: ${selectedJob.assignedCleanerName}`
        : 'Invited cleaner'
      : `Host: ${selectedJob.hostName}`
    : '';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Job Coordination Messages"
      className="fixed inset-0 z-50 flex justify-end linx-scrim"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-4xl h-full glass-modal rounded-none border-y-0 border-r-0 border-l border-line flex flex-col">
        {/* Drawer Header */}
        <div className="px-5 py-4 border-b border-line bg-glass backdrop-blur-xl flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-accent-soft text-accent flex items-center justify-center shrink-0 border border-accent-line/50">
              <MessageSquare className="w-4 h-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-lg font-bold text-ink truncate">
                Job Coordination Chat
              </h2>
              <p className="text-xs text-ink-muted truncate">
                Live host &amp; cleaner coordination per job
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close messaging drawer"
            className="p-2 text-ink-muted hover:text-ink rounded-xl hover:bg-surface-muted transition-colors shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Two-Pane Body */}
        <div className="flex-1 min-h-0 flex overflow-hidden">
          {/* Left Thread List */}
          <aside
            aria-label="Active job conversations"
            className={`${
              mobileShowThreadList ? 'flex' : 'hidden md:flex'
            } w-full md:w-80 border-r border-line flex-col bg-surface-subtle/75 backdrop-blur-md shrink-0`}
          >
            <div className="p-3 border-b border-line space-y-2.5">
              <div
                role="tablist"
                aria-label="Filter job chat threads"
                className="grid grid-cols-2 gap-1 p-1 bg-surface-muted/80 backdrop-blur-sm border border-line-soft rounded-xl"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={threadScope === 'active'}
                  onClick={() => setThreadScope('active')}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-xl transition-colors whitespace-nowrap cursor-pointer ${
                    threadScope === 'active'
                      ? 'bg-surface-solid text-ink shadow-xs'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  Active ({activeJobsCount})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={threadScope === 'all'}
                  onClick={() => setThreadScope('all')}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-xl transition-colors whitespace-nowrap cursor-pointer ${
                    threadScope === 'all'
                      ? 'bg-surface-solid text-ink shadow-xs'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  All Jobs ({sortedJobs.length})
                </button>
              </div>

              <div className="relative">
                <Search
                  className="w-3.5 h-3.5 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={threadSearch}
                  onChange={(e) => setThreadSearch(e.target.value)}
                  placeholder="Search property, town, person..."
                  className="w-full pl-8 pr-3 py-2 text-xs bg-surface-solid border border-line-strong rounded-xl text-ink placeholder:text-ink-muted"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-line-soft">
              {filteredThreads.length === 0 ? (
                <div className="p-6 text-center space-y-2">
                  <p className="text-xs font-semibold text-ink">
                    {threadScope === 'active'
                      ? 'No active hired jobs yet'
                      : 'No matching job threads'}
                  </p>
                  <p className="text-xs text-ink-muted leading-relaxed">
                    {threadScope === 'active'
                      ? 'Once a cleaner is hired or invited on a job, real-time messaging appears right here.'
                      : 'Try clearing the search filter or opening a job on the board.'}
                  </p>
                  {threadScope === 'active' && sortedJobs.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setThreadScope('all')}
                      className="text-xs font-semibold text-accent hover:underline cursor-pointer"
                    >
                      View all {sortedJobs.length} jobs →
                    </button>
                  )}
                </div>
              ) : (
                filteredThreads.map((job) => {
                  const msgs = mergedMessagesByJobId[job.id] || [];
                  const lastMsg = msgs.length > 0 ? msgs[msgs.length - 1] : null;
                  const unread = getUnreadCountForJob(
                    msgs,
                    uid,
                    readMap[job.id] || 0
                  );
                  const isSelected = job.id === selectedJobId;
                  const iAmHost =
                    job.hostId === uid &&
                    (job.assignedCleanerId !== uid || activeView === 'host');
                  const partner = iAmHost
                    ? job.assignedCleanerName || 'Invited cleaner'
                    : job.hostName;

                  return (
                    <button
                      key={job.id}
                      type="button"
                      onClick={() => handleSelectThread(job.id)}
                      className={`w-full text-left px-4 py-3.5 transition-colors space-y-1 cursor-pointer ${
                        isSelected
                          ? 'bg-accent-soft'
                          : 'hover:bg-surface'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-ink-muted truncate">
                          {job.town} ·{' '}
                          <span
                            className={
                              job.status === 'paid'
                                ? 'text-success font-semibold'
                                : 'text-accent font-semibold'
                            }
                          >
                            {JOB_STATUS_LABELS[job.status]}
                          </span>
                        </span>
                        {unread > 0 ? (
                          <span className="font-mono tabular-nums text-xs font-bold text-warning shrink-0">
                            {unread} new
                          </span>
                        ) : lastMsg ? (
                          <span className="font-mono tabular-nums text-xs text-ink-muted shrink-0">
                            {formatMessageTime(lastMsg)}
                          </span>
                        ) : (
                          <span className="font-mono tabular-nums text-xs text-ink-muted shrink-0">
                            {job.scheduledDate.slice(5)}
                          </span>
                        )}
                      </div>

                      <p className="text-sm font-semibold text-ink truncate">
                        {job.propertyName}
                      </p>

                      <p className="text-xs text-ink-secondary truncate">
                        {partner}
                      </p>

                      {lastMsg ? (
                        <p className="text-xs text-ink-muted truncate">
                          {lastMsg.senderId === uid ? 'You:' : ''}
                          {lastMsg.text}
                        </p>
                      ) : (
                        <p className="text-xs text-ink-muted truncate">
                          {formatReadableDate(job.scheduledDate)} · {job.timeWindow}
                        </p>
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </aside>

          {/* Right Active Conversation Pane */}
          <section
            aria-label="Active job messages"
            className={`${
              mobileShowThreadList ? 'hidden md:flex' : 'flex'
            } flex-1 min-w-0 flex-col bg-transparent`}
          >
            {!selectedJob ? (
              <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-2">
                <MessageSquare className="w-7 h-7 text-accent" aria-hidden="true" />
                <p className="font-display text-base font-bold text-ink">
                  Select a job conversation
                </p>
                <p className="text-xs text-ink-muted max-w-sm">
                  Pick a turnover or clean on the left to coordinate timing, access, and supplies.
                </p>
              </div>
            ) : (
              <>
                {/* Active Thread Job Context Bar */}
                <div className="px-5 py-3.5 border-b border-line bg-glass backdrop-blur-xl space-y-2.5 shrink-0">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <button
                        type="button"
                        onClick={() => setMobileShowThreadList(true)}
                        aria-label="Back to thread list"
                        className="md:hidden p-1.5 -ml-1 text-ink-secondary hover:text-ink rounded-xl hover:bg-surface cursor-pointer shrink-0"
                      >
                        <ArrowLeft className="w-4 h-4" />
                      </button>

                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-x-2 text-xs text-ink-muted">
                          <span className="font-semibold text-ink">{counterpartyLabel}</span>
                          <span aria-hidden="true">·</span>
                          <span className="text-accent font-semibold">
                            {JOB_STATUS_LABELS[selectedJob.status]}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{CLEAN_TYPE_LABELS[selectedJob.cleanType]}</span>
                        </div>
                        <h3 className="font-display text-base font-bold text-ink truncate">
                          {selectedJob.propertyName} ({selectedJob.town})
                        </h3>
                        <p className="text-xs font-mono tabular-nums text-ink-muted">
                          {formatReadableDate(selectedJob.scheduledDate)} · {selectedJob.timeWindow}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {canSeeAccess && (
                        <button
                          type="button"
                          onClick={() => setShowAccessStrip((v) => !v)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-ink bg-surface border border-line-strong rounded-xl hover:border-accent-line transition-colors whitespace-nowrap cursor-pointer"
                        >
                          <KeyRound className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
                          <span>Door Code</span>
                          {showAccessStrip ? (
                            <ChevronUp className="w-3 h-3 text-ink-muted" aria-hidden="true" />
                          ) : (
                            <ChevronDown className="w-3 h-3 text-ink-muted" aria-hidden="true" />
                          )}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onOpenJobPanel(selectedJob)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-accent bg-surface border border-line rounded-xl hover:border-accent-line transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <span>Job Details</span>
                        <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  {/* Quick-Peek Door & Gate Code Strip (Unlocked Only for Host / Hired Cleaner) */}
                  {showAccessStrip && canSeeAccess && (
                    <div className="pt-2.5 border-t border-line-soft flex flex-wrap items-center justify-between gap-3 text-xs">
                      {loadingAccess ? (
                        <span className="text-ink-muted">Loading entry details...</span>
                      ) : accessDetails ? (
                        <>
                          <div className="space-y-0.5 min-w-0">
                            <p className="font-semibold text-ink">{accessDetails.streetAddress}</p>
                            {accessDetails.accessNotes && (
                              <p className="text-ink-muted">{accessDetails.accessNotes}</p>
                            )}
                          </div>
                          {accessDetails.gateCode && (
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="font-mono font-semibold text-accent">
                                {accessDetails.gateCode}
                              </span>
                              <button
                                type="button"
                                onClick={handleCopyGateCode}
                                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-ink bg-surface border border-line rounded-xl hover:border-accent-line cursor-pointer"
                              >
                                {copiedCode ? (
                                  <Check className="w-3 h-3 text-success" />
                                ) : (
                                  <Copy className="w-3 h-3" />
                                )}
                                <span>{copiedCode ? 'Copied' : 'Copy'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => onOpenJobPanel(selectedJob)}
                                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-semibold text-accent bg-surface border border-line rounded-xl hover:border-accent-line cursor-pointer"
                                title="Open full key handover security guide"
                              >
                                <span>Guide</span>
                              </button>
                            </div>
                          )}
                        </>
                      ) : (
                        <span className="text-ink-muted">
                          No street address or gate code saved yet.
                        </span>
                      )}
                    </div>
                  )}

                  {/* Cleaner Real-Time Day-Of Status Check-In Actions Inside Chat */}
                  {isAssignedCleanerOnSelected && onCleanerAdvanceStatus && (
                    <div className="pt-2.5 border-t border-line-soft flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-medium text-ink-muted">
                        Quick status update:
                      </span>
                      <div className="flex flex-wrap items-center gap-2">
                        {selectedJob.status === 'hired' && (
                          <button
                            type="button"
                            disabled={advancingStatus}
                            onClick={() => void handleAdvanceStatus('on_the_way')}
                            className="px-3 py-1.5 text-xs font-semibold text-cta-ink bg-cta rounded-xl hover:bg-cta-hover disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
                          >
                            Tap On My Way
                          </button>
                        )}
                        {(selectedJob.status === 'hired' ||
                          selectedJob.status === 'on_the_way') && (
                          <button
                            type="button"
                            disabled={advancingStatus}
                            onClick={() => void handleAdvanceStatus('arrived')}
                            className="px-3 py-1.5 text-xs font-semibold text-ink bg-surface border border-cta rounded-xl hover:bg-surface-muted disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
                          >
                            Check In (Arrived)
                          </button>
                        )}
                        {selectedJob.status === 'arrived' && (
                          <button
                            type="button"
                            disabled={advancingStatus}
                            onClick={() => void handleAdvanceStatus('completed')}
                            className="px-3 py-1.5 text-xs font-semibold text-cta-ink bg-cta rounded-full hover:bg-cta-hover disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
                          >
                            Check Out (Finished)
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {/* Messages Stream */}
                <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3 bg-canvas/40">
                  {selectedJob.guestCheckoutNote && (
                    <div className="bg-warning-soft border border-warning-line rounded-xl px-3.5 py-2.5 text-xs text-warning">
                      <strong className="font-semibold">Turnover note:</strong>{' '}
                      {selectedJob.guestCheckoutNote}
                    </div>
                  )}

                  {activeMessages.length === 0 ? (
                    <div className="py-10 text-center space-y-1.5">
                      <p className="text-sm font-semibold text-ink">
                        Start coordinating for {selectedJob.propertyName}
                      </p>
                      <p className="text-xs text-ink-muted max-w-sm mx-auto">
                        Messages appear in real time for both the host and cleaner and remain
                        saved with the job record.
                      </p>
                    </div>
                  ) : (
                    activeMessages.map((msg) => {
                      const mine = msg.senderId === uid;
                      return (
                        <div
                          key={msg.id}
                          className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}
                        >
                          <div className="flex items-center gap-1.5 text-xs text-ink-muted mb-1 px-1">
                            <span className="font-semibold text-ink-secondary">
                              {mine ? 'You' : msg.senderName}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{msg.senderRole === 'host' ? 'Host' : 'Cleaner'}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">
                              {formatMessageTime(msg)}
                            </span>
                          </div>
                          <div
                            className={`px-3.5 py-2.5 rounded-2xl text-xs sm:text-sm max-w-[82%] leading-relaxed whitespace-pre-wrap break-words ${
                              mine
                                ? 'bg-cta text-cta-ink rounded-br-sm'
                                : 'bg-surface-solid border border-line text-ink rounded-bl-sm'
                            }`}
                          >
                            {msg.text}
                          </div>
                        </div>
                      );
                    })
                  )}
                  <div ref={messagesEndRef} />
                </div>

                {/* Quick Coordination Templates + Composer */}
                <div className="p-4 border-t border-line bg-glass backdrop-blur-xl space-y-3 shrink-0">
                  {quickPrompts.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {quickPrompts.map((prompt) => (
                        <button
                          key={prompt}
                          type="button"
                          onClick={() => {
                            setChatText(prompt);
                            inputRef.current?.focus();
                          }}
                          className="px-2.5 py-1 text-xs font-medium text-ink-secondary bg-surface-subtle border border-line rounded-xl hover:border-accent-line hover:text-ink transition-colors text-left cursor-pointer"
                        >
                          {prompt}
                        </button>
                      ))}
                    </div>
                  )}

                  {sendError && (
                    <p className="text-xs text-danger font-medium">
                      {sendError}
                    </p>
                  )}

                  {roleInThread === 'host' && selectedJob.assignedCleanerId && (
                    <div className="flex flex-wrap gap-3 text-xs font-semibold text-accent">
                      <button type="button" disabled={!!chatText.trim()} className="py-2 disabled:opacity-50" onClick={()=>{
                        const schedule = jobs.filter(j => j.hostId === uid && j.assignedCleanerId === selectedJob.assignedCleanerId &&
                          (selectedJob.propertyId ? j.propertyId === selectedJob.propertyId : j.id === selectedJob.id) &&
                          ['hired','on_the_way','arrived'].includes(j.status))
                          .sort((a,b)=>a.scheduledDate.localeCompare(b.scheduledDate));
                        const lines = (schedule.length ? schedule : [selectedJob]).slice(0,8).map(j => j.scheduledDate+' · '+j.timeWindow);
                        setChatText(('Cleaning schedule for '+selectedJob.propertyName+'\n'+lines.join('\n')).slice(0,FIELD_LIMITS.chatText));
                        inputRef.current?.focus();
                      }}>Insert schedule</button>
                      <button type="button" disabled={!!chatText.trim()} className="py-2 disabled:opacity-50" onClick={()=>{
                        setChatText([selectedJob.propertyName, CLEAN_TYPE_LABELS[selectedJob.cleanType], selectedJob.notes].filter(Boolean).join(' · ').slice(0,FIELD_LIMITS.chatText));
                        inputRef.current?.focus();
                      }}>Insert requirements</button>
                    </div>
                  )}
                  <form onSubmit={handleFormSubmit} className="flex items-end gap-2.5">
                    <textarea
                      ref={inputRef}
                      aria-label="Message for this cleaning"
                      rows={2}
                      maxLength={FIELD_LIMITS.chatText}
                      value={chatText}
                      onChange={(e) => setChatText(e.target.value)}
                      onKeyDown={handleKeyDown}
                      placeholder={`Message ${
                        roleInThread === 'host'
                          ? selectedJob.assignedCleanerName || 'your cleaner'
                          : selectedJob.hostName
                      }... (Enter to send)`}
                      className="flex-1 px-3.5 py-2.5 text-sm bg-surface-solid border border-line-strong rounded-xl text-ink placeholder:text-ink-muted resize-none"
                    />
                    <button
                      type="submit"
                      disabled={sending || !chatText.trim()}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-cta-ink bg-cta rounded-xl hover:bg-cta-hover disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer h-10"
                    >
                      <Send className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{sending ? 'Sending...' : 'Send'}</span>
                    </button>
                  </form>
                </div>
              </>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
