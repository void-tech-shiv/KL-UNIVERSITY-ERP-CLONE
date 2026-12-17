// Subscribe for the lifetime of the authenticated dashboard only.
let current: (() => void) | undefined;

export function onSessionExpiry(callback: () => void) {
  current = callback;
  return () => { if (current === callback) current = undefined; };
}

export type DashboardFetchOptions = {
  /**
   * When true, verify against `/api/erp/session` before kicking the user back to login on HTTP 401.
   * Prevents transient or feature-specific 401s (or network failures checking session) from logging out.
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

export async function dashboardFetch(
  path: string,
  init: RequestInit,
  options?: DashboardFetchOptions,
) {
  const owner = current;
  const response = await fetch(path, init);
  if (response.status === 401 && owner && owner === current && !init.signal?.aborted) {
    if (options?.confirmSessionOn401) {
      const confirmedExpired = await isApplicationSessionConfirmedExpired();
      if (!confirmedExpired) {
        return response;
      }
    }
    if (owner === current && !init.signal?.aborted) {
      current = undefined;
      owner();
    }
  }
  return response;
}
