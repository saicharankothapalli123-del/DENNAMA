import { ref, uploadBytes } from 'firebase/storage';
import { auth, storage } from '../lib/firebase';
import { computeBrandingVersion, isCustomUploadedLogo } from './pwaManifest';

export interface GeneratedPwaIconSet {
  icon192DataUrl: string;
  icon512DataUrl: string;
  maskable512DataUrl: string;
  appleTouch180DataUrl: string;
  icon192Blob: Blob;
  icon512Blob: Blob;
  maskable512Blob: Blob;
  appleTouch180Blob: Blob;
}

const APP_BG_HEX = '#070B18';

function renderSquarePng(
  img: HTMLImageElement,
  size: number,
  paddingFraction: number,
  fillBackground: boolean,
): Promise<{ dataUrl: string; blob: Blob }> {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return Promise.reject(new Error('Canvas 2D context unavailable for icon generation.'));
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  if (fillBackground) {
    ctx.fillStyle = APP_BG_HEX;
    ctx.fillRect(0, 0, size, size);
  } else {
    ctx.clearRect(0, 0, size, size);
  }

  const maxBox = size * (1 - paddingFraction * 2);
  const scale = Math.min(maxBox / img.width, maxBox / img.height);
  const drawW = Math.max(1, Math.round(img.width * scale));
  const drawH = Math.max(1, Math.round(img.height * scale));
  const dx = Math.round((size - drawW) / 2);
  const dy = Math.round((size - drawH) / 2);

  ctx.drawImage(img, dx, dy, drawW, drawH);

  const dataUrl = canvas.toDataURL('image/png');
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) reject(new Error('Failed to encode PNG icon.'));
        else resolve({ dataUrl, blob });
      },
      'image/png',
    );
  });
}

/**
 * Generates exact 192x192, 512x512, 512x512 maskable (with safe-zone padding),
 * and 180x180 Apple Touch Icon PNGs from the admin's uploaded logo without altering the logo design.
 */
export async function generatePwaIconsFromFile(file: File): Promise<GeneratedPwaIconSet> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Unable to decode logo image for PWA icon generation.'));
      el.src = objectUrl;
    });

    const [icon192, icon512, maskable512, apple180] = await Promise.all([
      renderSquarePng(img, 192, 0.04, true),
      renderSquarePng(img, 512, 0.04, true),
      // Maskable icons require >= 10% safe-zone inset so Android circular/squircle masks never clip the logo
      renderSquarePng(img, 512, 0.14, true),
      renderSquarePng(img, 180, 0.06, true),
    ]);

    return {
      icon192DataUrl: icon192.dataUrl,
      icon512DataUrl: icon512.dataUrl,
      maskable512DataUrl: maskable512.dataUrl,
      appleTouch180DataUrl: apple180.dataUrl,
      icon192Blob: icon192.blob,
      icon512Blob: icon512.blob,
      maskable512Blob: maskable512.blob,
      appleTouch180Blob: apple180.blob,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Publishes the generated PNG icon set to both Firebase Storage (persistent across server restarts)
 * and the authenticated Express server (/api/branding/pwa-icons) so /manifest.webmanifest and all
 * icon endpoints serve the new logo immediately.
 */
export async function syncPwaIconsToCloudAndServer(
  file: File,
  logoUrl: string,
): Promise<void> {
  const icons = await generatePwaIconsFromFile(file);

  // 1. Best-effort persistent upload to Firebase Storage under branding/pwa-*
  const storageUploads: Array<[string, Blob]> = [
    ['branding/pwa-192x192.png', icons.icon192Blob],
    ['branding/pwa-512x512.png', icons.icon512Blob],
    ['branding/pwa-maskable-512x512.png', icons.maskable512Blob],
    ['branding/apple-touch-icon.png', icons.appleTouch180Blob],
  ];

  await Promise.allSettled(
    storageUploads.map(([storagePath, blob]) =>
      uploadBytes(ref(storage, storagePath), blob, {
        contentType: 'image/png',
        cacheControl: 'public, max-age=0, must-revalidate',
      }),
    ),
  );

  // 2. Sync to Express server so /pwa-192x192.png, /pwa-512x512.png, /pwa-maskable-512x512.png,
  // /apple-touch-icon.png, and /manifest.webmanifest serve the exact updated PNG icons immediately.
  const idToken = await auth.currentUser?.getIdToken();
  if (idToken) {
    await fetch('/api/branding/pwa-icons', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        logoUrl,
        icon192: icons.icon192DataUrl,
        icon512: icons.icon512DataUrl,
        maskable512: icons.maskable512DataUrl,
        appleTouch180: icons.appleTouch180DataUrl,
      }),
    }).catch(() => {});
  }

  await purgeBrowserBrandingCaches();
}

/**
 * Resets server-cached custom PWA icons when admin restores the default DCPL logo or removes the logo.
 */
export async function resetPwaIconsOnServer(): Promise<void> {
  const idToken = await auth.currentUser?.getIdToken();
  if (idToken) {
    await fetch('/api/branding/pwa-icons', {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${idToken}` },
    }).catch(() => {});
  }
  await purgeBrowserBrandingCaches();
}

/**
 * Safely deletes ONLY cached branding/icon/manifest entries in browser Cache Storage.
 * Never touches Firebase IndexedDB or production tournament data.
 */
export async function purgeBrowserBrandingCaches(): Promise<void> {
  if (typeof window === 'undefined' || !('caches' in window)) return;
  try {
    const cacheNames = await window.caches.keys();
    await Promise.all(
      cacheNames.map(async (name) => {
        if (
          name.includes('branding') ||
          name.includes('firebase-media') ||
          name.includes('media')
        ) {
          await window.caches.delete(name);
          return;
        }
        const cache = await window.caches.open(name);
        const requests = await cache.keys();
        await Promise.all(
          requests
            .filter((req) =>
              /\/(?:pwa-|apple-touch-icon|icon\.svg|favicon\.ico|manifest\.(?:webmanifest|json)|uploads\/branding\/)/i.test(
                req.url,
              ),
            )
            .map((req) => cache.delete(req)),
        );
      }),
    );
  } catch {
    // Non-fatal in private browsing contexts
  }
}

/**
 * Synchronizes every browser icon link (<link rel="icon">, shortcut icon, apple-touch-icon)
 * and the <link rel="manifest"> URL with a cache-busting version query whenever branding updates.
 */
export function syncDocumentIconsAndManifest(logoUrl?: string, updatedAt?: string): void {
  if (typeof document === 'undefined') return;
  const customLogo = isCustomUploadedLogo(logoUrl);
  const version = computeBrandingVersion(logoUrl, updatedAt);
  const qs = customLogo ? `?v=${version}` : '';

  // 1. Standard favicon & shortcut icon (always use PNG derived from active DCPL logo)
  const iconLinks = document.querySelectorAll<HTMLLinkElement>("link[rel='icon'], link[rel='shortcut icon']");
  const desiredIconHref = `/pwa-192x192.png${qs}`;
  if (iconLinks.length > 0) {
    iconLinks.forEach((link) => {
      if (link.getAttribute('href') !== desiredIconHref) {
        link.type = 'image/png';
        link.href = desiredIconHref;
      }
    });
  } else {
    const link = document.createElement('link');
    link.rel = 'icon';
    link.type = 'image/png';
    link.href = desiredIconHref;
    document.head.appendChild(link);
  }

  // 2. Apple Touch Icon (iOS Home Screen)
  let appleIcon = document.querySelector<HTMLLinkElement>("link[rel='apple-touch-icon']");
  if (!appleIcon) {
    appleIcon = document.createElement('link');
    appleIcon.rel = 'apple-touch-icon';
    document.head.appendChild(appleIcon);
  }
  const desiredAppleHref = `/apple-touch-icon.png${qs}`;
  if (appleIcon.getAttribute('href') !== desiredAppleHref) {
    appleIcon.href = desiredAppleHref;
  }

  // 3. Web App Manifest: keep URL stable (/manifest.webmanifest) for default branding so Chrome
  // does not cancel & re-run WebAPK installability checks right when the user clicks Install.
  let manifestLink = document.querySelector<HTMLLinkElement>("link[rel='manifest']");
  if (!manifestLink) {
    manifestLink = document.createElement('link');
    manifestLink.rel = 'manifest';
    document.head.appendChild(manifestLink);
  }
  const desiredManifestHref = `/manifest.webmanifest${qs}`;
  if (manifestLink.getAttribute('href') !== desiredManifestHref) {
    manifestLink.setAttribute('href', desiredManifestHref);
  }
}
