// Reader numbers for Popular this month, the /stats/ page and the reader line
// on /about/. scripts/fetch-ga-views.mjs refreshes src/data/site-stats.json
// from Google Analytics in the deploy workflow (on every deploy and daily).
// The committed file is empty, so local builds and builds without the GA4
// secrets simply hide these sections.
import data from '../data/site-stats.json';

export interface SiteStats {
  updated: string | null;
  popular30: { slug: string; views: number }[];
  totals: { year: number; allTime: number; thisYear: number; lastYear: number; readersThisYear: number };
  months: { month: string; views: number }[];
  countries: { count: number; top: { name: string; share: number }[] };
  channels: { name: string; share: number }[];
}

export const siteStats = data as SiteStats;

/** Below this many views in the year, the public numbers are too thin to show. */
export const MIN_YEAR_VIEWS = 100;

export const hasStats = Boolean(siteStats.updated) && siteStats.totals.thisYear >= MIN_YEAR_VIEWS;

/** Popular posts with at least one view, or [] when there are fewer than 3. */
export function popularThisMonth(limit = 5): { slug: string; views: number }[] {
  const list = (siteStats.popular30 ?? []).filter((p) => p.views > 0).slice(0, limit);
  return list.length >= 3 ? list : [];
}

/** "1,234" */
export function fullCount(n: number): string {
  return n.toLocaleString('en-US');
}
