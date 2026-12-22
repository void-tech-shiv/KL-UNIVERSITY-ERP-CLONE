import {
  DEFAULT_FEATURE_FLAGS,
  type AdPlacement,
  type AdminNotificationCategory,
  type AdminNotificationPriority,
  type CloudStudentSettings,
  type FeatureFlagsMap,
  type TargetPlatform,
} from '../cloud_v8_core.mjs';
import { dashboardFetch } from './sessionExpiry';

export type PublicFeatureFlagsResponse = {
  flags: FeatureFlagsMap;
  maintenanceMessage: string;
  internalMarksBadge: string;
  configured: boolean;
};

export type PublicAdItem = {
  id: string;
  title: string;
  description: string;
  imageUrl: string;
  destinationUrl: string;
  placement: AdPlacement;
  platform: TargetPlatform;
  priority: number;
};

export type ServerAnnouncementItem = {
  id: string;
  title: string;
  message: string;
  category: AdminNotificationCategory;
  priority: AdminNotificationPriority;
  targetPlatform: TargetPlatform;
  scheduledAt: number;
  expiresAt: number;
  status: string;
  createdAt: number;
  read?: boolean;
  readAt?: number | null;
};

let flagsCache: { expiresAt: number; data: PublicFeatureFlagsResponse } | null = null;
let flagsPromise: Promise<PublicFeatureFlagsResponse> | null = null;

let adsCache: { expiresAt: number; ads: PublicAdItem[] } | null = null;
let adsPromise: Promise<PublicAdItem[]> | null = null;

const trackedImpressionsThisSession = new Set<string>();

export async function fetchPublicFeatureFlags(
  force = false,
): Promise<PublicFeatureFlagsResponse> {
  const now = Date.now();
  if (!force && flagsCache && flagsCache.expiresAt > now) {
    return flagsCache.data;
  }
  if (!force && flagsPromise) return flagsPromise;

  flagsPromise = (async () => {
    try {
      const res = await fetch('/api/feature-flags', {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as Partial<PublicFeatureFlagsResponse>;
      const data: PublicFeatureFlagsResponse = {
        flags: { ...DEFAULT_FEATURE_FLAGS, ...(json.flags || {}) },
        maintenanceMessage:
          typeof json.maintenanceMessage === 'string' ? json.maintenanceMessage : '',
        internalMarksBadge:
          typeof json.internalMarksBadge === 'string' &&
          json.internalMarksBadge.trim().toUpperCase() !== 'BETA'
            ? json.internalMarksBadge
            : '',
        configured: Boolean(json.configured),
      };
      flagsCache = { expiresAt: Date.now() + 30_000, data };
      return data;
    } catch {
      return {
        flags: { ...DEFAULT_FEATURE_FLAGS },
        maintenanceMessage: '',
        internalMarksBadge: '',
        configured: false,
      };
    } finally {
      flagsPromise = null;
    }
  })();

  return flagsPromise;
}

export async function fetchPublicWebAds(force = false): Promise<PublicAdItem[]> {
  const now = Date.now();
  if (!force && adsCache && adsCache.expiresAt > now) {
    return adsCache.ads;
  }
  if (!force && adsPromise) return adsPromise;

  adsPromise = (async () => {
    try {
      const res = await fetch('/api/ads?platform=web', {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (!res.ok) return [];
      const json = (await res.json()) as { enabled?: boolean; ads?: PublicAdItem[] };
      if (!json.enabled || !Array.isArray(json.ads)) return [];
      adsCache = { expiresAt: Date.now() + 60_000, ads: json.ads };
      return json.ads;
    } catch {
      return [];
    } finally {
      adsPromise = null;
    }
  })();

  return adsPromise;
}

export async function trackAdInteraction(
  adId: string,
  type: 'impression' | 'click',
): Promise<void> {
  if (type === 'impression') {
    if (trackedImpressionsThisSession.has(adId)) return;
    trackedImpressionsThisSession.add(adId);
  }
  try {
    await fetch('/api/ads/track', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type, platform: 'web' }),
      keepalive: true,
    });
  } catch {
    /* Non-critical analytics ping */
  }
}

export async function fetchCloudPreferences(): Promise<{
  disabled: boolean;
  exists: boolean;
  settings?: CloudStudentSettings;
}> {
  const res = await dashboardFetch('/api/preferences', {
    credentials: 'same-origin',
    cache: 'no-store',
  });
  if (!res.ok) {
    return { disabled: res.status === 503, exists: false };
  }
  const json = (await res.json()) as {
    disabled?: boolean;
    exists?: boolean;
    settings?: CloudStudentSettings;
  };
  return {
    disabled: Boolean(json.disabled),
    exists: Boolean(json.exists),
    settings: json.settings,
  };
}

export async function saveCloudPreferences(
  csrfToken: string,
  payload: Partial<CloudStudentSettings> & {
    baseVersion?: number;
    force?: boolean;
    resetToDefault?: boolean;
  },
): Promise<
  | { ok: true; settings: CloudStudentSettings }
  | { ok: false; conflict: true; serverSettings: CloudStudentSettings }
  | { ok: false; conflict: false; error: string }
> {
  const res = await dashboardFetch('/api/preferences', {
    method: 'PATCH',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      'X-Attendly-CSRF': csrfToken,
    },
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    conflict?: boolean;
    error?: string;
    settings?: CloudStudentSettings;
    serverSettings?: CloudStudentSettings;
  };
  if (res.status === 409 && data.conflict && data.serverSettings) {
    return { ok: false, conflict: true, serverSettings: data.serverSettings };
  }
  if (!res.ok || !data.settings) {
    return { ok: false, conflict: false, error: data.error || `HTTP ${res.status}` };
  }
  return { ok: true, settings: data.settings };
}

export async function deleteCloudPreferences(csrfToken: string): Promise<boolean> {
  try {
    const res = await dashboardFetch('/api/preferences', {
      method: 'DELETE',
      credentials: 'same-origin',
      headers: {
        'X-Attendly-CSRF': csrfToken,
      },
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function fetchAuthenticatedAnnouncements(): Promise<ServerAnnouncementItem[]> {
  try {
    const res = await dashboardFetch('/api/notifications?platform=web', {
      credentials: 'same-origin',
      cache: 'no-store',
    });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      enabled?: boolean;
      notifications?: ServerAnnouncementItem[];
    };
    return data.enabled && Array.isArray(data.notifications) ? data.notifications : [];
  } catch {
    return [];
  }
}

export async function markServerAnnouncementRead(
  csrfToken: string,
  notificationId: string,
): Promise<void> {
  try {
    await dashboardFetch('/api/notifications/read', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        'X-Attendly-CSRF': csrfToken,
      },
      body: JSON.stringify({ notificationId }),
    });
  } catch {
    /* Non-critical read sync */
  }
}

export async function markAllServerAnnouncementsRead(csrfToken: string): Promise<void> {
  try {
    await dashboardFetch('/api/notifications/read-all', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        'X-Attendly-CSRF': csrfToken,
      },
      body: JSON.stringify({ platform: 'web' }),
    });
  } catch {
    /* Non-critical read sync */
  }
}

export async function registerWebDeviceSession(csrfToken: string): Promise<void> {
  try {
    await dashboardFetch('/api/devices/register', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        'X-Attendly-CSRF': csrfToken,
      },
      body: JSON.stringify({
        platform: 'web',
        appVersion: '1.4.0-beta',
        pushConsent: false,
      }),
    });
  } catch {
    /* Ignore non-blocking registration failure */
  }
}
