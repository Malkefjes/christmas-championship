import { useEffect, useState } from 'react';

interface MediaCardProps {
  mediaUrl: string | null;
  fallbackIcon?: string;
  fallbackSubtitle?: string;
  alt: string;
  className?: string;
}

export function MediaCard({
  mediaUrl,
  fallbackIcon = '✨',
  fallbackSubtitle,
  alt,
  className = '',
}: MediaCardProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [mediaUrl]);

  const showImg = Boolean(mediaUrl) && !failed;

  return (
    <div
      className={`relative overflow-hidden rounded-2xl border border-[#f0c46c]/25 bg-gradient-to-br from-[#123328] via-[#0a1f18] to-[#06110e] ${className}`}
    >
      {showImg ? (
        <img
          src={mediaUrl!}
          alt={alt}
          onError={() => setFailed(true)}
          className="h-full w-full object-cover transition-transform duration-700"
        />
      ) : (
        <div className="flex h-full w-full flex-col items-center justify-center gap-3 p-6 text-center">
          <div className="text-6xl drop-shadow-lg">{fallbackIcon}</div>
          {fallbackSubtitle && (
            <div className="font-display text-lg font-semibold tracking-wide text-[#f0c46c]/90">
              {fallbackSubtitle}
            </div>
          )}
        </div>
      )}
      <div className="pointer-events-none absolute inset-0 ring-1 ring-inset ring-white/10" />
    </div>
  );
}
