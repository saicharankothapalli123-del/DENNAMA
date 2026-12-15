import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getDocsFromServer,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type DocumentReference,
  type DocumentSnapshot,
  type Query,
  type QuerySnapshot,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  DEFAULT_BACKGROUNDS,
  DEFAULT_RULES_SECTIONS,
  DEFAULT_SITE_CONFIG,
} from '../config/appDefaults';
import type {
  Announcement,
  AuditLogItem,
  BackgroundSettings,
  BackupPayload,
  ChampionRecord,
  DuoMatch,
  DuoStanding,
  DuoTeam,
  ManagedCollectionName,
  ManualPlayerStat,
  Match,
  NotificationItem,
  NotificationType,
  Player,
  PlayerPerformance,
  PlayerStatus,
  RecentUpdateAction,
  RecentUpdateEntityType,
  RecentUpdateRecord,
  RulesSection,
  Season,
  SeasonAward,
  SiteConfig,
  Standing,
  Team,
  UserProfile,
} from '../types/cricket';
import {
  calculateDuoPointsTable,
  calculatePointsTable,
  planDemoDataCleanup,
  type DemoCleanupPlan,
} from '../utils/cricketEngine';
import {
  ALL_TOURNAMENT_RESET_COLLECTIONS,
  auditDatabaseDemoRecords,
  LEGACY_DEMO_RECORD_IDS,
  type DatabaseDemoAuditReport,
} from '../utils/demoAuditEngine';
import {
  buildPlayerStatusUpdate,
  normalizePlayerStatus,
  selectRecordsForImport,
  validateRedoCapability,
  validateUndoCapability,
  type ExistingDataset,
  type HistoricalImportPlan,
  type ImportConflictPolicy,
} from '../utils/dataManagementEngine';
import {
  buildAnnouncementWritePayload,
  buildBackupWritePayload,
  buildChampionWritePayload,
  buildDuoMatchWritePayload,
  buildDuoStandingWritePayload,
  buildDuoTeamWritePayload,
  buildManualPlayerStatWritePayload,
  buildMatchWritePayload,
  buildPerformanceWritePayload,
  buildPlayerWritePayload,
  buildSeasonAwardWritePayload,
  buildSeasonWritePayload,
  buildStandingWritePayload,
  buildTeamWritePayload,
  evaluateAdminWriteAccess,
  toValidFirestoreId,
} from '../utils/firestorePayloadSanitizer';
import { normalizePlayerKey } from '../utils/playerCareerEngine';
import { auth, db, handleFirestoreError, OperationType } from './firebase';

function isBrowserOnline(): boolean {
  return typeof navigator === 'undefined' ? true : navigator.onLine;
}

function isNetworkUnavailableError(err: unknown): boolean {
  const code = (err as { code?: string })?.code || '';
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  return (
    code === 'unavailable' ||
    code === 'failed-precondition' ||
    msg.includes('offline') ||
    msg.includes('network') ||
    msg.includes('failed to get document') ||
    msg.includes('could not reach cloud firestore')
  );
}

/**
 * Reads fresh server state first when online so deleted records or admin updates
 * never flash stale IndexedDB data; falls back cleanly to local Firestore cache when offline.
 */
async function getDocsPreferServer<T>(q: Query<T>): Promise<QuerySnapshot<T>> {
  if (!isBrowserOnline()) {
    return getDocs(q);
  }
  try {
    return await getDocsFromServer(q);
  } catch (err) {
    if (isNetworkUnavailableError(err)) {
      return getDocs(q);
    }
    throw err;
  }
}

async function getDocPreferServer<T>(ref: DocumentReference<T>): Promise<DocumentSnapshot<T>> {
  if (!isBrowserOnline()) {
    return getDoc(ref);
  }
  try {
    return await getDocFromServer(ref);
  } catch (err) {
    if (isNetworkUnavailableError(err)) {
      return getDoc(ref);
    }
    throw err;
  }
}

function toIso(val: unknown): string {
  if (!val) return new Date().toISOString();
  if (typeof val === 'string') return val;
  if (typeof val === 'object' && 'toDate' in val && typeof (val as { toDate: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  return new Date().toISOString();
}

export function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '-').replace(/-+/g, '-').slice(0, 96);
  return cleaned || `id-${Date.now()}`;
}

export async function logAdminAudit(
  action: string,
  entityType: string,
  entityId: string,
  summary: string,
): Promise<void> {
  const user = auth.currentUser;
  if (!user) return;
  const id = sanitizeId(`log_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`);
  try {
    await setDoc(doc(db, 'auditLogs', id), {
      id,
      actorUid: user.uid,
      actorEmail: 'DCPL Administrator',
      action: action.slice(0, 80),
      entityType: entityType.slice(0, 60),
      entityId: sanitizeId(entityId),
      summary: summary.slice(0, 300),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    console.warn('Audit log skipped:', err);
  }
}

function cleanSnapshotForStorage(raw: Record<string, unknown> | undefined): Record<string, unknown> | undefined {
  if (!raw) return undefined;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (key === 'createdAt' || key === 'updatedAt' || value === undefined) continue;
    if (typeof value === 'object' && value !== null && 'toDate' in value && typeof (value as { toDate: () => Date }).toDate === 'function') {
      continue;
    }
    out[key] = value;
  }
  return out;
}

export async function recordRecentUpdate(input: {
  action: RecentUpdateAction;
  entityType: RecentUpdateEntityType;
  entityId: string;
  recordName: string;
  summary: string;
  collectionName: ManagedCollectionName;
  canUndo: boolean;
  beforeSnapshot?: Record<string, unknown>;
  afterSnapshot?: Record<string, unknown>;
  batchDocRefs?: Array<{ col: string; id: string }>;
}): Promise<string | null> {
  if (!auth.currentUser) return null;
  const id = sanitizeId(`upd_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
  try {
    const cleanBefore = cleanSnapshotForStorage(input.beforeSnapshot);
    const cleanAfter = cleanSnapshotForStorage(input.afterSnapshot);
    const payload: Record<string, unknown> = {
      id,
      action: input.action,
      entityType: input.entityType,
      entityId: sanitizeId(input.entityId),
      recordName: input.recordName.trim().slice(0, 140) || input.entityId,
      summary: input.summary.trim().slice(0, 400),
      collectionName: input.collectionName,
      actorName: 'DCPL Administrator',
      canUndo: Boolean(input.canUndo),
      undone: false,
      createdAt: serverTimestamp(),
    };
    if (cleanBefore && Object.keys(cleanBefore).length > 0) {
      payload.beforeSnapshot = cleanBefore;
    }
    if (cleanAfter && Object.keys(cleanAfter).length > 0) {
      payload.afterSnapshot = cleanAfter;
    }
    if (Array.isArray(input.batchDocRefs) && input.batchDocRefs.length > 0) {
      payload.batchDocRefs = input.batchDocRefs.slice(0, 200);
    }
    await setDoc(doc(db, 'recentUpdates', id), payload);
    return id;
  } catch (err) {
    console.warn('Recent update tracking skipped:', err);
    return null;
  }
}

export async function ensureUserProfile(user: {
  uid: string;
  displayName: string | null;
  email: string | null;
  photoURL: string | null;
}): Promise<UserProfile> {
  const path = `users/${user.uid}`;
  try {
    const ref = doc(db, 'users', user.uid);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const data = snap.data();
      return {
        uid: data.uid,
        displayName: data.displayName,
        email: data.email,
        photoURL: data.photoURL || '',
        role: data.role === 'admin' ? 'admin' : 'user',
        favoriteTeamId: data.favoriteTeamId || '',
        notificationsEnabled: Boolean(data.notificationsEnabled),
        createdAt: toIso(data.createdAt),
        updatedAt: toIso(data.updatedAt),
      };
    }

    const profile: UserProfile = {
      uid: user.uid,
      displayName: (user.displayName || user.email?.split('@')[0] || 'DCPL Fan').slice(0, 80),
      email: (user.email || '').slice(0, 160),
      photoURL: (user.photoURL || '').slice(0, 500),
      role: 'user',
      favoriteTeamId: '',
      notificationsEnabled: false,
    };

    await setDoc(ref, {
      ...profile,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return profile;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function checkIsAdmin(uid: string): Promise<boolean> {
  const currentUser = auth.currentUser;
  // Firestore security rules strictly require email_verified == true for ALL admin operations
  if (!currentUser || currentUser.uid !== uid || currentUser.emailVerified !== true) {
    return false;
  }

  // Server-side verification via Firebase ID token (never exposes admin email to client)
  try {
    const token = await currentUser.getIdToken();
    if (token) {
      const res = await fetch('/api/auth/admin-status', {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = (await res.json()) as { isAdmin?: boolean };
        if (data.isAdmin === true) return true;
      }
    }
  } catch {
    // Offline or network unavailable — fall through to Firestore /admins/{uid} check
  }
  try {
    const snap = await getDocPreferServer(doc(db, 'admins', uid));
    return snap.exists();
  } catch {
    return false;
  }
}

/**
 * Forces a fresh Firebase Auth token check and verifies that the active session
 * has emailVerified === true and valid DCPL Administrator authorization BEFORE
 * attempting privileged Firestore writes.
 */
export async function assertVerifiedAdminSession(): Promise<{ uid: string }> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    const gate = evaluateAdminWriteAccess({ signedIn: false, emailVerified: false, isAuthorizedAdmin: false });
    throw new Error(gate.reason);
  }
  // Ensure the Firebase Auth token is fresh before starting multi-batch writes
  try {
    await currentUser.getIdToken(true);
  } catch {
    // Fall back to cached valid token if token refresh is transiently unavailable
  }
  const authorized = await checkIsAdmin(currentUser.uid);
  const gate = evaluateAdminWriteAccess({
    signedIn: true,
    emailVerified: currentUser.emailVerified === true,
    isAuthorizedAdmin: authorized,
  });
  if (!gate.allowed) {
    throw new Error(gate.reason);
  }
  return { uid: currentUser.uid };
}

/**
 * Checks authoritative server existence for a specific set of target document IDs
 * in a collection so retries after partial imports never create duplicates or
 * accidentally call set() with createdAt on an already-existing document.
 */
async function fetchExistingIdsForTargets(colName: string, targetIds: string[]): Promise<Set<string>> {
  const uniqueIds = Array.from(new Set(targetIds.filter(Boolean)));
  const existing = new Set<string>();
  if (uniqueIds.length === 0) return existing;

  // For small sets, direct server getDoc per target ID is exact and immune to collection limit() gaps;
  // for larger sets, seed with server collection scan then verify any remaining IDs directly.
  const CONCURRENCY = 20;
  for (let i = 0; i < uniqueIds.length; i += CONCURRENCY) {
    const slice = uniqueIds.slice(i, i + CONCURRENCY);
    const snaps = await Promise.all(
      slice.map(async (id) => {
        try {
          const snap = await getDocPreferServer(doc(db, colName, id));
          return snap.exists() ? id : null;
        } catch {
          return null;
        }
      }),
    );
    for (const foundId of snaps) {
      if (foundId) existing.add(foundId);
    }
  }
  return existing;
}

/**
 * Quota-efficient authoritative fetch for reference collections (bounded with limit).
 * Never injects hardcoded demo/seed records — empty Firestore collections return [].
 */
export async function fetchReferenceCollections(): Promise<{
  seasons: Season[];
  teams: Team[];
  duoTeams: DuoTeam[];
  players: Player[];
  performances: PlayerPerformance[];
  manualPlayerStats: ManualPlayerStat[];
  standings: Standing[];
  duoStandings: DuoStanding[];
  seasonAwards: SeasonAward[];
  champions: ChampionRecord[];
  fromFirestore: boolean;
  fromCache: boolean;
  demoCleared: boolean;
  activeSeasonId: string;
  error?: string;
}> {
  try {
    const [
      seasonsSnap,
      teamsSnap,
      duoTeamsSnap,
      playersSnap,
      perfSnap,
      manualStatsSnap,
      standingsSnap,
      duoStandingsSnap,
      awardsSnap,
      championsSnap,
      siteCfgSnap,
    ] = await Promise.all([
      getDocsPreferServer(query(collection(db, 'seasons'), limit(30))),
      getDocsPreferServer(query(collection(db, 'teams'), limit(120))),
      getDocsPreferServer(query(collection(db, 'duoTeams'), limit(100))),
      getDocsPreferServer(query(collection(db, 'players'), limit(300))),
      getDocsPreferServer(query(collection(db, 'performances'), limit(500))),
      getDocsPreferServer(query(collection(db, 'manualPlayerStats'), limit(400))),
      getDocsPreferServer(query(collection(db, 'standings'), limit(300))),
      getDocsPreferServer(query(collection(db, 'duoStandings'), limit(200))),
      getDocsPreferServer(query(collection(db, 'seasonAwards'), limit(100))),
      getDocsPreferServer(query(collection(db, 'champions'), limit(100))),
      getDocPreferServer(doc(db, 'settings', 'site_config')),
    ]);

    const siteCfgData = siteCfgSnap.exists() ? siteCfgSnap.data() : null;
    const demoCleared = Boolean(siteCfgData?.demoCleared === true);
    const activeSeasonId = typeof siteCfgData?.activeSeasonId === 'string' ? siteCfgData.activeSeasonId : '';
    const fromCache = Boolean(
      seasonsSnap.metadata.fromCache &&
        teamsSnap.metadata.fromCache &&
        siteCfgSnap.metadata.fromCache,
    );

    return {
      seasons: seasonsSnap.docs.map((d) => ({ ...(d.data() as Season), id: d.id })),
      teams: teamsSnap.docs.map((d) => ({ ...(d.data() as Team), id: d.id })),
      duoTeams: duoTeamsSnap.docs.map((d) => ({ ...(d.data() as DuoTeam), id: d.id })),
      players: playersSnap.docs.map((d) => ({ ...(d.data() as Player), id: d.id })),
      performances: perfSnap.docs.map((d) => ({ ...(d.data() as PlayerPerformance), id: d.id })),
      manualPlayerStats: manualStatsSnap.docs.map((d) => {
        const raw = d.data();
        return {
          ...(raw as ManualPlayerStat),
          id: d.id,
          createdAt: toIso(raw.createdAt),
          updatedAt: toIso(raw.updatedAt),
        };
      }),
      standings: standingsSnap.docs.map((d) => ({ ...(d.data() as Standing), id: d.id })),
      duoStandings: duoStandingsSnap.docs.map((d) => ({ ...(d.data() as DuoStanding), id: d.id })),
      seasonAwards: awardsSnap.docs.map((d) => {
        const raw = d.data();
        return {
          ...(raw as SeasonAward),
          id: d.id,
          createdAt: toIso(raw.createdAt),
          updatedAt: toIso(raw.updatedAt),
        };
      }),
      champions: championsSnap.docs.map((d) => {
        const raw = d.data();
        return {
          ...(raw as ChampionRecord),
          id: d.id,
          createdAt: toIso(raw.createdAt),
          updatedAt: toIso(raw.updatedAt),
        };
      }),
      fromFirestore: true,
      fromCache,
      demoCleared,
      activeSeasonId,
    };
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Unable to connect to Cloud Firestore.';
    console.error('Failed to fetch reference collections from Firestore:', error);
    return {
      seasons: [],
      teams: [],
      duoTeams: [],
      players: [],
      performances: [],
      manualPlayerStats: [],
      standings: [],
      duoStandings: [],
      seasonAwards: [],
      champions: [],
      fromFirestore: false,
      fromCache: false,
      demoCleared: true,
      activeSeasonId: '',
      error: msg,
    };
  }
}

/**
 * Real-time listeners for live tournament collections (matches, duoMatches, settings, announcements, notifications).
 * Bounded with limit() to control Firestore quota usage.
 * Never injects demo/seed data when collections are empty, and prevents stale IndexedDB snapshots
 * from flashing deleted records before server confirmation when online.
 */
export function subscribeLiveTournamentData(callbacks: {
  onMatches: (matches: Match[], fromCache: boolean) => void;
  onDuoMatches?: (matches: DuoMatch[], fromCache: boolean) => void;
  onBackgrounds: (bg: BackgroundSettings) => void;
  onSiteConfig: (cfg: SiteConfig) => void;
  onRules: (rules: RulesSection[]) => void;
  onAnnouncements: (items: Announcement[]) => void;
  onNotifications: (items: NotificationItem[]) => void;
  onInitialLiveReady?: () => void;
  onError?: (message: string) => void;
}): Unsubscribe {
  const unsubs: Unsubscribe[] = [];
  const requiredKeys = new Set<string>(['matches', 'site_config', 'backgrounds']);
  if (callbacks.onDuoMatches) requiredKeys.add('duoMatches');
  const readyKeys = new Set<string>();
  let initialNotified = false;
  let allowCachedFallback = !isBrowserOnline();

  const markReady = (key: string) => {
    readyKeys.add(key);
    if (!initialNotified && [...requiredKeys].every((k) => readyKeys.has(k))) {
      initialNotified = true;
      callbacks.onInitialLiveReady?.();
    }
  };

  // Slow-network safety guard: if server confirmation takes > 3.5s, allow cached real Firestore docs
  // so slow mobile connections never hang on an infinite spinner.
  const pendingCacheFlush: Array<() => void> = [];
  const slowNetTimer =
    typeof window !== 'undefined'
      ? window.setTimeout(() => {
          allowCachedFallback = true;
          while (pendingCacheFlush.length > 0) {
            const fn = pendingCacheFlush.shift();
            fn?.();
          }
          if (!initialNotified) {
            initialNotified = true;
            callbacks.onInitialLiveReady?.();
          }
        }, 3500)
      : null;

  const shouldAcceptSnapshot = (fromCache: boolean, key: string, replay: () => void): boolean => {
    if (!fromCache || allowCachedFallback || !isBrowserOnline()) {
      markReady(key);
      return true;
    }
    // Online & still waiting for authoritative server snapshot: defer cached snapshot unless network is slow
    pendingCacheFlush.push(() => {
      if (!readyKeys.has(key)) {
        replay();
        markReady(key);
      }
    });
    return false;
  };

  const reportError = (label: string, err: unknown) => {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`Firestore live listener error (${label}):`, err);
    callbacks.onError?.(`Unable to sync ${label}: ${msg}`);
    markReady(label);
  };

  unsubs.push(
    onSnapshot(
      query(collection(db, 'matches'), limit(150)),
      { includeMetadataChanges: true },
      (snap) => {
        const emit = () => {
          const items = snap.empty ? [] : snap.docs.map((d) => ({ ...(d.data() as Match), id: d.id }));
          callbacks.onMatches(items, snap.metadata.fromCache);
        };
        if (shouldAcceptSnapshot(snap.metadata.fromCache, 'matches', emit)) {
          emit();
        }
      },
      (err) => reportError('matches', err),
    ),
  );

  if (callbacks.onDuoMatches) {
    unsubs.push(
      onSnapshot(
        query(collection(db, 'duoMatches'), limit(150)),
        { includeMetadataChanges: true },
        (snap) => {
          const emit = () => {
            const items = snap.empty ? [] : snap.docs.map((d) => ({ ...(d.data() as DuoMatch), id: d.id }));
            callbacks.onDuoMatches?.(items, snap.metadata.fromCache);
          };
          if (shouldAcceptSnapshot(snap.metadata.fromCache, 'duoMatches', emit)) {
            emit();
          }
        },
        (err) => reportError('duoMatches', err),
      ),
    );
  }

  unsubs.push(
    onSnapshot(
      doc(db, 'settings', 'backgrounds'),
      { includeMetadataChanges: true },
      (snap) => {
        const emit = () => {
          if (snap.exists()) {
            const d = snap.data();
            callbacks.onBackgrounds({
              id: 'backgrounds',
              mobileBackgroundUrl:
                typeof d.mobileBackgroundUrl === 'string'
                  ? d.mobileBackgroundUrl
                  : DEFAULT_BACKGROUNDS.mobileBackgroundUrl,
              desktopBackgroundUrl:
                typeof d.desktopBackgroundUrl === 'string'
                  ? d.desktopBackgroundUrl
                  : DEFAULT_BACKGROUNDS.desktopBackgroundUrl,
              defaultMobileBackgroundUrl: d.defaultMobileBackgroundUrl || DEFAULT_BACKGROUNDS.defaultMobileBackgroundUrl,
              defaultDesktopBackgroundUrl:
                d.defaultDesktopBackgroundUrl || DEFAULT_BACKGROUNDS.defaultDesktopBackgroundUrl,
              overlayOpacity: typeof d.overlayOpacity === 'number' ? d.overlayOpacity : DEFAULT_BACKGROUNDS.overlayOpacity,
              updatedBy: d.updatedBy,
              updatedAt: toIso(d.updatedAt),
            });
          } else {
            callbacks.onBackgrounds(DEFAULT_BACKGROUNDS);
          }
        };
        if (shouldAcceptSnapshot(snap.metadata.fromCache, 'backgrounds', emit)) {
          emit();
        }
      },
      (err) => reportError('backgrounds', err),
    ),
  );

  unsubs.push(
    onSnapshot(
      doc(db, 'settings', 'site_config'),
      { includeMetadataChanges: true },
      (snap) => {
        const emit = () => {
          if (snap.exists()) {
            const d = snap.data();
            callbacks.onSiteConfig({
              ...DEFAULT_SITE_CONFIG,
              ...(d as Partial<SiteConfig>),
              id: 'site_config',
              demoCleared: Boolean(d.demoCleared === true),
              updatedAt: toIso(d.updatedAt),
            });
          } else {
            callbacks.onSiteConfig(DEFAULT_SITE_CONFIG);
          }
        };
        if (shouldAcceptSnapshot(snap.metadata.fromCache, 'site_config', emit)) {
          emit();
        }
      },
      (err) => reportError('site_config', err),
    ),
  );

  unsubs.push(
    onSnapshot(
      doc(db, 'settings', 'rules'),
      (snap) => {
        if (snap.exists() && Array.isArray(snap.data().rulesSections)) {
          callbacks.onRules(snap.data().rulesSections as RulesSection[]);
        } else {
          callbacks.onRules(DEFAULT_RULES_SECTIONS);
        }
      },
      (err) => reportError('rules', err),
    ),
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, 'announcements'), orderBy('createdAt', 'desc'), limit(40)),
      { includeMetadataChanges: true },
      (snap) => {
        const emit = () => {
          if (snap.empty) {
            callbacks.onAnnouncements([]);
          } else {
            callbacks.onAnnouncements(
              snap.docs.map((d) => {
                const raw = d.data();
                return { ...(raw as Announcement), id: d.id, createdAt: toIso(raw.createdAt) };
              }),
            );
          }
        };
        if (!snap.metadata.fromCache || allowCachedFallback || !isBrowserOnline()) {
          emit();
        } else {
          pendingCacheFlush.push(emit);
        }
      },
      (err) => reportError('announcements', err),
    ),
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, 'notifications'), orderBy('createdAt', 'desc'), limit(50)),
      { includeMetadataChanges: true },
      (snap) => {
        const emit = () => {
          if (snap.empty) {
            callbacks.onNotifications([]);
          } else {
            callbacks.onNotifications(
              snap.docs.map((d) => {
                const raw = d.data();
                return { ...(raw as NotificationItem), id: d.id, createdAt: toIso(raw.createdAt) };
              }),
            );
          }
        };
        if (!snap.metadata.fromCache || allowCachedFallback || !isBrowserOnline()) {
          emit();
        } else {
          pendingCacheFlush.push(emit);
        }
      },
      (err) => reportError('notifications', err),
    ),
  );

  return () => {
    if (slowNetTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(slowNetTimer);
    }
    for (const u of unsubs) u();
  };
}

async function getExistingDocIds(colName: string, cap = 500): Promise<Set<string>> {
  try {
    const snap = await getDocsPreferServer(query(collection(db, colName), limit(cap)));
    return new Set(snap.docs.map((d) => d.id));
  } catch {
    return new Set();
  }
}

export async function saveBackgroundSettingsToFirestore(bg: BackgroundSettings): Promise<void> {
  const path = 'settings/backgrounds';
  try {
    await setDoc(doc(db, 'settings', 'backgrounds'), {
      id: 'backgrounds',
      mobileBackgroundUrl: bg.mobileBackgroundUrl.slice(0, 2000),
      desktopBackgroundUrl: bg.desktopBackgroundUrl.slice(0, 2000),
      defaultMobileBackgroundUrl: bg.defaultMobileBackgroundUrl.slice(0, 500),
      defaultDesktopBackgroundUrl: bg.defaultDesktopBackgroundUrl.slice(0, 500),
      overlayOpacity: Number(bg.overlayOpacity),
      updatedBy: 'DCPL Administrator',
      updatedAt: serverTimestamp(),
    });
    await logAdminAudit(
      'UPDATE_BACKGROUNDS',
      'settings',
      'backgrounds',
      `Updated responsive backgrounds (mobile=${bg.mobileBackgroundUrl ? 'custom/set' : 'removed'}, desktop=${bg.desktopBackgroundUrl ? 'custom/set' : 'removed'})`,
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveSiteConfigToFirestore(cfg: SiteConfig): Promise<void> {
  const path = 'settings/site_config';
  try {
    await setDoc(doc(db, 'settings', 'site_config'), {
      id: 'site_config',
      appName: cfg.appName.slice(0, 80),
      tagline: cfg.tagline.slice(0, 160),
      primaryColor: cfg.primaryColor.slice(0, 24),
      accentColor: cfg.accentColor.slice(0, 24),
      logoUrl: cfg.logoUrl.slice(0, 1000),
      bannerUrl: cfg.bannerUrl.slice(0, 1000),
      activeSeasonId: cfg.activeSeasonId.slice(0, 128),
      homepageSections: cfg.homepageSections,
      pwaInstallHeadline: cfg.pwaInstallHeadline.slice(0, 120),
      pwaInstallNote: cfg.pwaInstallNote.slice(0, 300),
      demoCleared: Boolean(cfg.demoCleared),
      updatedBy: 'DCPL Administrator',
      updatedAt: serverTimestamp(),
    });
    await logAdminAudit('UPDATE_SITE_CONFIG', 'settings', 'site_config', `Updated site appearance & branding (${cfg.appName})`);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveSeasonToFirestore(season: Season, isNew: boolean): Promise<void> {
  const id = sanitizeId(season.id);
  const path = `seasons/${id}`;
  try {
    const payload = {
      id,
      name: season.name.slice(0, 80),
      year: Number(season.year),
      status: season.status,
      oversPerInnings: Number(season.oversPerInnings),
      championTeamId: season.championTeamId || '',
      runnerUpTeamId: season.runnerUpTeamId || '',
      mvpPlayerId: season.mvpPlayerId || '',
      startDate: season.startDate || '',
      endDate: season.endDate || '',
      isDemo: isNew ? false : Boolean(season.isDemo === true),
      updatedAt: serverTimestamp(),
    };
    const ref = doc(db, 'seasons', id);
    const existsSnap = isNew ? null : await getDoc(ref);
    if (!existsSnap || !existsSnap.exists()) {
      await setDoc(ref, { ...payload, createdAt: serverTimestamp() });
    } else {
      await updateDoc(ref, payload);
    }
    await logAdminAudit(isNew ? 'CREATE_SEASON' : 'UPDATE_SEASON', 'season', id, `${season.name} (${season.status})`);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveTeamToFirestore(team: Team, isNew: boolean): Promise<void> {
  const id = sanitizeId(team.id);
  const path = `teams/${id}`;
  try {
    const payload = {
      id,
      seasonId: sanitizeId(team.seasonId),
      name: team.name.slice(0, 80),
      shortName: team.shortName.toUpperCase().slice(0, 8),
      primaryColor: team.primaryColor.slice(0, 20),
      secondaryColor: (team.secondaryColor || '#0F172A').slice(0, 20),
      logoUrl: (team.logoUrl || '').slice(0, 600),
      captainName: (team.captainName || '').slice(0, 80),
      homeGround: (team.homeGround || '').slice(0, 100),
      titlesCount: Number(team.titlesCount || 0),
      isDemo: isNew ? false : Boolean(team.isDemo === true),
      updatedAt: serverTimestamp(),
    };
    const ref = doc(db, 'teams', id);
    const existsSnap = isNew ? null : await getDoc(ref);
    if (!existsSnap || !existsSnap.exists()) {
      await setDoc(ref, { ...payload, createdAt: serverTimestamp() });
    } else {
      await updateDoc(ref, payload);
    }
    await logAdminAudit(isNew ? 'CREATE_TEAM' : 'UPDATE_TEAM', 'team', id, `${team.name} (${team.shortName})`);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteTeamFromFirestore(teamId: string): Promise<void> {
  const path = `teams/${teamId}`;
  try {
    await deleteDoc(doc(db, 'teams', teamId));
    await logAdminAudit('DELETE_TEAM', 'team', teamId, `Deleted team ${teamId}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveDuoTeamToFirestore(duoTeam: DuoTeam, isNew: boolean): Promise<void> {
  const id = sanitizeId(duoTeam.id);
  const path = `duoTeams/${id}`;
  try {
    const payload = {
      id,
      seasonId: sanitizeId(duoTeam.seasonId),
      name: duoTeam.name.slice(0, 80),
      shortName: duoTeam.shortName.toUpperCase().slice(0, 8),
      primaryColor: duoTeam.primaryColor.slice(0, 20),
      player1Name: duoTeam.player1Name.slice(0, 80),
      player2Name: duoTeam.player2Name.slice(0, 80),
      homeGround: (duoTeam.homeGround || '').slice(0, 100),
      logoUrl: (duoTeam.logoUrl || '').slice(0, 600),
      isDemo: isNew ? false : Boolean(duoTeam.isDemo === true),
      updatedAt: serverTimestamp(),
    };
    const ref = doc(db, 'duoTeams', id);
    const existsSnap = isNew ? null : await getDoc(ref);
    if (!existsSnap || !existsSnap.exists()) {
      await setDoc(ref, { ...payload, createdAt: serverTimestamp() });
    } else {
      await updateDoc(ref, payload);
    }
    await logAdminAudit(
      isNew ? 'CREATE_DUO_TEAM' : 'UPDATE_DUO_TEAM',
      'duoTeam',
      id,
      `${duoTeam.name} (${duoTeam.player1Name} & ${duoTeam.player2Name})`,
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteDuoTeamFromFirestore(duoTeamId: string): Promise<void> {
  const path = `duoTeams/${duoTeamId}`;
  try {
    await deleteDoc(doc(db, 'duoTeams', duoTeamId));
    await logAdminAudit('DELETE_DUO_TEAM', 'duoTeam', duoTeamId, `Deleted Duo team ${duoTeamId}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/**
 * Saves or updates a Duo Championship match AND atomically recalculates the season's separate Duo Points Table.
 */
export async function saveDuoMatchAndRecalculateStandings(
  match: DuoMatch,
  allDuoTeams: DuoTeam[],
  allDuoMatches: DuoMatch[],
  isNew: boolean,
): Promise<void> {
  const id = sanitizeId(match.id);
  const path = `duoMatches/${id}`;
  try {
    const payload = {
      id,
      seasonId: sanitizeId(match.seasonId),
      matchNumber: Number(match.matchNumber),
      stage: match.stage,
      duoTeamAId: sanitizeId(match.duoTeamAId),
      duoTeamBId: sanitizeId(match.duoTeamBId),
      teamAPlayerSlot: match.teamAPlayerSlot,
      teamAPlayerName: match.teamAPlayerName.slice(0, 80),
      teamBPlayerSlot: match.teamBPlayerSlot,
      teamBPlayerName: match.teamBPlayerName.slice(0, 80),
      venue: match.venue.slice(0, 120),
      scheduledAt: match.scheduledAt.slice(0, 40),
      status: match.status,
      oversLimit: Number(match.oversLimit),
      winnerTeamId: match.winnerTeamId || '',
      resultSummary: (match.resultSummary || '').slice(0, 200),
      inningsA: match.inningsA
        ? {
            battingTeamId: match.inningsA.battingTeamId,
            runs: Number(match.inningsA.runs),
            wickets: Number(match.inningsA.wickets),
            overs: Number(match.inningsA.overs),
            allOut: Boolean(match.inningsA.allOut || Number(match.inningsA.wickets) >= 10),
          }
        : {
            battingTeamId: match.duoTeamAId,
            runs: 0,
            wickets: 0,
            overs: 0,
            allOut: false,
          },
      inningsB: match.inningsB
        ? {
            battingTeamId: match.inningsB.battingTeamId,
            runs: Number(match.inningsB.runs),
            wickets: Number(match.inningsB.wickets),
            overs: Number(match.inningsB.overs),
            allOut: Boolean(match.inningsB.allOut || Number(match.inningsB.wickets) >= 10),
          }
        : {
            battingTeamId: match.duoTeamBId,
            runs: 0,
            wickets: 0,
            overs: 0,
            allOut: false,
          },
      lastUpdatedAt: new Date().toISOString(),
      publishedBy: 'DCPL Administrator',
      isDemo: isNew ? false : Boolean(match.isDemo === true),
      updatedAt: serverTimestamp(),
    };

    const nextMatches = isNew
      ? [...allDuoMatches.filter((m) => m.id !== id), { ...match, id }]
      : allDuoMatches.map((m) => (m.id === id ? { ...match, id } : m));

    const duoStandings = calculateDuoPointsTable(match.seasonId, allDuoTeams, nextMatches);
    const existingDuoStandingSnaps = await Promise.all(
      duoStandings.map((st) => getDoc(doc(db, 'duoStandings', st.id)).catch(() => null)),
    );
    const manualLockedIds = new Set<string>();
    for (const snap of existingDuoStandingSnaps) {
      if (snap && snap.exists() && snap.data()?.manualOverride === true) {
        manualLockedIds.add(snap.id);
      }
    }

    const matchRef = doc(db, 'duoMatches', id);
    const existingMatchSnap = isNew ? null : await getDoc(matchRef);
    const beforeData = existingMatchSnap?.exists() ? (existingMatchSnap.data() as Record<string, unknown>) : undefined;
    const batch = writeBatch(db);
    if (!existingMatchSnap || !existingMatchSnap.exists()) {
      batch.set(matchRef, { ...payload, createdAt: serverTimestamp() });
    } else {
      batch.update(matchRef, payload);
    }

    for (const st of duoStandings) {
      if (manualLockedIds.has(st.id)) continue;
      batch.set(doc(db, 'duoStandings', st.id), {
        ...buildDuoStandingWritePayload({ ...st, manualOverride: false }),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
    await recordRecentUpdate({
      action: isNew ? 'create' : 'update',
      entityType: 'duoMatch',
      entityId: id,
      recordName: `Duo Match #${match.matchNumber}`,
      summary: `${isNew ? 'Scheduled' : 'Updated'} Duo Match #${match.matchNumber} (${match.status})`,
      collectionName: 'duoMatches',
      canUndo: true,
      beforeSnapshot: beforeData,
      afterSnapshot: payload as unknown as Record<string, unknown>,
    });
    await logAdminAudit(
      isNew ? 'CREATE_DUO_MATCH' : 'UPDATE_DUO_MATCH',
      'duoMatch',
      id,
      `Duo Match #${match.matchNumber} (${match.status}) — Duo Points Table updated`,
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteDuoMatchAndRecalculateStandings(
  match: DuoMatch,
  allDuoTeams: DuoTeam[],
  allDuoMatches: DuoMatch[],
): Promise<void> {
  const path = `duoMatches/${match.id}`;
  try {
    const remaining = allDuoMatches.filter((m) => m.id !== match.id);
    const duoStandings = calculateDuoPointsTable(match.seasonId, allDuoTeams, remaining);
    const existingDuoStandingSnaps = await Promise.all(
      duoStandings.map((st) => getDoc(doc(db, 'duoStandings', st.id)).catch(() => null)),
    );
    const manualLockedIds = new Set<string>();
    for (const snap of existingDuoStandingSnaps) {
      if (snap && snap.exists() && snap.data()?.manualOverride === true) {
        manualLockedIds.add(snap.id);
      }
    }

    const batch = writeBatch(db);
    batch.delete(doc(db, 'duoMatches', match.id));
    for (const st of duoStandings) {
      if (manualLockedIds.has(st.id)) continue;
      batch.set(doc(db, 'duoStandings', st.id), {
        ...buildDuoStandingWritePayload({ ...st, manualOverride: false }),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
    await logAdminAudit('DELETE_DUO_MATCH', 'duoMatch', match.id, `Deleted Duo Match #${match.matchNumber} and recalculated Duo standings`);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function savePlayerToFirestore(player: Player, isNew: boolean): Promise<void> {
  const id = sanitizeId(player.id);
  const careerId = sanitizeId(player.careerId || normalizePlayerKey(player.name) || player.name.toLowerCase());
  const path = `players/${id}`;
  try {
    const safeStatus = normalizePlayerStatus(player.status);
    const payload: Record<string, unknown> = {
      id,
      careerId,
      seasonId: sanitizeId(player.seasonId),
      teamId: sanitizeId(player.teamId),
      name: player.name.trim().slice(0, 80),
      role: player.role,
      battingStyle: (player.battingStyle || '').slice(0, 60),
      bowlingStyle: (player.bowlingStyle || '').slice(0, 60),
      jerseyNumber: Number(player.jerseyNumber || 0),
      photoUrl: '',
      bio: (player.bio || '').slice(0, 300),
      hatTricks: Math.max(0, Math.min(50, Number(player.hatTricks || 0))),
      isHallOfFame: Boolean(player.isHallOfFame),
      hallOfFameNote: (player.hallOfFameNote || '').slice(0, 240),
      status: safeStatus,
      ...(player.statusUpdatedAt ? { statusUpdatedAt: player.statusUpdatedAt.slice(0, 40) } : {}),
      ...(player.statusReason !== undefined ? { statusReason: player.statusReason.slice(0, 240) } : {}),
      ...(Array.isArray(player.statusHistory) ? { statusHistory: player.statusHistory.slice(-25) } : {}),
      isDemo: isNew ? false : Boolean(player.isDemo === true),
      updatedAt: serverTimestamp(),
    };
    const ref = doc(db, 'players', id);
    const existsSnap = isNew ? null : await getDoc(ref);
    const beforeData = existsSnap?.exists() ? (existsSnap.data() as Record<string, unknown>) : undefined;
    if (!existsSnap || !existsSnap.exists()) {
      await setDoc(ref, { ...payload, createdAt: serverTimestamp() });
      await recordRecentUpdate({
        action: 'create',
        entityType: 'player',
        entityId: id,
        recordName: player.name.trim(),
        summary: `Added player ${player.name.trim()} (${player.role}, ${safeStatus})`,
        collectionName: 'players',
        canUndo: true,
        afterSnapshot: payload,
      });
    } else {
      await updateDoc(ref, payload);
      await recordRecentUpdate({
        action: 'update',
        entityType: 'player',
        entityId: id,
        recordName: player.name.trim(),
        summary: `Updated player ${player.name.trim()} (${safeStatus})`,
        collectionName: 'players',
        canUndo: true,
        beforeSnapshot: beforeData,
        afterSnapshot: payload,
      });
    }
    await logAdminAudit(isNew ? 'CREATE_PLAYER' : 'UPDATE_PLAYER', 'player', id, `${player.name} (${player.role}, ${safeStatus})`);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deletePlayerFromFirestore(playerId: string): Promise<void> {
  const path = `players/${playerId}`;
  try {
    const ref = doc(db, 'players', playerId);
    const snap = await getDoc(ref);
    const beforeData = snap.exists() ? (snap.data() as Record<string, unknown>) : undefined;
    await deleteDoc(ref);
    await recordRecentUpdate({
      action: 'delete',
      entityType: 'player',
      entityId: playerId,
      recordName: String(beforeData?.name || playerId),
      summary: `Deleted player profile ${String(beforeData?.name || playerId)} (historical matches preserved)`,
      collectionName: 'players',
      canUndo: Boolean(beforeData),
      beforeSnapshot: beforeData,
    });
    await logAdminAudit('DELETE_PLAYER', 'player', playerId, `Deleted player ${playerId}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/**
 * Supports the two explicit Player Deletion modes requested by DCPL Admin, plus
 * optional team/duo unlinking so demo players and team-derived captains/duo players
 * actually disappear from the directory instead of reappearing from `teams`/`duoTeams`:
 * 1. `profile_only`: removes the player's profile doc(s) from `players` while keeping stats/history intact.
 * 2. `profile_and_history`: permanently removes the player's profile doc(s) AND ONLY their linked
 *    `performances`, `manualPlayerStats`, and `seasonAwards` without touching other players, real teams,
 *    real matches, points tables, or champions.
 * - When `linkedDemoTeamsToDelete` or `linkedDemoDuoTeamsToDelete` are passed, those demo team/duoTeam docs
 *   (and their demo standings & demo matches) are permanently removed.
 * - When `linkedRealTeamsToClearCaptain` are passed, ONLY `captainName` is cleared (`''`) so real team
 *   records, standings, and matches stay 100% preserved.
 */
export async function deletePlayerWithModeInFirestore(input: {
  mode: 'profile_only' | 'profile_and_history';
  careerId: string;
  playerName: string;
  playerDocs: Player[];
  linkedPerformances: PlayerPerformance[];
  linkedManualStats: ManualPlayerStat[];
  linkedAwards: SeasonAward[];
  linkedDemoTeamsToDelete?: Team[];
  linkedRealTeamsToClearCaptain?: Team[];
  linkedDemoDuoTeamsToDelete?: DuoTeam[];
  linkedDemoMatchesToDelete?: Match[];
  linkedDemoDuoMatchesToDelete?: DuoMatch[];
}): Promise<{
  deletedProfiles: number;
  deletedLinkedRecords: number;
  deletedDemoTeamRecords: number;
  clearedCaptainTeams: number;
}> {
  await assertVerifiedAdminSession();
  const path = `players/${input.careerId}`;
  try {
    const deleteMap = new Map<string, { col: ManagedCollectionName; id: string }>();
    const addDelete = (col: ManagedCollectionName, id: string) => {
      if (!id) return;
      deleteMap.set(`${col}/${id}`, { col, id });
    };

    for (const p of input.playerDocs) {
      addDelete('players', p.id);
    }
    if (input.mode === 'profile_and_history') {
      for (const pf of input.linkedPerformances) {
        addDelete('performances', pf.id);
      }
      for (const ms of input.linkedManualStats) {
        addDelete('manualPlayerStats', ms.id);
      }
      for (const aw of input.linkedAwards) {
        addDelete('seasonAwards', aw.id);
      }
    }

    const demoTeamsToDelete = input.linkedDemoTeamsToDelete || [];
    for (const dt of demoTeamsToDelete) {
      addDelete('teams', dt.id);
      addDelete('standings', `${dt.seasonId}_${dt.id}`);
    }

    const demoDuoTeamsToDelete = input.linkedDemoDuoTeamsToDelete || [];
    for (const ddt of demoDuoTeamsToDelete) {
      addDelete('duoTeams', ddt.id);
      addDelete('duoStandings', `${ddt.seasonId}_${ddt.id}`);
    }

    for (const dm of input.linkedDemoMatchesToDelete || []) {
      addDelete('matches', dm.id);
    }
    for (const ddm of input.linkedDemoDuoMatchesToDelete || []) {
      addDelete('duoMatches', ddm.id);
    }

    const refsToDelete = Array.from(deleteMap.values());
    const realTeamsToClear = input.linkedRealTeamsToClearCaptain || [];

    let primaryBefore: Record<string, unknown> | undefined;
    if (
      input.playerDocs.length === 1 &&
      input.mode === 'profile_only' &&
      demoTeamsToDelete.length === 0 &&
      demoDuoTeamsToDelete.length === 0 &&
      realTeamsToClear.length === 0
    ) {
      const snap = await getDoc(doc(db, 'players', input.playerDocs[0].id));
      primaryBefore = snap.exists() ? (snap.data() as Record<string, unknown>) : undefined;
    }

    const CHUNK = 350;
    for (let i = 0; i < refsToDelete.length; i += CHUNK) {
      const batch = writeBatch(db);
      for (const item of refsToDelete.slice(i, i + CHUNK)) {
        batch.delete(doc(db, item.col, item.id));
      }
      await batch.commit();
    }

    // Clear captainName on linked real teams (preserving real team, standings, and matches)
    if (realTeamsToClear.length > 0) {
      for (let i = 0; i < realTeamsToClear.length; i += CHUNK) {
        const batch = writeBatch(db);
        for (const t of realTeamsToClear.slice(i, i + CHUNK)) {
          batch.update(doc(db, 'teams', t.id), {
            captainName: '',
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
      }
    }

    const deletedProfiles = input.playerDocs.length;
    const deletedLinkedRecords =
      input.mode === 'profile_and_history'
        ? input.linkedPerformances.length + input.linkedManualStats.length + input.linkedAwards.length
        : 0;
    const deletedDemoTeamRecords =
      demoTeamsToDelete.length +
      demoDuoTeamsToDelete.length +
      (input.linkedDemoMatchesToDelete?.length || 0) +
      (input.linkedDemoDuoMatchesToDelete?.length || 0);
    const clearedCaptainTeams = realTeamsToClear.length;

    const extraNotes: string[] = [];
    if (deletedDemoTeamRecords > 0) {
      extraNotes.push(`${deletedDemoTeamRecords} linked demo team/duo/match doc(s) removed`);
    }
    if (clearedCaptainTeams > 0) {
      extraNotes.push(`captain link cleared on ${clearedCaptainTeams} real team(s)`);
    }
    const extraSuffix = extraNotes.length > 0 ? ` · ${extraNotes.join(', ')}` : '';

    await recordRecentUpdate({
      action: 'delete',
      entityType: 'player',
      entityId: sanitizeId(input.playerDocs[0]?.id || input.careerId),
      recordName: input.playerName,
      summary:
        input.mode === 'profile_only'
          ? `Removed player profile for ${input.playerName} (${deletedProfiles} doc(s)${extraSuffix}; linked history preserved)`
          : `Permanently deleted ${input.playerName} (${deletedProfiles} profile(s) + ${deletedLinkedRecords} linked stat/award record(s)${extraSuffix})`,
      collectionName: primaryBefore ? 'players' : 'multi',
      canUndo: Boolean(primaryBefore),
      beforeSnapshot: primaryBefore,
    });

    await logAdminAudit(
      input.mode === 'profile_only' ? 'DELETE_PLAYER_PROFILE' : 'DELETE_PLAYER_AND_HISTORY',
      'player',
      input.careerId,
      `${input.playerName}: mode=${input.mode}, profiles=${deletedProfiles}, linked=${deletedLinkedRecords}, demoTeamDocs=${deletedDemoTeamRecords}, clearedCaptains=${clearedCaptainTeams}`,
    );

    return { deletedProfiles, deletedLinkedRecords, deletedDemoTeamRecords, clearedCaptainTeams };
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveManualPlayerStatToFirestore(
  stat: ManualPlayerStat,
  isNew: boolean,
): Promise<void> {
  await assertVerifiedAdminSession();
  const payload = buildManualPlayerStatWritePayload(stat);
  const id = String(payload.id);
  const path = `manualPlayerStats/${id}`;
  try {
    const ref = doc(db, 'manualPlayerStats', id);
    const existsSnap = isNew ? null : await getDoc(ref);
    const beforeData = existsSnap?.exists() ? (existsSnap.data() as Record<string, unknown>) : undefined;
    if (!existsSnap || !existsSnap.exists()) {
      await setDoc(ref, {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await recordRecentUpdate({
        action: 'create',
        entityType: 'manualPlayerStat',
        entityId: id,
        recordName: `${stat.playerName} (${stat.seasonName})`,
        summary: `Saved manual stats for ${stat.playerName} — ${stat.seasonName} (${stat.matchesPlayed}M, ${stat.runs}R, ${stat.wickets}W)`,
        collectionName: 'manualPlayerStats',
        canUndo: true,
        afterSnapshot: payload,
      });
    } else {
      const updateBody = { ...payload };
      delete updateBody.id;
      await updateDoc(ref, {
        ...updateBody,
        updatedAt: serverTimestamp(),
      });
      await recordRecentUpdate({
        action: 'update',
        entityType: 'manualPlayerStat',
        entityId: id,
        recordName: `${stat.playerName} (${stat.seasonName})`,
        summary: `Updated manual stats for ${stat.playerName} — ${stat.seasonName} (${stat.matchesPlayed}M, ${stat.runs}R, ${stat.wickets}W)`,
        collectionName: 'manualPlayerStats',
        canUndo: true,
        beforeSnapshot: beforeData,
        afterSnapshot: payload,
      });
    }
    await logAdminAudit(
      isNew ? 'CREATE_MANUAL_STATS' : 'UPDATE_MANUAL_STATS',
      'manualPlayerStat',
      id,
      `${stat.playerName} (${stat.seasonName}): ${stat.matchesPlayed}M, ${stat.runs}R, ${stat.wickets}W`,
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteManualPlayerStatFromFirestore(statId: string): Promise<void> {
  await assertVerifiedAdminSession();
  const path = `manualPlayerStats/${statId}`;
  try {
    const ref = doc(db, 'manualPlayerStats', statId);
    const snap = await getDoc(ref);
    const beforeData = snap.exists() ? (snap.data() as Record<string, unknown>) : undefined;
    await deleteDoc(ref);
    await recordRecentUpdate({
      action: 'delete',
      entityType: 'manualPlayerStat',
      entityId: statId,
      recordName: String(beforeData?.playerName || statId),
      summary: `Deleted manual stats entry for ${String(beforeData?.playerName || statId)} (${String(beforeData?.seasonName || '')})`,
      collectionName: 'manualPlayerStats',
      canUndo: Boolean(beforeData),
      beforeSnapshot: beforeData,
    });
    await logAdminAudit('DELETE_MANUAL_STATS', 'manualPlayerStat', statId, `Deleted manual stats ${statId}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/**
 * Updates a player's lifecycle status (Active, Retired, Left DCPL, Inactive, Suspended)
 * across all season records for that canonical careerId without ever erasing career stats,
 * historical matches, points tables, awards, or championships.
 */
export async function updatePlayerStatusAcrossCareerInFirestore(input: {
  careerId: string;
  playerName: string;
  allPlayers: Player[];
  nextStatus: PlayerStatus;
  reason?: string;
  fallbackSeasonId?: string;
  fallbackTeamId?: string;
}): Promise<{ updatedCount: number }> {
  const canonicalTarget = normalizePlayerKey(input.careerId || input.playerName);
  const matchedDocs = input.allPlayers.filter(
    (p) => p.isDemo !== true && normalizePlayerKey(p.careerId || p.name) === canonicalTarget,
  );
  const nowIso = new Date().toISOString();
  const path = `players/${canonicalTarget}`;

  try {
    if (matchedDocs.length === 0) {
      // Player exists via team captainName only — create an official player doc so status persists in Firestore
      if (!input.fallbackSeasonId || !input.fallbackTeamId) {
        throw new Error('Could not find a team/season link to save this player status. Please register the player first.');
      }
      const newId = sanitizeId(`pl_${canonicalTarget}_${input.fallbackSeasonId}`);
      const statusData = buildPlayerStatusUpdate({}, input.nextStatus, input.reason || '', 'DCPL Administrator', nowIso);
      const newDocPayload = {
        id: newId,
        careerId: sanitizeId(canonicalTarget),
        seasonId: sanitizeId(input.fallbackSeasonId),
        teamId: sanitizeId(input.fallbackTeamId),
        name: input.playerName.trim().slice(0, 80),
        role: 'all-rounder' as const,
        battingStyle: '',
        bowlingStyle: '',
        jerseyNumber: 0,
        photoUrl: '',
        bio: '',
        hatTricks: 0,
        isHallOfFame: false,
        hallOfFameNote: '',
        ...statusData,
        isDemo: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(doc(db, 'players', newId), newDocPayload);
      await recordRecentUpdate({
        action: 'create',
        entityType: 'player',
        entityId: newId,
        recordName: input.playerName,
        summary: `Set status to ${input.nextStatus} for ${input.playerName}${input.reason ? ` (${input.reason})` : ''}`,
        collectionName: 'players',
        canUndo: true,
        afterSnapshot: newDocPayload,
      });
      await logAdminAudit('PLAYER_STATUS_CHANGE', 'player', newId, `${input.playerName} -> ${input.nextStatus}`);
      return { updatedCount: 1 };
    }

    const batch = writeBatch(db);
    let primaryBefore: Record<string, unknown> | undefined;
    let primaryId = matchedDocs[0].id;
    let prevStatusLabel = normalizePlayerStatus(matchedDocs[0].status);

    for (let i = 0; i < matchedDocs.length; i++) {
      const p = matchedDocs[i];
      const ref = doc(db, 'players', p.id);
      if (i === 0) {
        const snap = await getDoc(ref);
        primaryBefore = snap.exists() ? (snap.data() as Record<string, unknown>) : (p as unknown as Record<string, unknown>);
        primaryId = p.id;
        prevStatusLabel = normalizePlayerStatus(p.status);
      }
      const statusUpdate = buildPlayerStatusUpdate(p, input.nextStatus, input.reason || '', 'DCPL Administrator', nowIso);
      batch.update(ref, {
        ...statusUpdate,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();

    await recordRecentUpdate({
      action: 'status_change',
      entityType: 'player',
      entityId: primaryId,
      recordName: input.playerName,
      summary: `Status changed: ${prevStatusLabel} → ${input.nextStatus}${input.reason ? ` — ${input.reason}` : ''}`,
      collectionName: 'players',
      canUndo: Boolean(primaryBefore),
      beforeSnapshot: primaryBefore,
      afterSnapshot: {
        ...(primaryBefore || {}),
        status: input.nextStatus,
        statusUpdatedAt: nowIso,
        statusReason: (input.reason || '').slice(0, 240),
      },
    });

    await logAdminAudit(
      'PLAYER_STATUS_CHANGE',
      'player',
      primaryId,
      `${input.playerName}: ${prevStatusLabel} -> ${input.nextStatus}${input.reason ? ` (${input.reason})` : ''}`,
    );
    return { updatedCount: matchedDocs.length };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

/**
 * Advanced Left-DCPL data protection option: deletes ONLY a specific player's individual
 * performance scorecards from Firestore without modifying ANY match result, team innings,
 * points table, or other player's stats.
 */
export async function removePlayerPerformancesOnlyInFirestore(input: {
  careerId: string;
  playerName: string;
  performancesToDelete: PlayerPerformance[];
}): Promise<{ deletedCount: number }> {
  if (!auth.currentUser) throw new Error('Verified administrator sign-in is required.');
  if (input.performancesToDelete.length === 0) return { deletedCount: 0 };

  const path = `performances/${input.careerId}`;
  try {
    const CHUNK = 350;
    for (let i = 0; i < input.performancesToDelete.length; i += CHUNK) {
      const batch = writeBatch(db);
      for (const pf of input.performancesToDelete.slice(i, i + CHUNK)) {
        batch.delete(doc(db, 'performances', pf.id));
      }
      await batch.commit();
    }

    // Record individual reversible recent update if single scorecard, or summary if multiple
    if (input.performancesToDelete.length === 1) {
      const only = input.performancesToDelete[0];
      await recordRecentUpdate({
        action: 'delete',
        entityType: 'performance',
        entityId: only.id,
        recordName: `${input.playerName} (${only.matchId})`,
        summary: `Removed ${input.playerName}'s performance (${only.runs}r, ${only.wickets}w) — match result & team points preserved`,
        collectionName: 'performances',
        canUndo: true,
        beforeSnapshot: only as unknown as Record<string, unknown>,
      });
    } else {
      await recordRecentUpdate({
        action: 'delete',
        entityType: 'performance',
        entityId: sanitizeId(input.careerId),
        recordName: `${input.playerName} (${input.performancesToDelete.length} scorecards)`,
        summary: `Removed ${input.performancesToDelete.length} individual performance scorecards for ${input.playerName}. All match results, innings, and points tables preserved untouched.`,
        collectionName: 'performances',
        canUndo: false,
      });
    }

    await logAdminAudit(
      'REMOVE_PLAYER_PERFORMANCES',
      'performance',
      input.careerId,
      `Removed ${input.performancesToDelete.length} performance(s) for ${input.playerName} without altering match results or standings`,
    );
    return { deletedCount: input.performancesToDelete.length };
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/**
 * Saves or updates a match AND atomically recalculates the entire season's Points Table
 * from scratch so edits/deletions are repeatable and never double-count statistics.
 */
export async function saveMatchAndRecalculateStandings(
  match: Match,
  allTeams: Team[],
  allMatches: Match[],
  isNew: boolean,
): Promise<void> {
  const id = sanitizeId(match.id);
  const path = `matches/${id}`;
  try {
    const payload = {
      id,
      seasonId: sanitizeId(match.seasonId),
      matchNumber: Number(match.matchNumber),
      stage: match.stage,
      teamAId: sanitizeId(match.teamAId),
      teamBId: sanitizeId(match.teamBId),
      venue: match.venue.slice(0, 120),
      scheduledAt: match.scheduledAt.slice(0, 40),
      status: match.status,
      oversLimit: Number(match.oversLimit),
      tossWinnerId: match.tossWinnerId || '',
      tossDecision: match.tossDecision || '',
      winnerTeamId: match.winnerTeamId || '',
      resultSummary: (match.resultSummary || '').slice(0, 200),
      manOfTheMatchId: match.manOfTheMatchId || '',
      inningsA: match.inningsA
        ? {
            battingTeamId: match.inningsA.battingTeamId,
            runs: Number(match.inningsA.runs),
            wickets: Number(match.inningsA.wickets),
            overs: Number(match.inningsA.overs),
            allOut: Boolean(match.inningsA.allOut || Number(match.inningsA.wickets) >= 10),
          }
        : {
            battingTeamId: match.teamAId,
            runs: 0,
            wickets: 0,
            overs: 0,
            allOut: false,
          },
      inningsB: match.inningsB
        ? {
            battingTeamId: match.inningsB.battingTeamId,
            runs: Number(match.inningsB.runs),
            wickets: Number(match.inningsB.wickets),
            overs: Number(match.inningsB.overs),
            allOut: Boolean(match.inningsB.allOut || Number(match.inningsB.wickets) >= 10),
          }
        : {
            battingTeamId: match.teamBId,
            runs: 0,
            wickets: 0,
            overs: 0,
            allOut: false,
          },
      recentBalls: [],
      lastUpdatedAt: new Date().toISOString(),
      publishedBy: 'DCPL Administrator',
      isDemo: isNew ? false : Boolean(match.isDemo === true),
      updatedAt: serverTimestamp(),
    };

    const nextMatches = isNew
      ? [...allMatches.filter((m) => m.id !== id), { ...match, id }]
      : allMatches.map((m) => (m.id === id ? { ...match, id } : m));

    const standings = calculatePointsTable(match.seasonId, allTeams, nextMatches);
    const existingStandingSnaps = await Promise.all(
      standings.map((st) => getDoc(doc(db, 'standings', st.id)).catch(() => null)),
    );
    const manualLockedIds = new Set<string>();
    for (const snap of existingStandingSnaps) {
      if (snap && snap.exists() && snap.data()?.manualOverride === true) {
        manualLockedIds.add(snap.id);
      }
    }

    const matchRef = doc(db, 'matches', id);
    const existingMatchSnap = isNew ? null : await getDoc(matchRef);
    const beforeData = existingMatchSnap?.exists() ? (existingMatchSnap.data() as Record<string, unknown>) : undefined;
    const batch = writeBatch(db);
    if (!existingMatchSnap || !existingMatchSnap.exists()) {
      batch.set(matchRef, { ...payload, createdAt: serverTimestamp() });
    } else {
      batch.update(matchRef, payload);
    }

    for (const st of standings) {
      if (manualLockedIds.has(st.id)) continue;
      batch.set(doc(db, 'standings', st.id), {
        ...buildStandingWritePayload({ ...st, manualOverride: false }),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
    await recordRecentUpdate({
      action: isNew ? 'create' : 'update',
      entityType: 'match',
      entityId: id,
      recordName: `Match #${match.matchNumber}`,
      summary: `${isNew ? 'Scheduled' : 'Updated'} Match #${match.matchNumber} (${match.status})`,
      collectionName: 'matches',
      canUndo: true,
      beforeSnapshot: beforeData,
      afterSnapshot: payload as unknown as Record<string, unknown>,
    });
    await logAdminAudit(
      isNew ? 'CREATE_MATCH' : 'UPDATE_MATCH',
      'match',
      id,
      `Match #${match.matchNumber} (${match.status}) — standings synced`,
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteMatchAndRecalculateStandings(
  match: Match,
  allTeams: Team[],
  allMatches: Match[],
): Promise<void> {
  const path = `matches/${match.id}`;
  try {
    const remaining = allMatches.filter((m) => m.id !== match.id);
    const standings = calculatePointsTable(match.seasonId, allTeams, remaining);
    const existingStandingSnaps = await Promise.all(
      standings.map((st) => getDoc(doc(db, 'standings', st.id)).catch(() => null)),
    );
    const manualLockedIds = new Set<string>();
    for (const snap of existingStandingSnaps) {
      if (snap && snap.exists() && snap.data()?.manualOverride === true) {
        manualLockedIds.add(snap.id);
      }
    }

    const batch = writeBatch(db);
    batch.delete(doc(db, 'matches', match.id));
    for (const st of standings) {
      if (manualLockedIds.has(st.id)) continue;
      batch.set(doc(db, 'standings', st.id), {
        ...buildStandingWritePayload({ ...st, manualOverride: false }),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
    await logAdminAudit('DELETE_MATCH', 'match', match.id, `Deleted Match #${match.matchNumber} and recalculated season standings`);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveManualStandingOverrideToFirestore(standing: Standing): Promise<void> {
  await assertVerifiedAdminSession();
  const cleanPayload = buildStandingWritePayload({ ...standing, manualOverride: true });
  const id = String(cleanPayload.id);
  const path = `standings/${id}`;
  try {
    const ref = doc(db, 'standings', id);
    const prevSnap = await getDoc(ref);
    const beforeData = prevSnap.exists() ? (prevSnap.data() as Record<string, unknown>) : undefined;
    await setDoc(ref, {
      ...cleanPayload,
      updatedAt: serverTimestamp(),
    });
    await recordRecentUpdate({
      action: 'update',
      entityType: 'standing',
      entityId: id,
      recordName: `${standing.teamName} Points Table`,
      summary: `Manual points table override for ${standing.teamName}: P${standing.played} W${standing.won} L${standing.lost} Pts ${standing.points} NRR ${standing.netRunRate}`,
      collectionName: 'standings',
      canUndo: Boolean(beforeData),
      beforeSnapshot: beforeData,
      afterSnapshot: cleanPayload,
    });
    await logAdminAudit(
      'MANUAL_STANDING_OVERRIDE',
      'standing',
      id,
      `Manual table correction for ${standing.teamName} (Pts: ${standing.points}, NRR: ${standing.netRunRate})`,
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveManualDuoStandingOverrideToFirestore(standing: DuoStanding): Promise<void> {
  await assertVerifiedAdminSession();
  const cleanPayload = buildDuoStandingWritePayload({ ...standing, manualOverride: true });
  const id = String(cleanPayload.id);
  const path = `duoStandings/${id}`;
  try {
    const ref = doc(db, 'duoStandings', id);
    const prevSnap = await getDoc(ref);
    const beforeData = prevSnap.exists() ? (prevSnap.data() as Record<string, unknown>) : undefined;
    await setDoc(ref, {
      ...cleanPayload,
      updatedAt: serverTimestamp(),
    });
    await recordRecentUpdate({
      action: 'update',
      entityType: 'duoStanding',
      entityId: id,
      recordName: `${standing.duoTeamName} Duo Table`,
      summary: `Manual Duo table override for ${standing.duoTeamName}: P${standing.played} W${standing.won} L${standing.lost} Pts ${standing.points}`,
      collectionName: 'duoStandings',
      canUndo: Boolean(beforeData),
      beforeSnapshot: beforeData,
      afterSnapshot: cleanPayload,
    });
    await logAdminAudit(
      'MANUAL_DUO_STANDING_OVERRIDE',
      'duoStanding',
      id,
      `Manual Duo table correction for ${standing.duoTeamName} (Pts: ${standing.points}, NRR: ${standing.netRunRate})`,
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function recalculateStandingsForceAutoInFirestore(
  seasonId: string,
  allTeams: Team[],
  allMatches: Match[],
): Promise<number> {
  await assertVerifiedAdminSession();
  const standings = calculatePointsTable(seasonId, allTeams, allMatches);
  const path = `standings/${seasonId}`;
  try {
    const batch = writeBatch(db);
    for (const st of standings) {
      batch.set(doc(db, 'standings', st.id), {
        ...buildStandingWritePayload({ ...st, manualOverride: false, manualNote: '' }),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
    await logAdminAudit(
      'FORCE_RECALC_STANDINGS',
      'standing',
      seasonId,
      `Admin triggered automatic recalculation of ${standings.length} standings row(s) for ${seasonId}`,
    );
    return standings.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function recalculateDuoStandingsForceAutoInFirestore(
  seasonId: string,
  allDuoTeams: DuoTeam[],
  allDuoMatches: DuoMatch[],
): Promise<number> {
  await assertVerifiedAdminSession();
  const standings = calculateDuoPointsTable(seasonId, allDuoTeams, allDuoMatches);
  const path = `duoStandings/${seasonId}`;
  try {
    const batch = writeBatch(db);
    for (const st of standings) {
      batch.set(doc(db, 'duoStandings', st.id), {
        ...buildDuoStandingWritePayload({ ...st, manualOverride: false, manualNote: '' }),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
    await logAdminAudit(
      'FORCE_RECALC_DUO_STANDINGS',
      'duoStanding',
      seasonId,
      `Admin triggered automatic recalculation of ${standings.length} Duo standings row(s) for ${seasonId}`,
    );
    return standings.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function savePerformanceToFirestore(perf: PlayerPerformance): Promise<void> {
  const id = sanitizeId(`${perf.matchId}_${perf.playerId}`);
  const path = `performances/${id}`;
  try {
    const ref = doc(db, 'performances', id);
    const existsSnap = await getDoc(ref);
    const base = {
      id,
      matchId: sanitizeId(perf.matchId),
      seasonId: sanitizeId(perf.seasonId),
      teamId: sanitizeId(perf.teamId),
      playerId: sanitizeId(perf.playerId),
      runs: Math.max(0, Math.min(500, Number(perf.runs))),
      ballsFaced: Math.max(0, Math.min(400, Number(perf.ballsFaced))),
      fours: Math.max(0, Math.min(100, Number(perf.fours ?? 0))),
      sixes: Math.max(0, Math.min(100, Number(perf.sixes ?? 0))),
      dismissal: (perf.dismissal || 'not out').slice(0, 100),
      oversBowled: Math.max(0, Math.min(50, Number(perf.oversBowled))),
      runsConceded: Math.max(0, Math.min(300, Number(perf.runsConceded))),
      wickets: Math.max(0, Math.min(10, Number(perf.wickets))),
      maidens: Math.max(0, Math.min(50, Number(perf.maidens || 0))),
      catches: Math.max(0, Math.min(10, Number(perf.catches || 0))),
      stumpings: Math.max(0, Math.min(10, Number(perf.stumpings || 0))),
      runOuts: Math.max(0, Math.min(10, Number(perf.runOuts || 0))),
      hatTricks: Math.max(0, Math.min(5, Number(perf.hatTricks || 0))),
      playerOfTheMatch: Boolean(perf.playerOfTheMatch),
      isDemo: false,
      updatedAt: serverTimestamp(),
    };
    const beforePerf = existsSnap.exists() ? (existsSnap.data() as Record<string, unknown>) : undefined;
    if (existsSnap.exists()) {
      await updateDoc(ref, {
        runs: base.runs,
        ballsFaced: base.ballsFaced,
        fours: base.fours,
        sixes: base.sixes,
        dismissal: base.dismissal,
        oversBowled: base.oversBowled,
        runsConceded: base.runsConceded,
        wickets: base.wickets,
        maidens: base.maidens,
        catches: base.catches,
        stumpings: base.stumpings,
        runOuts: base.runOuts,
        hatTricks: base.hatTricks,
        playerOfTheMatch: base.playerOfTheMatch,
        isDemo: false,
        updatedAt: serverTimestamp(),
      });
      await recordRecentUpdate({
        action: 'update',
        entityType: 'performance',
        entityId: id,
        recordName: `Scorecard ${id}`,
        summary: `Updated scorecard ${id} (${base.runs}r, ${base.wickets}w)`,
        collectionName: 'performances',
        canUndo: true,
        beforeSnapshot: beforePerf,
        afterSnapshot: base as unknown as Record<string, unknown>,
      });
    } else {
      await setDoc(ref, { ...base, createdAt: serverTimestamp() });
      await recordRecentUpdate({
        action: 'create',
        entityType: 'performance',
        entityId: id,
        recordName: `Scorecard ${id}`,
        summary: `Added scorecard ${id} (${base.runs}r, ${base.wickets}w)`,
        collectionName: 'performances',
        canUndo: true,
        afterSnapshot: base as unknown as Record<string, unknown>,
      });
    }
    await logAdminAudit('SAVE_SCORECARD', 'performance', id, `Updated player performance ${id}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deletePerformanceFromFirestore(performanceId: string): Promise<void> {
  const path = `performances/${performanceId}`;
  try {
    const ref = doc(db, 'performances', performanceId);
    const snap = await getDoc(ref);
    const beforeData = snap.exists() ? (snap.data() as Record<string, unknown>) : undefined;
    await deleteDoc(ref);
    await recordRecentUpdate({
      action: 'delete',
      entityType: 'performance',
      entityId: performanceId,
      recordName: `Scorecard ${performanceId}`,
      summary: `Deleted performance scorecard ${performanceId}`,
      collectionName: 'performances',
      canUndo: Boolean(beforeData),
      beforeSnapshot: beforeData,
    });
    await logAdminAudit('DELETE_SCORECARD', 'performance', performanceId, `Deleted player performance ${performanceId}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveSeasonAwardToFirestore(award: SeasonAward, isNew: boolean): Promise<void> {
  const id = sanitizeId(award.id);
  const path = `seasonAwards/${id}`;
  const awardLabel = (award.awardType || 'Player of the Season').trim().slice(0, 60) || 'Player of the Season';
  try {
    const payload = {
      id,
      seasonId: sanitizeId(award.seasonId),
      seasonName: award.seasonName.trim().slice(0, 80),
      seasonNumber: Math.max(1, Math.min(200, Number(award.seasonNumber))),
      year: Math.max(2000, Math.min(2100, Number(award.year))),
      awardType: awardLabel,
      playerId: sanitizeId(award.playerId),
      careerId: sanitizeId(award.careerId),
      playerName: award.playerName.trim().slice(0, 80),
      teamName: (award.teamName || '').trim().slice(0, 80),
      runs: Math.max(0, Math.min(20000, Number(award.runs))),
      wickets: Math.max(0, Math.min(1000, Number(award.wickets))),
      matchesPlayed: Math.max(0, Math.min(500, Number(award.matchesPlayed))),
      winPercentage: Math.max(0, Math.min(100, Number(award.winPercentage))),
      description: award.description.trim().slice(0, 500),
      published: Boolean(award.published),
      publishedBy: 'DCPL Administrator',
      isDemo: false,
      updatedAt: serverTimestamp(),
    };
    const ref = doc(db, 'seasonAwards', id);
    const existsSnap = isNew ? null : await getDoc(ref);
    const beforeData = existsSnap?.exists() ? (existsSnap.data() as Record<string, unknown>) : undefined;
    if (!existsSnap || !existsSnap.exists()) {
      await setDoc(ref, { ...payload, createdAt: serverTimestamp() });
      await recordRecentUpdate({
        action: 'create',
        entityType: 'seasonAward',
        entityId: id,
        recordName: `${awardLabel} — ${award.playerName}`,
        summary: `Published ${awardLabel} (${award.seasonName}): ${award.playerName}`,
        collectionName: 'seasonAwards',
        canUndo: true,
        afterSnapshot: payload as unknown as Record<string, unknown>,
      });
    } else {
      await updateDoc(ref, payload);
      await recordRecentUpdate({
        action: 'update',
        entityType: 'seasonAward',
        entityId: id,
        recordName: `${awardLabel} — ${award.playerName}`,
        summary: `Updated ${awardLabel} (${award.seasonName}): ${award.playerName}`,
        collectionName: 'seasonAwards',
        canUndo: true,
        beforeSnapshot: beforeData,
        afterSnapshot: payload as unknown as Record<string, unknown>,
      });
    }
    await logAdminAudit(
      isNew ? 'PUBLISH_SEASON_AWARD' : 'UPDATE_SEASON_AWARD',
      'seasonAward',
      id,
      `${awardLabel} (${award.seasonName}): ${award.playerName}`,
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteSeasonAwardFromFirestore(awardId: string): Promise<void> {
  const path = `seasonAwards/${awardId}`;
  try {
    const ref = doc(db, 'seasonAwards', awardId);
    const snap = await getDoc(ref);
    const beforeData = snap.exists() ? (snap.data() as Record<string, unknown>) : undefined;
    await deleteDoc(ref);
    await recordRecentUpdate({
      action: 'delete',
      entityType: 'seasonAward',
      entityId: awardId,
      recordName: String(beforeData?.playerName || awardId),
      summary: `Deleted Player of the Season award ${awardId}`,
      collectionName: 'seasonAwards',
      canUndo: Boolean(beforeData),
      beforeSnapshot: beforeData,
    });
    await logAdminAudit('DELETE_SEASON_AWARD', 'seasonAward', awardId, `Removed Player of the Season award ${awardId}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveChampionRecordToFirestore(
  champion: ChampionRecord,
  isNew: boolean,
): Promise<void> {
  const id = sanitizeId(champion.id);
  const path = `champions/${id}`;
  try {
    const cleanPlayers = champion.championPlayers
      .map((p) => p.trim().slice(0, 80))
      .filter(Boolean)
      .slice(0, 12);
    const payload = {
      id,
      seasonId: sanitizeId(champion.seasonId),
      seasonName: champion.seasonName.trim().slice(0, 80),
      seasonNumber: Math.max(1, Math.min(200, Number(champion.seasonNumber))),
      year: Math.max(2000, Math.min(2100, Number(champion.year))),
      competition: champion.competition,
      championTeamId: sanitizeId(champion.championTeamId),
      championTeamName: champion.championTeamName.trim().slice(0, 80),
      championPlayers: cleanPlayers,
      runnerUpTeamName: (champion.runnerUpTeamName || '').trim().slice(0, 80),
      notes: (champion.notes || '').trim().slice(0, 400),
      confirmed: Boolean(champion.confirmed),
      published: Boolean(champion.published),
      publishedBy: 'DCPL Administrator',
      isDemo: false,
      updatedAt: serverTimestamp(),
    };
    const ref = doc(db, 'champions', id);
    const existsSnap = isNew ? null : await getDoc(ref);
    const beforeData = existsSnap?.exists() ? (existsSnap.data() as Record<string, unknown>) : undefined;
    if (!existsSnap || !existsSnap.exists()) {
      await setDoc(ref, { ...payload, createdAt: serverTimestamp() });
      await recordRecentUpdate({
        action: 'create',
        entityType: 'champion',
        entityId: id,
        recordName: `Season ${champion.seasonNumber} — ${champion.championTeamName}`,
        summary: `Saved ${champion.seasonName} (${champion.competition}) Champion: ${champion.championTeamName}`,
        collectionName: 'champions',
        canUndo: true,
        afterSnapshot: payload as unknown as Record<string, unknown>,
      });
    } else {
      await updateDoc(ref, payload);
      await recordRecentUpdate({
        action: 'update',
        entityType: 'champion',
        entityId: id,
        recordName: `Season ${champion.seasonNumber} — ${champion.championTeamName}`,
        summary: `Updated ${champion.seasonName} (${champion.competition}) Champion: ${champion.championTeamName}`,
        collectionName: 'champions',
        canUndo: true,
        beforeSnapshot: beforeData,
        afterSnapshot: payload as unknown as Record<string, unknown>,
      });
    }
    await logAdminAudit(
      isNew ? 'PUBLISH_CHAMPION' : 'UPDATE_CHAMPION',
      'champion',
      id,
      `DCPL Champion (${champion.seasonName} · ${champion.competition}): ${champion.championTeamName}`,
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteChampionRecordFromFirestore(championId: string): Promise<void> {
  const path = `champions/${championId}`;
  try {
    const ref = doc(db, 'champions', championId);
    const snap = await getDoc(ref);
    const beforeData = snap.exists() ? (snap.data() as Record<string, unknown>) : undefined;
    await deleteDoc(ref);
    await recordRecentUpdate({
      action: 'delete',
      entityType: 'champion',
      entityId: championId,
      recordName: String(beforeData?.championTeamName || championId),
      summary: `Deleted Champion archive record ${championId}`,
      collectionName: 'champions',
      canUndo: Boolean(beforeData),
      beforeSnapshot: beforeData,
    });
    await logAdminAudit('DELETE_CHAMPION', 'champion', championId, `Removed champion record ${championId}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function publishAnnouncementToFirestore(
  ann: Omit<Announcement, 'id' | 'createdAt'>,
): Promise<string> {
  const id = sanitizeId(`ann_${Date.now()}`);
  const path = `announcements/${id}`;
  try {
    const payload = {
      id,
      seasonId: ann.seasonId || '',
      title: ann.title.slice(0, 140),
      body: ann.body.slice(0, 2000),
      category: ann.category,
      imageUrl: (ann.imageUrl || '').slice(0, 600),
      pinned: Boolean(ann.pinned),
      publishedBy: 'DCPL Administrator',
      isDemo: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(doc(db, 'announcements', id), payload);
    await recordRecentUpdate({
      action: 'create',
      entityType: 'announcement',
      entityId: id,
      recordName: ann.title.slice(0, 140),
      summary: `Published announcement: ${ann.title.slice(0, 120)}`,
      collectionName: 'announcements',
      canUndo: true,
      afterSnapshot: payload as unknown as Record<string, unknown>,
    });
    await logAdminAudit('PUBLISH_ANNOUNCEMENT', 'announcement', id, ann.title);
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateAnnouncementInFirestore(ann: Announcement): Promise<void> {
  await assertVerifiedAdminSession();
  const id = sanitizeId(ann.id);
  const path = `announcements/${id}`;
  try {
    const ref = doc(db, 'announcements', id);
    const snap = await getDoc(ref);
    const beforeData = snap.exists() ? (snap.data() as Record<string, unknown>) : undefined;
    const payload = {
      seasonId: ann.seasonId || '',
      title: ann.title.trim().slice(0, 140),
      body: ann.body.trim().slice(0, 2000),
      category: ann.category,
      imageUrl: (ann.imageUrl || '').slice(0, 600),
      pinned: Boolean(ann.pinned),
      publishedBy: 'DCPL Administrator',
      isDemo: false,
      updatedAt: serverTimestamp(),
    };
    await updateDoc(ref, payload);
    await recordRecentUpdate({
      action: 'update',
      entityType: 'announcement',
      entityId: id,
      recordName: ann.title.slice(0, 140),
      summary: `Updated announcement: ${ann.title.slice(0, 120)}`,
      collectionName: 'announcements',
      canUndo: Boolean(beforeData),
      beforeSnapshot: beforeData,
      afterSnapshot: { ...payload, id } as unknown as Record<string, unknown>,
    });
    await logAdminAudit('UPDATE_ANNOUNCEMENT', 'announcement', id, ann.title);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteAnnouncementFromFirestore(id: string): Promise<void> {
  try {
    const ref = doc(db, 'announcements', id);
    const snap = await getDoc(ref);
    const beforeData = snap.exists() ? (snap.data() as Record<string, unknown>) : undefined;
    await deleteDoc(ref);
    await recordRecentUpdate({
      action: 'delete',
      entityType: 'announcement',
      entityId: id,
      recordName: String(beforeData?.title || id),
      summary: `Deleted announcement ${String(beforeData?.title || id)}`,
      collectionName: 'announcements',
      canUndo: Boolean(beforeData),
      beforeSnapshot: beforeData,
    });
    await logAdminAudit('DELETE_ANNOUNCEMENT', 'announcement', id, `Removed announcement ${id}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `announcements/${id}`);
  }
}

export async function broadcastTournamentNotification(input: {
  type: NotificationType;
  title: string;
  body: string;
  targetPath: string;
  matchId?: string;
  seasonId?: string;
  dedupeKey: string;
}): Promise<{ pushSent: number }> {
  const id = sanitizeId(`notif_${Date.now()}`);
  try {
    await setDoc(doc(db, 'notifications', id), {
      id,
      type: input.type,
      title: input.title.slice(0, 120),
      body: input.body.slice(0, 400),
      targetPath: input.targetPath.slice(0, 200),
      matchId: input.matchId || '',
      seasonId: input.seasonId || '',
      dedupeKey: input.dedupeKey.slice(0, 160),
      isDemo: false,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `notifications/${id}`);
  }

  let pushSent = 0;
  try {
    const token = await auth.currentUser?.getIdToken();
    const res = await fetch('/api/push/send', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(input),
    });
    if (res.ok) {
      const json = (await res.json()) as { sent?: number };
      pushSent = json.sent || 0;
    }
  } catch {
    // Non-fatal if push server has 0 subscribers
  }

  await logAdminAudit('SEND_NOTIFICATION', 'notification', id, `${input.title} (push sent: ${pushSent})`);
  return { pushSent };
}

export async function fetchAdminUsersAndLogs(): Promise<{
  users: UserProfile[];
  auditLogs: AuditLogItem[];
}> {
  try {
    const [usersSnap, logsSnap] = await Promise.all([
      getDocs(query(collection(db, 'users'), limit(100))),
      getDocs(query(collection(db, 'auditLogs'), orderBy('createdAt', 'desc'), limit(80))),
    ]);
    return {
      users: usersSnap.docs.map((d) => {
        const raw = d.data();
        return {
          ...(raw as UserProfile),
          createdAt: toIso(raw.createdAt),
          updatedAt: toIso(raw.updatedAt),
        };
      }),
      auditLogs: logsSnap.docs.map((d) => {
        const raw = d.data();
        return {
          ...(raw as AuditLogItem),
          createdAt: toIso(raw.createdAt),
        };
      }),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'users|auditLogs');
  }
}

export async function toggleUserAdminRole(targetUser: UserProfile, makeAdmin: boolean): Promise<void> {
  const actor = auth.currentUser;
  if (!actor) throw new Error('Authentication required.');
  try {
    await updateDoc(doc(db, 'users', targetUser.uid), {
      role: makeAdmin ? 'admin' : 'user',
      updatedAt: serverTimestamp(),
    });
    if (makeAdmin) {
      await setDoc(doc(db, 'admins', targetUser.uid), {
        uid: targetUser.uid,
        email: targetUser.email,
        grantedBy: 'DCPL Administrator',
        createdAt: serverTimestamp(),
      });
    } else if (targetUser.uid !== actor.uid) {
      await deleteDoc(doc(db, 'admins', targetUser.uid));
    }
    await logAdminAudit(
      makeAdmin ? 'GRANT_ADMIN' : 'REVOKE_ADMIN',
      'user',
      targetUser.uid,
      `${makeAdmin ? 'Promoted' : 'Demoted'} ${targetUser.displayName || 'account'}`,
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `admins/${targetUser.uid}`);
  }
}

export async function restoreBackupToFirestore(
  payload: BackupPayload,
  preserveExistingHistoricalSeasons: boolean,
): Promise<{ restoredSeasons: number; restoredMatches: number }> {
  await assertVerifiedAdminSession();
  const ts = serverTimestamp();
  const existingSeasonsSnap = preserveExistingHistoricalSeasons
    ? await getDocs(query(collection(db, 'seasons'), where('status', '==', 'completed'), limit(50)))
    : null;
  const protectedSeasonIds = new Set(existingSeasonsSnap?.docs.map((d) => d.id) || []);

  const [existingSeasons, existingTeams, existingDuoTeams, existingPlayers, existingMatches, existingDuoMatches, existingPerfs] = await Promise.all([
    getExistingDocIds('seasons', 100),
    getExistingDocIds('teams', 200),
    getExistingDocIds('duoTeams', 200),
    getExistingDocIds('players', 400),
    getExistingDocIds('matches', 300),
    getExistingDocIds('duoMatches', 300),
    getExistingDocIds('performances', 500),
  ]);

  const seasonsToWrite = payload.seasons.filter((s) => !protectedSeasonIds.has(s.id));
  const b1 = writeBatch(db);
  for (const s of seasonsToWrite) {
    const sid = sanitizeId(s.id);
    const ref = doc(db, 'seasons', sid);
    const { createdAt: _c, updatedAt: _u, ...rest } = s as Season & { createdAt?: unknown; updatedAt?: unknown };
    if (existingSeasons.has(sid)) {
      b1.update(ref, { ...rest, id: sid, updatedAt: ts });
    } else {
      b1.set(ref, { ...rest, id: sid, createdAt: ts, updatedAt: ts });
    }
  }
  if (payload.backgrounds) {
    b1.set(doc(db, 'settings', 'backgrounds'), {
      ...payload.backgrounds,
      id: 'backgrounds',
      updatedBy: 'DCPL Administrator',
      updatedAt: ts,
    });
  }
  await b1.commit();

  const teamsToWrite = payload.teams.filter((t) => !protectedSeasonIds.has(t.seasonId));
  const duoTeamsToWrite = (payload.duoTeams ?? []).filter((t) => !protectedSeasonIds.has(t.seasonId));
  const playersToWrite = payload.players.filter((p) => !protectedSeasonIds.has(p.seasonId));
  const b2 = writeBatch(db);
  for (const t of teamsToWrite) {
    const tid = sanitizeId(t.id);
    const ref = doc(db, 'teams', tid);
    const { createdAt: _c, updatedAt: _u, ...rest } = t as Team & { createdAt?: unknown; updatedAt?: unknown };
    if (existingTeams.has(tid)) {
      b2.update(ref, { ...rest, id: tid, updatedAt: ts });
    } else {
      b2.set(ref, { ...rest, id: tid, createdAt: ts, updatedAt: ts });
    }
  }
  for (const dt of duoTeamsToWrite) {
    const dtid = sanitizeId(dt.id);
    const ref = doc(db, 'duoTeams', dtid);
    const { createdAt: _c, updatedAt: _u, ...rest } = dt as DuoTeam & { createdAt?: unknown; updatedAt?: unknown };
    if (existingDuoTeams.has(dtid)) {
      b2.update(ref, { ...rest, id: dtid, updatedAt: ts });
    } else {
      b2.set(ref, { ...rest, id: dtid, createdAt: ts, updatedAt: ts });
    }
  }
  for (const p of playersToWrite) {
    const pid = sanitizeId(p.id);
    const ref = doc(db, 'players', pid);
    const { createdAt: _c, updatedAt: _u, ...rest } = p as Player & { createdAt?: unknown; updatedAt?: unknown };
    if (existingPlayers.has(pid)) {
      b2.update(ref, { ...rest, id: pid, updatedAt: ts });
    } else {
      b2.set(ref, { ...rest, id: pid, createdAt: ts, updatedAt: ts });
    }
  }
  await b2.commit();

  const matchesToWrite = payload.matches.filter((m) => !protectedSeasonIds.has(m.seasonId));
  const duoMatchesToWrite = (payload.duoMatches ?? []).filter((m) => !protectedSeasonIds.has(m.seasonId));
  const perfsToWrite = payload.performances.filter((pf) => !protectedSeasonIds.has(pf.seasonId));
  const b3 = writeBatch(db);
  for (const m of matchesToWrite) {
    const mid = sanitizeId(m.id);
    const ref = doc(db, 'matches', mid);
    const { createdAt: _c, updatedAt: _u, ...rest } = m as Match & { createdAt?: unknown; updatedAt?: unknown };
    if (existingMatches.has(mid)) {
      b3.update(ref, { ...rest, id: mid, updatedAt: ts });
    } else {
      b3.set(ref, { ...rest, id: mid, createdAt: ts, updatedAt: ts });
    }
  }
  for (const dm of duoMatchesToWrite) {
    const dmid = sanitizeId(dm.id);
    const ref = doc(db, 'duoMatches', dmid);
    const { createdAt: _c, updatedAt: _u, ...rest } = dm as DuoMatch & { createdAt?: unknown; updatedAt?: unknown };
    if (existingDuoMatches.has(dmid)) {
      b3.update(ref, { ...rest, id: dmid, updatedAt: ts });
    } else {
      b3.set(ref, { ...rest, id: dmid, createdAt: ts, updatedAt: ts });
    }
  }
  for (const pf of perfsToWrite) {
    const pfid = sanitizeId(pf.id);
    const ref = doc(db, 'performances', pfid);
    if (existingPerfs.has(pfid)) {
      b3.update(ref, {
        runs: pf.runs,
        ballsFaced: pf.ballsFaced,
        fours: Number(pf.fours ?? 0),
        sixes: Number(pf.sixes ?? 0),
        dismissal: pf.dismissal,
        oversBowled: pf.oversBowled,
        runsConceded: pf.runsConceded,
        wickets: pf.wickets,
        maidens: pf.maidens,
        catches: pf.catches,
        stumpings: pf.stumpings,
        runOuts: pf.runOuts,
        hatTricks: Number(pf.hatTricks ?? 0),
        playerOfTheMatch: Boolean(pf.playerOfTheMatch),
        updatedAt: ts,
      });
    } else {
      const { createdAt: _c, updatedAt: _u, ...rest } = pf as PlayerPerformance & { createdAt?: unknown; updatedAt?: unknown };
      b3.set(ref, { ...rest, id: pfid, createdAt: ts, updatedAt: ts });
    }
  }
  const [existingAwards, existingChampions] = await Promise.all([
    getExistingDocIds('seasonAwards', 100),
    getExistingDocIds('champions', 100),
  ]);
  for (const aw of (payload.seasonAwards ?? []).filter((a) => !protectedSeasonIds.has(a.seasonId))) {
    const aid = sanitizeId(aw.id);
    const ref = doc(db, 'seasonAwards', aid);
    const { createdAt: _c, updatedAt: _u, ...rest } = aw;
    if (existingAwards.has(aid)) {
      b3.update(ref, { ...rest, id: aid, updatedAt: ts });
    } else {
      b3.set(ref, { ...rest, id: aid, createdAt: ts, updatedAt: ts });
    }
  }
  for (const ch of (payload.champions ?? []).filter((c) => !protectedSeasonIds.has(c.seasonId))) {
    const cid = sanitizeId(ch.id);
    const ref = doc(db, 'champions', cid);
    const { createdAt: _c, updatedAt: _u, ...rest } = ch;
    if (existingChampions.has(cid)) {
      b3.update(ref, { ...rest, id: cid, updatedAt: ts });
    } else {
      b3.set(ref, { ...rest, id: cid, createdAt: ts, updatedAt: ts });
    }
  }
  const snapId = sanitizeId(`backup_${Date.now()}`);
  b3.set(doc(db, 'backups', snapId), {
    id: snapId,
    label: `Restored backup (${payload.exportedAt.slice(0, 10)})`,
    seasonCount: seasonsToWrite.length,
    teamCount: teamsToWrite.length + duoTeamsToWrite.length,
    matchCount: matchesToWrite.length + duoMatchesToWrite.length,
    createdBy: 'DCPL Administrator',
    createdAt: ts,
  });
  await b3.commit();

  await logAdminAudit(
    'RESTORE_BACKUP',
    'backup',
    snapId,
    `Restored ${seasonsToWrite.length} seasons & ${matchesToWrite.length + duoMatchesToWrite.length} matches (historical protected: ${preserveExistingHistoricalSeasons})`,
  );

  return { restoredSeasons: seasonsToWrite.length, restoredMatches: matchesToWrite.length + duoMatchesToWrite.length };
}

/**
 * Safely deletes ONLY demo/sample tournament data (both Normal DCPL & Duo Championship) from Cloud Firestore.
 * 1. Creates & saves a pre-deletion backup snapshot first (Firestore backups collection + returned JSON payload).
 * 2. Deletes strictly records identified by planDemoDataCleanup (isDemo === true or starter seed ID without isDemo === false).
 * 3. Preserves all real normal teams, real duo teams, real normal/duo match results, non-demo seasons, admin/user accounts, and site settings.
 * 4. Marks settings/site_config.demoCleared = true so cleared demo records never re-appear.
 */
export async function clearDemoDataSafely(fallbackState: {
  backgrounds: BackgroundSettings;
  siteConfig: SiteConfig;
  rulesSections: RulesSection[];
}): Promise<{
  auditReport: DatabaseDemoAuditReport;
  plan: DemoCleanupPlan;
  deletedCount: number;
  backupId: string;
  backupPayload: BackupPayload;
}> {
  await assertVerifiedAdminSession();

  try {
    const [
      seasonsSnap,
      teamsSnap,
      duoTeamsSnap,
      playersSnap,
      matchesSnap,
      duoMatchesSnap,
      perfsSnap,
      manualStatsSnap,
      standingsSnap,
      duoStandingsSnap,
      championsSnap,
      awardsSnap,
      annsSnap,
      notifsSnap,
      siteCfgSnap,
    ] = await Promise.all([
      getDocsPreferServer(query(collection(db, 'seasons'), limit(100))),
      getDocsPreferServer(query(collection(db, 'teams'), limit(300))),
      getDocsPreferServer(query(collection(db, 'duoTeams'), limit(300))),
      getDocsPreferServer(query(collection(db, 'players'), limit(500))),
      getDocsPreferServer(query(collection(db, 'matches'), limit(500))),
      getDocsPreferServer(query(collection(db, 'duoMatches'), limit(500))),
      getDocsPreferServer(query(collection(db, 'performances'), limit(500))),
      getDocsPreferServer(query(collection(db, 'manualPlayerStats'), limit(400))),
      getDocsPreferServer(query(collection(db, 'standings'), limit(300))),
      getDocsPreferServer(query(collection(db, 'duoStandings'), limit(300))),
      getDocsPreferServer(query(collection(db, 'champions'), limit(200))),
      getDocsPreferServer(query(collection(db, 'seasonAwards'), limit(200))),
      getDocsPreferServer(query(collection(db, 'announcements'), limit(200))),
      getDocsPreferServer(query(collection(db, 'notifications'), limit(200))),
      getDocPreferServer(doc(db, 'settings', 'site_config')),
    ]);

    const seasonsData = seasonsSnap.docs.map((d) => ({ ...(d.data() as Season), id: d.id }));
    const teamsData = teamsSnap.docs.map((d) => ({ ...(d.data() as Team), id: d.id }));
    const duoTeamsData = duoTeamsSnap.docs.map((d) => ({ ...(d.data() as DuoTeam), id: d.id }));
    const playersData = playersSnap.docs.map((d) => ({ ...(d.data() as Player), id: d.id }));
    const matchesData = matchesSnap.docs.map((d) => ({ ...(d.data() as Match), id: d.id }));
    const duoMatchesData = duoMatchesSnap.docs.map((d) => ({ ...(d.data() as DuoMatch), id: d.id }));
    const perfsData = perfsSnap.docs.map((d) => ({ ...(d.data() as PlayerPerformance), id: d.id }));
    const manualStatsData = manualStatsSnap.docs.map((d) => ({ ...(d.data() as ManualPlayerStat), id: d.id }));
    const standingsData = standingsSnap.docs.map((d) => ({ ...(d.data() as Standing), id: d.id }));
    const duoStandingsData = duoStandingsSnap.docs.map((d) => ({ ...(d.data() as DuoStanding), id: d.id }));
    const championsData = championsSnap.docs.map((d) => ({ ...(d.data() as ChampionRecord), id: d.id }));
    const awardsData = awardsSnap.docs.map((d) => ({ ...(d.data() as SeasonAward), id: d.id }));
    const annsData = annsSnap.docs.map((d) => ({ ...(d.data() as Announcement), id: d.id }));
    const notifsData = notifsSnap.docs.map((d) => ({ ...(d.data() as NotificationItem), id: d.id }));

    const backupPayload: BackupPayload = {
      version: '2.0',
      exportedAt: new Date().toISOString(),
      seasons: seasonsData,
      teams: teamsData,
      duoTeams: duoTeamsData,
      players: playersData,
      matches: matchesData,
      duoMatches: duoMatchesData,
      performances: perfsData,
      manualPlayerStats: manualStatsData,
      standings: standingsData,
      duoStandings: duoStandingsData,
      champions: championsData,
      seasonAwards: awardsData,
      announcements: annsData,
      backgrounds: fallbackState.backgrounds,
      siteConfig: fallbackState.siteConfig,
      rulesSections: fallbackState.rulesSections,
    };

    // Always record a Firestore backup snapshot BEFORE performing any deletion
    const backupId = sanitizeId(`pre_clear_demo_${Date.now()}`);
    await setDoc(doc(db, 'backups', backupId), {
      id: backupId,
      label: `Pre-demo-cleanup backup (${new Date().toISOString().slice(0, 10)})`,
      seasonCount: seasonsData.length,
      teamCount: teamsData.length + duoTeamsData.length,
      matchCount: matchesData.length + duoMatchesData.length,
      createdBy: 'DCPL Administrator',
      createdAt: serverTimestamp(),
    });

    const auditReport = auditDatabaseDemoRecords({
      seasons: seasonsData,
      teams: teamsData,
      duoTeams: duoTeamsData,
      players: playersData,
      matches: matchesData,
      duoMatches: duoMatchesData,
      performances: perfsData,
      standings: standingsData,
      duoStandings: duoStandingsData,
      champions: championsData,
      seasonAwards: awardsData,
      announcements: annsData,
      notifications: notifsData,
    });

    const plan = planDemoDataCleanup(
      {
        seasons: seasonsData,
        teams: teamsData,
        duoTeams: duoTeamsData,
        players: playersData,
        matches: matchesData,
        duoMatches: duoMatchesData,
        performances: perfsData,
        announcements: annsData,
        notifications: notifsData,
      },
      LEGACY_DEMO_RECORD_IDS,
    );

    const refsMap = new Map<string, DocumentReference>();
    for (const colReport of auditReport.collections) {
      for (const item of colReport.demoDocs) {
        refsMap.set(`${item.collection}/${item.id}`, doc(db, item.collection, item.id));
      }
    }
    for (const ms of manualStatsData) {
      if (ms.isDemo === true) {
        refsMap.set(`manualPlayerStats/${ms.id}`, doc(db, 'manualPlayerStats', ms.id));
      }
    }
    const refsToDelete = Array.from(refsMap.values());

    // Commit deletions in safe chunks (<= 400 ops per Firestore WriteBatch)
    const CHUNK = 400;
    for (let i = 0; i < refsToDelete.length; i += CHUNK) {
      const batch = writeBatch(db);
      for (const ref of refsToDelete.slice(i, i + CHUNK)) {
        batch.delete(ref);
      }
      await batch.commit();
    }

    const demoSeasonSet = new Set(auditReport.demoIdsByCollection.seasons);
    const demoTeamSet = new Set(auditReport.demoIdsByCollection.teams);
    const demoDuoTeamSet = new Set(auditReport.demoIdsByCollection.duoTeams);
    const demoMatchSet = new Set(auditReport.demoIdsByCollection.matches);
    const demoDuoMatchSet = new Set(auditReport.demoIdsByCollection.duoMatches);

    const remainingSeasons = seasonsData.filter((s) => !demoSeasonSet.has(s.id));
    const remainingTeams = teamsData.filter((t) => !demoTeamSet.has(t.id));
    const remainingDuoTeams = duoTeamsData.filter((t) => !demoDuoTeamSet.has(t.id));
    const remainingMatches = matchesData.filter((m) => !demoMatchSet.has(m.id));
    const remainingDuoMatches = duoMatchesData.filter((m) => !demoDuoMatchSet.has(m.id));
    const manualLockedStandingIds = new Set(standingsData.filter((s) => s.manualOverride === true).map((s) => s.id));
    const manualLockedDuoStandingIds = new Set(duoStandingsData.filter((s) => s.manualOverride === true).map((s) => s.id));

    if (remainingSeasons.length > 0) {
      const stBatch = writeBatch(db);
      for (const s of remainingSeasons) {
        const standings = calculatePointsTable(s.id, remainingTeams, remainingMatches);
        for (const st of standings) {
          if (manualLockedStandingIds.has(st.id)) continue;
          stBatch.set(doc(db, 'standings', st.id), {
            ...buildStandingWritePayload({ ...st, manualOverride: false }),
            updatedAt: serverTimestamp(),
          });
        }
        const duoStandings = calculateDuoPointsTable(s.id, remainingDuoTeams, remainingDuoMatches);
        for (const dst of duoStandings) {
          if (manualLockedDuoStandingIds.has(dst.id)) continue;
          stBatch.set(doc(db, 'duoStandings', dst.id), {
            ...buildDuoStandingWritePayload({ ...dst, manualOverride: false }),
            updatedAt: serverTimestamp(),
          });
        }
      }
      await stBatch.commit();
    }

    // Persist demoCleared = true on settings/site_config while preserving logo & theme settings
    const existingCfg = siteCfgSnap.exists() ? (siteCfgSnap.data() as Partial<SiteConfig>) : fallbackState.siteConfig;
    const nextActiveSeason =
      remainingSeasons.find((s) => s.id === existingCfg.activeSeasonId)?.id ||
      remainingSeasons.find((s) => s.status === 'active')?.id ||
      remainingSeasons[0]?.id ||
      '';

    await setDoc(doc(db, 'settings', 'site_config'), {
      id: 'site_config',
      appName: (existingCfg.appName || DEFAULT_SITE_CONFIG.appName).slice(0, 80),
      tagline: (existingCfg.tagline || DEFAULT_SITE_CONFIG.tagline).slice(0, 160),
      primaryColor: (existingCfg.primaryColor || DEFAULT_SITE_CONFIG.primaryColor).slice(0, 24),
      accentColor: (existingCfg.accentColor || DEFAULT_SITE_CONFIG.accentColor).slice(0, 24),
      logoUrl: (existingCfg.logoUrl ?? DEFAULT_SITE_CONFIG.logoUrl).slice(0, 1000),
      bannerUrl: (existingCfg.bannerUrl ?? DEFAULT_SITE_CONFIG.bannerUrl).slice(0, 1000),
      activeSeasonId: nextActiveSeason.slice(0, 128),
      homepageSections: existingCfg.homepageSections || DEFAULT_SITE_CONFIG.homepageSections,
      pwaInstallHeadline: (existingCfg.pwaInstallHeadline || DEFAULT_SITE_CONFIG.pwaInstallHeadline).slice(0, 120),
      pwaInstallNote: (existingCfg.pwaInstallNote || DEFAULT_SITE_CONFIG.pwaInstallNote).slice(0, 300),
      demoCleared: true,
      updatedBy: 'DCPL Administrator',
      updatedAt: serverTimestamp(),
    });

    await logAdminAudit(
      'CLEAR_DEMO_DATA',
      'system',
      backupId,
      `Cleared ${refsToDelete.length} verified demo document(s) (preserved ${auditReport.totalRealPreserved} real record(s)). Backup: ${backupId}`,
    );

    const typedReport: DatabaseDemoAuditReport = auditReport;
    return {
      auditReport: typedReport,
      plan,
      deletedCount: refsToDelete.length,
      backupId,
      backupPayload,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'demo_cleanup');
  }
}

/**
 * Full Project Reset ("Start Fresh From Beginning"):
 * 1. Verifies authenticated, email-verified DCPL Administrator session.
 * 2. Exports & stores a complete pre-reset backup snapshot (returned as JSON payload + saved in `backups`).
 * 3. Permanently deletes ALL documents across all 15 tournament collections in safe chunked batches until empty:
 *    seasons, teams, duoTeams, players, matches, duoMatches, performances, manualPlayerStats,
 *    standings, duoStandings, champions, seasonAwards, announcements, notifications, recentUpdates.
 * 4. Preserves `admins`, `users`, `auditLogs`, `settings/backgrounds`, `settings/rules`, and site logo/theme
 *    in `settings/site_config` (while resetting `activeSeasonId: ''` and setting `demoCleared: true`).
 */
export async function resetAllTournamentDataInFirestore(fallbackState: {
  backgrounds: BackgroundSettings;
  siteConfig: SiteConfig;
  rulesSections: RulesSection[];
}): Promise<{
  deletedCount: number;
  deletedByCollection: Record<string, number>;
  backupId: string;
  backupPayload: BackupPayload;
}> {
  await assertVerifiedAdminSession();
  let activePath = 'full_project_reset';

  try {
    const [
      seasonsSnap,
      teamsSnap,
      duoTeamsSnap,
      playersSnap,
      matchesSnap,
      duoMatchesSnap,
      perfsSnap,
      manualStatsSnap,
      standingsSnap,
      duoStandingsSnap,
      championsSnap,
      awardsSnap,
      annsSnap,
      siteCfgSnap,
    ] = await Promise.all([
      getDocsPreferServer(query(collection(db, 'seasons'), limit(200))),
      getDocsPreferServer(query(collection(db, 'teams'), limit(500))),
      getDocsPreferServer(query(collection(db, 'duoTeams'), limit(500))),
      getDocsPreferServer(query(collection(db, 'players'), limit(500))),
      getDocsPreferServer(query(collection(db, 'matches'), limit(500))),
      getDocsPreferServer(query(collection(db, 'duoMatches'), limit(500))),
      getDocsPreferServer(query(collection(db, 'performances'), limit(500))),
      getDocsPreferServer(query(collection(db, 'manualPlayerStats'), limit(500))),
      getDocsPreferServer(query(collection(db, 'standings'), limit(500))),
      getDocsPreferServer(query(collection(db, 'duoStandings'), limit(500))),
      getDocsPreferServer(query(collection(db, 'champions'), limit(300))),
      getDocsPreferServer(query(collection(db, 'seasonAwards'), limit(300))),
      getDocsPreferServer(query(collection(db, 'announcements'), limit(300))),
      getDocPreferServer(doc(db, 'settings', 'site_config')),
    ]);

    const seasonsData = seasonsSnap.docs.map((d) => ({ ...(d.data() as Season), id: d.id }));
    const teamsData = teamsSnap.docs.map((d) => ({ ...(d.data() as Team), id: d.id }));
    const duoTeamsData = duoTeamsSnap.docs.map((d) => ({ ...(d.data() as DuoTeam), id: d.id }));
    const playersData = playersSnap.docs.map((d) => ({ ...(d.data() as Player), id: d.id }));
    const matchesData = matchesSnap.docs.map((d) => ({ ...(d.data() as Match), id: d.id }));
    const duoMatchesData = duoMatchesSnap.docs.map((d) => ({ ...(d.data() as DuoMatch), id: d.id }));
    const perfsData = perfsSnap.docs.map((d) => ({ ...(d.data() as PlayerPerformance), id: d.id }));
    const manualStatsData = manualStatsSnap.docs.map((d) => ({ ...(d.data() as ManualPlayerStat), id: d.id }));
    const standingsData = standingsSnap.docs.map((d) => ({ ...(d.data() as Standing), id: d.id }));
    const duoStandingsData = duoStandingsSnap.docs.map((d) => ({ ...(d.data() as DuoStanding), id: d.id }));
    const championsData = championsSnap.docs.map((d) => ({ ...(d.data() as ChampionRecord), id: d.id }));
    const awardsData = awardsSnap.docs.map((d) => ({ ...(d.data() as SeasonAward), id: d.id }));
    const annsData = annsSnap.docs.map((d) => ({ ...(d.data() as Announcement), id: d.id }));

    const backupPayload: BackupPayload = {
      version: '2.0',
      exportedAt: new Date().toISOString(),
      seasons: seasonsData,
      teams: teamsData,
      duoTeams: duoTeamsData,
      players: playersData,
      matches: matchesData,
      duoMatches: duoMatchesData,
      performances: perfsData,
      manualPlayerStats: manualStatsData,
      standings: standingsData,
      duoStandings: duoStandingsData,
      champions: championsData,
      seasonAwards: awardsData,
      announcements: annsData,
      backgrounds: fallbackState.backgrounds,
      siteConfig: fallbackState.siteConfig,
      rulesSections: fallbackState.rulesSections,
    };

    const backupId = sanitizeId(`pre_full_reset_${Date.now()}`);
    activePath = `backups/${backupId}`;
    await setDoc(doc(db, 'backups', backupId), {
      id: backupId,
      label: `Pre-full-project-reset backup (${new Date().toISOString().slice(0, 10)})`,
      seasonCount: seasonsData.length,
      teamCount: teamsData.length + duoTeamsData.length,
      matchCount: matchesData.length + duoMatchesData.length,
      createdBy: 'DCPL Administrator',
      createdAt: serverTimestamp(),
    });

    const deletedByCollection: Record<string, number> = {};
    let totalDeleted = 0;
    const CHUNK = 350;

    for (const colName of ALL_TOURNAMENT_RESET_COLLECTIONS) {
      activePath = colName;
      let colDeleted = 0;
      let safetyLoops = 0;
      while (safetyLoops < 20) {
        safetyLoops += 1;
        const snap = await getDocsPreferServer(query(collection(db, colName), limit(CHUNK)));
        if (snap.empty) break;
        const batch = writeBatch(db);
        for (const d of snap.docs) {
          batch.delete(d.ref);
        }
        await batch.commit();
        colDeleted += snap.docs.length;
        totalDeleted += snap.docs.length;
        if (snap.docs.length < CHUNK) break;
      }
      deletedByCollection[colName] = colDeleted;
    }

    // Reset activeSeasonId to '' and set demoCleared: true while preserving logo, theme & branding
    activePath = 'settings/site_config';
    const existingCfg = siteCfgSnap.exists()
      ? (siteCfgSnap.data() as Partial<SiteConfig>)
      : fallbackState.siteConfig;
    await setDoc(doc(db, 'settings', 'site_config'), {
      id: 'site_config',
      appName: (existingCfg.appName || DEFAULT_SITE_CONFIG.appName).slice(0, 80),
      tagline: (existingCfg.tagline || DEFAULT_SITE_CONFIG.tagline).slice(0, 160),
      primaryColor: (existingCfg.primaryColor || DEFAULT_SITE_CONFIG.primaryColor).slice(0, 24),
      accentColor: (existingCfg.accentColor || DEFAULT_SITE_CONFIG.accentColor).slice(0, 24),
      logoUrl: (existingCfg.logoUrl ?? DEFAULT_SITE_CONFIG.logoUrl).slice(0, 1000),
      bannerUrl: (existingCfg.bannerUrl ?? DEFAULT_SITE_CONFIG.bannerUrl).slice(0, 1000),
      activeSeasonId: '',
      homepageSections: existingCfg.homepageSections || DEFAULT_SITE_CONFIG.homepageSections,
      pwaInstallHeadline: (existingCfg.pwaInstallHeadline || DEFAULT_SITE_CONFIG.pwaInstallHeadline).slice(0, 120),
      pwaInstallNote: (existingCfg.pwaInstallNote || DEFAULT_SITE_CONFIG.pwaInstallNote).slice(0, 300),
      demoCleared: true,
      updatedBy: 'DCPL Administrator',
      updatedAt: serverTimestamp(),
    });

    await logAdminAudit(
      'RESET_ALL_PROJECT_DATA',
      'system',
      backupId,
      `Full project reset completed: deleted ${totalDeleted} document(s) across ${ALL_TOURNAMENT_RESET_COLLECTIONS.length} tournament collections. Preserved admin accounts, settings, backgrounds, rules & audit logs. Backup: ${backupId}`,
    );

    return {
      deletedCount: totalDeleted,
      deletedByCollection,
      backupId,
      backupPayload,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, activePath);
  }
}

/**
 * Safely imports multi-season historical DCPL data into Cloud Firestore:
 * 1. Verifies authenticated, email-verified DCPL Administrator session with a fresh ID token.
 * 2. Checks authoritative Firestore server existence for every target doc ID so retries
 *    never create duplicates or trigger createdAt immutability denials.
 * 3. Creates a pre-import backup metadata record inside structured error handling.
 * 4. Writes strictly whitelisted, schema-compliant payloads matching firestore.rules in chunked batches.
 * 5. Recalculates Normal & Duo standings using whitelisted payloads (stripping UI-only fields).
 * 6. Records a reversible Recent Update entry and immutable Audit Log.
 */
export async function importHistoricalDataToFirestore(
  plan: HistoricalImportPlan,
  conflictPolicy: ImportConflictPolicy,
  currentDataset: ExistingDataset,
): Promise<{
  importedTotal: number;
  newlyCreatedCount: number;
  updatedExistingCount: number;
  skippedExistingCount: number;
  standingsUpdatedCount: number;
  backupId: string;
}> {
  await assertVerifiedAdminSession();

  if (!plan.valid || !plan.normalizedPayload) {
    throw new Error('Import plan has validation errors and cannot be committed.');
  }

  const selected = selectRecordsForImport(plan, conflictPolicy);
  const nowIso = new Date().toISOString();

  // Check authoritative live server existence for every candidate doc ID so retries
  // or records beyond initial UI query limits never collide with allow update createdAt checks.
  const [
    liveSeasons,
    liveTeams,
    liveDuoTeams,
    livePlayers,
    liveMatches,
    liveDuoMatches,
    livePerfs,
    liveChampions,
    liveAwards,
    liveAnns,
  ] = await Promise.all([
    fetchExistingIdsForTargets('seasons', selected.seasons.map((s) => toValidFirestoreId(s.id, 'season'))),
    fetchExistingIdsForTargets('teams', selected.teams.map((t) => toValidFirestoreId(t.id, 'team'))),
    fetchExistingIdsForTargets('duoTeams', (selected.duoTeams || []).map((t) => toValidFirestoreId(t.id, 'duoteam'))),
    fetchExistingIdsForTargets('players', selected.players.map((p) => toValidFirestoreId(p.id, 'player'))),
    fetchExistingIdsForTargets('matches', selected.matches.map((m) => toValidFirestoreId(m.id, 'match'))),
    fetchExistingIdsForTargets('duoMatches', (selected.duoMatches || []).map((m) => toValidFirestoreId(m.id, 'duomatch'))),
    fetchExistingIdsForTargets('performances', selected.performances.map((pf) => toValidFirestoreId(pf.id, 'perf'))),
    fetchExistingIdsForTargets('champions', (selected.champions || []).map((c) => toValidFirestoreId(c.id, 'champ'))),
    fetchExistingIdsForTargets('seasonAwards', (selected.seasonAwards || []).map((a) => toValidFirestoreId(a.id, 'award'))),
    fetchExistingIdsForTargets('announcements', (selected.announcements || []).map((a) => toValidFirestoreId(a.id, 'ann'))),
  ]);

  type WriteOp = {
    col: string;
    id: string;
    isExisting: boolean;
    createData: Record<string, unknown>;
    updateData: Record<string, unknown>;
  };

  const ops: WriteOp[] = [];
  const createdRefs: Array<{ col: string; id: string }> = [];
  let skippedExistingCount = 0;
  let updatedExistingCount = 0;

  const enqueueRecord = (
    col: string,
    id: string,
    liveSet: Set<string>,
    createData: Record<string, unknown>,
    updateData?: Record<string, unknown>,
  ) => {
    const safeId = toValidFirestoreId(id, col);
    const existsOnServer = liveSet.has(safeId);
    if (existsOnServer && conflictPolicy === 'skip_duplicates') {
      skippedExistingCount += 1;
      return;
    }
    const safeUpdateData = updateData ? { ...updateData } : { ...createData };
    // Never include immutable `id` or `createdAt` in update payloads
    delete safeUpdateData.id;
    delete safeUpdateData.createdAt;
    delete safeUpdateData.updatedAt;

    ops.push({
      col,
      id: safeId,
      isExisting: existsOnServer,
      createData: { ...createData, id: safeId },
      updateData: safeUpdateData,
    });
    if (existsOnServer) {
      updatedExistingCount += 1;
    } else {
      createdRefs.push({ col, id: safeId });
    }
  };

  for (const s of selected.seasons) {
    const payload = buildSeasonWritePayload(s);
    enqueueRecord('seasons', String(payload.id), liveSeasons, payload);
  }
  for (const t of selected.teams) {
    const payload = buildTeamWritePayload(t);
    enqueueRecord('teams', String(payload.id), liveTeams, payload);
  }
  for (const dt of selected.duoTeams || []) {
    const payload = buildDuoTeamWritePayload(dt);
    enqueueRecord('duoTeams', String(payload.id), liveDuoTeams, payload);
  }
  for (const p of selected.players) {
    const payload = buildPlayerWritePayload(p);
    enqueueRecord('players', String(payload.id), livePlayers, payload);
  }
  for (const m of selected.matches) {
    const payload = buildMatchWritePayload(m, nowIso);
    enqueueRecord('matches', String(payload.id), liveMatches, payload);
  }
  for (const dm of selected.duoMatches || []) {
    const payload = buildDuoMatchWritePayload(dm, nowIso);
    enqueueRecord('duoMatches', String(payload.id), liveDuoMatches, payload);
  }
  for (const pf of selected.performances) {
    const createPayload = buildPerformanceWritePayload(pf, false);
    const updatePayload = buildPerformanceWritePayload(pf, true);
    enqueueRecord('performances', String(createPayload.id), livePerfs, createPayload, updatePayload);
  }
  for (const ch of selected.champions || []) {
    const payload = buildChampionWritePayload(ch);
    enqueueRecord('champions', String(payload.id), liveChampions, payload);
  }
  for (const aw of selected.seasonAwards || []) {
    const payload = buildSeasonAwardWritePayload(aw);
    enqueueRecord('seasonAwards', String(payload.id), liveAwards, payload);
  }
  for (const ann of selected.announcements || []) {
    const payload = buildAnnouncementWritePayload(ann);
    enqueueRecord('announcements', String(payload.id), liveAnns, payload);
  }

  const backupId = sanitizeId(`pre_import_${Date.now()}`);
  let activeStagePath = `backups/${backupId}`;
  let activeOpType: OperationType = OperationType.CREATE;

  try {
    // Step 1: Record pre-import backup metadata inside try/catch with exact path tracking
    const backupPayload = buildBackupWritePayload({
      id: backupId,
      label: `Pre-historical-import backup (${nowIso.slice(0, 10)})`,
      seasonCount: currentDataset.seasons.length,
      teamCount: currentDataset.teams.length + currentDataset.duoTeams.length,
      matchCount: currentDataset.matches.length + currentDataset.duoMatches.length,
      createdBy: 'DCPL Administrator',
    });
    await setDoc(doc(db, 'backups', backupId), {
      ...backupPayload,
      createdAt: serverTimestamp(),
    });

    // Step 2: Commit historical records grouped by collection in safe chunks (<= 350 ops/batch)
    // Grouping by collection ensures any rule error immediately pinpoints the exact collection & doc IDs.
    const CHUNK = 350;
    const opsByCol = new Map<string, WriteOp[]>();
    for (const op of ops) {
      const list = opsByCol.get(op.col) || [];
      list.push(op);
      opsByCol.set(op.col, list);
    }

    for (const [colName, colOps] of opsByCol.entries()) {
      for (let i = 0; i < colOps.length; i += CHUNK) {
        const chunk = colOps.slice(i, i + CHUNK);
        const sampleIds = chunk.slice(0, 3).map((c) => c.id).join(', ');
        activeStagePath = `${colName}/${sampleIds}${chunk.length > 3 ? ` (+${chunk.length - 3} more)` : ''}`;
        activeOpType = chunk.every((c) => c.isExisting)
          ? OperationType.UPDATE
          : chunk.every((c) => !c.isExisting)
            ? OperationType.CREATE
            : OperationType.WRITE;

        const batch = writeBatch(db);
        for (const op of chunk) {
          const ref = doc(db, op.col, op.id);
          if (op.isExisting) {
            batch.update(ref, { ...op.updateData, updatedAt: serverTimestamp() });
          } else {
            batch.set(ref, { ...op.createData, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
          }
        }
        await batch.commit();
      }
    }

    // Step 3: Recalculate standings for all affected seasons with strictly whitelisted payloads
    const mergedTeams = [
      ...currentDataset.teams.filter((t) => !selected.teams.some((nt) => nt.id === t.id)),
      ...selected.teams,
    ];
    const mergedMatches = [
      ...currentDataset.matches.filter((m) => !selected.matches.some((nm) => nm.id === m.id)),
      ...selected.matches,
    ];
    const mergedDuoTeams = [
      ...currentDataset.duoTeams.filter((t) => !(selected.duoTeams || []).some((nt) => nt.id === t.id)),
      ...(selected.duoTeams || []),
    ];
    const mergedDuoMatches = [
      ...currentDataset.duoMatches.filter((m) => !(selected.duoMatches || []).some((nm) => nm.id === m.id)),
      ...(selected.duoMatches || []),
    ];

    const affectedSeasonIds = new Set<string>([
      ...selected.seasons.map((s) => s.id),
      ...selected.teams.map((t) => t.seasonId),
      ...selected.matches.map((m) => m.seasonId),
      ...(selected.duoTeams || []).map((t) => t.seasonId),
      ...(selected.duoMatches || []).map((m) => m.seasonId),
    ]);

    let standingsUpdatedCount = 0;
    if (affectedSeasonIds.size > 0) {
      const normalStandingOps: Array<{ id: string; data: Record<string, unknown> }> = [];
      const duoStandingOps: Array<{ id: string; data: Record<string, unknown> }> = [];

      for (const sid of affectedSeasonIds) {
        const stList = calculatePointsTable(sid, mergedTeams, mergedMatches);
        for (const st of stList) {
          const cleanSt = buildStandingWritePayload(st);
          normalStandingOps.push({ id: String(cleanSt.id), data: cleanSt });
        }
        const duoStList = calculateDuoPointsTable(sid, mergedDuoTeams, mergedDuoMatches);
        for (const dst of duoStList) {
          const cleanDst = buildDuoStandingWritePayload(dst);
          duoStandingOps.push({ id: String(cleanDst.id), data: cleanDst });
        }
      }

      for (let i = 0; i < normalStandingOps.length; i += CHUNK) {
        const chunk = normalStandingOps.slice(i, i + CHUNK);
        activeStagePath = `standings/${chunk.slice(0, 3).map((s) => s.id).join(', ')}`;
        activeOpType = OperationType.WRITE;
        const stBatch = writeBatch(db);
        for (const sop of chunk) {
          stBatch.set(doc(db, 'standings', sop.id), { ...sop.data, updatedAt: serverTimestamp() });
        }
        await stBatch.commit();
        standingsUpdatedCount += chunk.length;
      }

      for (let i = 0; i < duoStandingOps.length; i += CHUNK) {
        const chunk = duoStandingOps.slice(i, i + CHUNK);
        activeStagePath = `duoStandings/${chunk.slice(0, 3).map((s) => s.id).join(', ')}`;
        activeOpType = OperationType.WRITE;
        const stBatch = writeBatch(db);
        for (const sop of chunk) {
          stBatch.set(doc(db, 'duoStandings', sop.id), { ...sop.data, updatedAt: serverTimestamp() });
        }
        await stBatch.commit();
        standingsUpdatedCount += chunk.length;
      }
    }

    // Step 4: Record reversible Recent Update & immutable Audit Log
    const importBatchId = sanitizeId(`import_${Date.now()}`);
    await recordRecentUpdate({
      action: 'import',
      entityType: 'import_batch',
      entityId: importBatchId,
      recordName: `Historical Import (${selected.seasons.length} seasons, ${ops.length} records)`,
      summary: `Imported ${ops.length} historical record(s) (${createdRefs.length} new, ${updatedExistingCount} updated, ${skippedExistingCount} skipped; policy: ${conflictPolicy}). Backup: ${backupId}`,
      collectionName: 'multi',
      canUndo: createdRefs.length > 0 && createdRefs.length <= 200,
      batchDocRefs: createdRefs.slice(0, 200),
    });

    await logAdminAudit(
      'HISTORICAL_IMPORT',
      'import_batch',
      importBatchId,
      `Imported ${ops.length} records (${createdRefs.length} new, ${updatedExistingCount} updated, ${skippedExistingCount} skipped, ${standingsUpdatedCount} standings). Backup: ${backupId}`,
    );

    return {
      importedTotal: ops.length,
      newlyCreatedCount: createdRefs.length,
      updatedExistingCount,
      skippedExistingCount,
      standingsUpdatedCount,
      backupId,
    };
  } catch (error) {
    handleFirestoreError(error, activeOpType, activeStagePath);
  }
}

/**
 * Permanently deletes any supported tournament document from Cloud Firestore,
 * saves a snapshot into recentUpdates for real Undo/Restore, and recalculates
 * standings automatically when teams or matches are deleted.
 */
export async function executeRealDatabaseDeleteInFirestore(
  entityType: Exclude<RecentUpdateEntityType, 'import_batch'>,
  entityId: string,
  dataset: ExistingDataset,
): Promise<void> {
  if (!auth.currentUser) {
    throw new Error('Verified administrator sign-in is required to delete records.');
  }

  const colMap: Record<Exclude<RecentUpdateEntityType, 'import_batch'>, ManagedCollectionName> = {
    season: 'seasons',
    team: 'teams',
    duoTeam: 'duoTeams',
    player: 'players',
    match: 'matches',
    duoMatch: 'duoMatches',
    performance: 'performances',
    manualPlayerStat: 'manualPlayerStats',
    standing: 'standings',
    duoStanding: 'duoStandings',
    champion: 'champions',
    seasonAward: 'seasonAwards',
    announcement: 'announcements',
  };

  const colName = colMap[entityType];
  const path = `${colName}/${entityId}`;

  try {
    const ref = doc(db, colName, entityId);
    const snap = await getDoc(ref);
    const beforeData = snap.exists() ? (snap.data() as Record<string, unknown>) : undefined;

    if (entityType === 'match') {
      const m = dataset.matches.find((item) => item.id === entityId);
      if (m) {
        await deleteMatchAndRecalculateStandings(m, dataset.teams, dataset.matches);
      } else {
        await deleteDoc(ref);
      }
    } else if (entityType === 'duoMatch') {
      const dm = dataset.duoMatches.find((item) => item.id === entityId);
      if (dm) {
        await deleteDuoMatchAndRecalculateStandings(dm, dataset.duoTeams, dataset.duoMatches);
      } else {
        await deleteDoc(ref);
      }
    } else if (entityType === 'team') {
      await deleteDoc(ref);
      const t = dataset.teams.find((item) => item.id === entityId);
      if (t) {
        const remainingTeams = dataset.teams.filter((item) => item.id !== entityId);
        const standings = calculatePointsTable(t.seasonId, remainingTeams, dataset.matches);
        const batch = writeBatch(db);
        batch.delete(doc(db, 'standings', `${t.seasonId}_${t.id}`));
        for (const st of standings) {
          const cleanSt = buildStandingWritePayload(st);
          batch.set(doc(db, 'standings', String(cleanSt.id)), { ...cleanSt, updatedAt: serverTimestamp() });
        }
        await batch.commit();
      }
    } else if (entityType === 'duoTeam') {
      await deleteDoc(ref);
      const dt = dataset.duoTeams.find((item) => item.id === entityId);
      if (dt) {
        const remainingDuoTeams = dataset.duoTeams.filter((item) => item.id !== entityId);
        const duoStandings = calculateDuoPointsTable(dt.seasonId, remainingDuoTeams, dataset.duoMatches);
        const batch = writeBatch(db);
        batch.delete(doc(db, 'duoStandings', `${dt.seasonId}_${dt.id}`));
        for (const dst of duoStandings) {
          const cleanDst = buildDuoStandingWritePayload(dst);
          batch.set(doc(db, 'duoStandings', String(cleanDst.id)), { ...cleanDst, updatedAt: serverTimestamp() });
        }
        await batch.commit();
      }
    } else {
      await deleteDoc(ref);
    }

    const label = String(
      beforeData?.name ||
        beforeData?.title ||
        beforeData?.championTeamName ||
        beforeData?.playerName ||
        beforeData?.resultSummary ||
        entityId,
    );

    await recordRecentUpdate({
      action: 'delete',
      entityType,
      entityId,
      recordName: label,
      summary: `Permanently deleted ${entityType}: ${label}`,
      collectionName: colName,
      canUndo: Boolean(beforeData),
      beforeSnapshot: beforeData,
    });

    await logAdminAudit(`DELETE_${entityType.toUpperCase()}`, entityType, entityId, `Permanently deleted ${label}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchRecentUpdatesFromFirestore(maxItems = 50): Promise<RecentUpdateRecord[]> {
  try {
    const snap = await getDocsPreferServer(
      query(collection(db, 'recentUpdates'), orderBy('createdAt', 'desc'), limit(maxItems)),
    );
    return snap.docs.map((d) => {
      const raw = d.data();
      return {
        ...(raw as RecentUpdateRecord),
        id: d.id,
        createdAt: toIso(raw.createdAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'recentUpdates');
  }
}

/**
 * Executes a real Cloud Firestore Undo / Restore / Revert Status operation for a RecentUpdateRecord.
 */
export async function undoRecentUpdateInFirestore(
  record: RecentUpdateRecord,
  dataset: ExistingDataset,
): Promise<{ message: string }> {
  if (!auth.currentUser) {
    throw new Error('Verified administrator sign-in is required to undo updates.');
  }

  const check = validateUndoCapability(record);
  if (!check.allowed) {
    throw new Error(check.reason);
  }

  const path = `recentUpdates/${record.id}`;
  try {
    let message = '';

    if (check.operation === 'delete_created') {
      await deleteDoc(doc(db, record.collectionName, record.entityId));
      message = `Deleted recently added ${record.entityType} "${record.recordName}" from Firestore.`;
    } else if (check.operation === 'restore_snapshot' && record.beforeSnapshot) {
      const ref = doc(db, record.collectionName, record.entityId);
      const existingSnap = await getDoc(ref);
      const cleanBefore = cleanSnapshotForStorage(record.beforeSnapshot) || {};
      if (existingSnap.exists()) {
        await updateDoc(ref, { ...cleanBefore, updatedAt: serverTimestamp() });
      } else {
        await setDoc(ref, { ...cleanBefore, id: record.entityId, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
      }
      // If reverting a player status change, also sync any sibling docs for that careerId
      if (record.action === 'status_change' && record.collectionName === 'players' && cleanBefore.careerId) {
        const siblings = dataset.players.filter(
          (p) =>
            p.id !== record.entityId &&
            normalizePlayerKey(p.careerId || p.name) === normalizePlayerKey(String(cleanBefore.careerId)),
        );
        if (siblings.length > 0) {
          const sibBatch = writeBatch(db);
          for (const sib of siblings) {
            sibBatch.update(doc(db, 'players', sib.id), {
              status: normalizePlayerStatus(cleanBefore.status),
              statusUpdatedAt: String(cleanBefore.statusUpdatedAt || new Date().toISOString()).slice(0, 40),
              statusReason: String(cleanBefore.statusReason || '').slice(0, 240),
              ...(Array.isArray(cleanBefore.statusHistory) ? { statusHistory: cleanBefore.statusHistory.slice(-25) } : {}),
              updatedAt: serverTimestamp(),
            });
          }
          await sibBatch.commit();
        }
      }
      message =
        record.action === 'delete'
          ? `Restored deleted ${record.entityType} "${record.recordName}" back into Firestore.`
          : record.action === 'status_change'
            ? `Reverted player status for "${record.recordName}" to previous state.`
            : `Reverted "${record.recordName}" to its previous snapshot in Firestore.`;
    } else if (check.operation === 'revert_import_batch' && record.batchDocRefs) {
      const CHUNK = 350;
      for (let i = 0; i < record.batchDocRefs.length; i += CHUNK) {
        const batch = writeBatch(db);
        for (const item of record.batchDocRefs.slice(i, i + CHUNK)) {
          if (item.col && item.id) {
            batch.delete(doc(db, item.col, item.id));
          }
        }
        await batch.commit();
      }
      message = `Reverted historical import batch — deleted ${record.batchDocRefs.length} newly imported document(s).`;
    }

    // Mark update entry as undone in Firestore
    await updateDoc(doc(db, 'recentUpdates', record.id), {
      undone: true,
      undoneAt: new Date().toISOString(),
      canUndo: false,
    });

    await logAdminAudit('UNDO_RECENT_UPDATE', record.entityType, record.entityId, message);
    return { message };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

/**
 * Re-applies an undone CREATE or UPDATE RecentUpdateRecord back into Cloud Firestore
 * from its saved `afterSnapshot` (for example, restoring an undone ManualPlayerStat entry).
 */
export async function redoRecentUpdateInFirestore(
  record: RecentUpdateRecord,
): Promise<{ message: string }> {
  await assertVerifiedAdminSession();
  const check = validateRedoCapability(record);
  if (!check.allowed) {
    throw new Error(check.reason);
  }

  const path = `${record.collectionName}/${record.entityId}`;
  try {
    const cleanAfter = cleanSnapshotForStorage(record.afterSnapshot) || {};
    const ref = doc(db, record.collectionName, record.entityId);
    const existingSnap = await getDoc(ref);

    if (existingSnap.exists()) {
      const updateBody = { ...cleanAfter };
      delete updateBody.id;
      await updateDoc(ref, {
        ...updateBody,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ...cleanAfter,
        id: record.entityId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await updateDoc(doc(db, 'recentUpdates', record.id), {
      undone: false,
      undoneAt: '',
      canUndo: true,
    });

    const message = `Restored ${record.entityType} "${record.recordName}" back into Firestore — now active again in Stats & Rankings.`;
    await logAdminAudit('REDO_RECENT_UPDATE', record.entityType, record.entityId, message);
    return { message };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}



