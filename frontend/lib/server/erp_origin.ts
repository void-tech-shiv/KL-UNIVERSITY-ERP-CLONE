export const FLUTTER_MOBILE_CLIENT_HEADER = 'klattendly-flutter-android';

export function isValidRequestOrigin(input: {
  origin: string | null;
  host: string | null;
  secFetchSite: string | null;
  secFetchMode: string | null;
  clientHeader: string | null;
  nodeEnv?: string;
}): boolean {
  if (input.secFetchSite === 'cross-site') return false;
  if (!input.host) return false;
  if (!input.origin) {
    // Sanctioned native mobile API client (Flutter/Dio): browsers cannot drop Origin
    // and Sec-Fetch-* on cross-site requests nor set custom headers without CORS preflight.
    const hasBrowserFetchMeta = input.secFetchSite !== null || input.secFetchMode !== null;
    return !hasBrowserFetchMeta && input.clientHeader === FLUTTER_MOBILE_CLIENT_HEADER;
  }
  try {
    const u = new URL(input.origin);
    return (
      u.host === input.host &&
      (u.protocol === 'https:' ||
        (input.nodeEnv !== 'production' && u.protocol === 'http:'))
    );
  } catch {
    return false;
  }
}
