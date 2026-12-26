/** Only the job identifier travels in email. Workspace permissions still apply. */
export function jobLink(role: 'cleaner' | 'host', jobId: string, appUrl = process.env.APP_URL) {
  let origin = 'https://cleanlinx.pro';
  try {
    const url = new URL(appUrl || origin);
    if (url.protocol === 'https:') origin = url.origin;
  } catch { /* Retain the canonical production URL. */ }
  const path = role === 'cleaner' ? '/cleaner/jobs' : '/host';
  return origin + path + '?job=' + encodeURIComponent(jobId);
}
