import { buildApiUrl, getFreshIdToken } from '../../lib/apiClient';

// Use fetch so the token stays in the Authorization header, never in the URL.
export async function watchJobEvents(signal: AbortSignal, invalidate: () => void) {
  const token = await getFreshIdToken();
  const response = await fetch(buildApiUrl('/api/admin/job-events'), {
    signal,
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok || !response.body || !response.headers.get('content-type')?.includes('text/event-stream')) return;
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let pending = '';
  while (!signal.aborted) {
    const chunk = await reader.read();
    if (chunk.done) break;
    const events = (pending + chunk.value).split('\n\n');
    pending = events.pop() || '';
    if (events.includes('data: refresh')) invalidate();
  }
}
