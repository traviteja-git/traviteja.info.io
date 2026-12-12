// Fetches reader numbers from Google Analytics 4 and writes two files the
// site reads at build time. Runs in the deploy workflow before `npm run build`.
//   src/data/post-views.json  all-time page views for each blog post
//   src/data/site-stats.json  Popular this month, the /stats/ page and the
//                             reader line on /about/ (totals only: no cities,
//                             no referring sites, no single visits)
//
// Needs two environment variables (GitHub Actions secrets):
//   GA4_PROPERTY_ID          numeric GA4 property ID (not the G-... tag ID)
//   GA4_SERVICE_ACCOUNT_KEY  full JSON key of a service account that has the
//                            Viewer role on that property
//
// Uses only Node built-ins (no new dependency). If the settings are missing
// or Google returns an error, it prints a warning, leaves the file as it is
// and exits 0, so the site still deploys (counts simply stay hidden).

import { createSign } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const BLOG_DIR = `${ROOT}src/content/blog`;
const OUT_FILE = `${ROOT}src/data/post-views.json`;
const STATS_FILE = `${ROOT}src/data/site-stats.json`;

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SCOPE = 'https://www.googleapis.com/auth/analytics.readonly';
// Earliest date the GA4 Data API accepts; covers the property's whole history.
const START_DATE = '2015-08-14';
const PAGE_SIZE = 10000;

function warn(message) {
  // `::warning::` shows as an annotation on the GitHub Actions run.
  console.log(`::warning::View counts not updated: ${message}`);
}

function base64url(input) {
  return Buffer.from(input).toString('base64url');
}

async function getAccessToken(key) {
  const now = Math.floor(Date.now() / 1000);
  const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = base64url(
    JSON.stringify({ iss: key.client_email, scope: SCOPE, aud: TOKEN_URL, iat: now, exp: now + 3600 }),
  );
  const signer = createSign('RSA-SHA256');
  signer.update(`${header}.${claims}`);
  const signature = signer.sign(key.private_key).toString('base64url');

  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${header}.${claims}.${signature}`,
    }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.access_token) {
    throw new Error(`token request failed (${res.status}): ${body.error_description || body.error || 'no token'}`);
  }
  return body.access_token;
}

async function report(propertyId, token, body) {
  const res = await fetch(`https://analyticsdata.googleapis.com/v1beta/properties/${propertyId}:runReport`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(`report request failed (${res.status}): ${json.error?.message || 'unknown error'}`);
  }
  return json;
}

function runReport(propertyId, token, offset) {
  return report(propertyId, token, {
    dateRanges: [{ startDate: START_DATE, endDate: 'today' }],
    dimensions: [{ name: 'pagePath' }, { name: 'hostName' }],
    metrics: [{ name: 'screenPageViews' }],
    dimensionFilter: {
      filter: { fieldName: 'pagePath', stringFilter: { matchType: 'BEGINS_WITH', value: '/blog/' } },
    },
    limit: PAGE_SIZE,
    offset,
  });
}

// "/blog/my-post", "/blog/my-post/" and "/blog/my-post/index.html" all count
// for the same post.
export function slugFromPath(path) {
  const m = /^\/blog\/([a-z0-9-]+)(?:\/(?:index\.html)?)?$/i.exec(path);
  return m ? m[1].toLowerCase() : null;
}

function isLocalHost(host) {
  return /^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(:\d+)?$/i.test(host);
}

function publishedSlugs() {
  const slugs = new Set();
  for (const file of readdirSync(BLOG_DIR)) {
    if (!file.endsWith('.md')) continue;
    const text = readFileSync(`${BLOG_DIR}/${file}`, 'utf8');
    if (/^draft:\s*true/m.test(text)) continue;
    slugs.add(file.slice(0, -3));
  }
  return slugs;
}

// ── Site stats (Popular this month, /stats/, the reader line on /about/) ────

// Real visits only: leaves out local test builds.
const NOT_LOCAL = {
  notExpression: {
    filter: {
      fieldName: 'hostName',
      stringFilter: { matchType: 'FULL_REGEXP', value: '(localhost|127\\.0\\.0\\.1|0\\.0\\.0\\.0|\\[::1\\])' },
    },
  },
};

// Privacy floor for the public lists: a country or channel is shown only if
// it has at least this many views and this share of the year's views.
const MIN_ROW_VIEWS = 20;
const MIN_ROW_SHARE = 0.01;

// Google's default channel groups, in plain words. Referring sites themselves
// are never published, only these broad groups.
const CHANNEL_NAMES = {
  'Organic Search': 'Search engines',
  Direct: 'Direct visits',
  'Organic Social': 'Social media',
  Referral: 'Links on other sites',
  'Organic Video': 'Video sites',
  Email: 'Email',
  'AI Assistants': 'AI assistants',
  'Paid Search': 'Search ads',
  'Paid Social': 'Social ads',
};

const num = (v) => Number(v || 0);

function shares(rows, total) {
  return rows
    .filter((r) => r.views >= MIN_ROW_VIEWS && total > 0 && r.views / total >= MIN_ROW_SHARE)
    .slice(0, 5)
    .map((r) => ({ name: r.name, share: Math.round((r.views / total) * 1000) / 10 }));
}

async function fetchSiteStats(propertyId, token, slugs) {
  const now = new Date();
  const year = now.getUTCFullYear();
  const yearStart = `${year}-01-01`;

  // 1. Most-read posts in the last 30 days.
  const popular = {};
  const pop = await report(propertyId, token, {
    dateRanges: [{ startDate: '30daysAgo', endDate: 'today' }],
    dimensions: [{ name: 'pagePath' }],
    metrics: [{ name: 'screenPageViews' }],
    dimensionFilter: {
      andGroup: {
        expressions: [
          { filter: { fieldName: 'pagePath', stringFilter: { matchType: 'BEGINS_WITH', value: '/blog/' } } },
          NOT_LOCAL,
        ],
      },
    },
    limit: 1000,
  });
  for (const row of pop.rows || []) {
    const slug = slugFromPath(row.dimensionValues[0].value);
    if (!slug || !slugs.has(slug)) continue;
    popular[slug] = (popular[slug] || 0) + num(row.metricValues[0].value);
  }
  const popular30 = Object.entries(popular)
    .map(([slug, views]) => ({ slug, views }))
    .sort((a, b) => b.views - a.views)
    .slice(0, 5);

  // 2. Views per month over the whole history (whole site).
  const monthly = await report(propertyId, token, {
    dateRanges: [{ startDate: START_DATE, endDate: 'today' }],
    dimensions: [{ name: 'yearMonth' }],
    metrics: [{ name: 'screenPageViews' }],
    dimensionFilter: NOT_LOCAL,
    limit: 1000,
  });
  const byMonth = {};
  for (const row of monthly.rows || []) {
    byMonth[row.dimensionValues[0].value] = num(row.metricValues[0].value);
  }
  const yearTotal = (y) =>
    Object.entries(byMonth)
      .filter(([ym]) => ym.startsWith(String(y)))
      .reduce((sum, [, v]) => sum + v, 0);
  const months = [];
  for (let m = 1; m <= now.getUTCMonth() + 1; m++) {
    const ym = `${year}${String(m).padStart(2, '0')}`;
    months.push({ month: `${year}-${ym.slice(4)}`, views: byMonth[ym] || 0 });
  }
  const totals = {
    year,
    allTime: Object.values(byMonth).reduce((sum, v) => sum + v, 0),
    thisYear: yearTotal(year),
    lastYear: yearTotal(year - 1),
  };

  // 3. Readers this year (GA's estimate of distinct readers).
  const readers = await report(propertyId, token, {
    dateRanges: [{ startDate: yearStart, endDate: 'today' }],
    metrics: [{ name: 'totalUsers' }],
    dimensionFilter: NOT_LOCAL,
  });
  totals.readersThisYear = num(readers.rows?.[0]?.metricValues?.[0]?.value);

  // 4. Countries this year (country level only, never cities).
  const geo = await report(propertyId, token, {
    dateRanges: [{ startDate: yearStart, endDate: 'today' }],
    dimensions: [{ name: 'country' }],
    metrics: [{ name: 'screenPageViews' }],
    dimensionFilter: NOT_LOCAL,
    orderBys: [{ metric: { metricName: 'screenPageViews' }, desc: true }],
    limit: 300,
  });
  const countryRows = (geo.rows || [])
    .map((r) => ({ name: r.dimensionValues[0].value, views: num(r.metricValues[0].value) }))
    .filter((r) => r.name && r.name !== '(not set)');
  const countryTotal = countryRows.reduce((sum, r) => sum + r.views, 0);

  // 5. How readers arrive this year, as broad channel groups.
  const ch = await report(propertyId, token, {
    dateRanges: [{ startDate: yearStart, endDate: 'today' }],
    dimensions: [{ name: 'sessionDefaultChannelGroup' }],
    metrics: [{ name: 'screenPageViews' }],
    dimensionFilter: NOT_LOCAL,
    orderBys: [{ metric: { metricName: 'screenPageViews' }, desc: true }],
    limit: 50,
  });
  const channelRows = (ch.rows || [])
    .map((r) => ({ name: CHANNEL_NAMES[r.dimensionValues[0].value], views: num(r.metricValues[0].value) }))
    .filter((r) => r.name);
  const channelTotal = (ch.rows || []).reduce((sum, r) => sum + num(r.metricValues[0].value), 0);

  return {
    updated: now.toISOString(),
    popular30,
    totals,
    months,
    countries: { count: countryRows.length, top: shares(countryRows, countryTotal) },
    channels: shares(channelRows, channelTotal),
  };
}

async function main() {
  const propertyId = (process.env.GA4_PROPERTY_ID || '').trim();
  const rawKey = process.env.GA4_SERVICE_ACCOUNT_KEY || '';
  if (!propertyId || !rawKey.trim()) {
    console.log('GA4_PROPERTY_ID or GA4_SERVICE_ACCOUNT_KEY not set; skipping view counts.');
    return;
  }
  if (!/^\d+$/.test(propertyId)) {
    warn('GA4_PROPERTY_ID must be the numeric property ID (Admin > Property details), not the G-... tag ID.');
    return;
  }
  let key;
  try {
    key = JSON.parse(rawKey);
  } catch {
    warn('GA4_SERVICE_ACCOUNT_KEY is not valid JSON. Paste the whole downloaded key file.');
    return;
  }
  if (!key.client_email || !key.private_key) {
    warn('GA4_SERVICE_ACCOUNT_KEY is missing client_email or private_key.');
    return;
  }

  try {
    const token = await getAccessToken(key);
    const slugs = publishedSlugs();
    const views = {};
    for (let offset = 0; ; ) {
      const report = await runReport(propertyId, token, offset);
      const rows = report.rows || [];
      offset += rows.length;
      for (const row of rows) {
        const [path, host] = row.dimensionValues.map((d) => d.value);
        if (isLocalHost(host)) continue;
        const slug = slugFromPath(path);
        if (!slug || !slugs.has(slug)) continue;
        views[slug] = (views[slug] || 0) + Number(row.metricValues[0].value || 0);
      }
      if (rows.length === 0 || offset >= (report.rowCount || 0)) break;
    }

    const sorted = Object.fromEntries(Object.entries(views).sort(([a], [b]) => a.localeCompare(b)));
    const total = Object.values(sorted).reduce((sum, n) => sum + n, 0);
    writeFileSync(OUT_FILE, `${JSON.stringify({ updated: new Date().toISOString(), views: sorted }, null, 2)}\n`);
    console.log(`Wrote view counts for ${Object.keys(sorted).length} posts (${total} views in all).`);

    try {
      const stats = await fetchSiteStats(propertyId, token, slugs);
      writeFileSync(STATS_FILE, `${JSON.stringify(stats, null, 2)}\n`);
      console.log(`Wrote site stats (${stats.totals.thisYear} views in ${stats.totals.year}).`);
    } catch (err) {
      console.log(`::warning::Site stats not updated: ${err instanceof Error ? err.message : String(err)}`);
    }
  } catch (err) {
    warn(err instanceof Error ? err.message : String(err));
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  await main();
}
