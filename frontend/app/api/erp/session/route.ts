import { NextResponse } from 'next/server';
import { getERPState, testingEnabled, fail } from '../../../../lib/server/erp';
import { beginObservedRequest, recordRequestLatency } from '../../../../lib/server/observability';

export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET() {
  const start = performance.now();
  const done = beginObservedRequest();
  try {
    if(!testingEnabled) return fail('Private ERP testing is unavailable',503);
    const state=await getERPState();
    if(!state || state.phase!=='authenticated') return NextResponse.json({active:false},{headers:{'Cache-Control':'no-store'}});
    return NextResponse.json({active:true,studentId:state.studentId,csrfToken:state.csrf},{headers:{'Cache-Control':'no-store'}});
  } finally {
    recordRequestLatency(performance.now() - start);
    done();
  }
}
