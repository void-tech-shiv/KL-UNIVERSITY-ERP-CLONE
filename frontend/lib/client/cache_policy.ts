/**
 * Centralized freshness & retention targets for session-scoped ERP data caching.
 * Sensitive financial modules (Fee Payments & Fee Structure) remain strictly in-memory
 * for the active session and are never persisted to disk/WebStorage.
 */

export const CACHE_FRESHNESS_MS = {
  profile: 30 * 60_000,        // 30 minutes
  courses: 30 * 60_000,        // 30 minutes
  timetable: 15 * 60_000,      // 15 minutes
  timetableTerms: 30 * 60_000, // 30 minutes
  cgpa: 15 * 60_000,           // 15 minutes
  attendance: 5 * 60_000,      // 5 minutes
  terms: 30 * 60_000,          // 30 minutes
  seating: 5 * 60_000,         // 5 minutes
  internalMarks: 10 * 60_000,  // 10 minutes
  handouts: 30 * 60_000,       // 30 minutes
  handoutDetail: 60 * 60_000,  // 60 minutes
  discipline: 5 * 60_000,      // 5 minutes (memory only)
  feePayments: 3 * 60_000,     // Session memory only
  feeStructure: 3 * 60_000,    // Session memory only
  outpass: 3 * 60_000,         // Session memory only
} as const;

export const CACHE_RETENTION_MS = {
  profile: 60 * 60_000,
  courses: 60 * 60_000,
  timetable: 45 * 60_000,
  timetableTerms: 60 * 60_000,
  cgpa: 45 * 60_000,
  attendance: 20 * 60_000,
  terms: 60 * 60_000,
  seating: 20 * 60_000,
  internalMarks: 30 * 60_000,
  handouts: 60 * 60_000,
  handoutDetail: 120 * 60_000,
  discipline: 15 * 60_000,
  feePayments: 10 * 60_000,
  feeStructure: 10 * 60_000,
  outpass: 10 * 60_000,
} as const;
