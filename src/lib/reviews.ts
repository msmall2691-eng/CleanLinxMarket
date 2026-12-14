import type { CleanerRatingSummary, CleanerReview } from '../types/linx';

export const RATING_LABELS: Record<number, string> = {
  1: 'Poor',
  2: 'Below expectations',
  3: 'Good',
  4: 'Very good',
  5: 'Exceptional',
};

export function computeCleanerRatingSummary(reviews: CleanerReview[]): CleanerRatingSummary {
  if (reviews.length === 0) {
    return {
      averageRating: 0,
      reviewCount: 0,
      wouldRebookPct: 0,
      thoroughnessAvg: 0,
      punctualityAvg: 0,
      communicationAvg: 0,
    };
  }

  let ratingSum = 0;
  let thoroughSum = 0;
  let punctualitySum = 0;
  let commSum = 0;
  let rebookCount = 0;

  for (const r of reviews) {
    ratingSum += r.rating;
    thoroughSum += r.thoroughnessRating;
    punctualitySum += r.punctualityRating;
    commSum += r.communicationRating;
    if (r.wouldRebook) rebookCount += 1;
  }

  const count = reviews.length;
  const round1 = (n: number) => Math.round((n / count) * 10) / 10;

  return {
    averageRating: round1(ratingSum),
    reviewCount: count,
    wouldRebookPct: Math.round((rebookCount / count) * 100),
    thoroughnessAvg: round1(thoroughSum),
    punctualityAvg: round1(punctualitySum),
    communicationAvg: round1(commSum),
  };
}

export function groupReviewsByCleaner(reviews: CleanerReview[]): Record<string, CleanerReview[]> {
  const grouped: Record<string, CleanerReview[]> = {};
  for (const review of reviews) {
    if (!grouped[review.cleanerId]) {
      grouped[review.cleanerId] = [];
    }
    grouped[review.cleanerId].push(review);
  }
  for (const key of Object.keys(grouped)) {
    grouped[key].sort((a, b) => b.completedDate.localeCompare(a.completedDate));
  }
  return grouped;
}
