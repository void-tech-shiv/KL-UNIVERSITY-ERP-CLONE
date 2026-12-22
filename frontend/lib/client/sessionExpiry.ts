// Subscribe for the lifetime of the authenticated dashboard only.
let current: (() => void) | undefined;

export type ReauthResult =
  | { ok: true; csrfToken: string }
  | { ok: false; dismissed?: boolean; switchAccount?: boolean; reason?: string };

export type ReauthRequestContext = {
  path: string;
  method: string;
  code?: string;
};

export type ReauthHandler = (context: ReauthRequestContext) => Promise<ReauthResult>;

let activeReauthHandler: ReauthHandler | undefined;
let inFlightReauth: Promise<ReauthResult> | null = null;
let lastReauthDismissedAt = 0;
const REAUTH_DISMISS_COOLDOWN_MS = 90_000;

export function onSessionExpiry(callback: () => void) {
  current = callback;
  return () => {
    if (current === callback) current = undefined;
  };
}

export function registerReauthHandler(handler: ReauthHandler) {
  activeReauthHandler = handler;
  return () => {
    if (activeReauthHandler === handler) {
      activeReauthHandler = undefined;
    }
  };
}

export function resetReauthCooldown() {
  lastReauthDismissedAt = 0;
}

export function isNonReplayableWritePath(path: string, method = 'GET'): boolean {
  const upperMethod = method.toUpperCase();
  if (upperMethod === 'GET' || upperMethod === 'HEAD' || upperMethod === 'OPTIONS') {
    return false;
  }
  const lowerPath = path.toLowerCase();
  return (
    lowerPath.includes('/api/erp/payments') ||
    lowerPath.includes('/api/erp/outpass') ||
    lowerPath.includes('/api/admin') ||
    lowerPath.includes('submit') ||
    lowerPath.includes('payment') ||
    lowerPath.includes('receipt') ||
    lowerPath.includes('order')
  );
}

export async function requestSharedReauth(
  context: ReauthRequestContext,
  options: { forceModal?: boolean } = {},
): Promise<ReauthResult> {
  if (!activeReauthHandler) {
    return { ok: false, reason: 'no_reauth_handler' };
  }
  if (
    !options.forceModal &&
    lastReauthDismissedAt > 0 &&
    Date.now() - lastReauthDismissedAt < REAUTH_DISMISS_COOLDOWN_MS
  ) {
    return { ok: false, dismissed: true, reason: 'dismiss_cooldown' };
  }
  if (!inFlightReauth) {
    inFlightReauth = (async () => {
      try {
        const result = await activeReauthHandler!(context);
        if (result.ok) {
          lastReauthDismissedAt = 0;
        } else if (result.dismissed) {
          lastReauthDismissedAt = Date.now();
        }
        return result;
      } finally {
        inFlightReauth = null;
      }
    })();
  }
  return inFlightReauth;
}

export type DashboardFetchOptions = {
  /**
   * When true, verify against `/api/erp/session` before requesting reauthentication on HTTP 401.
   * Prevents transient or feature-specific 401s (or network failures checking session) from triggering reauth.
   */
  confirmSessionOn401?: boolean;
};

async function isApplicationSessionConfirmedExpired(): Promise<boolean> {
  try {
    const check = await fetch('/api/erp/session', {
      credentials: 'same-origin',
      cache: 'no-store',
    });
    if (!check.ok) return false;
    const body = (await check.json().catch(() => null)) as { active?: unknown } | null;
    return body?.active === false;
  } catch {
    return false;
  }
}

function withUpdatedCsrfHeader(init: RequestInit, csrfToken: string): RequestInit {
  if (!csrfToken || !init.headers) return init;
  const headers = new Headers(init.headers);
  if (headers.has('X-Attendly-CSRF')) {
    headers.set('X-Attendly-CSRF', csrfToken);
  }
  return { ...init, headers };
}

export async function dashboardFetch(
  path: string,
  init: RequestInit,
  options?: DashboardFetchOptions,
) {
  const owner = current;
  const reauthHandler = activeReauthHandler;
  const response = await fetch(path, init);
  if (response.status === 401 && !init.signal?.aborted) {
    if (options?.confirmSessionOn401) {
      const confirmedExpired = await isApplicationSessionConfirmedExpired();
      if (!confirmedExpired) {
        return response;
      }
    }

    if (reauthHandler && reauthHandler === activeReauthHandler) {
      const method = (init.method || 'GET').toUpperCase();
      const result = await requestSharedReauth({ path, method });
      if (result.ok && !init.signal?.aborted) {
        if (isNonReplayableWritePath(path, method)) {
          // Never auto-replay payment or state-changing writes after session recovery.
          return response;
        }
        return await fetch(path, withUpdatedCsrfHeader(init, result.csrfToken));
      }
      return response;
    }

    if (owner && owner === current && !init.signal?.aborted) {
      current = undefined;
      owner();
    }
  }
  return response;
}

export class ErpClientError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function classifyErpHttpOrTransportError(
  err: unknown,
  callerAborted: boolean,
): ErpClientError | null {
  if (callerAborted) return null;
  if (err instanceof ErpClientError) return err;
  if (err instanceof DOMException && err.name === 'AbortError') {
    return new ErpClientError('Request timed out. Please retry.', 504, 'UPSTREAM_TIMEOUT');
  }
  if (err instanceof Error) {
    if (err.name === 'AbortError') {
      return new ErpClientError('Request timed out. Please retry.', 504, 'UPSTREAM_TIMEOUT');
    }
    if (
      err.name === 'TypeError' ||
      /failed to fetch|load failed|networkerror|network request failed/i.test(err.message)
    ) {
      return new ErpClientError(
        'Network connection failed. Check your internet connection and retry.',
        0,
        'NETWORK_ERROR',
      );
    }
  }
  return new ErpClientError('Unable to reach the server right now. Please retry.', 0, 'NETWORK_ERROR');
}

/**
 * Shared authenticated dashboard JSON client with:
 * - confirmed 401 session check (prevents false logouts on transient failures)
 * - explicit differentiation of network, timeout, 403, 429, 500/502/503/504, and payload errors
 */
export async function dashboardJsonFetch<T>(
  path: string,
  init: RequestInit = {},
  fallbackMessage = 'Could not load ERP data. Please try again.',
): Promise<T> {
  let response: Response;
  try {
    response = await dashboardFetch(
      path,
      {
        credentials: 'same-origin',
        cache: 'no-store',
        ...init,
      },
      { confirmSessionOn401: true },
    );
  } catch (err) {
    const classified = classifyErpHttpOrTransportError(err, Boolean(init.signal?.aborted));
    if (!classified) throw err;
    throw classified;
  }

  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const obj = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {};
    const code = typeof obj.code === 'string' ? obj.code : undefined;
    const serverMsg = typeof obj.error === 'string' && obj.error ? obj.error : '';

    if (response.status === 401) {
      if (code === 'UPSTREAM_LOGIN' || !code) {
        throw new ErpClientError(
          serverMsg || 'Your ERP session has expired. Please sign in again.',
          401,
          'UPSTREAM_LOGIN',
        );
      }
      throw new ErpClientError(
        serverMsg || 'Authorization could not be confirmed for this request. Please retry.',
        401,
        code,
      );
    }
    if (response.status === 403) {
      throw new ErpClientError(
        serverMsg || 'Access was denied by University ERP for this request.',
        403,
        code || 'UPSTREAM_FORBIDDEN',
      );
    }
    if (response.status === 429) {
      throw new ErpClientError(
        serverMsg || 'Too many requests right now. Please wait a moment and retry.',
        429,
        code || 'RATE_LIMITED',
      );
    }
    if (response.status === 504) {
      throw new ErpClientError(
        serverMsg || 'University ERP timed out. Please retry.',
        504,
        code || 'UPSTREAM_TIMEOUT',
      );
    }
    if (response.status >= 500) {
      throw new ErpClientError(
        serverMsg || `Service temporarily unavailable (HTTP ${response.status}). Please retry.`,
        response.status,
        code || 'UPSTREAM_5XX',
      );
    }
    throw new ErpClientError(serverMsg || fallbackMessage, response.status, code);
  }

  return payload as T;
}
