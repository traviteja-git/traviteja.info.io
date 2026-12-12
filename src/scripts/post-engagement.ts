// Clap button + comments for a blog post. Started by
// PostEngagement.astro's deferred module script as soon as the page parses;
// it never blocks rendering.
import { SupabaseLite, type SbError, type SbSession } from './supabase-lite';

interface Stats {
  clap_count: number;
  comment_count: number;
  my_claps: number;
}

/** Most claps one reader can give one post (matches the check in the claps SQL). */
const MAX_CLAPS = 50;
/** Taps within this window are saved as one request. */
const CLAP_SAVE_DELAY_MS = 600;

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

// ── Turnstile (only loaded on the first clap, and only if configured) ──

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
  const undoBtns = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-pe-undo]'));
  const commentLinks = Array.from(document.querySelectorAll<HTMLElement>('[data-pe-comments-link]'));
  let likeMsgTimer: ReturnType<typeof setTimeout> | undefined;
  const countLabel = root.querySelector<HTMLElement>('[data-pe-count]');
  const list = root.querySelector<HTMLElement>('[data-pe-list]')!;
  const formHost = root.querySelector<HTMLElement>('[data-pe-form]')!;
  const status = root.querySelector<HTMLElement>('[data-pe-status]')!;
  const captchaHost = root.querySelector<HTMLElement>('[data-pe-captcha]')!;

  let stats: Stats = { clap_count: 0, comment_count: 0, my_claps: 0 };
  // Claps the server has for this reader; stats.my_claps runs ahead of it
  // while taps wait to be saved.
  let savedClaps = 0;
  let clapsReady = false; // false until get_post_claps answers (SQL applied)
  let clapTimer: ReturnType<typeof setTimeout> | undefined;
  let feed: FeedRow[] = [];
  let session: SbSession | null = null;
  let replyTo: number | null = null;
  let editing: number | null = null;
  let clapBusy = false;

  const say = (msg: string, tone: 'info' | 'error' = 'info') => {
    status.textContent = msg;
    status.dataset.tone = tone;
  };

  const isRealUser = () => !!session && !session.user.is_anonymous;

  // ── data ──

  // `asReader` reads what every visitor sees, without the session. It needs no
  // token refresh and no CORS preflight, so it is the fast first paint.
  async function loadStats(asReader = false) {
    const path = `rpc/get_post_claps?p_slug=${encodeURIComponent(slug!)}`;
    try {
      const rows = asReader ? await sb.publicGet<Stats[]>(path) : await sb.rest<Stats[]>(path);
      const next = rows?.[0] ?? { clap_count: 0, comment_count: 0, my_claps: 0 };
      clapsReady = true;
      savedClaps = next.my_claps;
      // Keep taps that are still waiting to be saved.
      const unsaved = Math.max(0, stats.my_claps - savedClaps);
      stats = clapTimer || clapBusy
        ? { ...next, my_claps: next.my_claps + unsaved, clap_count: next.clap_count + unsaved }
        : next;
    } catch {
      // The claps SQL is not in the database yet: keep the clap button hidden
      // and still show the comment count from the older function.
      clapsReady = false;
      const old = `rpc/get_post_stats?p_slug=${encodeURIComponent(slug!)}`;
      const rows = asReader
        ? await sb.publicGet<{ comment_count: number }[]>(old)
        : await sb.rest<{ comment_count: number }[]>(old);
      stats = { clap_count: 0, comment_count: rows?.[0]?.comment_count ?? 0, my_claps: 0 };
    }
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

  // ── claps ──
  // The buttons keep their data-pe-like hooks from the old thumbs-up.

  function renderLike() {
    const mine = stats.my_claps;
    for (const btn of likeBtns) {
      if (clapsReady) btn.removeAttribute('data-pe-pending');
      btn.setAttribute('aria-pressed', String(mine > 0));
      btn.disabled = false;
      btn.title =
        mine >= MAX_CLAPS
          ? `You gave this post ${MAX_CLAPS} claps, the most one reader can give`
          : mine > 0
            ? `You clapped ${mine} time${mine === 1 ? '' : 's'}. Tap to clap again`
            : 'Clap for this post. Tap more than once to clap more';
      btn.setAttribute('aria-label', `Clap for this post. ${stats.clap_count} claps${mine ? `, ${mine} from you` : ''}`);
      const count = btn.querySelector('[data-pe-like-count]');
      if (count) count.textContent = String(stats.clap_count);
      const yours = btn.querySelector<HTMLElement>('[data-pe-clap-mine]');
      if (yours) yours.textContent = mine > 0 ? `+${mine}` : '';
    }
    for (const u of undoBtns) u.hidden = !clapsReady || mine === 0;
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

  function clap(btn: HTMLButtonElement) {
    if (!clapsReady) return;
    if (stats.my_claps >= MAX_CLAPS) {
      likeError(`That's the most claps one reader can give (${MAX_CLAPS}). Thank you!`);
      return;
    }
    stats.my_claps += 1;
    stats.clap_count += 1;
    renderLike();
    btn.classList.remove('pe-clapped');
    void btn.offsetWidth; // restart the little pop animation
    btn.classList.add('pe-clapped');
    clearTimeout(clapTimer);
    clapTimer = setTimeout(saveClaps, CLAP_SAVE_DELAY_MS);
  }

  /** Saves stats.my_claps. Taps that arrive meanwhile are saved by the next run. */
  async function saveClaps() {
    clapTimer = undefined;
    if (clapBusy) {
      clapTimer = setTimeout(saveClaps, CLAP_SAVE_DELAY_MS);
      return;
    }
    const target = stats.my_claps;
    if (target <= savedClaps) return;
    clapBusy = true;
    try {
      session = await ensureSession();
      const row = `likes?post_slug=eq.${encodeURIComponent(slug!)}`;
      const patch = () => sb.rest(row, { method: 'PATCH', body: { claps: target }, prefer: 'return=minimal', auth: 'required' });
      if (savedClaps === 0) {
        try {
          await sb.rest('likes', { method: 'POST', body: { post_slug: slug, claps: target }, prefer: 'return=minimal', auth: 'required' });
        } catch (e) {
          if ((e as SbError).code !== '23505') throw e; // clapped before in another tab
          await patch();
        }
      } else {
        await patch();
      }
      savedClaps = target;
      if (!clapTimer) {
        await loadStats();
        renderLike();
      }
    } catch (e) {
      // Drop the taps that were not saved and show the server's numbers.
      clearTimeout(clapTimer);
      clapTimer = undefined;
      const unsaved = Math.max(0, stats.my_claps - savedClaps);
      stats.my_claps -= unsaved;
      stats.clap_count = Math.max(0, stats.clap_count - unsaved);
      renderLike();
      const err = e as SbError;
      likeError(
        e instanceof Error && e.message === 'turnstile'
          ? 'Could not verify you are human, please try again.'
          : err?.code === 'P0001' && err.message
            ? err.message
            : 'Could not save your claps, please try again.',
      );
    } finally {
      clapBusy = false;
    }
  }

  async function undoClaps() {
    if (clapBusy || stats.my_claps === 0) return;
    clearTimeout(clapTimer);
    clapTimer = undefined;
    const before = { ...stats };
    const unsaved = stats.my_claps - savedClaps;
    stats.clap_count = Math.max(0, stats.clap_count - stats.my_claps);
    stats.my_claps = 0;
    renderLike();
    if (savedClaps === 0) return; // nothing reached the server yet
    clapBusy = true;
    try {
      await sb.rest(`likes?post_slug=eq.${encodeURIComponent(slug!)}`, { method: 'DELETE', auth: 'required' });
      savedClaps = 0;
      await loadStats();
      renderLike();
    } catch {
      stats = { ...before, my_claps: before.my_claps - unsaved, clap_count: before.clap_count - unsaved };
      renderLike();
      likeError('Could not undo your claps, please try again.');
    } finally {
      clapBusy = false;
    }
  }

  likeBtns.forEach((btn) => btn.addEventListener('click', () => clap(btn)));
  undoBtns.forEach((btn) => btn.addEventListener('click', undoClaps));
  // Save taps that are still waiting if the reader leaves the page.
  addEventListener('pagehide', () => {
    if (clapTimer) {
      clearTimeout(clapTimer);
      void saveClaps();
    }
  });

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
