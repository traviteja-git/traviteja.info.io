// Like button + comments for a blog post. Loaded on demand by
// PostEngagement.astro (when the reader scrolls near the end of the post, or
// returns from Google sign-in), never on the critical path.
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
  const likeBtn = document.getElementById('pe-like') as HTMLButtonElement | null;
  const likeCount = document.getElementById('pe-like-count');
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

  async function loadStats() {
    const rows = await sb.rest<Stats[]>(`rpc/get_post_stats?p_slug=${encodeURIComponent(slug!)}`);
    stats = rows?.[0] ?? { like_count: 0, comment_count: 0, liked_by_me: false };
  }

  async function loadFeed() {
    feed = await sb.rest<FeedRow[]>(
      `comment_feed?post_slug=eq.${encodeURIComponent(slug!)}` +
        `&select=id,post_slug,parent_id,body,status,created_at,edited_at,user_id,display_name,avatar_url` +
        `&order=created_at.asc&limit=500`,
    );
  }

  async function refresh() {
    session = await sb.getSession();
    await Promise.all([loadStats(), loadFeed()]);
    renderLike();
    renderList();
    renderForm();
  }

  // ── like ──

  function renderLike() {
    if (!likeBtn || !likeCount) return;
    likeBtn.removeAttribute('data-pe-pending');
    likeBtn.setAttribute('aria-pressed', String(stats.liked_by_me));
    likeBtn.title = stats.liked_by_me ? 'Unlike' : 'Like this post';
    likeCount.textContent = String(stats.like_count);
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
      say(e instanceof Error && e.message === 'turnstile' ? 'Could not verify you are human, please try again.' : errorText(e), 'error');
    } finally {
      likeBusy = false;
    }
  }

  likeBtn?.addEventListener('click', toggleLike);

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
      const btn = el('button', { type: 'button', class: 'pe-btn pe-google' }, 'Sign in with Google to comment');
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        try {
          await sb.signInWithGoogle(returnTo);
        } catch {
          btn.disabled = false;
          say('Could not start sign-in, please try again.', 'error');
        }
      });
      formHost.replaceChildren(btn, el('p', { class: 'pe-note' }, 'Your name and photo from Google appear next to your comment. Your email is never shown.'));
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
