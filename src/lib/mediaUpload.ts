import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import {
  BACKGROUND_MAX_BYTES,
  LOGO_MAX_BYTES,
  validateImageUpload,
} from '../utils/cricketEngine';
import { auth, storage } from './firebase';

export interface CompressedImageResult {
  blob: Blob;
  dataUrl: string;
  width: number;
  height: number;
  mime: 'image/png' | 'image/jpeg' | 'image/webp';
}

/**
 * Validates (PNG/JPG/JPEG/WebP + byte limit) and compresses an uploaded image file client-side.
 * Preserves PNG and WebP transparency for website logos.
 */
export async function compressImageFile(
  file: File,
  maxWidth: number,
  maxHeight: number,
  quality = 0.84,
  maxBytes: number = BACKGROUND_MAX_BYTES,
  label = 'Image',
): Promise<CompressedImageResult> {
  const validation = validateImageUpload(
    { name: file.name, type: file.type, size: file.size },
    maxBytes,
    label,
  );
  if (!validation.valid) {
    throw new Error(validation.error || 'Invalid image file.');
  }

  const bitmapUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Unable to decode image file. Please select a valid PNG, JPG, JPEG, or WebP image.'));
      el.src = bitmapUrl;
    });

    const ratio = Math.min(1, maxWidth / img.width, maxHeight / img.height);
    const width = Math.max(1, Math.round(img.width * ratio));
    const height = Math.max(1, Math.round(img.height * ratio));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable.');
    ctx.drawImage(img, 0, 0, width, height);

    const mime: 'image/png' | 'image/jpeg' | 'image/webp' =
      file.type === 'image/png'
        ? 'image/png'
        : file.type === 'image/webp'
          ? 'image/webp'
          : 'image/jpeg';

    const dataUrl = canvas.toDataURL(mime, quality);
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Image compression failed.'))),
        mime,
        quality,
      );
    });

    if (blob.size > maxBytes) {
      throw new Error(`${label} is still larger than the maximum allowed size after optimization.`);
    }

    return { blob, dataUrl, width, height, mime };
  } finally {
    URL.revokeObjectURL(bitmapUrl);
  }
}

/**
 * Uploads validated & optimized image to Firebase Storage first; falls back to the authenticated
 * Express /api/media/upload endpoint only if Firebase Storage bucket rules are not yet published.
 */
export async function uploadTournamentImage(
  file: File,
  folder: 'backgrounds' | 'teams' | 'players' | 'announcements' | 'branding',
  slug: string,
): Promise<{ url: string; provider: 'firebase-storage' | 'server-uploads' }> {
  const isLogo = folder === 'branding';
  const maxWidth = isLogo ? 512 : folder === 'backgrounds' ? (slug.includes('mobile') ? 1080 : 1920) : 640;
  const maxHeight = isLogo ? 512 : folder === 'backgrounds' ? (slug.includes('mobile') ? 1920 : 1080) : 640;
  const maxBytes = isLogo ? LOGO_MAX_BYTES : BACKGROUND_MAX_BYTES;
  const label = isLogo ? 'Website logo' : 'Image';

  const compressed = await compressImageFile(file, maxWidth, maxHeight, 0.86, maxBytes, label);
  const safeSlug = slug.replace(/[^a-zA-Z0-9_-]/g, '') || 'media';
  const ext =
    compressed.mime === 'image/png'
      ? 'png'
      : compressed.mime === 'image/webp'
        ? 'webp'
        : 'jpg';
  const fileName = `${safeSlug}_${Date.now()}.${ext}`;

  try {
    const storageRef = ref(storage, `${folder}/${fileName}`);
    await uploadBytes(storageRef, compressed.blob, {
      contentType: compressed.mime,
      cacheControl: 'public, max-age=31536000',
    });
    const url = await getDownloadURL(storageRef);
    return { url, provider: 'firebase-storage' };
  } catch {
    const idToken = await auth.currentUser?.getIdToken();
    if (!idToken) {
      throw new Error('Verified administrator sign-in is required to upload media.');
    }
    const res = await fetch('/api/media/upload', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        folder,
        fileName,
        dataUrl: compressed.dataUrl,
      }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: 'Upload failed' }));
      throw new Error(err.error || 'Image upload failed');
    }
    const payload = (await res.json()) as { url: string };
    return { url: payload.url, provider: 'server-uploads' };
  }
}
