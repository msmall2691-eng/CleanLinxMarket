import type { Job, JobMessage } from '../types/linx';

const CHAT_READ_STORAGE_PREFIX = 'linx_chat_read_v1_';

export function getMessageMillis(msg: JobMessage): number {
  const ts = msg.createdAt as
    | { toMillis?: () => number; toDate?: () => Date; seconds?: number }
    | Date
    | string
    | number
    | undefined;
  if (!ts) return 0;
  if (typeof ts === 'number') return ts;
  if (typeof ts === 'string') {
    const parsed = Date.parse(ts);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  if (ts instanceof Date) return ts.getTime();
  if (typeof ts.toMillis === 'function') return ts.toMillis();
  if (typeof ts.toDate === 'function') return ts.toDate().getTime();
  if (typeof ts.seconds === 'number') return ts.seconds * 1000;
  return 0;
}

export function formatMessageTime(msg: JobMessage): string {
  const ms = getMessageMillis(msg);
  if (!ms) return 'Just now';
  const d = new Date(ms);
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();

  const timePart = d.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });
  if (sameDay) return timePart;
  const datePart = d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  });
  return `${datePart} · ${timePart}`;
}

export function loadChatReadMap(uid: string): Record<string, number> {
  if (!uid) return {};
  try {
    const raw = window.localStorage.getItem(`${CHAT_READ_STORAGE_PREFIX}${uid}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, number>) : {};
  } catch {
    return {};
  }
}

export function saveChatReadMap(uid: string, map: Record<string, number>): void {
  if (!uid) return;
  try {
    window.localStorage.setItem(`${CHAT_READ_STORAGE_PREFIX}${uid}`, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

export function getUnreadCountForJob(
  messages: JobMessage[],
  currentUid: string,
  lastReadMs: number
): number {
  if (!messages || messages.length === 0) return 0;
  let count = 0;
  for (const m of messages) {
    if (m.senderId === currentUid) continue;
    const ms = getMessageMillis(m);
    if (!lastReadMs) {
      count += 1;
    } else if (ms > lastReadMs) {
      count += 1;
    }
  }
  return count;
}

export function isActiveCoordinationJob(job: Job): boolean {
  return ['hired', 'on_the_way', 'arrived', 'completed'].includes(job.status);
}

export function canUserMessageJob(job: Job, uid: string): boolean {
  if (!uid || job.isPreviewOnly || job.status === 'cancelled' || job.status === 'expired') {
    return false;
  }
  return (
    job.hostId === uid ||
    job.assignedCleanerId === uid ||
    (job.invitedCleanerId === uid &&
      (job.status === 'open' || job.status === 'pending_acceptance'))
  );
}

export function getQuickCoordinationPrompts(
  role: 'host' | 'cleaner',
  job: Job
): string[] {
  if (role === 'cleaner') {
    if (job.status === 'open') {
      return [
        'I am available during your posted window and can bring full supplies.',
        'Happy to help — let me know if there are any extra linen or pet notes.',
      ];
    }
    if (job.status === 'hired') {
      return [
        'Heading your way shortly — should arrive right at the start of the window.',
        'Quick check before arrival: is the keypad code still the same?',
      ];
    }
    if (job.status === 'on_the_way') {
      return [
        'About 15 minutes out now.',
        'Traffic is light — pulling in shortly.',
      ];
    }
    if (job.status === 'arrived') {
      return [
        'Just arrived and inside — starting the clean now.',
        'Heads up: running low on trash bags / paper towels in the pantry.',
        'Wrapping up final walkthrough and locking up shortly.',
      ];
    }
    return [
      'All finished! Doors are locked and everything is reset.',
      'Left spare towels staged on the hallway shelf.',
    ];
  }

  // Host prompts
  if (job.status === 'open') {
    return [
      'Are you available right at checkout for this window?',
      'Let me know if you need any details on linens or supplies before accepting.',
    ];
  }
  if (job.status === 'hired' || job.status === 'on_the_way') {
    return [
      'Guests just checked out early — feel free to head in anytime.',
      'Fresh linen sets are stacked on the top shelf in the hall closet.',
      'Reminder to include # after the keypad code if it stays locked.',
    ];
  }
  if (job.status === 'arrived') {
    return [
      'Thanks for checking in! Ping me here if anything looks out of place.',
      'Feel free to leave any trash bags by the side gate when done.',
    ];
  }
  return [
    'Thank you for the great reset! Releasing payout now.',
    'Looks spotless — appreciate the quick turnaround.',
  ];
}
