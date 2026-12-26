import type { Firestore } from 'firebase-admin/firestore';

const cache = new Map<string, { expires: number; town: string; housing: string }>();
async function lookup(url: string) {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(3500),
    headers: { 'User-Agent': 'CleanLinxMarket/1.0 (+https://cleanlinx.pro)' },
  });
  if (response.ok) return response.json();
}
export function typicalBedrooms(values: Record<string, number> | undefined) {
  const counts = Array.from({ length: 6 }, (_, i) => Number(values?.['B2504100' + (i + 2)]));
  if (!counts.every((n) => n >= 0) || !Math.max(...counts)) return '';
  return ['Studio', '1 bedroom', '2 bedrooms', '3 bedrooms', '4 bedrooms', '5+ bedrooms'][
    counts.indexOf(Math.max(...counts))
  ];
}
export async function zipMarket(db: Firestore, zip: string) {
  if (!/^\d{5}$/.test(zip)) throw Error('Invalid ZIP');
  let area = cache.get(zip);
  if (!area || area.expires < Date.now()) {
    const geo = '86000US' + zip;
    const [place, acs] = await Promise.all([
      lookup('https://api.zippopotam.us/us/' + zip).catch(() => null),
      lookup(
        'https://api.censusreporter.org/1.0/data/show/latest?table_ids=B25041&geo_ids=' + geo,
      ).catch(() => null),
    ]);
    const city = place?.places?.[0];
    const town = city ? city['place name'] + ', ' + city['state abbreviation'] : '';
    const typical = typicalBedrooms(acs?.data?.[geo]?.B25041?.estimate);
    area = {
      town,
      housing: typical ? typical + ' most common · ' + acs.release.name : '',
      expires: Date.now() + 86400000,
    };
    if (cache.size >= 500) cache.delete(cache.keys().next().value!);
    if (town && typical) cache.set(zip, area);
  }
  const { town, housing } = area;
  const profiles = db.collection('cleanerProfiles');
  const snaps = town
    ? await Promise.all([
        profiles.where('serviceTowns', 'array-contains', town).limit(150).get(),
        profiles.where('homeTown', '==', town).limit(150).get(),
      ])
    : [];
  const rates = new Map<string, number>();
  for (const doc of snaps.flatMap((s) => s.docs)) {
    const p = doc.data();
    if (
      p.marketplaceActive === true &&
      p.idVerified === true &&
      p.hourlyGuide >= 15 &&
      p.hourlyGuide <= 300
    )
      rates.set(doc.id, Number(p.hourlyGuide));
  }
  const sorted = [...rates.values()].sort((a, b) => a - b);
  return {
    zip,
    town,
    housing,
    count: rates.size,
    hourly:
      rates.size >= 3
        ? (sorted[Math.floor((rates.size - 1) / 2)] + sorted[Math.floor(rates.size / 2)]) / 2
        : null,
  };
}
