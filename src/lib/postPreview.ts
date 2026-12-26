// A short-lived handoff across Google sign-in. Never store a street address here.
export interface Preview {
  zip: string;
  beds: number;
  baths: number;
  rental: boolean;
  date: string;
}
const key = 'linx-post-preview';
export function rememberPreview(value: Preview | null) {
  try {
    if (value)
      sessionStorage.setItem(key, JSON.stringify({ ...value, until: Date.now() + 15 * 60000 }));
    else sessionStorage.removeItem(key);
  } catch {}
}
export function postPreview(): Preview | undefined {
  try {
    const p = JSON.parse(sessionStorage.getItem(key) || 'null');
    if (
      p?.until > Date.now() &&
      /^\d{5}$/.test(p.zip) &&
      typeof p.rental === 'boolean' &&
      Number.isInteger(p.beds) &&
      p.beds >= 1 &&
      p.beds <= 8 &&
      Number.isInteger(p.baths) &&
      p.baths >= 1 &&
      p.baths <= 6 &&
      /^\d{4}-\d{2}-\d{2}$/.test(p.date)
    )
      return p;
  } catch {}
}
export const previewSize = (beds: number) => 650 + beds * 400;
