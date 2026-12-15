import React, { useEffect, useState } from 'react';

export const DEFAULT_DCPL_LOGO = '/assets/aistudio/IMG-20261215-WA0004_7b6b78b6.jpg';

/**
 * Resolves the active global DCPL logo URL.
 * Always falls back to the permanent official DCPL logo asset if unset or still pointing to legacy /icon.svg.
 */
export function resolveGlobalLogoSrc(logoUrl?: string): string {
  const trimmed = (logoUrl || '').trim();
  if (!trimmed || trimmed === '/icon.svg' || trimmed.startsWith('/icon.svg?')) {
    return DEFAULT_DCPL_LOGO;
  }
  return trimmed;
}

interface GlobalDcplLogoProps {
  logoUrl?: string;
  alt?: string;
  className?: string;
  imgClassName?: string;
}

export const GlobalDcplLogo: React.FC<GlobalDcplLogoProps> = ({
  logoUrl,
  alt = 'DCPL Logo',
  className = 'w-10 h-10 rounded-xl overflow-hidden bg-[#070B18] border border-sky-400/30 shrink-0',
  imgClassName = 'w-full h-full object-cover',
}) => {
  const resolved = resolveGlobalLogoSrc(logoUrl);
  const [src, setSrc] = useState<string>(resolved);

  useEffect(() => {
    setSrc(resolved);
  }, [resolved]);

  return (
    <div className={className}>
      <img
        src={src}
        alt={alt}
        referrerPolicy="no-referrer"
        onError={() => {
          if (src !== DEFAULT_DCPL_LOGO) {
            setSrc(DEFAULT_DCPL_LOGO);
          }
        }}
        className={imgClassName}
      />
    </div>
  );
};
