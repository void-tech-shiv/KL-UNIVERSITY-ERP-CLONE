'use client';

import type { Part } from '../calculator';
import {
  hasWebVaultSupport,
  readEncryptedModule,
  writeEncryptedModule,
} from './offline_vault_core.mjs';
import { dashboardFetch } from './sessionExpiry';

export type RegisterRecordStatus = 'present' | 'absent' | 'unknown';

export type AttendanceRegisterRecord = {
  date: string;
  hour: number;
  status: RegisterRecordStatus;
  rawStatus: string;
};

export type AttendanceRegisterDetail = {
  courseCode: string;
  courseName: string;
  component: Part;
  section: string;
  academicYear: string;
  semester: string;
  conducted: number;
  present: number;
  absent: number;
  percentage: number;
  weightedPercentage: number | null;
  records: AttendanceRegisterRecord[];
};

export class AttendanceRegisterClientError extends Error {
  status: number;
  code: string;
  constructor(message: string, status: number, code: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const CACHE_TTL_MS = 90_000;
const CACHE_MAX = 64;
const clientCache = new Map<string, { data: AttendanceRegisterDetail; expiresAt: number }>();
const inFlight = new Map<string, Promise<AttendanceRegisterDetail>>();
let cacheOwnerStudentId: string | null = null;

export function clearAttendanceRegisterClientCache() {
  clientCache.clear();
  inFlight.clear();
  cacheOwnerStudentId = null;
}

function buildKey(input: {
  studentId: string;
  academicYear: string;
  semester: string;
  courseCode: string;
  component: Part;
  section?: string;
}) {
  return [
    input.studentId,
    input.academicYear,
    input.semester,
    input.courseCode,
    input.component,
    input.section || '',
  ].join('|');
}

function ensureOwner(studentId: string) {
  if (cacheOwnerStudentId && cacheOwnerStudentId !== studentId) {
    clearAttendanceRegisterClientCache();
  }
  cacheOwnerStudentId = studentId;
}

function pruneCache() {
  const now = Date.now();
  for (const [k, entry] of clientCache) {
    if (entry.expiresAt <= now) clientCache.delete(k);
  }
  while (clientCache.size >= CACHE_MAX) {
    const oldest = clientCache.keys().next().value;
    if (!oldest) break;
    clientCache.delete(oldest);
  }
}

export async function fetchAttendanceRegisterDetail(input: {
  studentId: string;
  csrfToken: string;
  academicYear: string;
  semester: string;
  courseCode: string;
  component: Part;
  section?: string;
  registerToken?: string;
  forceRefresh?: boolean;
  signal?: AbortSignal;
}): Promise<AttendanceRegisterDetail> {
  ensureOwner(input.studentId);
  const key = buildKey(input);

  if (!input.forceRefresh) {
    const hit = clientCache.get(key);
    if (hit && hit.expiresAt > Date.now()) {
      return hit.data;
    }
    const pending = inFlight.get(key);
    if (pending) {
      return pending;
    }
  }

  const vaultKey = `reg:${key}`;
  const vaultEnabled = Boolean(input.studentId.trim() && hasWebVaultSupport());

  const reqPromise = (async () => {
    if (!input.forceRefresh && vaultEnabled) {
      const persisted = await readEncryptedModule<AttendanceRegisterDetail>(
        input.studentId,
        vaultKey,
      );
      if (persisted?.payload) {
        pruneCache();
        clientCache.set(key, {
          data: persisted.payload,
          expiresAt: Date.now() + CACHE_TTL_MS,
        });
        return persisted.payload;
      }
    }

    let res: Response;
    try {
      res = await dashboardFetch(
        '/api/attendance/register',
        {
          method: 'POST',
          credentials: 'same-origin',
          cache: 'no-store',
          signal: input.signal,
          headers: {
            'Content-Type': 'application/json',
            'X-Attendly-CSRF': input.csrfToken,
          },
          body: JSON.stringify({
            academicYear: input.academicYear,
            semester: input.semester,
            courseCode: input.courseCode,
            component: input.component,
            ...(input.section ? { section: input.section } : {}),
            ...(input.registerToken ? { registerToken: input.registerToken } : {}),
            ...(input.forceRefresh ? { refresh: true } : {}),
          }),
        },
        { confirmSessionOn401: true },
      );
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') throw err;
      if (vaultEnabled) {
        const persisted = await readEncryptedModule<AttendanceRegisterDetail>(
          input.studentId,
          vaultKey,
        );
        if (persisted?.payload) return persisted.payload;
      }
      throw new AttendanceRegisterClientError(
        'Network error while fetching detailed attendance register.',
        0,
        'NETWORK_ERROR',
      );
    }

    const json = (await res.json().catch(() => null)) as
      | { success?: boolean; data?: AttendanceRegisterDetail; error?: string; code?: string }
      | null;

    if (!res.ok || !json?.success || !json.data) {
      if (vaultEnabled) {
        const persisted = await readEncryptedModule<AttendanceRegisterDetail>(
          input.studentId,
          vaultKey,
        );
        if (persisted?.payload) return persisted.payload;
      }
      throw new AttendanceRegisterClientError(
        json?.error || 'Could not load detailed attendance register.',
        res.status,
        json?.code || (res.status === 401 ? 'SESSION_EXPIRED' : 'REGISTER_FETCH_FAILED'),
      );
    }

    pruneCache();
    clientCache.set(key, {
      data: json.data,
      expiresAt: Date.now() + CACHE_TTL_MS,
    });
    if (vaultEnabled) {
      void writeEncryptedModule(input.studentId, vaultKey, json.data);
    }
    return json.data;
  })();

  inFlight.set(key, reqPromise);
  try {
    return await reqPromise;
  } finally {
    if (inFlight.get(key) === reqPromise) {
      inFlight.delete(key);
    }
  }
}
