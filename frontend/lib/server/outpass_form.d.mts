import type { OutpassCapabilities, OutpassSubmissionRequest } from '../outpass_types';

export function readOutpassOptions(html: string, studentId: string):
  Pick<OutpassCapabilities, 'directSubmissionVerified' | 'directMultiDaySubmissionVerified' | 'departureTimes' | 'returnTimes'>;
export function bindStudentRequest(html: string, studentId: string, submission: OutpassSubmissionRequest): URLSearchParams | null;
