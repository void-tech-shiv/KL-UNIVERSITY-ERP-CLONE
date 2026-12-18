import { NextRequest, NextResponse } from 'next/server';
import { upstream } from '../../../lib/server/erp';
import { withObservedRequest } from '../../../lib/server/observability';
import {
  parseProfileOverviewHtml,
  PROFILE_PATH,
  sanitizeProfileImageDataUri,
} from '../../../lib/server/erp_profile';
import {
  authorizeProfileRequest,
  fetchVerifiedProfileDocument,
  PROFILE_RESPONSE_HEADERS,
} from '../../../lib/server/erp_profile_auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Authenticated student's profile overview (no client-chosen student IDs, no mock fallback, no logs). */
export async function GET(request: NextRequest) {
  return withObservedRequest(async () => {
  const auth = await authorizeProfileRequest(request);
  if (!auth.ok) return auth.response;
  const { state } = auth;

  const result = await fetchVerifiedProfileDocument({
    state,
    path: PROFILE_PATH,
    sectionTag: 'overview',
    unavailableMessage: 'Unable to load personal information.',
    parse: async (html, studentId) => {
      const parsed = parseProfileOverviewHtml(html, studentId);
      if (parsed.photoPath && !parsed.profile.photoUrl) {
        try {
          const imgRes = await upstream(parsed.photoPath, state);
          if (imgRes.status === 200) {
            const mime = imgRes.headers.get('content-type') || '';
            const bytes = new Uint8Array(await imgRes.arrayBuffer());
            parsed.profile.photoUrl = sanitizeProfileImageDataUri(mime, bytes);
          }
        } catch {
          parsed.profile.photoUrl = null;
        }
      }
      return parsed.profile;
    },
  });

  if (!result.ok) return result.response;

  return NextResponse.json(
    { source: 'erp', upstreamVerified: true, profile: result.data },
    { headers: PROFILE_RESPONSE_HEADERS },
  );
  });
}
