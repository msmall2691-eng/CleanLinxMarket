import { getEffectiveJobPaymentStatus, type Job, type JobStatus } from '../types/linx.ts';

export const activeStatuses = [
  'open',
  'pending_acceptance',
  'hired',
  'on_the_way',
  'arrived',
] as const satisfies readonly JobStatus[];

export const isActiveJob = (status: JobStatus) => activeStatuses.some(value => value === status);
export const isFinished = (status: JobStatus) => status === 'completed' || status === 'paid';

type Payment = Pick<Job, 'status' | 'paymentStatus'>;
export function isSettled(job: Payment) {
  return isFinished(job.status) && ['captured', 'recorded_manual'].includes(getEffectiveJobPaymentStatus(job));
}

export function needsPayment(job: Payment) {
  return job.status === 'completed' && ['unpaid', 'authorized', 'failed'].includes(getEffectiveJobPaymentStatus(job));
}
