'use client';

import { useEffect, useState } from 'react';
import { memo } from 'react';
import { profileInitials } from '../../lib/profile_helpers';

const MAX_DECODED_AVATARS = 8;
const decodedAvatarCache = new Map<string, Promise<void>>();

export function clearDecodedAvatarCache(): void {
  decodedAvatarCache.clear();
}

function warmAvatarDecode(photoUrl: string): void {
  if (typeof window === 'undefined' || !photoUrl) return;
  if (decodedAvatarCache.has(photoUrl)) return;
  if (decodedAvatarCache.size >= MAX_DECODED_AVATARS) {
    const oldest = decodedAvatarCache.keys().next().value;
    if (oldest !== undefined) decodedAvatarCache.delete(oldest);
  }
  if (typeof Image === 'undefined') return;
  const img = new Image();
  img.decoding = 'async';
  img.src = photoUrl;
  const p = typeof img.decode === 'function' ? img.decode().catch(() => undefined) : Promise.resolve();
  decodedAvatarCache.set(photoUrl, p);
}

export const AvatarMedia = memo(function AvatarMedia({
  photoUrl,
  displayName,
  universityId,
  alt,
  imgClassName = 'at-avatar-img',
  fallbackClassName = 'at-profile-avatar-fallback',
  eager = true,
}: {
  photoUrl?: string | null;
  displayName: string | null | undefined;
  universityId: string;
  alt: string;
  imgClassName?: string;
  fallbackClassName?: string;
  eager?: boolean;
}) {
  const [imageFailed, setImageFailed] = useState(false);

  useEffect(() => {
    setImageFailed(false);
    if (photoUrl) {
      warmAvatarDecode(photoUrl);
    }
  }, [photoUrl]);

  const initials = profileInitials(displayName, universityId);
  const showPhoto = Boolean(photoUrl) && !imageFailed;

  if (showPhoto) {
    return (
      <img
        src={photoUrl!}
        alt={alt}
        className={imgClassName}
        decoding="async"
        loading={eager ? 'eager' : 'lazy'}
        onError={() => setImageFailed(true)}
      />
    );
  }

  return (
    <span className={fallbackClassName} aria-hidden="true">
      {initials}
    </span>
  );
});

export const ProfileAvatar = memo(function ProfileAvatar({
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
});
