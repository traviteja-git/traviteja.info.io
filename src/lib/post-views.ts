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

/** Short number for display: "340", "1.2K", "15.4K". */
export function compactCount(n: number): string {
  return n < 1000 ? String(n) : compact.format(n);
}

/** Exact count for tooltips and screen readers: "1 view", "1,234 views". */
export function viewsLabel(n: number): string {
  return `${n.toLocaleString('en-US')} ${n === 1 ? 'view' : 'views'}`;
}
