// Thumbs-up (like) button + comments for a blog post. Started by
// PostEngagement.astro's deferred module script as soon as the page parses;
// it never blocks rendering.
import { SupabaseLite, type SbError, type SbSession } from './supabase-lite';

interface Stats {
  like_count: number;
  comment_count: number;
  liked_by_me: boolean;
}

interface FeedRow {
  id: number;
  post_slug: string;
  parent_id: number | null;
  body: string;
  status: 'pending' | 'approved' | 'rejected';
  created_at: string;
  edited_at: string | null;
  user_id: string;
  display_name: string;
  avatar_url: string | null;
}

const EDIT_WINDOW_MS = 15 * 60 * 1000;
const MAX_LEN = 2000;

// ── small DOM helpers (everything user-written goes through textContent) ────

// Google's standard four-colour "G" (static markup, no user data).
const GOOGLE_G =
  '<svg viewBox="0 0 48 48" aria-hidden="true">' +
  '<path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/>' +
  '<path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/>' +
  '<path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/>' +
  '<path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/>' +
  '</svg>';

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string> = {},
  ...children: (Node | string | null | undefined)[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') node.className = v;
    else node.setAttribute(k, v);
  }
  for (const c of children) if (c != null) node.append(c);
  return node;
}

/** Plain text with bare URLs turned into nofollow links. Never uses innerHTML. */
function renderBody(text: string): DocumentFragment {
  const frag = document.createDocumentFragment();
  const re = /\bhttps?:\/\/[^\s<>"']+/gi;
  let last = 0;
  for (const m of text.matchAll(re)) {
    let href = m[0].replace(/[.,;:!?)\]]+$/, '');
    const start = m.index ?? 0;
    frag.append(text.slice(last, start));
    let ok = false;
    try {
      ok = ['http:', 'https:'].includes(new URL(href).protocol);
    } catch {
      ok = false;
    }
    if (ok) {
      frag.append(el('a', { href, rel: 'nofollow ugc noopener noreferrer', target: '_blank' }, href));
    } else {
      frag.append(href);
    }
    last = start + href.length;
  }
  frag.append(text.slice(last));
  return frag;
}

function fmtDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
}

function errorText(e: unknown): string {
  const err = e as SbError;
  if (err?.code === 'P0001' && err.message) return err.message; // our own rate-limit messages
  if (err?.message === 'Not allowed to comment') return 'Commenting is turned off for this account.';
  if (err?.message === 'Edit window closed') return 'Comments can only be edited for 15 minutes.';
  if (err?.status === 0 || e instanceof TypeError) return 'Network error, please try again.';
  return 'Something went wrong, please try again.';
}

// ── Turnstile (only loaded on the first Like click, and only if configured) ──

let turnstileScript: Promise<void> | null = null;

function loadTurnstile(): Promise<void> {
  if (!turnstileScript) {
    turnstileScript = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      s.async = true;
      s.onload = () => resolve();
      s.onerror = () => {
        turnstileScript = null;
        reject(new Error('turnstile'));
      };
      document.head.append(s);
    });
  }
  return turnstileScript;
}

async function getCaptchaToken(siteKey: string, host: HTMLElement): Promise<string> {
  await loadTurnstile();
  const ts = (window as any).turnstile;
  return new Promise((resolve, reject) => {
    host.replaceChildren();
    ts.render(host, {
      sitekey: siteKey,
      appearance: 'interaction-only',
      callback: (token: string) => resolve(token),
      'error-callback': () => reject(new Error('turnstile')),
      'expired-callback': () => reject(new Error('turnstile')),
    });
  });
}

// ── main ────────────────────────────────────────────────────────────────────

export async function mountEngagement(root: HTMLElement): Promise<void> {
  const { url, key, slug, turnstile } = root.dataset;
  if (!url || !key || !slug) return;

  const sb = new SupabaseLite(url, key);
  const returnTo = `${location.origin}${location.pathname}`;
  const likeBtns = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-pe-like]'));
  const likeMsgs = Array.from(document.querySelectorAll<HTMLElement>('[data-pe-like-msg]'));
  const commentLinks = Array.from(document.querySelectorAll<HTMLElement>('[data-pe-comments-link]'));
  let likeMsgTimer: ReturnType<typeof setTimeout> | undefined;
  const countLabel = root.querySelector<HTMLElement>('[data-pe-count]');
  const list = root.querySelector<HTMLElement>('[data-pe-list]')!;
  const formHost = root.querySelector<HTMLElement>('[data-pe-form]')!;
  const status = root.querySelector<HTMLElement>('[data-pe-status]')!;
  const captchaHost = root.querySelector<HTMLElement>('[data-pe-captcha]')!;

  let stats: Stats = { like_count: 0, comment_count: 0, liked_by_me: false };
  let feed: FeedRow[] = [];
  let session: SbSession | null = null;
  let replyTo: number | null = null;
  let editing: number | null = null;
  let likeBusy = false;

  const say = (msg: string, tone: 'info' | 'error' = 'info') => {
    status.textContent = msg;
    status.dataset.tone = tone;
  };

  const isRealUser = () => !!session && !session.user.is_anonymous;

  // ── data ──

  // `asReader` reads what every visitor sees, without the session. It needs no
  // token refresh and no CORS preflight, so it is the fast first paint.
  async function loadStats(asReader = false) {
    const path = `rpc/get_post_stats?p_slug=${encodeURIComponent(slug!)}`;
    const rows = asReader ? await sb.publicGet<Stats[]>(path) : await sb.rest<Stats[]>(path);
    stats = rows?.[0] ?? { like_count: 0, comment_count: 0, liked_by_me: false };
  }

  async function loadFeed(asReader = false) {
    const path =
      `comment_feed?post_slug=eq.${encodeURIComponent(slug!)}` +
      `&select=id,post_slug,parent_id,body,status,created_at,edited_at,user_id,display_name,avatar_url` +
      `&order=created_at.asc&limit=500`;
    feed = asReader ? await sb.publicGet<FeedRow[]>(path) : await sb.rest<FeedRow[]>(path);
  }

  function renderAll() {
    renderLike();
    renderList();
    renderForm();
  }

  async function refresh() {
    const stored = sb.peekSession();
    const valid = !!stored?.access_token && stored.expires_at - 60 > Date.now() / 1000;
    if (valid) {
      // Signed in with a live token: one round of requests as that user.
      session = stored;
      await Promise.all([loadStats(), loadFeed()]);
      renderAll();
      return;
    }
    // Signed out, or the token expired (it lasts an hour). Show the counts and
    // comments straight away, and refresh the token alongside.
    const sessionP = stored ? sb.getSession() : Promise.resolve(null);
    await Promise.all([loadStats(true), loadFeed(true)]);
    renderLike();
    renderList();
    session = await sessionP;
    if (session) {
      // Now fetch again as the user, for their own like and pending comments.
      await Promise.all([loadStats(), loadFeed()]);
      renderLike();
      renderList();
    }
    renderForm();
  }

  // ── like ──

  function renderLike() {
    for (const btn of likeBtns) {
      btn.removeAttribute('data-pe-pending');
      btn.setAttribute('aria-pressed', String(stats.liked_by_me));
      btn.title = stats.liked_by_me ? 'Unlike' : 'Like this post';
      const count = btn.querySelector('[data-pe-like-count]');
      if (count) count.textContent = String(stats.like_count);
    }
    for (const link of commentLinks) {
      link.removeAttribute('data-pe-pending');
      const text = link.querySelector('[data-pe-comments-text]');
      const n = stats.comment_count;
      if (text) text.textContent = n ? `${n} comment${n === 1 ? '' : 's'}` : 'Comment';
    }
  }

  function likeError(msg: string) {
    for (const m of likeMsgs) m.textContent = msg;
    clearTimeout(likeMsgTimer);
    likeMsgTimer = setTimeout(() => likeMsgs.forEach((m) => (m.textContent = '')), 5000);
  }

  async function ensureSession(): Promise<SbSession> {
    const s = await sb.getSession();
    if (s) return s;
    let token: string | undefined;
    if (turnstile) token = await getCaptchaToken(turnstile, captchaHost);
    return sb.signInAnonymously(token);
  }

  async function toggleLike() {
    if (likeBusy) return;
    likeBusy = true;
    const before = { ...stats };
    const wantLiked = !stats.liked_by_me;
    stats.liked_by_me = wantLiked;
    stats.like_count = Math.max(0, stats.like_count + (wantLiked ? 1 : -1));
    renderLike();
    try {
      session = await ensureSession();
      if (wantLiked) {
        try {
          await sb.rest('likes', { method: 'POST', body: { post_slug: slug }, prefer: 'return=minimal', auth: 'required' });
        } catch (e) {
          if ((e as SbError).code !== '23505') throw e; // already liked: fine
        }
      } else {
        await sb.rest(`likes?post_slug=eq.${encodeURIComponent(slug!)}`, { method: 'DELETE', auth: 'required' });
      }
      await loadStats();
      renderLike();
    } catch (e) {
      stats = before;
      renderLike();
      likeError(e instanceof Error && e.message === 'turnstile' ? 'Could not verify you are human, please try again.' : 'Could not save your like, please try again.');
    } finally {
      likeBusy = false;
    }
  }

  likeBtns.forEach((btn) => btn.addEventListener('click', toggleLike));

  // ── comments list ──

  function commentNode(c: FeedRow, isReply: boolean): HTMLElement {
    const mine = session?.user.id === c.user_id;
    const avatar =
      c.avatar_url && c.avatar_url.startsWith('https://')
        ? el('img', {
            class: 'pe-avatar',
            src: c.avatar_url,
            alt: '',
            width: '28',
            height: '28',
            loading: 'lazy',
            referrerpolicy: 'no-referrer',
          })
        : el('span', { class: 'pe-avatar pe-avatar-fallback', 'aria-hidden': 'true' }, (c.display_name || '?').slice(0, 1).toUpperCase());

    const meta = el(
      'div',
      { class: 'pe-meta' },
      el('span', { class: 'pe-name' }, c.display_name),
      el('span', { class: 'pe-dot', 'aria-hidden': 'true' }, '·'),
      el('time', { datetime: c.created_at }, fmtDate(c.created_at)),
      c.edited_at ? el('span', { class: 'pe-edited' }, '(edited)') : null,
      c.status === 'pending' ? el('span', { class: 'pe-badge' }, 'Awaiting approval') : null,
    );

    const body = el('p', { class: 'pe-body' });
    body.append(renderBody(c.body));

    const actions = el('div', { class: 'pe-actions' });
    if (!isReply && c.status === 'approved' && isRealUser()) {
      const b = el('button', { type: 'button', class: 'pe-link' }, 'Reply');
      b.addEventListener('click', () => {
        replyTo = c.id;
        editing = null;
        renderForm();
        formHost.querySelector('textarea')?.focus();
      });
      actions.append(b);
    }
    if (mine && Date.now() - new Date(c.created_at).getTime() < EDIT_WINDOW_MS) {
      const b = el('button', { type: 'button', class: 'pe-link' }, 'Edit');
      b.addEventListener('click', () => {
        editing = c.id;
        replyTo = null;
        renderForm(c.body);
        formHost.querySelector('textarea')?.focus();
      });
      actions.append(b);
    }
    if (mine) {
      const b = el('button', { type: 'button', class: 'pe-link' }, 'Delete');
      b.addEventListener('click', async () => {
        if (!confirm('Delete this comment?')) return;
        try {
          await sb.rest(`comments?id=eq.${c.id}`, { method: 'DELETE', auth: 'required' });
          await refresh();
        } catch (e) {
          say(errorText(e), 'error');
        }
      });
      actions.append(b);
    }

    return el(
      'li',
      { class: isReply ? 'pe-comment pe-reply' : 'pe-comment', id: `comment-${c.id}` },
      avatar,
      el('div', { class: 'pe-main' }, meta, body, actions.childElementCount ? actions : null),
    );
  }

  function renderList() {
    const tops = feed.filter((c) => c.parent_id === null);
    const replies = new Map<number, FeedRow[]>();
    for (const c of feed) {
      if (c.parent_id !== null) {
        const arr = replies.get(c.parent_id) ?? [];
        arr.push(c);
        replies.set(c.parent_id, arr);
      }
    }
    if (countLabel) {
      countLabel.textContent = stats.comment_count ? `(${stats.comment_count})` : '';
    }
    if (!tops.length) {
      list.replaceChildren(el('li', { class: 'pe-empty' }, 'No comments yet. Start the conversation.'));
      return;
    }
    const items: HTMLElement[] = [];
    for (const t of tops) {
      const node = commentNode(t, false);
      const kids = replies.get(t.id);
      if (kids?.length) {
        const ul = el('ul', { class: 'pe-replies' });
        kids.forEach((k) => ul.append(commentNode(k, true)));
        node.querySelector('.pe-main')!.append(ul);
      }
      items.push(node);
    }
    list.replaceChildren(...items);
  }

  // ── comment form ──

  function renderForm(prefill = '') {
    if (!isRealUser()) {
      const logo = el('span', { class: 'pe-google-logo' });
      logo.innerHTML = GOOGLE_G;
      const btn = el('button', { type: 'button', class: 'pe-google' }, logo, el('span', {}, 'Sign in with Google'));
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        try {
          await sb.signInWithGoogle(returnTo);
        } catch {
          btn.disabled = false;
          say('Could not start sign-in, please try again.', 'error');
        }
      });
      formHost.replaceChildren(btn, el('p', { class: 'pe-note' }, 'Sign in to comment. Your name and photo from Google appear next to your comment. Your email is never shown.'));
      return;
    }

    const name = String(session!.user.user_metadata?.full_name ?? session!.user.user_metadata?.name ?? 'you');
    const textarea = el('textarea', {
      rows: '4',
      maxlength: String(MAX_LEN),
      placeholder: replyTo ? 'Write a reply…' : 'Add a comment…',
      'aria-label': replyTo ? 'Reply' : 'Comment',
    }) as HTMLTextAreaElement;
    textarea.value = prefill;

    const submit = el('button', { type: 'submit', class: 'pe-btn pe-primary' }, editing ? 'Save' : replyTo ? 'Reply' : 'Post comment');
    const signOut = el('button', { type: 'button', class: 'pe-link' }, 'Sign out');
    signOut.addEventListener('click', async () => {
      await sb.signOut();
      replyTo = editing = null;
      await refresh();
    });

    const cancel = replyTo || editing ? el('button', { type: 'button', class: 'pe-link' }, 'Cancel') : null;
    cancel?.addEventListener('click', () => {
      replyTo = editing = null;
      renderForm();
    });

    const context = replyTo
      ? el('p', { class: 'pe-note' }, `Replying to ${feed.find((c) => c.id === replyTo)?.display_name ?? 'comment'}`)
      : editing
        ? el('p', { class: 'pe-note' }, 'Editing your comment')
        : null;

    const form = el(
      'form',
      { class: 'pe-form' },
      context,
      textarea,
      el(
        'div',
        { class: 'pe-form-row' },
        el('span', { class: 'pe-note' }, `Signed in as ${name} · `, signOut),
        el('span', { class: 'pe-form-buttons' }, cancel, submit),
      ),
      el('p', { class: 'pe-note' }, 'New commenters are reviewed before their first comment appears.'),
    );

    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const body = textarea.value.trim();
      if (!body) return;
      submit.disabled = true;
      try {
        if (editing) {
          await sb.rest(`comments?id=eq.${editing}`, { method: 'PATCH', body: { body }, prefer: 'return=minimal', auth: 'required' });
        } else {
          await sb.rest('comments', {
            method: 'POST',
            body: { post_slug: slug, body, parent_id: replyTo },
            prefer: 'return=minimal',
            auth: 'required',
          });
        }
        replyTo = editing = null;
        await refresh();
        say('');
      } catch (e) {
        submit.disabled = false;
        say(errorText(e), 'error');
      }
    });

    formHost.replaceChildren(form);
  }

  // ── start ──

  try {
    const redirect = await sb.handleRedirect(returnTo);
    if (redirect?.result === 'error') say(`Sign-in did not finish: ${redirect.message}`, 'error');
    await refresh();
    root.dataset.state = 'ready';
    if (redirect) root.scrollIntoView({ block: 'start' });
  } catch {
    root.dataset.state = 'error';
    say('Comments could not be loaded right now.', 'error');
  }
}
