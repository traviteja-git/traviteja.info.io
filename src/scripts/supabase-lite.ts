// A tiny Supabase client for the static blog: REST (PostgREST) reads/writes and
// the three Auth flows the like button and comments need (anonymous sign-in,
// Google OAuth with PKCE, token refresh). It replaces @supabase/supabase-js so
// the site gets no new npm dependency and ships a few KB instead of ~50 KB.
//
// Only the publishable key is ever used here. Row Level Security in
// supabase/migrations/ is what protects the data.

export interface SbUser {
  id: string;
  is_anonymous?: boolean;
  user_metadata?: Record<string, unknown>;
}

export interface SbSession {
  access_token: string;
  refresh_token: string;
  expires_at: number; // unix seconds
  user: SbUser;
}

export interface SbError {
  status: number;
  code?: string;
  message: string;
}

const SESSION_KEY = 'tv-sb-session';
const VERIFIER_KEY = 'tv-sb-pkce';
const LINK_RETRY_KEY = 'tv-sb-link-retry';

function b64url(bytes: Uint8Array): string {
  let s = '';
  bytes.forEach((b) => (s += String.fromCharCode(b)));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function pkcePair(): Promise<{ verifier: string; challenge: string }> {
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(48)));
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return { verifier, challenge: b64url(new Uint8Array(digest)) };
}

function readJSON<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

async function toError(res: Response): Promise<SbError> {
  let body: any = null;
  try {
    body = await res.json();
  } catch {
    /* empty body */
  }
  return {
    status: res.status,
    code: body?.code ?? body?.error_code ?? body?.error,
    message: body?.message ?? body?.msg ?? body?.error_description ?? res.statusText ?? 'Request failed',
  };
}

export class SupabaseLite {
  private refreshing: Promise<SbSession | null> | null = null;

  constructor(private url: string, private key: string) {
    this.url = url.replace(/\/+$/, '');
  }

  // ── Session ──────────────────────────────────────────────────────────────

  private saveSession(raw: any): SbSession {
    const session: SbSession = {
      access_token: raw.access_token,
      refresh_token: raw.refresh_token,
      expires_at: raw.expires_at ?? Math.floor(Date.now() / 1000) + (raw.expires_in ?? 3600),
      user: {
        id: raw.user?.id,
        is_anonymous: !!raw.user?.is_anonymous,
        user_metadata: raw.user?.user_metadata ?? {},
      },
    };
    localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    return session;
  }

  clearSession(): void {
    localStorage.removeItem(SESSION_KEY);
  }

  /** The stored session, refreshed if it expires within a minute. */
  async getSession(): Promise<SbSession | null> {
    const s = readJSON<SbSession>(SESSION_KEY);
    if (!s?.access_token) return null;
    if (s.expires_at - 60 > Date.now() / 1000) return s;
    if (!this.refreshing) {
      this.refreshing = this.refresh(s.refresh_token).finally(() => (this.refreshing = null));
    }
    return this.refreshing;
  }

  /** The stored session without any network call (may be expired). */
  peekSession(): SbSession | null {
    return readJSON<SbSession>(SESSION_KEY);
  }

  private async refresh(refreshToken: string): Promise<SbSession | null> {
    try {
      const res = await this.authFetch('/token?grant_type=refresh_token', {
        method: 'POST',
        body: JSON.stringify({ refresh_token: refreshToken }),
      });
      if (res.ok) return this.saveSession(await res.json());
      // 4xx: the refresh token is revoked or used; drop the session.
      if (res.status >= 400 && res.status < 500) this.clearSession();
    } catch {
      /* offline: keep the session for a later try */
    }
    return null;
  }

  // ── Auth ─────────────────────────────────────────────────────────────────

  private authFetch(path: string, init: RequestInit & { token?: string } = {}): Promise<Response> {
    const headers: Record<string, string> = {
      apikey: this.key,
      'Content-Type': 'application/json',
    };
    if (init.token) headers.Authorization = `Bearer ${init.token}`;
    return fetch(`${this.url}/auth/v1${path}`, { ...init, headers });
  }

  async signInAnonymously(captchaToken?: string): Promise<SbSession> {
    const res = await this.authFetch('/signup', {
      method: 'POST',
      body: JSON.stringify({
        data: {},
        ...(captchaToken ? { gotrue_meta_security: { captcha_token: captchaToken } } : {}),
      }),
    });
    if (!res.ok) throw await toError(res);
    return this.saveSession(await res.json());
  }

  /**
   * Sends the browser to Google. An anonymous liker is upgraded in place
   * (linkIdentity) so their likes stay theirs; if linking is not enabled in
   * Supabase, or fails, it falls back to a plain sign-in.
   */
  async signInWithGoogle(returnTo: string): Promise<void> {
    const { verifier, challenge } = await pkcePair();
    localStorage.setItem(VERIFIER_KEY, verifier);
    const params = new URLSearchParams({
      provider: 'google',
      redirect_to: returnTo,
      code_challenge: challenge,
      code_challenge_method: 's256',
    });

    const current = await this.getSession();
    if (current?.user.is_anonymous && !sessionStorage.getItem(LINK_RETRY_KEY)) {
      try {
        params.set('skip_http_redirect', 'true');
        const res = await this.authFetch(`/user/identities/authorize?${params}`, {
          token: current.access_token,
        });
        if (res.ok) {
          const { url } = await res.json();
          // GoTrue answers with Google's own sign-in address.
          if (typeof url === 'string' && (url.startsWith('https://accounts.google.com/') || url.startsWith(`${this.url}/`))) {
            location.assign(url);
            return;
          }
        }
      } catch {
        /* fall through to a plain sign-in */
      }
      params.delete('skip_http_redirect');
    }
    location.assign(`${this.url}/auth/v1/authorize?${params}`);
  }

  /**
   * Finishes an OAuth redirect if the current URL carries ?code= or an error.
   * Returns 'signed-in', 'error' (with message) or null when there was nothing to do.
   */
  async handleRedirect(returnTo: string): Promise<{ result: 'signed-in' | 'error'; message?: string } | null> {
    const url = new URL(location.href);
    const hash = new URLSearchParams(url.hash.replace(/^#/, ''));
    const code = url.searchParams.get('code');
    const errorCode = url.searchParams.get('error_code') ?? hash.get('error_code');
    const errorText =
      url.searchParams.get('error_description') ?? hash.get('error_description') ??
      url.searchParams.get('error') ?? hash.get('error');
    if (!code && !errorText) return null;

    // Clean the address bar either way.
    for (const k of ['code', 'error', 'error_code', 'error_description', 'state']) url.searchParams.delete(k);
    history.replaceState(history.state, '', url.pathname + (url.search || '') + '#comments');

    if (errorText) {
      // An anonymous liker whose Google account already has a user here:
      // sign in to that account instead (once).
      if (errorCode === 'identity_already_exists' && !sessionStorage.getItem(LINK_RETRY_KEY)) {
        sessionStorage.setItem(LINK_RETRY_KEY, '1');
        await this.signInWithGoogle(returnTo);
        return null;
      }
      sessionStorage.removeItem(LINK_RETRY_KEY);
      return { result: 'error', message: errorText.replace(/\+/g, ' ') };
    }

    const verifier = localStorage.getItem(VERIFIER_KEY);
    localStorage.removeItem(VERIFIER_KEY);
    sessionStorage.removeItem(LINK_RETRY_KEY);
    if (!verifier) return { result: 'error', message: 'Sign-in expired, please try again.' };

    const res = await this.authFetch('/token?grant_type=pkce', {
      method: 'POST',
      body: JSON.stringify({ auth_code: code, code_verifier: verifier }),
    });
    if (!res.ok) return { result: 'error', message: (await toError(res)).message };
    this.saveSession(await res.json());
    return { result: 'signed-in' };
  }

  async signOut(): Promise<void> {
    const s = this.peekSession();
    this.clearSession();
    if (s?.access_token) {
      try {
        await this.authFetch('/logout?scope=local', { method: 'POST', token: s.access_token });
      } catch {
        /* the local session is gone either way */
      }
    }
  }

  // ── REST ─────────────────────────────────────────────────────────────────

  /**
   * A signed-out read with the publishable key in the query string and no
   * custom headers. That makes it a "simple" cross-origin request, so the
   * browser skips the CORS preflight and saves a round trip to Supabase.
   * Only for data every reader sees (counts, approved comments).
   */
  async publicGet<T = unknown>(path: string): Promise<T> {
    const sep = path.includes('?') ? '&' : '?';
    const res = await fetch(`${this.url}/rest/v1/${path}${sep}apikey=${encodeURIComponent(this.key)}`);
    if (!res.ok) throw await toError(res);
    return (await res.json()) as T;
  }

  /**
   * Calls PostgREST. Sends the user's token when there is a session; otherwise
   * only the publishable key (the gateway treats that as the anon role).
   */
  async rest<T = unknown>(
    path: string,
    init: { method?: string; body?: unknown; prefer?: string; auth?: 'optional' | 'required' } = {},
  ): Promise<T> {
    const headers: Record<string, string> = { apikey: this.key };
    const token = (await this.getSession())?.access_token;
    if (init.auth === 'required' && !token) throw { status: 401, message: 'Not signed in' } as SbError;
    if (token) headers.Authorization = `Bearer ${token}`;
    if (init.body !== undefined) headers['Content-Type'] = 'application/json';
    if (init.prefer) headers.Prefer = init.prefer;

    const res = await fetch(`${this.url}/rest/v1/${path}`, {
      method: init.method ?? 'GET',
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
    if (!res.ok) throw await toError(res);
    if (res.status === 204) return undefined as T;
    const text = await res.text();
    return (text ? JSON.parse(text) : undefined) as T;
  }
}
