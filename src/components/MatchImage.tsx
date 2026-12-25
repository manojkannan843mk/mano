import { useState } from 'react';
import { Trophy } from 'lucide-react';

interface MatchImageProps {
  src: string;
  alt: string;
  className?: string;
  fallbackLabel?: string;
}

export function MatchImage({
  src,
  alt,
  className = 'w-full h-full object-cover',
  fallbackLabel,
}: MatchImageProps) {
  const [failed, setFailed] = useState(false);

  if (failed || !src) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-gradient-to-br from-[#0F1C30] via-[#132946] to-[#0B3325] text-slate-300 ${className}`}
        role="img"
        aria-label={alt}
      >
        <Trophy className="w-8 h-8 text-emerald-400/80 mb-2" aria-hidden="true" />
        {fallbackLabel && (
          <span className="text-xs font-medium tracking-wide text-slate-300">{fallbackLabel}</span>
        )}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}
