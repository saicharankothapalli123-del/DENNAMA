import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import * as webpush from 'web-push';

function computeBrandingVersion(logoUrl?: string, updatedAt?: string): string {
  const input = `${(logoUrl || '').trim()}|${(updatedAt || '').trim()}`;
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

const DEFAULT_DCPL_LOGO = '/assets/aistudio/IMG-20261215-WA0004_7b6b78b6.jpg';

function isCustomUploadedLogo(logoUrl?: string): boolean {
  const trimmed = (logoUrl || '').trim();
  if (!trimmed) return false;
  if (
    trimmed === '/icon.svg' ||
    trimmed.startsWith('/icon.svg?') ||
    trimmed === DEFAULT_DCPL_LOGO
  ) {
    return false;
  }
  return true;
}

function isAllowedFirebaseStorageLogoUrl(logoUrl: string, storageBucket: string): boolean {
  if (!logoUrl || !storageBucket) return false;
  try {
    const parsed = new URL(logoUrl);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.hostname !== 'firebasestorage.googleapis.com') return false;
    return parsed.pathname.startsWith(`/v0/b/${storageBucket}/o/`);
  } catch {
    return false;
  }
}

function isAllowedLocalBrandingUploadPath(logoUrl: string): boolean {
  if (!logoUrl) return false;
  return /^\/uploads\/branding\/[a-zA-Z0-9_-]+\.(?:png|jpg|jpeg|webp)$/i.test(logoUrl.trim());
}

function buildDynamicWebManifest(input: {
  appName?: string;
  tagline?: string;
  logoUrl?: string;
  updatedAt?: string;
  iconVersion?: string;
}) {
  const rawName = (input.appName || 'DCPL').trim();
  const safeName = rawName.slice(0, 45) || 'DCPL';
  const shortName = safeName.length <= 12 ? safeName : 'DCPL';
  const description =
    (input.tagline || '').trim().slice(0, 160) || 'DCPL Cricket Tournament Management';
  const version = (
    input.iconVersion || computeBrandingVersion(input.logoUrl, input.updatedAt)
  ).replace(/[^a-zA-Z0-9_-]/g, '');
  const qs = version ? `?v=${version}` : '';

  return {
    id: '/',
    name: safeName,
    short_name: shortName,
    description,
    theme_color: '#070B18',
    background_color: '#070B18',
    display: 'standalone' as const,
    orientation: 'any' as const,
    start_url: '/',
    scope: '/',
    categories: ['sports', 'entertainment'],
    icons: [
      { src: `/pwa-192x192.png${qs}`, sizes: '192x192', type: 'image/png', purpose: 'any' as const },
      { src: `/pwa-512x512.png${qs}`, sizes: '512x512', type: 'image/png', purpose: 'any' as const },
      { src: `/pwa-maskable-512x512.png${qs}`, sizes: '512x512', type: 'image/png', purpose: 'maskable' as const },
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

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const ROOT = process.cwd();
const APP_VERSION = '2.2.0';

app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '8mb' }));

// Security headers & HTTPS enforcement (no X-Frame-Options so embedded previews remain functional)
app.use((req, res, next) => {
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  const host = String(req.headers.host || '');
  const isLoopback = host.startsWith('localhost') || host.startsWith('127.0.0.1') || host.startsWith('0.0.0.0');
  if (process.env.NODE_ENV === 'production' && forwardedProto === 'http' && host && !isLoopback) {
    res.redirect(301, `https://${host}${req.originalUrl}`);
    return;
  }
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
  if (req.secure || forwardedProto === 'https') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
});

// Load Firebase client config for server-side ID token verification & read-only public branding sync
interface FirebaseClientCfg {
  apiKey?: string;
  projectId?: string;
  firestoreDatabaseId?: string;
  storageBucket?: string;
}

let firebaseCfg: FirebaseClientCfg = {};
try {
  firebaseCfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'firebase-applet-config.json'), 'utf8'));
} catch {
  firebaseCfg = {};
}

const BOOTSTRAPPED_ADMIN_EMAIL = (process.env.DCPL_ADMIN_EMAIL || 'kothapallesaicharan18@gmail.com').toLowerCase();

// Persistent VAPID keypair for real Web Push notifications
interface VapidKeys {
  publicKey: string;
  privateKey: string;
}

function loadOrGenerateVapidKeys(): VapidKeys {
  if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
    return {
      publicKey: process.env.VAPID_PUBLIC_KEY,
      privateKey: process.env.VAPID_PRIVATE_KEY,
    };
  }
  const storePath = path.join(ROOT, '.vapid-keys.json');
  try {
    if (fs.existsSync(storePath)) {
      const existing = JSON.parse(fs.readFileSync(storePath, 'utf8')) as VapidKeys;
      if (existing.publicKey && existing.privateKey) return existing;
    }
  } catch {
    // regenerate below
  }
  const generated = webpush.generateVAPIDKeys();
  try {
    fs.writeFileSync(storePath, JSON.stringify(generated, null, 2), { mode: 0o600 });
  } catch {
    // non-fatal on read-only FS
  }
  return generated;
}

const vapidKeys = loadOrGenerateVapidKeys();
webpush.setVapidDetails(
  process.env.VAPID_SUBJECT || 'mailto:admin@dcpl-cricket.app',
  vapidKeys.publicKey,
  vapidKeys.privateKey,
);

// Server-side push subscription store (backed by disk for persistence across restarts)
interface StoredSubscription {
  id: string;
  uid: string;
  endpoint: string;
  keys: { p256dh: string; auth: string };
  topics: string[];
  updatedAt: string;
}

const SUBS_FILE = path.join(ROOT, '.push-subscriptions.json');
const sentDedupeKeys = new Set<string>();

function readSubscriptions(): StoredSubscription[] {
  try {
    if (!fs.existsSync(SUBS_FILE)) return [];
    const parsed = JSON.parse(fs.readFileSync(SUBS_FILE, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeSubscriptions(subs: StoredSubscription[]): void {
  try {
    fs.writeFileSync(SUBS_FILE, JSON.stringify(subs, null, 2), { mode: 0o600 });
  } catch {
    // ignore
  }
}

const MAX_PUSH_SUBSCRIPTIONS = 2000;
const PUSH_RATE_LIMIT_WINDOW_MS = 60_000;
const PUSH_RATE_LIMIT_MAX_REQUESTS = 20;
const pushRateBuckets = new Map<string, number[]>();

function checkPushRateLimit(req: express.Request): boolean {
  const ip = String(req.ip || req.socket.remoteAddress || 'unknown');
  const now = Date.now();
  const recent = (pushRateBuckets.get(ip) || []).filter((ts) => now - ts < PUSH_RATE_LIMIT_WINDOW_MS);
  if (recent.length >= PUSH_RATE_LIMIT_MAX_REQUESTS) {
    pushRateBuckets.set(ip, recent);
    return false;
  }
  recent.push(now);
  pushRateBuckets.set(ip, recent);
  if (pushRateBuckets.size > 2000) {
    for (const [key, timestamps] of pushRateBuckets.entries()) {
      if (timestamps.every((ts) => now - ts >= PUSH_RATE_LIMIT_WINDOW_MS)) {
        pushRateBuckets.delete(key);
      }
    }
  }
  return true;
}

function isAllowedWebPushEndpoint(rawUrl: string): boolean {
  if (!rawUrl || typeof rawUrl !== 'string' || rawUrl.length > 1000) return false;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    if (parsed.port && parsed.port !== '443') return false;
    const host = parsed.hostname.toLowerCase();
    const allowedHost =
      host === 'fcm.googleapis.com' ||
      host === 'android.googleapis.com' ||
      host === 'updates.push.services.mozilla.com' ||
      host === 'push.services.mozilla.com' ||
      host.endsWith('.notify.windows.com') ||
      host.endsWith('.push.apple.com');
    if (!allowedHost) return false;
    return parsed.pathname.length > 1;
  } catch {
    return false;
  }
}

function isValidPushKey(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9+/_-]{16,256}={0,2}$/.test(value);
}

function sanitizeSafeTargetPath(rawPath: unknown): string {
  const fallback = '/?view=community&tab=notifications';
  if (typeof rawPath !== 'string') return fallback;
  const trimmed = rawPath.trim();
  if (
    !trimmed ||
    trimmed.length > 256 ||
    !trimmed.startsWith('/') ||
    trimmed.startsWith('//') ||
    /[\r\n\0\\]/.test(trimmed)
  ) {
    return fallback;
  }
  return trimmed;
}

function isSafeBrandingLogoUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 1000 || /[\r\n\0"'()\\]/.test(trimmed)) return false;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

interface VerifiedUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  idToken: string;
}

async function verifyFirebaseBearer(req: express.Request): Promise<VerifiedUser | null> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ') || !firebaseCfg.apiKey) return null;
  const idToken = authHeader.slice(7).trim();
  if (!idToken) return null;

  try {
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseCfg.apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      },
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      users?: Array<{ localId?: string; email?: string; emailVerified?: boolean }>;
    };
    const u = data.users?.[0];
    if (!u?.localId) return null;
    return {
      uid: u.localId,
      email: (u.email || '').toLowerCase(),
      emailVerified: Boolean(u.emailVerified),
      idToken,
    };
  } catch {
    return null;
  }
}

async function isPromotedFirestoreAdmin(user: VerifiedUser): Promise<boolean> {
  if (!firebaseCfg.projectId || !user.uid || !user.idToken) return false;
  const dbId = firebaseCfg.firestoreDatabaseId || '(default)';
  const endpoint = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseCfg.projectId)}/databases/${encodeURIComponent(dbId)}/documents/admins/${encodeURIComponent(user.uid)}`;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    const resp = await fetch(endpoint, {
      headers: { Authorization: `Bearer ${user.idToken}` },
      signal: controller.signal,
    });
    clearTimeout(timer);
    return resp.ok;
  } catch {
    return false;
  }
}

async function verifyAdminRequest(req: express.Request): Promise<VerifiedUser | null> {
  const user = await verifyFirebaseBearer(req);
  if (!user || !user.emailVerified) return null;
  if (user.email === BOOTSTRAPPED_ADMIN_EMAIL) return user;
  if (await isPromotedFirestoreAdmin(user)) return user;
  return null;
}

// Serve uploaded media cleanly (branding assets always revalidate; other uploads cached 7d)
const PUBLIC_DIR = path.join(ROOT, 'public');
const UPLOADS_DIR = path.join(PUBLIC_DIR, 'uploads');
const PWA_ICONS_DIR = path.join(UPLOADS_DIR, 'branding', 'pwa-icons');
const PWA_ICONS_META = path.join(PWA_ICONS_DIR, 'meta.json');
fs.mkdirSync(UPLOADS_DIR, { recursive: true });
fs.mkdirSync(PWA_ICONS_DIR, { recursive: true });

app.use('/uploads/branding', express.static(path.join(UPLOADS_DIR, 'branding'), {
  maxAge: 0,
  setHeaders(res) {
    res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
  },
}));
app.use('/uploads', express.static(UPLOADS_DIR, { maxAge: '7d' }));

// ==================== DYNAMIC BRANDING & PWA ICON RESOLUTION ====================
interface LiveSiteBranding {
  appName: string;
  tagline: string;
  logoUrl: string;
  updatedAt: string;
  fetchedAt: number;
}

interface StoredPwaIconMeta {
  logoUrl: string;
  version: string;
  updatedAt: string;
}

const DEFAULT_BRANDING: LiveSiteBranding = {
  appName: 'DCPL',
  tagline: 'Official Cricket Tournament Hub · Season 2.0',
  logoUrl: DEFAULT_DCPL_LOGO,
  updatedAt: APP_VERSION,
  fetchedAt: 0,
};

let cachedSiteBranding: LiveSiteBranding | null = null;
let brandingFetchInFlight: Promise<LiveSiteBranding> | null = null;
const BRANDING_CACHE_TTL_MS = 60_000;

interface CachedIconEntry {
  cacheKey: string;
  buffer: Buffer;
  contentType: string;
}

const iconResponseCache = new Map<string, CachedIconEntry>();

function readLocalIconMeta(): StoredPwaIconMeta | null {
  try {
    if (!fs.existsSync(PWA_ICONS_META)) return null;
    const parsed = JSON.parse(fs.readFileSync(PWA_ICONS_META, 'utf8')) as Partial<StoredPwaIconMeta>;
    if (typeof parsed.logoUrl === 'string' && typeof parsed.version === 'string') {
      return {
        logoUrl: parsed.logoUrl,
        version: parsed.version,
        updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : '',
      };
    }
    return null;
  } catch {
    return null;
  }
}

function invalidateBrandingCache(): void {
  cachedSiteBranding = null;
  brandingFetchInFlight = null;
  iconResponseCache.clear();
}

function refreshBrandingFromFirestore(): Promise<LiveSiteBranding> {
  if (brandingFetchInFlight) return brandingFetchInFlight;

  brandingFetchInFlight = (async () => {
    const now = Date.now();
    const fallback: LiveSiteBranding = { ...DEFAULT_BRANDING, fetchedAt: now };

    if (!firebaseCfg.projectId) {
      cachedSiteBranding = fallback;
      return fallback;
    }

    const dbId = firebaseCfg.firestoreDatabaseId || '(default)';
    const endpoint = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseCfg.projectId)}/databases/${encodeURIComponent(dbId)}/documents/settings/site_config`;

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 1800);
      const resp = await fetch(endpoint, { signal: controller.signal });
      clearTimeout(timer);
      if (resp.ok) {
        const json = (await resp.json()) as {
          updateTime?: string;
          fields?: Record<string, { stringValue?: string; timestampValue?: string }>;
        };
        const fields = json.fields || {};
        const nextBranding: LiveSiteBranding = {
          appName: fields.appName?.stringValue || fallback.appName,
          tagline: fields.tagline?.stringValue || fallback.tagline,
          logoUrl: fields.logoUrl?.stringValue ?? fallback.logoUrl,
          updatedAt: fields.updatedAt?.timestampValue || json.updateTime || fallback.updatedAt,
          fetchedAt: now,
        };
        if (cachedSiteBranding && cachedSiteBranding.logoUrl !== nextBranding.logoUrl) {
          iconResponseCache.clear();
        }
        cachedSiteBranding = nextBranding;
        return nextBranding;
      }
    } catch {
      // Fall back gracefully to previous cached value or default branding
    }

    if (cachedSiteBranding) {
      cachedSiteBranding.fetchedAt = now;
      return cachedSiteBranding;
    }
    cachedSiteBranding = fallback;
    return fallback;
  })().finally(() => {
    brandingFetchInFlight = null;
  });

  return brandingFetchInFlight;
}

async function getLiveSiteBranding(): Promise<LiveSiteBranding> {
  const now = Date.now();
  if (cachedSiteBranding) {
    if (now - cachedSiteBranding.fetchedAt >= BRANDING_CACHE_TTL_MS) {
      // Stale-while-revalidate: respond immediately without blocking PWA manifest/icon downloads
      void refreshBrandingFromFirestore();
    }
    return cachedSiteBranding;
  }

  // Cold start: if local custom icon meta exists, seed immediately and refresh in background;
  // otherwise race Firestore for at most 400ms so Android WebAPK fetches never stall!
  const localMeta = readLocalIconMeta();
  if (localMeta) {
    cachedSiteBranding = {
      ...DEFAULT_BRANDING,
      logoUrl: localMeta.logoUrl,
      updatedAt: localMeta.updatedAt || APP_VERSION,
      fetchedAt: 0,
    };
    void refreshBrandingFromFirestore();
    return cachedSiteBranding;
  }

  const fastFallback = new Promise<LiveSiteBranding>((resolve) =>
    setTimeout(() => resolve({ ...DEFAULT_BRANDING, fetchedAt: now }), 400),
  );
  return Promise.race([refreshBrandingFromFirestore(), fastFallback]);
}

// Pre-warm Firestore branding cache at server startup so first manifest/icon request is instant (<2ms)
void refreshBrandingFromFirestore();

const ALLOWED_ICON_FILES = new Map<string, string>([
  ['pwa-192x192.png', 'pwa-192x192.png'],
  ['pwa-512x512.png', 'pwa-512x512.png'],
  ['pwa-maskable-512x512.png', 'pwa-maskable-512x512.png'],
  ['apple-touch-icon.png', 'apple-touch-icon.png'],
  ['favicon.ico', 'pwa-192x192.png'],
]);

function guessMimeFromExt(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.png') return 'image/png';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.svg') return 'image/svg+xml';
  return 'application/octet-stream';
}

async function resolveDynamicPwaIcon(requestedFile: string): Promise<{ buffer: Buffer; contentType: string } | null> {
  const targetIconName = ALLOWED_ICON_FILES.get(requestedFile);
  if (!targetIconName) return null;

  const branding = await getLiveSiteBranding();
  const customActive = isCustomUploadedLogo(branding.logoUrl);
  const cacheKey = `${targetIconName}|${customActive ? branding.logoUrl : 'default'}`;

  const cached = iconResponseCache.get(targetIconName);
  if (cached && cached.cacheKey === cacheKey) {
    return { buffer: cached.buffer, contentType: cached.contentType };
  }

  const remember = (buffer: Buffer, contentType: string) => {
    iconResponseCache.set(targetIconName, { cacheKey, buffer, contentType });
    return { buffer, contentType };
  };

  if (customActive) {
    // 1. Check freshly synced local PNG icon set matching current logoUrl
    const localIconPath = path.resolve(PWA_ICONS_DIR, targetIconName);
    const localMeta = readLocalIconMeta();
    if (
      localIconPath.startsWith(path.resolve(PWA_ICONS_DIR) + path.sep) &&
      fs.existsSync(localIconPath) &&
      (!localMeta || localMeta.logoUrl === branding.logoUrl)
    ) {
      return remember(fs.readFileSync(localIconPath), 'image/png');
    }

    // 2. If logo is stored in Firebase Storage (strictly allowlisted bucket), fetch pre-generated PNG or logo bytes
    if (firebaseCfg.storageBucket && isAllowedFirebaseStorageLogoUrl(branding.logoUrl, firebaseCfg.storageBucket)) {
      const storageSizedUrl = `https://firebasestorage.googleapis.com/v0/b/${encodeURIComponent(firebaseCfg.storageBucket)}/o/${encodeURIComponent(`branding/${targetIconName}`)}?alt=media`;
      for (const candidateUrl of [storageSizedUrl, branding.logoUrl]) {
        if (!isAllowedFirebaseStorageLogoUrl(candidateUrl, firebaseCfg.storageBucket)) continue;
        try {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 2000);
          const resp = await fetch(candidateUrl, { signal: controller.signal });
          clearTimeout(timer);
          if (resp.ok) {
            const ct = (resp.headers.get('content-type') || 'image/png').split(';')[0].trim();
            if (ct.startsWith('image/')) {
              const arr = Buffer.from(await resp.arrayBuffer());
              if (arr.length > 0 && arr.length <= 3 * 1024 * 1024) {
                return remember(arr, ct);
              }
            }
          }
        } catch {
          // try next candidate
        }
      }
    }

    // 3. If logoUrl points to a safe local /uploads/branding/... file on disk, serve it
    if (isAllowedLocalBrandingUploadPath(branding.logoUrl)) {
      const relativeName = path.basename(branding.logoUrl);
      const localUploadPath = path.resolve(UPLOADS_DIR, 'branding', relativeName);
      if (
        localUploadPath.startsWith(path.resolve(UPLOADS_DIR, 'branding') + path.sep) &&
        fs.existsSync(localUploadPath)
      ) {
        return remember(fs.readFileSync(localUploadPath), guessMimeFromExt(localUploadPath));
      }
    }
  }

  // 4. Default static DCPL icon fallback (cached in RAM for instant <1ms PWA WebAPK downloads)
  const staticFallback = path.resolve(PUBLIC_DIR, targetIconName);
  if (staticFallback.startsWith(path.resolve(PUBLIC_DIR) + path.sep) && fs.existsSync(staticFallback)) {
    return remember(fs.readFileSync(staticFallback), 'image/png');
  }
  return null;
}

// Dynamic Web App Manifest (served BEFORE Vite/static middleware with instant cached branding)
async function serveDynamicManifest(_req: express.Request, res: express.Response) {
  const branding = await getLiveSiteBranding();
  const localMeta = readLocalIconMeta();
  const iconVersion =
    localMeta && localMeta.logoUrl === branding.logoUrl
      ? localMeta.version
      : computeBrandingVersion(branding.logoUrl, branding.updatedAt);

  const manifest = buildDynamicWebManifest({
    appName: branding.appName,
    tagline: branding.tagline,
    logoUrl: branding.logoUrl,
    updatedAt: branding.updatedAt,
    iconVersion,
  });

  res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
  res.json(manifest);
}

app.get('/manifest.webmanifest', serveDynamicManifest);
app.get('/manifest.json', serveDynamicManifest);

for (const iconRoute of [
  '/pwa-192x192.png',
  '/pwa-512x512.png',
  '/pwa-maskable-512x512.png',
  '/apple-touch-icon.png',
  '/favicon.ico',
]) {
  const fileName = iconRoute.slice(1);
  app.get(iconRoute, async (req, res) => {
    const resolved = await resolveDynamicPwaIcon(fileName);
    if (!resolved) {
      res.status(404).end();
      return;
    }
    const hasVersionQuery = typeof req.query.v === 'string' && req.query.v.length > 0;
    res.setHeader('Content-Type', resolved.contentType);
    res.setHeader(
      'Cache-Control',
      hasVersionQuery
        ? 'public, max-age=86400, stale-while-revalidate=604800'
        : 'public, max-age=300, stale-while-revalidate=86400',
    );
    res.send(resolved.buffer);
  });
}

// ==================== API ROUTES ====================

app.get('/api/health', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    ok: true,
    app: 'DCPL 2.0 PWA',
    version: APP_VERSION,
    firebaseProjectId: firebaseCfg.projectId || null,
    pushSubscribers: readSubscriptions().length,
    timestamp: new Date().toISOString(),
  });
});

app.get('/api/auth/admin-status', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const admin = await verifyAdminRequest(req);
  res.json({ isAdmin: Boolean(admin) });
});

app.get('/api/pwa-version', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    version: APP_VERSION,
    buildTime: new Date().toISOString(),
  });
});

app.get('/api/push/vapid-public-key', (_req, res) => {
  res.json({ publicKey: vapidKeys.publicKey });
});

app.post('/api/push/subscribe', async (req, res) => {
  if (!checkPushRateLimit(req)) {
    res.status(429).json({ error: 'Too many subscription requests. Please try again shortly.' });
    return;
  }
  const user = await verifyFirebaseBearer(req);
  const { subscription, topics } = req.body as {
    subscription?: { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
    topics?: string[];
  };

  if (
    !subscription?.endpoint ||
    !isAllowedWebPushEndpoint(subscription.endpoint) ||
    !isValidPushKey(subscription.keys?.p256dh) ||
    !isValidPushKey(subscription.keys?.auth)
  ) {
    res.status(400).json({ error: 'Invalid or unsupported PushSubscription payload.' });
    return;
  }

  const subs = readSubscriptions();
  const id = Buffer.from(subscription.endpoint).toString('base64url').slice(0, 48);
  const safeTopics = Array.isArray(topics)
    ? topics
        .filter((t): t is string => typeof t === 'string' && /^[a-z0-9_-]{1,32}$/i.test(t))
        .slice(0, 12)
    : ['all'];
  const record: StoredSubscription = {
    id,
    uid: user?.uid || 'guest',
    endpoint: subscription.endpoint,
    keys: { p256dh: subscription.keys.p256dh, auth: subscription.keys.auth },
    topics: safeTopics.length > 0 ? safeTopics : ['all'],
    updatedAt: new Date().toISOString(),
  };

  const merged = [...subs.filter((s) => s.endpoint !== record.endpoint), record];
  const next = merged.length > MAX_PUSH_SUBSCRIPTIONS ? merged.slice(merged.length - MAX_PUSH_SUBSCRIPTIONS) : merged;
  writeSubscriptions(next);
  res.json({ ok: true, id, totalSubscribers: next.length });
});

app.post('/api/push/unsubscribe', (req, res) => {
  if (!checkPushRateLimit(req)) {
    res.status(429).json({ error: 'Too many requests. Please try again shortly.' });
    return;
  }
  const { endpoint } = req.body as { endpoint?: string };
  if (!endpoint || !isAllowedWebPushEndpoint(endpoint)) {
    res.status(400).json({ error: 'Missing or invalid push endpoint.' });
    return;
  }
  const next = readSubscriptions().filter((s) => s.endpoint !== endpoint);
  writeSubscriptions(next);
  res.json({ ok: true, totalSubscribers: next.length });
});

app.post('/api/push/send', async (req, res) => {
  const admin = await verifyAdminRequest(req);
  if (!admin) {
    res.status(403).json({ error: 'Verified administrator credentials required to broadcast push notifications.' });
    return;
  }

  const { title, body, targetPath, dedupeKey } = req.body as {
    title?: string;
    body?: string;
    targetPath?: string;
    dedupeKey?: string;
  };

  if (typeof title !== 'string' || typeof body !== 'string' || !title.trim() || !body.trim()) {
    res.status(400).json({ error: 'Notification title and body are required.' });
    return;
  }

  const key = (typeof dedupeKey === 'string' && dedupeKey.trim() ? dedupeKey.trim() : `${title}:${body}`).slice(0, 120);
  if (sentDedupeKeys.has(key)) {
    res.json({ ok: true, sent: 0, deduplicated: true });
    return;
  }
  sentDedupeKeys.add(key);
  if (sentDedupeKeys.size > 500) {
    const first = sentDedupeKeys.values().next().value;
    if (first) sentDedupeKeys.delete(first);
  }

  const subs = readSubscriptions().filter((s) => isAllowedWebPushEndpoint(s.endpoint));
  const payload = JSON.stringify({
    title: title.trim().slice(0, 120),
    body: body.trim().slice(0, 400),
    targetPath: sanitizeSafeTargetPath(targetPath),
    dedupeKey: key,
  });

  let sent = 0;
  const expiredEndpoints = new Set<string>();

  await Promise.all(
    subs.map(async (sub) => {
      try {
        await webpush.sendNotification(
          { endpoint: sub.endpoint, keys: sub.keys },
          payload,
        );
        sent += 1;
      } catch (err: unknown) {
        const statusCode = (err as { statusCode?: number })?.statusCode;
        if (statusCode === 404 || statusCode === 410) {
          expiredEndpoints.add(sub.endpoint);
        }
      }
    }),
  );

  if (expiredEndpoints.size > 0) {
    writeSubscriptions(subs.filter((s) => !expiredEndpoints.has(s.endpoint)));
  }

  res.json({ ok: true, sent, totalSubscribers: subs.length - expiredEndpoints.size });
});

// Admin-authenticated endpoint to sync generated PNG PWA icons (192x192, 512x512, maskable, 180x180 apple-touch)
app.post('/api/branding/pwa-icons', async (req, res) => {
  const admin = await verifyAdminRequest(req);
  if (!admin) {
    res.status(403).json({ error: 'Verified administrator credentials required to update PWA app icons.' });
    return;
  }

  const { logoUrl, icon192, icon512, maskable512, appleTouch180 } = req.body as {
    logoUrl?: string;
    icon192?: string;
    icon512?: string;
    maskable512?: string;
    appleTouch180?: string;
  };

  if (typeof logoUrl !== 'string' || !isSafeBrandingLogoUrl(logoUrl)) {
    res.status(400).json({ error: 'Invalid logoUrl.' });
    return;
  }

  const pairs: Array<[string, string | undefined]> = [
    ['pwa-192x192.png', icon192],
    ['pwa-512x512.png', icon512],
    ['pwa-maskable-512x512.png', maskable512],
    ['apple-touch-icon.png', appleTouch180],
  ];

  const decoded: Array<[string, Buffer]> = [];
  for (const [fileName, dataUrl] of pairs) {
    if (typeof dataUrl !== 'string') {
      res.status(400).json({ error: `Missing PNG payload for ${fileName}.` });
      return;
    }
    const match = dataUrl.match(/^data:image\/png;base64,([A-Za-z0-9+/=]+)$/);
    if (!match) {
      res.status(400).json({ error: `Invalid PNG data URL for ${fileName}.` });
      return;
    }
    const buf = Buffer.from(match[1], 'base64');
    if (buf.length === 0 || buf.length > 2 * 1024 * 1024) {
      res.status(413).json({ error: `${fileName} exceeds 2MB size limit.` });
      return;
    }
    decoded.push([fileName, buf]);
  }

  const iconsRoot = path.resolve(PWA_ICONS_DIR);
  fs.mkdirSync(iconsRoot, { recursive: true });
  for (const [fileName, buf] of decoded) {
    const destPath = path.resolve(iconsRoot, fileName);
    if (!destPath.startsWith(iconsRoot + path.sep)) {
      res.status(400).json({ error: 'Invalid icon destination path.' });
      return;
    }
    fs.writeFileSync(destPath, buf);
  }

  const updatedAt = new Date().toISOString();
  const version = computeBrandingVersion(logoUrl.trim(), updatedAt);
  fs.writeFileSync(
    PWA_ICONS_META,
    JSON.stringify({ logoUrl: logoUrl.trim(), version, updatedAt }, null, 2),
  );
  invalidateBrandingCache();

  res.json({ ok: true, version });
});

app.delete('/api/branding/pwa-icons', async (req, res) => {
  const admin = await verifyAdminRequest(req);
  if (!admin) {
    res.status(403).json({ error: 'Verified administrator credentials required to reset PWA app icons.' });
    return;
  }

  const iconsRoot = path.resolve(PWA_ICONS_DIR);
  for (const fileName of [
    'pwa-192x192.png',
    'pwa-512x512.png',
    'pwa-maskable-512x512.png',
    'apple-touch-icon.png',
    'meta.json',
  ]) {
    const target = path.resolve(iconsRoot, fileName);
    if (target.startsWith(iconsRoot + path.sep) && fs.existsSync(target)) {
      try {
        fs.unlinkSync(target);
      } catch {
        // ignore
      }
    }
  }
  invalidateBrandingCache();
  res.json({ ok: true });
});

app.post('/api/media/upload', async (req, res) => {
  const admin = await verifyAdminRequest(req);
  if (!admin) {
    res.status(403).json({ error: 'Verified administrator credentials required to upload media.' });
    return;
  }

  const { folder, fileName, dataUrl } = req.body as {
    folder?: string;
    fileName?: string;
    dataUrl?: string;
  };

  const allowedFolders = new Set(['backgrounds', 'teams', 'players', 'announcements', 'branding']);
  if (!folder || !allowedFolders.has(folder) || !fileName || !dataUrl) {
    res.status(400).json({ error: 'Invalid upload request.' });
    return;
  }

  const match = dataUrl.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    res.status(400).json({ error: 'Only base64 PNG, JPG, JPEG, or WebP image payloads are permitted.' });
    return;
  }

  const buffer = Buffer.from(match[2], 'base64');
  const maxBytes = folder === 'branding' ? 2 * 1024 * 1024 : 5 * 1024 * 1024;
  if (buffer.length === 0 || buffer.length > maxBytes) {
    res.status(413).json({
      error: folder === 'branding' ? 'Website logo exceeds 2MB limit.' : 'Image exceeds 5MB limit.',
    });
    return;
  }

  const safeName = path.basename(fileName).replace(/[^a-zA-Z0-9._-]/g, '');
  if (!/^[a-zA-Z0-9_-]+\.(?:png|jpg|jpeg|webp)$/i.test(safeName)) {
    res.status(400).json({ error: 'Invalid file name. Only .png, .jpg, .jpeg, or .webp files are allowed.' });
    return;
  }

  const uploadsRoot = path.resolve(UPLOADS_DIR);
  const destDir = path.resolve(uploadsRoot, folder);
  const destPath = path.resolve(destDir, safeName);
  if (!destPath.startsWith(uploadsRoot + path.sep)) {
    res.status(400).json({ error: 'Invalid upload destination path.' });
    return;
  }

  fs.mkdirSync(destDir, { recursive: true });
  fs.writeFileSync(destPath, buffer);

  if (folder === 'branding') {
    invalidateBrandingCache();
  }

  res.json({ ok: true, url: `/uploads/${folder}/${safeName}` });
});

// ==================== VITE / STATIC SERVING ====================
async function startServer() {
  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(path.join(ROOT, 'dist', 'index.html'));

  if (isProd) {
    const distDir = path.join(ROOT, 'dist');

    // Only content-hashed Vite bundles under /assets/ get immutable 1-year caching
    app.use('/assets', express.static(path.join(distDir, 'assets'), {
      maxAge: '1y',
      immutable: true,
    }));

    // Service worker, registerSW, manifest, icons, and HTML MUST NEVER be cached for 1 year
    app.use(express.static(distDir, {
      index: false,
      setHeaders(res, filePath) {
        const base = path.basename(filePath);
        if (
          base === 'index.html' ||
          base === 'sw.js' ||
          base === 'sw-push.js' ||
          base === 'registerSW.js' ||
          base.startsWith('workbox-') ||
          base.endsWith('.webmanifest') ||
          base === 'manifest.json'
        ) {
          res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        } else {
          res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
        }
      },
    }));

    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });

    // Serve a WebSocket-free /@vite/client module because HMR WebSockets are disabled in proxied dev previews.
    // Preserves Vite's CSS injection (updateStyle/removeStyle) and module HMR API stubs cleanly.
    const NO_WS_VITE_CLIENT = `
const sheetsMap = new Map();
const linkSheetsMap = new Map();
if ("document" in globalThis) {
  document.querySelectorAll("style[data-vite-dev-id]").forEach((el) => {
    sheetsMap.set(el.getAttribute("data-vite-dev-id"), el);
  });
  document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id]').forEach((el) => {
    linkSheetsMap.set(el.getAttribute("data-vite-dev-id"), el);
  });
}
let lastInsertedStyle;
function updateStyle(id, content) {
  if (linkSheetsMap.has(id)) return;
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement("style");
    style.setAttribute("type", "text/css");
    style.setAttribute("data-vite-dev-id", id);
    style.textContent = content;
    if (!lastInsertedStyle) {
      document.head.appendChild(style);
      setTimeout(() => { lastInsertedStyle = undefined; }, 0);
    } else {
      lastInsertedStyle.insertAdjacentElement("afterend", style);
    }
    lastInsertedStyle = style;
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}
function removeStyle(id) {
  if (linkSheetsMap.has(id)) {
    document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id="' + CSS.escape(id) + '"]').forEach((el) => el.remove());
    linkSheetsMap.delete(id);
  }
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
function injectQuery(url, queryToInject) {
  if (url[0] !== "." && url[0] !== "/") return url;
  const pathname = url.replace(/[?#].*$/, "");
  const { search, hash } = new URL(url, "http://vite.dev");
  return pathname + "?" + queryToInject + (search ? "&" + search.slice(1) : "") + (hash || "");
}
class ErrorOverlay extends HTMLElement {}
export { ErrorOverlay, createHotContext, injectQuery, removeStyle, updateStyle };
`;

    app.get('/@vite/client', (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send(NO_WS_VITE_CLIENT);
    });

    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`DCPL 2.0 PWA server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
