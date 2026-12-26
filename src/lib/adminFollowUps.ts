import type { CleanType, JobStatus } from '../types/linx.ts';

export const activeStatuses = [
  'open',
  'pending_acceptance',
  'hired',
  'on_the_way',
  'arrived',
] as const satisfies readonly JobStatus[];
export const activeLimit = 100;
export type ActiveScheduleJob = {
  id: string;
  status: (typeof activeStatuses)[number];
  cleanType: CleanType | null;
  scheduledDate: string | null;
};
export type ActiveSchedule = { items: ActiveScheduleJob[]; truncated: boolean };

export function scheduledDay(date: string | null, today: string) {
  if (!date) return 'Missing date';
  if (date < today) return 'Overdue';
  return date === today ? 'Today' : 'Upcoming';
}

export const queueNames = {
  active: 'Job',
  users: 'Account',
  verifications: 'Verification',
  disputes: 'Payment',
} as const;

export type AdminQueue = keyof typeof queueNames;
export type FollowUp = { queue: AdminQueue; id: string; due: string; version: string };
export type ScheduleChange = {
  queue: AdminQueue;
  targets: Array<{ id: string; version: string | null }>;
  due: string | null;
};

export const followUpLimit = 25;
export const followUpKey = (queue: AdminQueue, id: string) => queue + '_' + id;
export function dueStatus(due: string | undefined, today: string) {
  if (!due) return 'Unscheduled';
  if (due < today) return 'Overdue';
  return due === today ? 'Due today' : 'Scheduled';
}
