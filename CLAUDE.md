# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm run dev       # Dev server at http://localhost:4321
npm run build     # Production build → ./dist/ (must pass before any PR)
npm run preview   # Preview the production build locally
```

No test runner is configured. Use `npm run build` to validate changes.

## Git Workflow

Never push directly to `main`. All changes go through feature branches and PRs.

```bash
git checkout -b feat/my-change   # branch prefixes: feat/, post/, fix/, seo/, style/, chore/
npm run build                    # must pass
git add src/path/to/changed/file # add specific files, never git add -A or git add .
git commit -m "type: description"
git push origin feat/my-change
gh pr create && gh pr merge --merge
```

## Architecture

**Astro 5** static site with **Tailwind CSS v4** (via `@tailwindcss/vite`, no `tailwind.config.js`). All routing is file-based in `src/pages/`.

### Content

- `src/content/blog/` — Blog posts (`.md`). Frontmatter schema defined in `src/content.config.ts`.
- `src/data/projects.ts` — All project/work experience data as a TypeScript array. Rendered as **modals**, not pages.
- `src/content/projects/` and `src/pages/projects/[slug].astro` exist but are **unused**.

### Layouts

- `src/layouts/BaseLayout.astro` — Shell for every page. Injects SEO meta tags, JSON-LD per page type (WebSite + Person on the home page only; a WebPage/AboutPage/CollectionPage node elsewhere, see `src/lib/seo.ts`), GA4, GTM, AdSense, theme flash prevention.
- `src/layouts/BlogLayout.astro` — Wraps blog posts. Adds BlogPosting and BreadcrumbList schema, share buttons, related posts, reading time. Converts relative image URLs to absolute before passing to BaseLayout.

### Styling

Theme is defined via CSS custom properties in `src/styles/global.css` (light/dark). Use `var(--accent)`, `var(--bg)`, `var(--fg)`, `var(--fg-muted)`, `var(--border)` for consistency.

## Blog Post Format

```markdown
---
title: "Post Title"
seoTitle: "Optional shorter <title>, under 60 chars (only if title is longer)"
description: "Up to 155 characters, with target keywords"
date: "YYYY-MM-DD"
tags: ["tag1", "tag2"]
image: "../../assets/blog/[post-slug]/[seo-descriptive-filename].png"
draft: false
---
```

Hero images go in `src/assets/blog/[post-slug]/`. Use a descriptive SEO filename (e.g. `how-to-prompt-claude.png`), not `hero.png`. OG images must be 1200×630px and use absolute paths (BlogLayout handles the conversion).

### Tags — use consistently

Pick 3–5 tags from this list (add new ones sparingly):

- **Topics**: `ai`, `data-engineering`, `airflow`, `spark`, `etl`, `pipelines`, `architecture`
- **Tools**: `claude`, `chatgpt`, `github-copilot`, `cursor`, `docker`, `kubernetes`, `gcp`, `aws`, `azure`
- **Skills**: `prompt-engineering`, `productivity`, `career`, `certification`, `community`
- **Types**: `developer-tools`, `llm`, `agents`

### Callout blocks — use in article body

Available in any `.md` file via raw HTML:

```html
<div class="callout callout-tip">Practical tip or shortcut.</div>
<div class="callout callout-info">Background context worth surfacing.</div>
<div class="callout callout-warning">Production gotcha, wrong default, common mistake.</div>
<div class="callout callout-danger">Security risk, data loss, irreversible action.</div>
```

Aim for 1–3 callouts per article. Only add where content genuinely warrants it.

### Inline SVG diagrams — create when concepts need visual explanation

SVG diagrams go in `public/diagrams/` and are referenced in markdown as:

```markdown
![Alt text describing the diagram](/diagrams/filename.svg)
```

**When to create a diagram** — ask: "Would a diagram help the reader grasp this faster than text alone?" Good candidates:
- Multi-step flows or processes (pipelines, architectures, request/response)
- Comparisons between options (tiers, modes, approaches)
- Conceptual frameworks with named parts (the four-part prompt pattern)
- Timelines showing progression or evolution
- "What's visible vs invisible" spatial concepts

**When NOT to create a diagram:**
- Simple lists that read fine as text
- When a screenshot already exists and covers it
- Personal/narrative sections (career stories, opinions)

**How to create SVGs:**
- Canvas size: 1000px wide, height as needed (300–480px typical)
- Background: `#f8faff`, border: `#e4e4e7`, accent: `#2563eb`
- Font: `system-ui, -apple-system, sans-serif` via `<style>` in `<defs>`
- Save to `public/diagrams/[descriptive-name].svg`
- Reference immediately after introducing the concept in the article
- Aim for 1–2 diagrams per article — don't over-diagram

**SVG element ordering — CRITICAL:**

Always write elements in this order or text labels will be painted over by boxes:
1. All background/panel `<rect>` elements
2. All box `<rect>` elements
3. All `<line>` / arrow elements
4. All `<text>` labels (must come last so they render on top)

**Arrow label spacing — CRITICAL:**

Arrow gaps must be wide enough for their labels. At font-size 10–11px:
- "POST /process" needs ~75px gap — make the arrow span at least 65px
- Short labels like "blocks", "enqueue" need ~50px gap
- Rule: gap width ≥ label character count × 6px
- If the gap is too tight, shorten the label rather than squeezing it

**Box sizing:**
- Node boxes (Client, API, etc.) should be at least 90×40px
- Two-line text boxes (e.g. "Heavy Job") need at least 80px width and 40px height with lines at y+12 and y+26 relative to box top
- Leave at least 20px padding inside panel edges

Existing diagrams in `public/diagrams/` for reference:
- `prompt-engineering-evolution.svg` — expanding bars timeline
- `prompt-pattern-four-parts.svg` — four connected boxes with arrows
- `ai-context-window.svg` — two-zone visible/invisible layout
- `7-skills-map.svg` — three-column grouped cards
- `claude-model-tiers.svg` — staircase tiers with badges
- `sync-vs-async-api.svg` — two-panel side-by-side comparison with flow arrows (good reference for multi-box flow diagrams)

## Sitemap — Manual, Must Update

`public/sitemap.xml` is **manually maintained**. `@astrojs/sitemap` is intentionally not used (caused CI failures). When adding a blog post, copy an existing `<url>` block and update `<loc>` and `<lastmod>`.

## Reading Guides and Internal Links

- `src/data/guides.ts` defines the topic hubs ("Claude for engineers", "Apache Airflow"), rendered by `src/pages/guides/[id].astro` at `/guides/<id>/`. Each entry is a post slug plus a one-line reason to read it, grouped into ordered sections. Missing or draft slugs are skipped at build time.
- When adding a post, add it to the right guide (or a new one) and to `public/sitemap.xml` if a new guide page is created. `BlogLayout.astro` shows a "Part N of M in <guide>" link on every post that a guide lists, and the blog index links each guide under its intro.
- Link 2 to 4 related posts inside each new article. Internal links always end with a slash (`/blog/<slug>/`), because the site uses `trailingSlash: 'always'` and a link without it redirects.

## Likes and Comments (Supabase)

- `src/components/PostEngagement.astro` renders the thumbs-up (like) button (under the title and in the share bar) and the comments section in `BlogLayout.astro`. It renders nothing unless `PUBLIC_SUPABASE_URL` and `PUBLIC_SUPABASE_PUBLISHABLE_KEY` are set at build time (GitHub Actions variables; see `.env.example` for local dev).
- Client code in `src/scripts/` (`supabase-lite.ts`, `post-engagement.ts`) loads as a deferred module and starts at once. It uses plain `fetch`, not `@supabase/supabase-js`, to avoid a new dependency.
- Reads that every visitor sees (counts, approved comments) go through `publicGet`, with the publishable key in the query string and no custom headers, so the browser skips the CORS preflight. Signed-out readers and readers with an expired token get these first; the token refresh runs alongside.
- `BlogCard.astro` shows each post's like count after the date (hidden at 0), fetched for all listed cards in one `posts` query. `SupabasePreconnect.astro` (in `slot="head"`) opens the Supabase connection early on post and list pages.
- Database schema, Row Level Security and triggers: `supabase/migrations/`. Security relies entirely on RLS, so never ship the secret key in the site.
- `.github/workflows/supabase-maintenance.yml` adds new post slugs to the `posts` table and pings the project weekly so the free tier doesn't pause.

## View Counts (Google Analytics)

- `ViewCount.astro` shows the post's all-time GA4 views as an eye icon and a compact number ("1.2K", exact count in the tooltip and for screen readers) in the post meta row (after reading time) and in each `BlogCard` (date, views, likes stay on one line; tags wrap after). Hidden at 0. The like count on cards uses the same icon size and separator (`.meta-sep` in `global.css`).
- `scripts/fetch-ga-views.mjs` (Node built-ins only) runs in `deploy.yml` before the build and writes `src/data/post-views.json`; `src/lib/post-views.ts` reads it at build time, so there is no client JS. `deploy.yml` also runs daily (01:00 UTC) to refresh the numbers.
- Needs the GitHub Actions secrets `GA4_PROPERTY_ID` (numeric property ID, not the `G-...` tag ID) and `GA4_SERVICE_ACCOUNT_KEY` (service account JSON key with Viewer access on the property; Google Analytics Data API enabled). Without them, or on an API error, the step skips with a warning and the deploy carries on.
- Keep the committed `src/data/post-views.json` empty (`"views": {}`); CI fills it.

## CI/CD Sensitivity

The GitHub Actions pipeline (`.github/workflows/deploy.yml`) runs on Linux with `npm ci`. Installing new packages on macOS can produce a `package-lock.json` incompatible with the Linux CI runner — especially `@types/node` version mismatches. Prefer avoiding new dependencies when possible.

## SEO Rules

- OG images must be absolute URLs (1200×630px). BlogLayout converts them automatically; raw pages must use absolute paths.
- Every page must have a canonical URL, unique `<title>`, and `<meta name="description">`.
- Do not add `<script>` tags or client-side JS without strong justification — this is a static site.

## Automated Drafts

Ideas live as GitHub issues (template "Article idea", label `idea`). Label one `draft-me` to queue it.

- `.github/workflows/draft-article.yml` drafts the oldest `draft-me` issue every Monday 09:00 IST, or a chosen issue via Run workflow. It runs `prompts/auto-draft-article.md` with claude-code-action, opens a PR on `post/issue-<n>-<slug>`, and relabels the issue `drafted`.
- Drafts may only use personal stories from `writing/experience-notes.md` or the issue. Elsewhere they leave `<!-- RAVI: ... -->` markers.
- `.github/workflows/draft-check.yml` ("Draft check") fails while a changed post has a `RAVI:` marker or a Python snippet that doesn't compile (`scripts/check-draft.py`). It only catches syntax errors, not wrong API usage.
- `.github/workflows/claude.yml`: a comment with `@claude` from the repo owner on a PR makes Claude edit that PR.
- Needs the `ANTHROPIC_API_KEY` repo secret and the Claude GitHub App installed on the repo.

## Prompts Directory

`prompts/` contains AI workflow templates for common tasks: drafting articles, publishing, creating feature branches, and generating hero images. Refer to these before starting those workflows.
