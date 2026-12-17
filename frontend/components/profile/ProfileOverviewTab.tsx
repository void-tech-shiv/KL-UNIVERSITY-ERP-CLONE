'use client';

import {
  AlertCircle, CalendarCheck2, CalendarDays, IdCard, Mail, RefreshCw, ShieldCheck, UserRound,
} from 'lucide-react';
import { normalizeProfileFieldValue } from '../../lib/profile_helpers';
import type { ProfileResponse } from '../../lib/profile_types';
import { EmptyState } from '../EmptyState';
import { LoadingSkeleton } from '../LoadingSkeleton';
import { ProfileAvatar } from './ProfileAvatar';

function fieldText(value: string | null | undefined, fallback = 'Not provided'): string {
  const clean = normalizeProfileFieldValue(value);
  return clean || fallback;
}

function describeOverviewError(code?: string): string {
  switch (code) {
    case '401':
    case 'UPSTREAM_LOGIN':
    case 'PRF_LOGIN_PAGE':
      return 'Session Expired';
    case '503':
    case 'ERP_PRIVATE_DISABLED':
      return 'Integration Unavailable';
    case 'PRF_TIMEOUT':
      return 'Request Timed Out';
    case 'PRF_FORBIDDEN':
    case 'PRF_HTTP_403':
      return 'Access Denied';
    case 'UPSTREAM_ACCOUNT_MISMATCH':
      return 'Session Mismatch';
    default:
      return 'Profile Unavailable';
  }
}

export function ProfileOverviewTab({
  data,
  loading,
  error,
  errorCode,
  onRetry,
}: {
  data: ProfileResponse | null;
  loading: boolean;
  error: string;
  errorCode?: string;
  onRetry: () => void;
}) {
  if (loading && !data) {
    return (
      <div className="at-profile-stack">
        <LoadingSkeleton rows={1} variant="list" label="Loading student profile header" />
        <LoadingSkeleton rows={4} variant="cards" label="Loading student profile fields" />
      </div>
    );
  }

  if (error && !data) {
    return (
      <EmptyState
        icon={<AlertCircle size={22} />}
        tag={describeOverviewError(errorCode)}
        title="Unable to load personal information."
        description={error}
        action={
          <button type="button" className="at-btn at-btn-primary at-btn-sm" onClick={onRetry}>
            <RefreshCw size={15} /> Retry
          </button>
        }
      />
    );
  }

  if (!data) {
    return null;
  }

  const { profile } = data;
  const cleanFullName = normalizeProfileFieldValue(profile.fullName);
  const cleanEmail = normalizeProfileFieldValue(profile.email);
  const cleanDob = normalizeProfileFieldValue(profile.dateOfBirth);
  const cleanAdmission = normalizeProfileFieldValue(profile.admissionDate);

  const infoItems = [
    {
      label: 'Full Name',
      value: fieldText(cleanFullName),
      missing: !cleanFullName,
      icon: UserRound,
      tone: 'mint' as const,
    },
    {
      label: 'University ID',
      value: fieldText(profile.universityId),
      missing: !profile.universityId,
      icon: IdCard,
      tone: 'sky' as const,
    },
    {
      label: 'Email Address',
      value: fieldText(cleanEmail),
      missing: !cleanEmail,
      icon: Mail,
      tone: 'lavender' as const,
    },
    {
      label: 'Date of Birth',
      value: fieldText(cleanDob),
      missing: !cleanDob,
      icon: CalendarDays,
      tone: 'peach' as const,
    },
    {
      label: 'Admission Date',
      value: fieldText(cleanAdmission),
      missing: !cleanAdmission,
      icon: CalendarCheck2,
      tone: 'mint' as const,
    },
  ];

  return (
    <div className="at-profile-stack">
      <section className="at-card at-profile-hero-card">
        <div className="at-profile-hero-main">
          <ProfileAvatar
            photoUrl={profile.photoUrl}
            fullName={cleanFullName || null}
            universityId={profile.universityId}
          />
          <div className="at-profile-hero-meta">
            <div className="at-profile-badges">
              <span className="at-pill at-pill--sky">
                <ShieldCheck size={13} />{' '}
                {data.upstreamVerified ? 'Verified ERP Record' : 'Session Record'}
              </span>
            </div>
            <h2>{fieldText(cleanFullName, 'Student Profile')}</h2>
            <p className="at-profile-id-line">
              University ID: <strong>{profile.universityId}</strong>
            </p>
            {cleanEmail && <p className="at-profile-email-line">{cleanEmail}</p>}
          </div>
        </div>
      </section>

      <section className="at-profile-info-grid" aria-label="Personal Information">
        {infoItems.map((item) => {
          const Icon = item.icon;
          return (
            <article key={item.label} className="at-card at-profile-info-card">
              <div className={'at-profile-info-icon at-stat-icon--' + item.tone}>
                <Icon size={18} aria-hidden="true" />
              </div>
              <div className="at-profile-info-body">
                <span>{item.label}</span>
                <strong className={item.missing ? 'is-muted' : ''}>{item.value}</strong>
              </div>
            </article>
          );
        })}
      </section>
    </div>
  );
}
