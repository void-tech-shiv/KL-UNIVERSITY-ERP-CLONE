'use client';

import { useEffect, useState } from 'react';
import { profileInitials } from '../../lib/profile_helpers';

export function AvatarMedia({
  photoUrl,
  displayName,
  universityId,
  alt,
  imgClassName = 'at-avatar-img',
  fallbackClassName = 'at-profile-avatar-fallback',
}: {
  photoUrl?: string | null;
  displayName: string | null | undefined;
  universityId: string;
  alt: string;
  imgClassName?: string;
  fallbackClassName?: string;
}) {
  const [imageFailed, setImageFailed] = useState(false);

  useEffect(() => {
    setImageFailed(false);
  }, [photoUrl]);

  const initials = profileInitials(displayName, universityId);
  const showPhoto = Boolean(photoUrl) && !imageFailed;

  if (showPhoto) {
    return (
      <img
        src={photoUrl!}
        alt={alt}
        className={imgClassName}
        onError={() => setImageFailed(true)}
      />
    );
  }

  return (
    <span className={fallbackClassName} aria-hidden="true">
      {initials}
    </span>
  );
}

export function ProfileAvatar({
  photoUrl,
  fullName,
  universityId,
}: {
  photoUrl: string | null;
  fullName: string | null;
  universityId: string;
}) {
  return (
    <div className="at-profile-avatar" aria-label={fullName ? `${fullName} avatar` : 'Student avatar'}>
      <AvatarMedia
        photoUrl={photoUrl}
        displayName={fullName}
        universityId={universityId}
        alt={fullName ? `${fullName} profile photo` : 'Student profile photo'}
      />
    </div>
  );
}
