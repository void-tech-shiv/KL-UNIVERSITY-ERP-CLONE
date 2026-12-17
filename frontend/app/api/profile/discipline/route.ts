import { NextRequest, NextResponse } from 'next/server';
import { DISCIPLINE_PATH, parseDisciplineHtml } from '../../../../lib/server/erp_profile';
import {
  authorizeProfileRequest,
  fetchVerifiedProfileDocument,
  PROFILE_RESPONSE_HEADERS,
} from '../../../../lib/server/erp_profile_auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Authenticated student's disciplinary records from `studentdisciplineinfo/tab_index_personal`. */
export async function GET(request: NextRequest) {
  const auth = await authorizeProfileRequest(request);
  if (!auth.ok) return auth.response;
  const { state } = auth;

  const result = await fetchVerifiedProfileDocument({
    state,
    path: DISCIPLINE_PATH,
    sectionTag: 'discipline',
    unavailableMessage: 'Unable to load disciplinary records.',
    parse: (html, studentId) => parseDisciplineHtml(html, studentId),
  });

  if (!result.ok) return result.response;

  return NextResponse.json(
    { source: 'erp', upstreamVerified: true, ...result.data },
    { headers: PROFILE_RESPONSE_HEADERS },
  );
}
