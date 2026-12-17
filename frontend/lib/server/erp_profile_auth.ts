import { NextRequest, NextResponse } from 'next/server';
import {
  clearERPState,
  fail,
  getERPState,
  setERPState,
  testingEnabled,
  upstream,
  type ERPState,
} from './erp';
import {
  buildSafeProfileDiagnostic,
  isAllowedProfileContentType,
  normalizeSafeContentType,
  profileStructureFingerprint,
  ProfileUpstreamError,
  type ProfileValidationReason,
} from './erp_profile';
import { classifyERPTransportError } from './erp_transport';

const FORBIDDEN_ID_PARAMS = ['studentId', 'universityId', 'id', 'userId'];

export const PROFILE_RESPONSE_HEADERS = {
  'Cache-Control': 'private, no-store',
  Vary: 'Cookie',
} as const;

export type AuthorizedProfileSession =
  | { ok: true; state: ERPState & { studentId: string } }
  | { ok: false; response: Response };

/**
 * Enforce server-verified ERP authentication and reject any query parameters
 * attempting to inspect another student's profile.
 */
export async function authorizeProfileRequest(
  request: NextRequest,
): Promise<AuthorizedProfileSession> {
  if (!testingEnabled) {
    return { ok: false, response: fail('Private ERP testing is unavailable', 503) };
  }
  for (const param of FORBIDDEN_ID_PARAMS) {
    if (request.nextUrl.searchParams.has(param)) {
      return {
        ok: false,
        response: fail('Arbitrary student identifiers are not permitted', 400),
      };
    }
  }
  const state = await getERPState();
  if (!state || state.phase !== 'authenticated' || !state.studentId) {
    return { ok: false, response: fail('ERP session expired', 401) };
  }
  return {
    ok: true,
    state: state as ERPState & { studentId: string },
  };
}

export function profileUnverifiedResponse(message: string, code = 'UPSTREAM_UNVERIFIED') {
  return NextResponse.json(
    {
      error: message,
      code,
      upstreamVerified: false,
    },
    { status: 502, headers: PROFILE_RESPONSE_HEADERS },
  );
}

/**
 * Fetch and verify a single-route authenticated profile HTML section without inventing
 * unverified endpoints or falling back to development mock fixtures.
 */
export async function fetchVerifiedProfileDocument<T>({
  state,
  path,
  sectionTag,
  unavailableMessage,
  parse,
}: {
  state: ERPState & { studentId: string };
  path: string;
  sectionTag: 'overview' | 'discipline';
  unavailableMessage: string;
  parse: (html: string, studentId: string) => T | Promise<T>;
}): Promise<{ ok: true; data: T } | { ok: false; response: NextResponse }> {
  let fetchedHtml = '';
  let lastStatus = 0;
  let lastContentType = 'unknown';
  let headerContentLength = 0;

  const logSafeDiagnostic = (
    validationFailureReason: ProfileValidationReason,
    code: string,
    overrideStatus?: number,
  ) => {
    const responseSize = fetchedHtml ? fetchedHtml.length : headerContentLength;
    const structure =
      fetchedHtml && fetchedHtml.length > 0
        ? profileStructureFingerprint(fetchedHtml)
        : undefined;
    const diag = buildSafeProfileDiagnostic({
      section: sectionTag,
      httpStatus: overrideStatus ?? lastStatus,
      contentType: lastContentType,
      responseSize,
      validationFailureReason,
      code,
      structure,
    });
    console.warn(`[profile/${sectionTag}]`, JSON.stringify(diag));
  };

  try {
    const response = await upstream(path, state);
    lastStatus = response.status;
    lastContentType = normalizeSafeContentType(response.headers.get('content-type'));
    const rawLen = Number(response.headers.get('content-length') || '0');
    headerContentLength = Number.isFinite(rawLen) && rawLen > 0 ? Math.floor(rawLen) : 0;

    if (response.status >= 300 && response.status < 400) {
      const location = (response.headers.get('location') || '').toLowerCase();
      if (location.includes('site/login') || location.includes('login')) {
        throw new ProfileUpstreamError(
          'Your ERP session has expired. Please sign in again.',
          'UPSTREAM_LOGIN',
          'PRF_LOGIN_PAGE',
          'HTTP_REDIRECT_TO_LOGIN',
        );
      }
      logSafeDiagnostic('HTTP_REDIRECT', 'PRF_REDIRECT');
      await setERPState(state);
      return {
        ok: false,
        response: profileUnverifiedResponse(unavailableMessage, 'PRF_REDIRECT'),
      };
    }
    if (response.status === 401) {
      throw new ProfileUpstreamError(
        'Your ERP session has expired. Please sign in again.',
        'UPSTREAM_LOGIN',
        'PRF_LOGIN_PAGE',
        'HTTP_401',
      );
    }
    if (response.status === 403) {
      logSafeDiagnostic('HTTP_403', 'PRF_HTTP_403');
      await setERPState(state);
      return {
        ok: false,
        response: profileUnverifiedResponse(
          `${unavailableMessage} Upstream ERP denied access (HTTP 403).`,
          'PRF_HTTP_403',
        ),
      };
    }
    if (response.status !== 200) {
      logSafeDiagnostic('HTTP_STATUS_ERROR', 'PRF_HTTP_ERROR');
      await setERPState(state);
      return {
        ok: false,
        response: profileUnverifiedResponse(
          `${unavailableMessage} (HTTP ${response.status})`,
          'PRF_HTTP_ERROR',
        ),
      };
    }

    fetchedHtml = await response.text();
    if (!isAllowedProfileContentType(lastContentType)) {
      throw new ProfileUpstreamError(
        'ERP returned an unexpected non-HTML content type for student profile.',
        'UPSTREAM_INVALID',
        'PRF_UNEXPECTED_CONTENT_TYPE',
        'UNEXPECTED_CONTENT_TYPE',
      );
    }
    const data = await parse(fetchedHtml, state.studentId);
    await setERPState(state);
    return { ok: true, data };
  } catch (err) {
    if (err instanceof ProfileUpstreamError) {
      if (err.code === 'UPSTREAM_LOGIN') {
        logSafeDiagnostic(err.validationReason || 'LOGIN_PAGE_DETECTED', 'UPSTREAM_LOGIN');
        await clearERPState();
        return {
          ok: false,
          response: NextResponse.json(
            {
              error: 'Your ERP session has expired. Please sign in again.',
              code: 'UPSTREAM_LOGIN',
              upstreamVerified: false,
            },
            { status: 401, headers: PROFILE_RESPONSE_HEADERS },
          ),
        };
      }
      if (err.code === 'UPSTREAM_ACCOUNT_MISMATCH') {
        logSafeDiagnostic('ACCOUNT_MISMATCH', 'UPSTREAM_ACCOUNT_MISMATCH');
        await clearERPState();
        return {
          ok: false,
          response: NextResponse.json(
            {
              error: 'Profile response belongs to another ERP account.',
              code: 'UPSTREAM_ACCOUNT_MISMATCH',
              upstreamVerified: false,
            },
            { status: 502, headers: PROFILE_RESPONSE_HEADERS },
          ),
        };
      }
      await setERPState(state);
      const code =
        err.diagnosticCode ||
        (lastStatus === 403 ? 'PRF_HTTP_403' : err.code);
      const reason: ProfileValidationReason =
        err.validationReason ||
        (code === 'PRF_FORBIDDEN'
          ? 'FORBIDDEN_HTML'
          : code === 'PRF_CSRF'
            ? 'CSRF_ERROR'
            : 'UPSTREAM_VALIDATION_ERROR');
      logSafeDiagnostic(reason, code);
      return {
        ok: false,
        response: profileUnverifiedResponse(err.message || unavailableMessage, code),
      };
    }

    await setERPState(state);
    const kind = classifyERPTransportError(err);
    const code = kind === 'timeout' ? 'PRF_TIMEOUT' : 'PRF_UPSTREAM_ERROR';
    logSafeDiagnostic(kind === 'timeout' ? 'REQUEST_TIMEOUT' : 'TRANSPORT_ERROR', code, 0);
    const message =
      kind === 'timeout'
        ? `${unavailableMessage} KL ERP request timed out.`
        : `${unavailableMessage} Could not reach KL ERP.`;
    return {
      ok: false,
      response: profileUnverifiedResponse(message, code),
    };
  }
}
