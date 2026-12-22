import { redirect } from 'next/navigation';
import { isFeatureFlagEnabled } from '../../../lib/server/cloud_v8.mjs';
import Home from '../../page';

export const dynamic = 'force-dynamic';

export default async function OutpassApplyHoursPage() {
  if (!(await isFeatureFlagEnabled('hostel_outpass'))) {
    redirect('/');
  }
  return <Home />;
}
