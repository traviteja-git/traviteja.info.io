// All-time page views per blog post, from Google Analytics 4.
// scripts/fetch-ga-views.mjs refreshes src/data/post-views.json in the deploy
// workflow (on every deploy and daily). The committed file is empty, so local
// builds and builds without the GA4 secrets show no counts.
import data from '../data/post-views.json';

const views = (data as { views: Record<string, number> }).views;

const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });

/** Views for a post, or 0 if unknown. */
export function getViews(slug: string | undefined): number {
  if (!slug) return 0;
  const n = views[slug];
  return typeof n === 'number' && n > 0 ? n : 0;
}

/** "1 view", "340 views", "1.2K views". */
export function formatViews(n: number): string {
  return `${n < 1000 ? n : compact.format(n)} ${n === 1 ? 'view' : 'views'}`;
}
