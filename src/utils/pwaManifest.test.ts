import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDynamicWebManifest,
  computeBrandingVersion,
  isAllowedFirebaseStorageLogoUrl,
  isAllowedLocalBrandingUploadPath,
  isCustomUploadedLogo,
} from './pwaManifest';

test('buildDynamicWebManifest includes versioned 192x192, 512x512, maskable 512x512, and shortcut icons', () => {
  const m = buildDynamicWebManifest({
    appName: 'DCPL 2.0 Championship',
    tagline: 'Official Cricket Hub',
    logoUrl: 'https://firebasestorage.googleapis.com/v0/b/my-bucket/o/branding%2Flogo.png?alt=media',
    updatedAt: '2026-12-14T22:00:00.000Z',
  });

  assert.equal(m.id, '/');
  assert.equal(m.start_url, '/');
  assert.equal(m.scope, '/');
  assert.equal(m.display, 'standalone');
  assert.ok(m.short_name.length <= 12, 'short_name must stay <= 12 chars for Android home screens');

  const icon192 = m.icons.find((i) => i.sizes === '192x192' && i.purpose === 'any');
  const icon512 = m.icons.find((i) => i.sizes === '512x512' && i.purpose === 'any');
  const maskable512 = m.icons.find((i) => i.sizes === '512x512' && i.purpose === 'maskable');

  assert.ok(icon192?.src.startsWith('/pwa-192x192.png?v='));
  assert.ok(icon512?.src.startsWith('/pwa-512x512.png?v='));
  assert.ok(maskable512?.src.startsWith('/pwa-maskable-512x512.png?v='));
  assert.equal(m.shortcuts.length, 3);
  assert.ok(m.shortcuts.every((s) => s.icons[0].src === icon192?.src));
});

test('computeBrandingVersion changes whenever logoUrl or updatedAt changes', () => {
  const v1 = computeBrandingVersion('/icon.svg', '2026-12-14T10:00:00Z');
  const v2 = computeBrandingVersion('https://firebasestorage.googleapis.com/v0/b/x/o/branding%2Fnew.png', '2026-12-14T10:00:00Z');
  const v3 = computeBrandingVersion('https://firebasestorage.googleapis.com/v0/b/x/o/branding%2Fnew.png', '2026-12-14T11:00:00Z');

  assert.notEqual(v1, v2);
  assert.notEqual(v2, v3);
  assert.equal(v1.length, 8);
});

test('isCustomUploadedLogo distinguishes default /icon.svg and empty strings from uploaded logos', () => {
  assert.equal(isCustomUploadedLogo(''), false);
  assert.equal(isCustomUploadedLogo('/icon.svg'), false);
  assert.equal(isCustomUploadedLogo('/icon.svg?v=123'), false);
  assert.equal(isCustomUploadedLogo('/uploads/branding/website_logo_123.png'), true);
  assert.equal(
    isCustomUploadedLogo('https://firebasestorage.googleapis.com/v0/b/my-bucket/o/branding%2Flogo.png?alt=media'),
    true,
  );
});

test('SSRF allowlist strictly permits only our Firebase Storage bucket and safe local branding paths', () => {
  const bucket = 'forward-coil-s5zxv.firebasestorage.app';

  assert.equal(
    isAllowedFirebaseStorageLogoUrl(
      `https://firebasestorage.googleapis.com/v0/b/${bucket}/o/branding%2Flogo.png?alt=media`,
      bucket,
    ),
    true,
  );
  // Reject other buckets, HTTP, metadata server, arbitrary hosts
  assert.equal(
    isAllowedFirebaseStorageLogoUrl(
      'https://firebasestorage.googleapis.com/v0/b/attacker-bucket/o/branding%2Flogo.png',
      bucket,
    ),
    false,
  );
  assert.equal(isAllowedFirebaseStorageLogoUrl('http://169.254.169.254/latest/meta-data/', bucket), false);
  assert.equal(isAllowedFirebaseStorageLogoUrl('https://evil.example.com/logo.png', bucket), false);

  assert.equal(isAllowedLocalBrandingUploadPath('/uploads/branding/website_logo_1797284205812.jpg'), true);
  assert.equal(isAllowedLocalBrandingUploadPath('/uploads/branding/../../server.ts'), false);
  assert.equal(isAllowedLocalBrandingUploadPath('/uploads/branding/shell.svg'), false);
});
