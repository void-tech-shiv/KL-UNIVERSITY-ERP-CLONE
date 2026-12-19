import { redirect } from 'next/navigation';
import { HOSTEL_OUTPASS_ENABLED } from '../../../lib/feature_flags.mjs';
import Home from '../../page';

export default function OutpassHistoryPage() {
  if (!HOSTEL_OUTPASS_ENABLED) {
    redirect('/');
  }
  return <Home />;
}
