export const FLUTTER_MOBILE_CLIENT_HEADER = 'klattendly-flutter-android';

const VALID_HOST_RE = /^[a-z0-9.-]+(?::\d{1,5})?$/i;

export function isValidRequestOrigin(input: {
  origin: string | null;
  host: string | null;
  referer?: string | null;
  secFetchSite: string | null;
  secFetchMode: string | null;
  secFetchDest?: string | null;
  secFetchUser?: string | null;
  clientHeader: string | null;
  nodeEnv?: string;
}): boolean {
  if (input.secFetchSite === 'cross-site') return false;
  const host = (input.host || '').trim();
  if (!host || !VALID_HOST_RE.test(host)) return false;

  if (!input.origin) {
    // Reject requests carrying browser Fetch Metadata or navigation hints without Origin.
    const hasBrowserFetchMeta =
      input.secFetchSite !== null ||
      input.secFetchMode !== null ||
      (input.secFetchDest !== undefined && input.secFetchDest !== null) ||
      (input.secFetchUser !== undefined && input.secFetchUser !== null);
    if (hasBrowserFetchMeta) return false;

    // If a browser/proxy attached Referer without Origin, require strict same-host HTTPS.
    if (input.referer) {
      try {
        const refUrl = new URL(input.referer);
        const sameHost = refUrl.host === host;
        const allowedProto =
          refUrl.protocol === 'https:' ||
          (input.nodeEnv !== 'production' && refUrl.protocol === 'http:');
        if (!sameHost || !allowedProto) return false;
      } catch {
        return false;
      }
    }

    // Native client header is treated as untrusted transport metadata only; all state-changing
    // routes still enforce server-sealed HttpOnly session cookies and per-session CSRF tokens.
    return input.clientHeader === FLUTTER_MOBILE_CLIENT_HEADER;
  }

  try {
    const u = new URL(input.origin);
    return (
      u.host === host &&
      (u.protocol === 'https:' ||
        (input.nodeEnv !== 'production' && u.protocol === 'http:'))
    );
  } catch {
    return false;
  }
}
