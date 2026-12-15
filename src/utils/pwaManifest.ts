export interface ManifestBrandingInput {
  appName?: string;
  tagline?: string;
  logoUrl?: string;
  updatedAt?: string;
  iconVersion?: string;
}

export interface WebAppManifest {
  id: string;
  name: string;
  short_name: string;
  description: string;
  theme_color: string;
  background_color: string;
  display: 'standalone';
  orientation: 'any';
  start_url: string;
  scope: string;
  categories: string[];
  icons: Array<{
    src: string;
    sizes: string;
    type: string;
    purpose: 'any' | 'maskable';
  }>;
  shortcuts: Array<{
    name: string;
    short_name: string;
    description: string;
    url: string;
    icons: Array<{ src: string; sizes: string; type: string }>;
  }>;
}

/**
 * Deterministic short version hash (FNV-1a 32-bit hex) so Chrome/Android WebAPK
 * immediately detects when the website logo or manifest branding changes.
 */
export function computeBrandingVersion(logoUrl?: string, updatedAt?: string): string {
  const input = `${(logoUrl || '').trim()}|${(updatedAt || '').trim()}`;
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function isCustomUploadedLogo(logoUrl?: string): boolean {
  const trimmed = (logoUrl || '').trim();
  if (!trimmed) return false;
  if (
    trimmed === '/icon.svg' ||
    trimmed.startsWith('/icon.svg?') ||
    trimmed === '/assets/aistudio/IMG-20261215-WA0004_7b6b78b6.jpg'
  ) {
    return false;
  }
  return true;
}

/**
 * Strictly validates whether a remote logoUrl is safe for server-side fetching
 * (prevents SSRF by allowing ONLY Firebase Storage URLs belonging to this project's bucket).
 */
export function isAllowedFirebaseStorageLogoUrl(
  logoUrl: string,
  storageBucket: string,
): boolean {
  if (!logoUrl || !storageBucket) return false;
  try {
    const parsed = new URL(logoUrl);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.hostname !== 'firebasestorage.googleapis.com') return false;
    const expectedPrefix = `/v0/b/${storageBucket}/o/`;
    return parsed.pathname.startsWith(expectedPrefix);
  } catch {
    return false;
  }
}

/**
 * Strictly validates whether a local `/uploads/branding/...` logo path is safe
 * (prevents path traversal or escaping the branding uploads directory).
 */
export function isAllowedLocalBrandingUploadPath(logoUrl: string): boolean {
  if (!logoUrl) return false;
  return /^\/uploads\/branding\/[a-zA-Z0-9_-]+\.(?:png|jpg|jpeg|webp)$/i.test(logoUrl.trim());
}

/**
 * Builds the dynamic Web App Manifest with cache-busted PWA icon URLs (192x192, 512x512, maskable 512x512).
 * Guarantees short_name <= 12 chars so Android home screen labels never truncate.
 */
export function buildDynamicWebManifest(input: ManifestBrandingInput): WebAppManifest {
  const rawName = (input.appName || 'DCPL').trim();
  const safeName = rawName.slice(0, 45) || 'DCPL';
  const shortName = safeName.length <= 12 ? safeName : 'DCPL';
  const description =
    (input.tagline || '').trim().slice(0, 160) || 'DCPL Cricket Tournament Management';
  const version = (input.iconVersion || computeBrandingVersion(input.logoUrl, input.updatedAt)).replace(
    /[^a-zA-Z0-9_-]/g,
    '',
  );
  const qs = version ? `?v=${version}` : '';

  return {
    id: '/',
    name: safeName,
    short_name: shortName,
    description,
    theme_color: '#070B18',
    background_color: '#070B18',
    display: 'standalone',
    orientation: 'any',
    start_url: '/',
    scope: '/',
    categories: ['sports', 'entertainment'],
    icons: [
      {
        src: `/pwa-192x192.png${qs}`,
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: `/pwa-512x512.png${qs}`,
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: `/pwa-maskable-512x512.png${qs}`,
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
    shortcuts: [
      {
        name: 'Matches',
        short_name: 'Matches',
        description: 'View match schedules and official results',
        url: '/?view=matches',
        icons: [{ src: `/pwa-192x192.png${qs}`, sizes: '192x192', type: 'image/png' }],
      },
      {
        name: 'Teams',
        short_name: 'Teams',
        description: 'Browse DCPL teams and season records',
        url: '/?view=teams',
        icons: [{ src: `/pwa-192x192.png${qs}`, sizes: '192x192', type: 'image/png' }],
      },
      {
        name: 'Points Table',
        short_name: 'Points',
        description: 'Check standings, NRR, and playoff bracket',
        url: '/?view=points',
        icons: [{ src: `/pwa-192x192.png${qs}`, sizes: '192x192', type: 'image/png' }],
      },
    ],
  };
}
