/** Where Stripe sends a cleaner back after payout setup (server return/refresh URLs). */
export type PayoutReturnFlag = 'return' | 'refresh';

export function readPayoutReturnFlag(search: string): PayoutReturnFlag | null {
  const value = new URLSearchParams(search).get('stripe_connect');
  return value === 'return' || value === 'refresh' ? value : null;
}

/** The query string without the stripe_connect flag ('' or '?a=b'), other params kept. */
export function stripPayoutReturnFlag(search: string): string {
  const params = new URLSearchParams(search);
  params.delete('stripe_connect');
  const rest = params.toString();
  return rest ? `?${rest}` : '';
}

/** Only send the browser to an https Stripe page. */
export function isStripeOnboardingUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === 'https:' &&
      (parsed.hostname === 'stripe.com' || parsed.hostname.endsWith('.stripe.com'))
    );
  } catch {
    return false;
  }
}
