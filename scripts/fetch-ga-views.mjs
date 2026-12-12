// Fetches all-time page views for each blog post from Google Analytics 4
// and writes them to src/data/post-views.json, which the site reads at build
// time. Runs in the deploy workflow before `npm run build`.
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

async function runReport(propertyId, token, offset) {
  const res = await fetch(`https://analyticsdata.googleapis.com/v1beta/properties/${propertyId}:runReport`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      dateRanges: [{ startDate: START_DATE, endDate: 'today' }],
      dimensions: [{ name: 'pagePath' }, { name: 'hostName' }],
      metrics: [{ name: 'screenPageViews' }],
      dimensionFilter: {
        filter: { fieldName: 'pagePath', stringFilter: { matchType: 'BEGINS_WITH', value: '/blog/' } },
      },
      limit: PAGE_SIZE,
      offset,
    }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(`report request failed (${res.status}): ${body.error?.message || 'unknown error'}`);
  }
  return body;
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
  } catch (err) {
    warn(err instanceof Error ? err.message : String(err));
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  await main();
}
