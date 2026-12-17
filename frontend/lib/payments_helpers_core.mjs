export const DEFAULT_MAX_PAYMENT_PAGES = 10;

const SEM_PRIORITY = {
  'Summer Term': 3,
  'Even Sem': 2,
  'Odd Sem': 1,
};

const VALID_CURRENCIES = new Set(['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD', 'AUD', 'CAD']);

export function resolveMaxPaymentPages(rawValue) {
  const candidate =
    rawValue === undefined && typeof process !== 'undefined' && process.env
      ? process.env.MAX_PAYMENT_PAGES
      : rawValue;
  const parsed = Number(candidate);
  if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 50) {
    return parsed;
  }
  return DEFAULT_MAX_PAYMENT_PAGES;
}

export function cleanPaymentText(value) {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeSafeMediaType(raw) {
  const media = String(raw || '').split(';', 1)[0].trim().toLowerCase();
  if (!media) return 'unknown';
  return /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/.test(media) ? media.slice(0, 64) : 'unknown';
}

export function hasValidReceiptImageMagic(canonicalMime, bytes) {
  if (!bytes || typeof bytes.byteLength !== 'number') return false;
  if (canonicalMime === 'image/jpeg') {
    return bytes.byteLength >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (canonicalMime === 'image/png') {
    return (
      bytes.byteLength >= 8 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a
    );
  }
  if (canonicalMime === 'image/webp') {
    return (
      bytes.byteLength >= 12 &&
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    );
  }
  return false;
}

/**
 * Normalize raw ERP Pay Status case-insensitively without ever converting unknown statuses into success.
 */
export function normalizePaymentStatus(rawStatus) {
  const clean = cleanPaymentText(rawStatus);
  const lower = clean.toLowerCase();
  if (!lower || lower === '-' || lower === 'n/a' || lower === 'na') {
    return { category: 'unknown', label: clean || 'Unknown', rawStatus: clean || 'Unknown' };
  }
  if (
    lower === 'success' ||
    lower === 'succeeded' ||
    lower === 'successful' ||
    lower === 'paid' ||
    lower === 'completed' ||
    lower === 'captured' ||
    lower === 'txnsuccess'
  ) {
    return { category: 'success', label: 'Success', rawStatus: clean };
  }
  if (
    lower === 'pending' ||
    lower === 'initiated' ||
    lower === 'processing' ||
    lower === 'in progress' ||
    lower === 'awaiting' ||
    lower === 'open'
  ) {
    return { category: 'pending', label: 'Pending', rawStatus: clean };
  }
  if (
    lower === 'abort' ||
    lower === 'aborted' ||
    lower === 'cancelled' ||
    lower === 'canceled' ||
    lower === 'user cancelled' ||
    lower === 'user canceled'
  ) {
    return { category: 'abort', label: 'Abort', rawStatus: clean };
  }
  if (
    lower === 'failed' ||
    lower === 'failure' ||
    lower === 'fail' ||
    lower === 'declined' ||
    lower === 'rejected' ||
    lower === 'txnfailure'
  ) {
    return { category: 'failed', label: 'Failed', rawStatus: clean };
  }
  if (
    lower === 'refunded' ||
    lower === 'refund' ||
    lower === 'reversed' ||
    lower === 'chargeback'
  ) {
    return { category: 'refunded', label: 'Refunded', rawStatus: clean };
  }
  return { category: 'unknown', label: clean, rawStatus: clean };
}

/**
 * Normalize ERP currency cell (handles INR, ₹, Rs, Rs., USD, etc.).
 */
export function normalizeCurrencyCode(rawCurrency) {
  const clean = cleanPaymentText(rawCurrency).toUpperCase();
  if (!clean || clean === '₹' || clean === 'RS' || clean === 'RS.' || clean === 'RUPEES') {
    return 'INR';
  }
  if (clean === '$') return 'USD';
  if (clean === '€') return 'EUR';
  if (clean === '£') return 'GBP';
  const alpha = clean.replace(/[^A-Z]/g, '');
  if (VALID_CURRENCIES.has(alpha)) return alpha;
  if (/^[A-Z]{3}$/.test(alpha)) return alpha;
  return 'INR';
}

/**
 * Convert numeric monetary text to exact integer minor units (e.g. paise/cents)
 * without floating-point arithmetic. Returns null if unparseable or invalid.
 */
export function parseMoneyMinorUnits(rawAmount) {
  if (typeof rawAmount === 'number') {
    if (!Number.isFinite(rawAmount) || rawAmount < 0 || rawAmount > 1_000_000_000) return null;
    return parseMoneyMinorUnits(rawAmount.toFixed(2));
  }
  const stripped = cleanPaymentText(rawAmount)
    .replace(/^(?:INR|USD|EUR|GBP|RS\.?|₹|\$|€|£)\s*/i, '')
    .replace(/\s*(?:INR|USD|EUR|GBP|\/-)$/i, '')
    .replace(/,/g, '')
    .replace(/\s+/g, '');
  if (!stripped || stripped.startsWith('-')) return null;
  const match = stripped.match(/^(\d+)(?:\.(\d+))?$/);
  if (!match) return null;

  const wholePart = Number(match[1]);
  if (!Number.isSafeInteger(wholePart) || wholePart < 0 || wholePart > 1_000_000_000) {
    return null;
  }

  const fracRaw = match[2] || '';
  const twoDigits = Number((fracRaw + '00').slice(0, 2));
  let minor = wholePart * 100 + twoDigits;

  // Deterministic half-up rounding if upstream reports > 2 decimal digits.
  if (fracRaw.length > 2 && Number(fracRaw[2]) >= 5) {
    minor += 1;
  }

  return Number.isSafeInteger(minor) ? minor : null;
}

function formatIndianIntegerString(digits) {
  if (digits.length <= 3) return digits;
  const lastThree = digits.slice(-3);
  const rest = digits.slice(0, -3);
  const groupedRest = rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `${groupedRest},${lastThree}`;
}

/**
 * Format exact integer minor units using pure integer decomposition.
 * Uses Indian numbering system (₹1,25,000.00) for INR.
 */
export function formatMinorCurrency(minorUnits, currency = 'INR') {
  if (typeof minorUnits !== 'number' || !Number.isSafeInteger(minorUnits)) {
    return '—';
  }
  const normCurr = normalizeCurrencyCode(currency);
  const negative = minorUnits < 0;
  const abs = Math.abs(minorUnits);
  const whole = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, '0');
  const sign = negative ? '-' : '';

  if (normCurr === 'INR') {
    return `${sign}₹${formatIndianIntegerString(String(whole))}.${frac}`;
  }
  const intlDigits = String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const symbol =
    normCurr === 'USD' ? '$' : normCurr === 'EUR' ? '€' : normCurr === 'GBP' ? '£' : `${normCurr} `;
  return `${sign}${symbol}${intlDigits}.${frac}`;
}

/**
 * Parse ERP order dates into UTC ISO date (YYYY-MM-DD) and sortable epoch ms.
 * Supports DD-MM-YYYY, DD/MM/YYYY, YYYY-MM-DD, with optional HH:MM(:SS) [AM/PM].
 */
export function parseOrderDate(rawDate) {
  const clean = cleanPaymentText(rawDate);
  if (!clean) return { orderDateIso: null, orderTimestamp: null };

  let year = 0;
  let month = 0;
  let day = 0;
  let hour = 0;
  let minute = 0;
  let second = 0;

  let m = clean.match(
    /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*(AM|PM))?)?$/i,
  );
  if (m) {
    year = Number(m[1]);
    month = Number(m[2]);
    day = Number(m[3]);
    hour = Number(m[4] || 0);
    minute = Number(m[5] || 0);
    second = Number(m[6] || 0);
    const mer = (m[7] || '').toUpperCase();
    if (mer === 'PM' && hour < 12) hour += 12;
    if (mer === 'AM' && hour === 12) hour = 0;
  } else {
    m = clean.match(
      /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})(?:[\s,]+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*(AM|PM))?)?$/i,
    );
    if (m) {
      day = Number(m[1]);
      month = Number(m[2]);
      year = Number(m[3]);
      hour = Number(m[4] || 0);
      minute = Number(m[5] || 0);
      second = Number(m[6] || 0);
      const mer = (m[7] || '').toUpperCase();
      if (mer === 'PM' && hour < 12) hour += 12;
      if (mer === 'AM' && hour === 12) hour = 0;
    } else {
      const fallbackMs = Date.parse(clean);
      if (Number.isFinite(fallbackMs)) {
        const d = new Date(fallbackMs);
        const iso = d.toISOString().slice(0, 10);
        return { orderDateIso: iso, orderTimestamp: fallbackMs };
      }
      return { orderDateIso: null, orderTimestamp: null };
    }
  }

  if (year < 1990 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return { orderDateIso: null, orderTimestamp: null };
  }
  const dt = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    return { orderDateIso: null, orderTimestamp: null };
  }
  const isoDate = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return { orderDateIso: isoDate, orderTimestamp: dt.getTime() };
}

/**
 * Mask sensitive transaction identifiers (Order Number, Gateway Ref No) by default.
 */
export function maskSensitiveIdentifier(value) {
  const clean = cleanPaymentText(value);
  if (!clean || clean === 'Not provided' || clean === '—' || clean === '-') return clean || '—';
  if (clean.length <= 4) return '••••';
  if (clean.length <= 8) return `${'•'.repeat(clean.length - 3)}${clean.slice(-3)}`;
  return `${clean.slice(0, 3)}••••${clean.slice(-4)}`;
}

function normYearKey(year) {
  const clean = cleanPaymentText(year).toLowerCase();
  const match = clean.match(/^(\d{4})\s*-\s*(\d{2}|\d{4})$/);
  if (!match) return clean;
  const end = match[2].length === 2 ? match[1].slice(0, 2) + match[2] : match[2];
  return `${match[1]}-${end}`;
}

export function listPaymentFilterOptions(records) {
  const years = new Set();
  const semesters = new Set();
  const gateways = new Set();
  const statuses = new Set();

  for (const r of records) {
    if (r.academicYear && r.academicYear !== 'Unknown') years.add(r.academicYear);
    if (r.semester && r.semester !== 'Unknown') semesters.add(r.semester);
    if (r.gatewayName && r.gatewayName !== 'Not specified') gateways.add(r.gatewayName);
    statuses.add(r.statusCategory);
  }

  return {
    availableYears: [...years].sort((a, b) => b.localeCompare(a)),
    availableSemesters: [...semesters].sort(
      (a, b) => (SEM_PRIORITY[b] ?? 0) - (SEM_PRIORITY[a] ?? 0) || a.localeCompare(b),
    ),
    availableGateways: [...gateways].sort((a, b) => a.localeCompare(b)),
    availableStatuses: [...statuses],
  };
}

/**
 * Prevent duplicate transactions using Order Number while preserving separate legitimate
 * payment attempts (which carry distinct order numbers).
 */
export function deduplicatePaymentTransactions(records) {
  const deduped = [];
  const seenOrders = new Set();
  let duplicateOrdersRemoved = 0;

  for (const record of records) {
    const cleanOrder = cleanPaymentText(record.orderNumber);
    const key = cleanOrder ? cleanOrder.toUpperCase() : '';
    if (key) {
      if (seenOrders.has(key)) {
        duplicateOrdersRemoved += 1;
        continue;
      }
      seenOrders.add(key);
    }
    deduped.push(record);
  }

  return { records: deduped, duplicateOrdersRemoved };
}

/**
 * Compute integer-minor-unit financial statistics separately by currency.
 * Includes strictly confirmed 'success' transactions in paid totals,
 * excludes abort/failed/pending/refunded/unknown from paid amounts,
 * and marks totals incomplete unless retrieval completed cleanly.
 */
export function computePaymentStats(records, preferredYear = '', isComplete = true) {
  const { availableYears } = listPaymentFilterOptions(records);
  const prefKey = normYearKey(preferredYear);
  const matchedPreferred = prefKey
    ? availableYears.find((y) => normYearKey(y) === prefKey) || ''
    : '';
  const currentAcademicYearLabel = matchedPreferred || availableYears[0] || '';
  const currentYearNorm = normYearKey(currentAcademicYearLabel);

  const byCurrency = new Map();
  const ensureCurrency = (curr) => {
    const code = normalizeCurrencyCode(curr);
    let bucket = byCurrency.get(code);
    if (!bucket) {
      bucket = {
        currency: code,
        totalPaidMinor: 0,
        currentAcademicYearPaidMinor: 0,
        refundedMinor: 0,
        successfulCount: 0,
        refundedCount: 0,
      };
      byCurrency.set(code, bucket);
    }
    return bucket;
  };

  let successfulCount = 0;
  let pendingCount = 0;
  let failedCount = 0;
  let abortedCount = 0;
  let refundedCount = 0;
  let unknownCount = 0;

  for (const tx of records) {
    const bucket = ensureCurrency(tx.currency);
    const hasAmount = typeof tx.amountMinor === 'number' && Number.isSafeInteger(tx.amountMinor);

    switch (tx.statusCategory) {
      case 'success':
        successfulCount += 1;
        bucket.successfulCount += 1;
        if (hasAmount) {
          bucket.totalPaidMinor += tx.amountMinor;
          if (currentYearNorm && normYearKey(tx.academicYear) === currentYearNorm) {
            bucket.currentAcademicYearPaidMinor += tx.amountMinor;
          }
        }
        break;
      case 'pending':
        pendingCount += 1;
        break;
      case 'failed':
        failedCount += 1;
        break;
      case 'abort':
        abortedCount += 1;
        break;
      case 'refunded':
        refundedCount += 1;
        bucket.refundedCount += 1;
        if (hasAmount) {
          bucket.refundedMinor += tx.amountMinor;
        }
        break;
      default:
        unknownCount += 1;
        break;
    }
  }

  const currencies = [...byCurrency.values()];
  if (!currencies.length) {
    currencies.push({
      currency: 'INR',
      totalPaidMinor: 0,
      currentAcademicYearPaidMinor: 0,
      refundedMinor: 0,
      successfulCount: 0,
      refundedCount: 0,
    });
  }

  const primary = currencies.find((c) => c.currency === 'INR') || currencies[0];

  return {
    isComplete: Boolean(isComplete),
    primaryCurrency: primary.currency,
    hasMultipleCurrencies: currencies.length > 1,
    currencies,
    totalPaidMinor: primary.totalPaidMinor,
    currentAcademicYearPaidMinor: primary.currentAcademicYearPaidMinor,
    refundedMinor: primary.refundedMinor,
    currentAcademicYearLabel,
    totalTransactions: records.length,
    successfulCount,
    pendingCount,
    failedCount,
    abortedCount,
    failedOrAbortedCount: failedCount + abortedCount,
    refundedCount,
    unknownCount,
  };
}

/**
 * Filter & sort the complete in-memory aggregated dataset without extra ERP requests.
 */
export function filterAndSortPayments(records, filters = {}) {
  const search = cleanPaymentText(filters.search).toLowerCase();
  const academicYear = filters.academicYear || 'all';
  const semester = filters.semester || 'all';
  const status = filters.status || 'all';
  const gateway = filters.gateway || 'all';
  const dateFrom = cleanPaymentText(filters.dateFrom);
  const dateTo = cleanPaymentText(filters.dateTo);
  const sortBy = filters.sortBy || 'newest';

  const filtered = records.filter((tx) => {
    if (search) {
      const hay = `${tx.orderNumber} ${tx.head} ${tx.subHead} ${tx.gatewayRefNo}`.toLowerCase();
      if (!hay.includes(search)) return false;
    }
    if (academicYear && academicYear !== 'all' && tx.academicYear !== academicYear) {
      return false;
    }
    if (semester && semester !== 'all' && tx.semester !== semester) {
      return false;
    }
    if (status && status !== 'all' && tx.statusCategory !== status) {
      return false;
    }
    if (gateway && gateway !== 'all' && tx.gatewayName !== gateway) {
      return false;
    }
    if (dateFrom) {
      if (!tx.orderDateIso || tx.orderDateIso < dateFrom) return false;
    }
    if (dateTo) {
      if (!tx.orderDateIso || tx.orderDateIso > dateTo) return false;
    }
    return true;
  });

  const sorted = [...filtered].sort((a, b) => {
    if (sortBy === 'oldest') {
      if (a.orderTimestamp !== null && b.orderTimestamp !== null && a.orderTimestamp !== b.orderTimestamp) {
        return a.orderTimestamp - b.orderTimestamp;
      }
      if (a.orderTimestamp !== null && b.orderTimestamp === null) return -1;
      if (a.orderTimestamp === null && b.orderTimestamp !== null) return 1;
      return b.id.localeCompare(a.id);
    }
    if (sortBy === 'highest') {
      const am = a.amountMinor ?? -1;
      const bm = b.amountMinor ?? -1;
      if (bm !== am) return bm - am;
    }
    if (sortBy === 'lowest') {
      const am = a.amountMinor ?? Number.MAX_SAFE_INTEGER;
      const bm = b.amountMinor ?? Number.MAX_SAFE_INTEGER;
      if (am !== bm) return am - bm;
    }
    // Default ('newest') and tie-breaker: latest transaction first
    if (a.orderTimestamp !== null && b.orderTimestamp !== null && a.orderTimestamp !== b.orderTimestamp) {
      return b.orderTimestamp - a.orderTimestamp;
    }
    if (a.orderTimestamp !== null && b.orderTimestamp === null) return -1;
    if (a.orderTimestamp === null && b.orderTimestamp !== null) return 1;
    return a.id.localeCompare(b.id);
  });

  return sorted;
}
