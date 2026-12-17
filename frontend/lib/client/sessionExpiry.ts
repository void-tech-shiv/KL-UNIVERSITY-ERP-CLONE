// Subscribe for the lifetime of the authenticated dashboard only.
let current: (() => void) | undefined;

export function onSessionExpiry(callback: () => void) {
  current = callback;
  return () => { if (current === callback) current = undefined; };
}

export async function dashboardFetch(path: string, init: RequestInit) {
  const owner = current;
  const response = await fetch(path, init);
  if (response.status === 401 && owner && owner === current && !init.signal?.aborted) {
    current = undefined;
    owner();
  }
  return response;
}
