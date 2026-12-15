import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowLeft,
  Award,
  BarChart3,
  Calendar,
  Crown,
  Home,
  Menu,
  RefreshCw,
  Settings,
  Shield,
  Trophy,
  Users,
} from 'lucide-react';
import {
  DEFAULT_BACKGROUNDS,
  DEFAULT_RULES_SECTIONS,
  DEFAULT_SITE_CONFIG,
} from './config/appDefaults';
import type {
  Announcement,
  AppView,
  BackgroundSettings,
  ChampionRecord,
  DuoMatch,
  DuoStanding,
  DuoTeam,
  ManualPlayerStat,
  Match,
  NotificationItem,
  Player,
  PlayerPerformance,
  RulesSection,
  Season,
  SeasonAward,
  SiteConfig,
  Standing,
  Team,
  UserProfile,
} from './types/cricket';
import {
  calculateDuoPointsTable,
  calculateDuoTeamScores,
  calculatePointsTable,
  calculateTeamScores,
  resolveEffectiveBackgrounds,
} from './utils/cricketEngine';
import {
  mergeDuoStandingsWithManualOverrides,
  mergeStandingsWithManualOverrides,
} from './utils/manualStatsEngine';
import { buildPlayerCareerProfiles } from './utils/playerCareerEngine';
import { syncDocumentIconsAndManifest } from './utils/pwaIcons';
import { auth } from './lib/firebase';
import {
  checkIsAdmin,
  ensureUserProfile,
  fetchReferenceCollections,
  subscribeLiveTournamentData,
} from './lib/dcplService';
import {
  useOnlineStatus,
  usePWAInstall,
  usePWAUpdate,
  usePushNotifications,
} from './hooks/usePWA';
import { OfflineStatusBanner, PWAUpdateToast } from './components/PWABanners';
import { GlobalDcplLogo } from './components/GlobalDcplLogo';
import { HomeView } from './components/HomeView';
import { MatchesView } from './components/MatchesView';
import { PointsAndPlayoffsView } from './components/PointsAndPlayoffsView';
import { TeamsView } from './components/TeamsView';
import { DuoChampionshipView } from './components/DuoChampionshipView';
import { StatsAndRecordsView } from './components/StatsAndRecordsView';
import { PlayersDirectoryView } from './components/PlayersDirectoryView';
import { PlayerRankingsView } from './components/PlayerRankingsView';
import { ChampionsAndAwardsView } from './components/ChampionsAndAwardsView';
import { CommunityAndSettingsView } from './components/CommunityAndSettingsView';
import { AdminDashboardView } from './components/AdminDashboardView';
import { AuthModal } from './components/AuthModal';

type CommunitySubTab = 'announcements' | 'notifications' | 'rules';

function sanitizeSafeCssUrl(rawUrl?: string): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed || trimmed.length > 1000 || /[\r\n\0"'()\\]/.test(trimmed)) return '';
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' ? trimmed : '';
  } catch {
    return '';
  }
}

function sanitizeHexColor(rawColor?: string): string {
  const trimmed = (rawColor || '').trim();
  return /^#[0-9a-fA-F]{6}$/.test(trimmed) ? trimmed : '#F59E0B';
}

function parseUrlRoute(): {
  view: AppView;
  matchId: string | null;
  playerCareerId: string | null;
  communityTab: CommunitySubTab;
} {
  if (typeof window === 'undefined') {
    return { view: 'home', matchId: null, playerCareerId: null, communityTab: 'announcements' };
  }
  const params = new URLSearchParams(window.location.search);
  const rawParam = params.get('view');
  const rawTab = params.get('tab');
  let communityTab: CommunitySubTab =
    rawTab === 'notifications' || rawTab === 'rules' || rawTab === 'announcements'
      ? rawTab
      : 'announcements';

  let normalizedView = rawParam;
  if (rawParam === 'scores') normalizedView = 'stats';
  if (rawParam === 'notifications') {
    normalizedView = 'community';
    communityTab = 'notifications';
  }

  const rawView = normalizedView as AppView | null;
  const validViews: AppView[] = [
    'home',
    'matches',
    'points',
    'teams',
    'duo',
    'stats',
    'players',
    'rankings',
    'champions',
    'community',
    'admin',
    'settings',
  ];
  const view = rawView && validViews.includes(rawView) ? rawView : 'home';
  const matchId = params.get('match');
  const playerCareerId = params.get('player');
  return { view, matchId, playerCareerId, communityTab };
}

export default function App() {
  const initialRoute = useMemo(() => parseUrlRoute(), []);
  const [view, setView] = useState<AppView>(initialRoute.view);
  const [selectedMatchId, setSelectedMatchId] = useState<string | null>(initialRoute.matchId);
  const [selectedPlayerCareerId, setSelectedPlayerCareerId] = useState<string | null>(
    initialRoute.playerCareerId,
  );
  const [initialCommunityTab, setInitialCommunityTab] = useState<CommunitySubTab>(
    initialRoute.communityTab,
  );
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);

  // Auth State (runs independently — never blocks public Firestore tournament data)
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalTab, setAuthModalTab] = useState<'user' | 'admin'>('user');

  // Authoritative Tournament Data State (initialized strictly empty — ZERO demo data flash!)
  const [seasons, setSeasons] = useState<Season[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  const [duoTeams, setDuoTeams] = useState<DuoTeam[]>([]);
  const [players, setPlayers] = useState<Player[]>([]);
  const [performances, setPerformances] = useState<PlayerPerformance[]>([]);
  const [manualPlayerStats, setManualPlayerStats] = useState<ManualPlayerStat[]>([]);
  const [storedStandings, setStoredStandings] = useState<Standing[]>([]);
  const [storedDuoStandings, setStoredDuoStandings] = useState<DuoStanding[]>([]);
  const [seasonAwards, setSeasonAwards] = useState<SeasonAward[]>([]);
  const [champions, setChampions] = useState<ChampionRecord[]>([]);
  const [matches, setMatches] = useState<Match[]>([]);
  const [duoMatches, setDuoMatches] = useState<DuoMatch[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [backgrounds, setBackgrounds] = useState<BackgroundSettings>(DEFAULT_BACKGROUNDS);
  const [siteConfig, setSiteConfig] = useState<SiteConfig>(DEFAULT_SITE_CONFIG);
  const [rulesSections, setRulesSections] = useState<RulesSection[]>(DEFAULT_RULES_SECTIONS);
  const [fromFirestore, setFromFirestore] = useState(false);
  const [selectedSeasonId, setSelectedSeasonId] = useState<string>('');

  // Clean Initial Loading & Error State (prevents stale/demo flashes & infinite loading)
  const [initialLoading, setInitialLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);

  const selectedSeasonIdRef = useRef(selectedSeasonId);
  selectedSeasonIdRef.current = selectedSeasonId;

  // PWA Hooks
  const pwaInstall = usePWAInstall();
  const { isOnline, syncState, lastSyncedAt, markSynced } = useOnlineStatus();
  const pwaUpdate = usePWAUpdate();
  const push = usePushNotifications();
  const wasOfflineRef = useRef(!isOnline);

  // Navigate with browser history support for native Android Back button
  const navigateTo = useCallback(
    (nextView: AppView, matchId?: string | null, playerCareerId?: string | null) => {
      setView(nextView);
      setSelectedMatchId(matchId ?? null);
      setSelectedPlayerCareerId(playerCareerId ?? null);
      setMobileMoreOpen(false);
      const params = new URLSearchParams();
      if (nextView !== 'home') params.set('view', nextView);
      if (matchId) params.set('match', matchId);
      if (playerCareerId) params.set('player', playerCareerId);
      const qs = params.toString();
      const targetUrl = qs ? `/?${qs}` : '/';
      if (window.location.pathname + window.location.search !== targetUrl) {
        window.history.pushState(
          { view: nextView, matchId: matchId ?? null, playerCareerId: playerCareerId ?? null },
          '',
          targetUrl,
        );
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [],
  );

  const openPlayerProfile = useCallback(
    (careerId: string) => {
      navigateTo('players', null, careerId);
    },
    [navigateTo],
  );

  useEffect(() => {
    const onPopState = () => {
      const route = parseUrlRoute();
      setView(route.view);
      setSelectedMatchId(route.matchId);
      setSelectedPlayerCareerId(route.playerCareerId);
      setInitialCommunityTab(route.communityTab);
      setMobileMoreOpen(false);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Apply Responsive Mobile & Desktop Background CSS Variables + Sync All Browser/PWA Icons & Manifest
  useEffect(() => {
    const resolved = resolveEffectiveBackgrounds(backgrounds);
    const root = document.documentElement;
    const safeMobileUrl = sanitizeSafeCssUrl(resolved.mobileUrl);
    const safeDesktopUrl = sanitizeSafeCssUrl(resolved.desktopUrl);
    root.style.setProperty(
      '--dcpl-bg-mobile',
      safeMobileUrl ? `url("${safeMobileUrl}")` : 'none',
    );
    root.style.setProperty(
      '--dcpl-bg-desktop',
      safeDesktopUrl ? `url("${safeDesktopUrl}")` : 'none',
    );
    root.style.setProperty('--dcpl-bg-overlay-opacity', String(resolved.overlayOpacity));
    root.style.setProperty('--dcpl-accent', sanitizeHexColor(siteConfig.accentColor));

    syncDocumentIconsAndManifest(siteConfig.logoUrl, siteConfig.updatedAt);
  }, [backgrounds, siteConfig.accentColor, siteConfig.logoUrl, siteConfig.updatedAt]);

  // Firebase Auth Subscription (decoupled from public data loading for fast startup)
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (!fbUser) {
        setUserProfile(null);
        setIsAdmin(false);
        return;
      }

      const adminStatus = await checkIsAdmin(fbUser.uid);
      setIsAdmin(adminStatus);

      try {
        const profile = await ensureUserProfile({
          uid: fbUser.uid,
          displayName: fbUser.displayName,
          email: fbUser.email,
          photoURL: fbUser.photoURL,
        });
        setUserProfile(profile);
      } catch {
        setUserProfile({
          uid: fbUser.uid,
          displayName: fbUser.displayName || (adminStatus ? 'DCPL Administrator' : 'DCPL Fan'),
          email: adminStatus ? '' : fbUser.email || '',
          photoURL: fbUser.photoURL || '',
          role: adminStatus ? 'admin' : 'user',
          notificationsEnabled: false,
        });
      }
    });
    return unsub;
  }, []);

  // Stable reference data loader (never tears down listeners when user switches seasons)
  const refreshReference = useCallback(async () => {
    const refData = await fetchReferenceCollections();
    if (refData.error && !refData.fromFirestore) {
      setLoadError(
        'Could not reach the tournament database. Check your internet connection and tap Retry.',
      );
      return;
    }

    setLoadError(null);
    setSeasons(refData.seasons);
    setTeams(refData.teams);
    setDuoTeams(refData.duoTeams);
    setPlayers(refData.players);
    setPerformances(refData.performances);
    setManualPlayerStats(refData.manualPlayerStats);
    setStoredStandings(refData.standings);
    setStoredDuoStandings(refData.duoStandings);
    setSeasonAwards(refData.seasonAwards);
    setChampions(refData.champions);
    setFromFirestore(refData.fromFirestore);

    const currentSelection = selectedSeasonIdRef.current;
    if (refData.seasons.length === 0) {
      setSelectedSeasonId('');
    } else if (!refData.seasons.some((s) => s.id === currentSelection)) {
      const configured = refData.seasons.find((s) => s.id === refData.activeSeasonId);
      const active = configured || refData.seasons.find((s) => s.status === 'active') || refData.seasons[0];
      setSelectedSeasonId(active.id);
    }

    if (!refData.fromCache) {
      markSynced();
    }
  }, [markSynced]);

  // Single startup sync: fetches reference data + subscribes to live collections ONCE on mount
  useEffect(() => {
    let active = true;
    let refDone = false;
    let liveDone = false;

    const tryFinishLoading = () => {
      if (active && refDone && liveDone) {
        setInitialLoading(false);
      }
    };

    // Hard safety timeout so slow/flaky connections NEVER cause infinite loading
    const safetyTimer = window.setTimeout(() => {
      if (active) {
        setInitialLoading(false);
      }
    }, 6000);

    refreshReference()
      .catch(() => {
        if (active) {
          setLoadError('Unable to load tournament data right now. Please try again.');
        }
      })
      .finally(() => {
        refDone = true;
        tryFinishLoading();
      });

    const unsub = subscribeLiveTournamentData({
      onMatches: (nextMatches, cached) => {
        if (!active) return;
        setMatches(nextMatches);
        if (!cached) markSynced();
      },
      onDuoMatches: (nextDuoMatches, cached) => {
        if (!active) return;
        setDuoMatches(nextDuoMatches);
        if (!cached) markSynced();
      },
      onBackgrounds: (bg) => {
        if (active) setBackgrounds(bg);
      },
      onSiteConfig: (cfg) => {
        if (active) setSiteConfig(cfg);
      },
      onRules: (r) => {
        if (active) setRulesSections(r);
      },
      onAnnouncements: (anns) => {
        if (active) setAnnouncements(anns);
      },
      onNotifications: (notifs) => {
        if (active) setNotifications(notifs);
      },
      onInitialLiveReady: () => {
        liveDone = true;
        tryFinishLoading();
      },
      onError: (msg) => {
        if (active) setLoadError(msg);
      },
    });

    return () => {
      active = false;
      window.clearTimeout(safetyTimer);
      unsub();
    };
  }, [markSynced, refreshReference]);

  // Re-sync ONLY on actual offline -> online reconnection (eliminates duplicate mount fetch!)
  useEffect(() => {
    if (!isOnline) {
      wasOfflineRef.current = true;
      return;
    }
    if (wasOfflineRef.current) {
      wasOfflineRef.current = false;
      refreshReference().catch(() => {});
    }
  }, [isOnline, refreshReference]);

  const handleRetryLoad = useCallback(async () => {
    setRetrying(true);
    setLoadError(null);
    try {
      await refreshReference();
    } finally {
      setRetrying(false);
      setInitialLoading(false);
    }
  }, [refreshReference]);

  const activeSeason = useMemo(
    () => seasons.find((s) => s.id === selectedSeasonId) || seasons[0],
    [seasons, selectedSeasonId],
  );

  const standings = useMemo(() => {
    const auto = calculatePointsTable(selectedSeasonId, teams, matches);
    return mergeStandingsWithManualOverrides(
      auto,
      storedStandings.filter((s) => s.seasonId === selectedSeasonId),
    );
  }, [selectedSeasonId, teams, matches, storedStandings]);

  const teamScores = useMemo(
    () => calculateTeamScores(selectedSeasonId, teams, matches),
    [selectedSeasonId, teams, matches],
  );

  const duoStandings = useMemo(() => {
    const auto = calculateDuoPointsTable(selectedSeasonId, duoTeams, duoMatches);
    return mergeDuoStandingsWithManualOverrides(
      auto,
      storedDuoStandings.filter((s) => s.seasonId === selectedSeasonId),
    );
  }, [selectedSeasonId, duoTeams, duoMatches, storedDuoStandings]);

  const duoTeamScores = useMemo(
    () => calculateDuoTeamScores(selectedSeasonId, duoTeams, duoMatches),
    [selectedSeasonId, duoTeams, duoMatches],
  );

  const careerProfiles = useMemo(
    () =>
      buildPlayerCareerProfiles({
        seasons,
        teams,
        duoTeams,
        players,
        matches,
        duoMatches,
        performances,
        manualPlayerStats,
        seasonAwards,
        champions,
        activeSeasonId: selectedSeasonId,
      }),
    [seasons, teams, duoTeams, players, matches, duoMatches, performances, manualPlayerStats, seasonAwards, champions, selectedSeasonId],
  );

  const openAuth = (tab: 'user' | 'admin' = 'user') => {
    setAuthModalTab(tab);
    setAuthModalOpen(true);
  };

  const handleSignOut = async () => {
    await signOut(auth);
    if (view === 'admin') navigateTo('home');
  };

  const showMobileBack =
    selectedMatchId !== null ||
    selectedPlayerCareerId !== null ||
    view === 'teams' ||
    view === 'duo' ||
    view === 'rankings' ||
    view === 'champions' ||
    view === 'community' ||
    view === 'admin' ||
    view === 'settings';

  const mobileHeaderTitle: Record<AppView, string> = {
    home: siteConfig.appName || 'DCPL',
    matches: selectedMatchId ? 'Match Summary' : 'Matches',
    points: 'Points & Playoffs',
    teams: 'Teams',
    duo: 'Duo Championship',
    stats: 'Team Scores',
    players: selectedPlayerCareerId ? 'Player Profile' : 'Player Directory',
    rankings: 'Player Rankings',
    champions: 'Champions & Awards',
    community: 'Tournament Hub',
    admin: 'Admin Studio',
    settings: 'Settings & PWA',
  };

  return (
    <div className="min-h-dvh relative text-slate-100 flex flex-col">
      {/* Mandatory Responsive CSS Media-Query Background Layer */}
      <div className="dcpl-responsive-backdrop" data-testid="responsive-backdrop" aria-hidden="true" />
      <div className="dcpl-backdrop-scrim" aria-hidden="true" />

      {/* App Shell Content */}
      <div className="relative z-10 flex flex-col min-h-dvh">
        {/* Desktop 3-Zone Top Navigation Bar (md+) */}
        <header className="hidden md:block sticky top-0 z-30 bg-[#070B18]/85 backdrop-blur-md border-b border-white/10">
          <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-4">
            {/* Zone 1: Official DCPL Brand Emblem + Wordmark */}
            <button
              type="button"
              onClick={() => navigateTo('home')}
              className="flex items-center gap-2.5 font-display text-3xl font-extrabold tracking-wider text-white hover:text-sky-300 transition-colors whitespace-nowrap shrink-0"
            >
              <GlobalDcplLogo
                logoUrl={siteConfig.logoUrl}
                alt={`${siteConfig.appName || 'DCPL'} Logo`}
                className="w-9 h-9 rounded-lg border border-sky-400/35 bg-[#070B18] overflow-hidden shrink-0"
              />
              <span>{siteConfig.appName || 'DCPL'}</span>
            </button>

            {/* Zone 2: Clean single-line text nav links */}
            <nav aria-label="Primary Navigation" className="flex items-center gap-4 lg:gap-5 text-sm font-medium overflow-x-auto">
              {(
                [
                  ['players', 'Players'],
                  ['rankings', 'Rankings'],
                  ['champions', 'Champions'],
                  ['matches', 'Matches'],
                  ['points', 'Points'],
                  ['teams', 'Teams'],
                  ['duo', 'Duo'],
                  ['stats', 'Scores'],
                  ['community', 'Hub'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => navigateTo(id)}
                  className={`py-1.5 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                    view === id
                      ? 'text-sky-400 border-sky-400'
                      : 'text-slate-300 border-transparent hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </nav>

            {/* Zone 3: 1 primary action CTA */}
            <div className="shrink-0">
              {isAdmin ? (
                <button
                  type="button"
                  onClick={() => navigateTo('admin')}
                  className="min-h-[40px] px-4 py-2 rounded-xl bg-amber-500 text-slate-950 font-semibold text-xs hover:bg-amber-400 transition-colors whitespace-nowrap shrink-0"
                >
                  Admin Studio
                </button>
              ) : userProfile ? (
                <button
                  type="button"
                  onClick={() => navigateTo('settings')}
                  className="min-h-[40px] px-4 py-2 rounded-xl bg-amber-500 text-slate-950 font-semibold text-xs hover:bg-amber-400 transition-colors whitespace-nowrap shrink-0"
                >
                  App Settings
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => openAuth('user')}
                  className="min-h-[40px] px-4 py-2 rounded-xl bg-amber-500 text-slate-950 font-semibold text-xs hover:bg-amber-400 transition-colors whitespace-nowrap shrink-0"
                >
                  Sign In
                </button>
              )}
            </div>
          </div>
        </header>

        {/* Compact Mobile Top App Bar (< md) — 48px height (keeps combined sticky chrome well below 15% cap) */}
        <header
          data-testid="mobile-header"
          className="md:hidden sticky top-0 z-30 h-12 pt-safe bg-[#070B18]/90 backdrop-blur-md border-b border-white/10 px-3 flex items-center justify-between gap-2"
        >
          <div className="min-w-[44px] flex items-center">
            {showMobileBack ? (
              <button
                type="button"
                onClick={() => window.history.back()}
                aria-label="Go back"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-200 hover:bg-white/10"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
            ) : (
              <GlobalDcplLogo
                logoUrl={siteConfig.logoUrl}
                alt={siteConfig.appName || 'DCPL'}
                className="w-8 h-8 rounded-lg border border-sky-400/35 bg-[#070B18] overflow-hidden ml-1 shrink-0"
              />
            )}
          </div>

          <span className="font-display text-xl font-bold text-white truncate">
            {mobileHeaderTitle[view]}
          </span>

          <div className="flex items-center justify-end gap-1">
            {!userProfile && (
              <button
                type="button"
                onClick={() => openAuth('user')}
                className="min-h-[36px] px-2.5 rounded-lg bg-amber-500 text-slate-950 font-semibold text-xs whitespace-nowrap"
              >
                Sign In
              </button>
            )}
            <button
              type="button"
              onClick={() => navigateTo('settings')}
              aria-label="Open App Settings"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-200 hover:bg-white/10"
            >
              <Settings className="w-5 h-5" />
            </button>
          </div>
        </header>

        {/* Offline / Reconnection Indicator */}
        <OfflineStatusBanner
          isOnline={isOnline}
          syncState={syncState}
          lastSyncedAt={lastSyncedAt}
        />

        {/* PWA Update Ready Prompt */}
        <PWAUpdateToast
          needRefresh={pwaUpdate.needRefresh}
          onUpdate={pwaUpdate.updateApp}
          onDismiss={pwaUpdate.dismissUpdate}
        />

        {/* Main Viewport Container */}
        <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 py-5 sm:py-8 pb-24 md:pb-12">
          {loadError && !initialLoading && (
            <div
              role="alert"
              data-testid="firestore-error-banner"
              className="mb-5 rounded-2xl bg-red-500/15 border border-red-500/35 px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm text-red-100"
            >
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-red-300 mt-0.5 shrink-0" />
                <span>{loadError}</span>
              </div>
              <button
                type="button"
                disabled={retrying}
                onClick={handleRetryLoad}
                className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-red-500/25 hover:bg-red-500/35 border border-red-400/40 text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${retrying ? 'animate-spin' : ''}`} />
                {retrying ? 'Retrying...' : 'Retry Sync'}
              </button>
            </div>
          )}

          {initialLoading ? (
            <section
              aria-busy="true"
              aria-label="Loading tournament data"
              data-testid="initial-loading-screen"
              className="min-h-[60vh] flex flex-col items-center justify-center text-center px-4"
            >
              <div className="dcpl-surface rounded-3xl px-8 py-9 max-w-sm w-full space-y-5 border border-white/10">
                <GlobalDcplLogo
                  logoUrl={siteConfig.logoUrl}
                  alt="DCPL Official Logo"
                  className="w-20 h-20 rounded-2xl bg-[#0D152C] border border-sky-400/40 mx-auto overflow-hidden shadow-lg shadow-sky-500/15"
                />
                <div className="space-y-1.5">
                  <p className="font-display text-2xl font-extrabold tracking-wide text-white">
                    {siteConfig.appName || 'DCPL'} 2.0
                  </p>
                  <p className="text-xs text-slate-300">
                    Loading latest tournament data...
                  </p>
                </div>
                <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
                  <div className="h-full w-1/2 rounded-full bg-sky-400 animate-pulse mx-auto" />
                </div>
              </div>
            </section>
          ) : (
          <AnimatePresence mode="wait">
            <motion.div
              key={`${view}-${selectedMatchId || selectedPlayerCareerId || 'root'}`}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            >
              {view === 'home' && (
                <HomeView
                  activeSeason={activeSeason}
                  seasons={seasons}
                  selectedSeasonId={selectedSeasonId}
                  onSelectSeason={setSelectedSeasonId}
                  teams={teams}
                  matches={matches}
                  standings={standings}
                  teamScores={teamScores}
                  duoTeams={duoTeams}
                  duoMatches={duoMatches}
                  duoStandings={duoStandings}
                  careerProfiles={careerProfiles}
                  seasonAwards={seasonAwards}
                  champions={champions}
                  announcements={announcements}
                  siteConfig={siteConfig}
                  onNavigate={navigateTo}
                  onOpenPlayerProfile={openPlayerProfile}
                  pwaInstall={pwaInstall}
                />
              )}

              {view === 'matches' && (
                <MatchesView
                  matches={matches}
                  teams={teams}
                  selectedSeasonId={selectedSeasonId}
                  selectedMatchId={selectedMatchId}
                  onSelectMatch={(id) => navigateTo('matches', id)}
                />
              )}

              {view === 'points' && (
                <PointsAndPlayoffsView
                  seasons={seasons}
                  selectedSeasonId={selectedSeasonId}
                  onSelectSeason={setSelectedSeasonId}
                  standings={standings}
                  duoStandings={duoStandings}
                  matches={matches}
                  teams={teams}
                  onOpenMatch={(id) => navigateTo('matches', id)}
                />
              )}

              {view === 'teams' && (
                <TeamsView
                  teams={teams}
                  standings={standings}
                  teamScores={teamScores}
                  matches={matches}
                  selectedSeasonId={selectedSeasonId}
                  onOpenMatch={(id) => navigateTo('matches', id)}
                />
              )}

              {view === 'duo' && (
                <DuoChampionshipView
                  seasons={seasons}
                  selectedSeasonId={selectedSeasonId}
                  onSelectSeason={setSelectedSeasonId}
                  duoTeams={duoTeams}
                  duoMatches={duoMatches}
                  duoStandings={duoStandings}
                  duoTeamScores={duoTeamScores}
                />
              )}

              {view === 'stats' && (
                <StatsAndRecordsView
                  teamScores={teamScores}
                  duoTeamScores={duoTeamScores}
                  matches={matches}
                  teams={teams}
                  seasons={seasons}
                  selectedSeasonId={selectedSeasonId}
                  onSelectSeason={setSelectedSeasonId}
                />
              )}

              {view === 'players' && (
                <PlayersDirectoryView
                  profiles={careerProfiles}
                  seasons={seasons}
                  activeSeasonId={selectedSeasonId}
                  selectedCareerId={selectedPlayerCareerId}
                  onSelectPlayer={(careerId) => navigateTo('players', null, careerId)}
                  onOpenRankings={() => navigateTo('rankings')}
                />
              )}

              {view === 'rankings' && (
                <PlayerRankingsView
                  profiles={careerProfiles}
                  seasons={seasons}
                  activeSeasonId={selectedSeasonId}
                  onOpenPlayerProfile={openPlayerProfile}
                />
              )}

              {view === 'champions' && (
                <ChampionsAndAwardsView
                  seasons={seasons}
                  teams={teams}
                  duoTeams={duoTeams}
                  champions={champions}
                  seasonAwards={seasonAwards}
                  onOpenPlayerProfile={openPlayerProfile}
                />
              )}

              {(view === 'community' || view === 'settings') && (
                <CommunityAndSettingsView
                  mode={view}
                  initialTab={initialCommunityTab}
                  announcements={announcements}
                  notifications={notifications}
                  rulesSections={rulesSections}
                  siteConfig={siteConfig}
                  userProfile={userProfile}
                  isAdmin={isAdmin}
                  isOnline={isOnline}
                  lastSyncedAt={lastSyncedAt}
                  onNavigate={navigateTo}
                  onOpenAuth={openAuth}
                  onSignOut={handleSignOut}
                  pwaInstall={pwaInstall}
                  pwaUpdate={pwaUpdate}
                  push={push}
                />
              )}

              {view === 'admin' && (
                <AdminDashboardView
                  isAdmin={isAdmin}
                  isOnline={isOnline}
                  fromFirestore={fromFirestore}
                  seasons={seasons}
                  teams={teams}
                  duoTeams={duoTeams}
                  players={players}
                  matches={matches}
                  duoMatches={duoMatches}
                  standings={standings}
                  storedStandings={storedStandings}
                  teamScores={teamScores}
                  duoStandings={duoStandings}
                  storedDuoStandings={storedDuoStandings}
                  duoTeamScores={duoTeamScores}
                  performances={performances}
                  manualPlayerStats={manualPlayerStats}
                  seasonAwards={seasonAwards}
                  champions={champions}
                  careerProfiles={careerProfiles}
                  announcements={announcements}
                  notifications={notifications}
                  backgrounds={backgrounds}
                  siteConfig={siteConfig}
                  rulesSections={rulesSections}
                  selectedSeasonId={selectedSeasonId}
                  onRefreshReference={refreshReference}
                  onOpenAuth={() => openAuth('admin')}
                />
              )}
            </motion.div>
          </AnimatePresence>
          )}
        </main>

        {/* Subtle Footer visible across ALL public-facing pages on both Mobile and Desktop */}
        <footer className="border-t border-white/10 bg-[#070B18]/80 backdrop-blur-sm pb-20 md:pb-0">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4 flex flex-col items-center justify-center gap-2 text-center">
            <p className="text-xs text-slate-400 tracking-wide">
              © {new Date().getFullYear()} DCPL 2.0 | Developed by CHARANZ
            </p>
            <div className="hidden md:flex items-center gap-5 text-[11px] text-slate-500">
              <button type="button" onClick={() => navigateTo('players')} className="hover:text-slate-200 transition-colors">
                Player Directory
              </button>
              <button type="button" onClick={() => navigateTo('rankings')} className="hover:text-slate-200 transition-colors">
                Player Rankings
              </button>
              <button type="button" onClick={() => navigateTo('champions')} className="hover:text-slate-200 transition-colors">
                Champions &amp; Awards
              </button>
              <button type="button" onClick={() => navigateTo('duo')} className="hover:text-slate-200 transition-colors">
                Duo Championship
              </button>
              <button type="button" onClick={() => navigateTo('settings')} className="hover:text-slate-200 transition-colors">
                Install &amp; PWA Settings
              </button>
              <button
                type="button"
                onClick={() => (isAdmin ? navigateTo('admin') : openAuth('admin'))}
                className="hover:text-amber-300 transition-colors"
              >
                Admin Portal
              </button>
            </div>
          </div>
        </footer>

        {/* Native Android-Style Fixed Bottom Navigation Bar (< md) — 60px height */}
        <nav
          aria-label="Mobile Navigation"
          className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#070B18]/95 backdrop-blur-md border-t border-white/10 pb-safe"
        >
          <div className="grid grid-cols-5 h-[60px] items-center">
            {[
              { id: 'home', label: 'Home', icon: Home },
              { id: 'players', label: 'Players', icon: Users },
              { id: 'matches', label: 'Matches', icon: Calendar },
              { id: 'points', label: 'Table', icon: Trophy },
            ].map((item) => {
              const Icon = item.icon;
              const active = view === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigateTo(item.id as AppView)}
                  className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 transition-colors ${
                    active ? 'text-sky-400' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <Icon className="w-5 h-5" />
                  <span className="text-[10px] font-medium tracking-tight">{item.label}</span>
                </button>
              );
            })}

            <button
              type="button"
              onClick={() => setMobileMoreOpen((v) => !v)}
              aria-expanded={mobileMoreOpen}
              className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 transition-colors ${
                mobileMoreOpen ||
                view === 'rankings' ||
                view === 'champions' ||
                view === 'stats' ||
                view === 'teams' ||
                view === 'duo' ||
                view === 'community' ||
                view === 'admin' ||
                view === 'settings'
                  ? 'text-sky-400'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Menu className="w-5 h-5" />
              <span className="text-[10px] font-medium tracking-tight">More</span>
            </button>
          </div>
        </nav>

        {/* Mobile Bottom Sheet for More Destinations */}
        {mobileMoreOpen && (
          <div
            className="md:hidden fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-end"
            onClick={() => setMobileMoreOpen(false)}
          >
            <div
              className="w-full dcpl-surface-solid rounded-t-3xl p-5 pb-safe space-y-3"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="w-10 h-1.5 bg-slate-600 rounded-full mx-auto mb-2" />
              <h2 className="font-display text-xl font-bold text-white px-1">Explore DCPL</h2>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => navigateTo('rankings')}
                  className="min-h-[48px] rounded-xl bg-sky-500/15 border border-sky-400/35 px-3.5 text-left text-sm font-semibold text-sky-200 flex items-center gap-2.5"
                >
                  <BarChart3 className="w-4 h-4 text-sky-400 shrink-0" />
                  Player Rankings
                </button>
                <button
                  type="button"
                  onClick={() => navigateTo('champions')}
                  className="min-h-[48px] rounded-xl bg-amber-500/15 border border-amber-500/35 px-3.5 text-left text-sm font-semibold text-amber-200 flex items-center gap-2.5"
                >
                  <Crown className="w-4 h-4 text-amber-400 shrink-0" />
                  Champions &amp; POTS
                </button>
                <button
                  type="button"
                  onClick={() => navigateTo('duo')}
                  className="min-h-[48px] rounded-xl bg-white/5 border border-white/10 px-3.5 text-left text-sm font-medium text-white flex items-center gap-2.5"
                >
                  <Trophy className="w-4 h-4 text-amber-400 shrink-0" />
                  Duo Championship
                </button>
                <button
                  type="button"
                  onClick={() => navigateTo('stats')}
                  className="min-h-[48px] rounded-xl bg-white/5 border border-white/10 px-3.5 text-left text-sm font-medium text-white flex items-center gap-2.5"
                >
                  <Award className="w-4 h-4 text-sky-400 shrink-0" />
                  Team Scores
                </button>
                <button
                  type="button"
                  onClick={() => navigateTo('teams')}
                  className="min-h-[48px] rounded-xl bg-white/5 border border-white/10 px-3.5 text-left text-sm font-medium text-white flex items-center gap-2.5"
                >
                  <Users className="w-4 h-4 text-amber-400 shrink-0" />
                  Normal Teams
                </button>
                <button
                  type="button"
                  onClick={() => navigateTo('community')}
                  className="min-h-[48px] rounded-xl bg-white/5 border border-white/10 px-3.5 text-left text-sm font-medium text-white flex items-center gap-2.5"
                >
                  <Trophy className="w-4 h-4 text-amber-400 shrink-0" />
                  Hub &amp; Rules
                </button>
                <button
                  type="button"
                  onClick={() => navigateTo('settings')}
                  className="min-h-[48px] rounded-xl bg-white/5 border border-white/10 px-3.5 text-left text-sm font-medium text-white flex items-center gap-2.5"
                >
                  <Settings className="w-4 h-4 text-amber-400 shrink-0" />
                  Settings &amp; PWA
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMobileMoreOpen(false);
                    if (isAdmin) navigateTo('admin');
                    else openAuth('admin');
                  }}
                  className="min-h-[48px] rounded-xl bg-white/5 border border-white/15 px-3.5 text-left text-sm font-semibold text-amber-300 flex items-center gap-2.5"
                >
                  <Shield className="w-4 h-4 shrink-0" />
                  {isAdmin ? 'Admin Studio' : 'Admin Login'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Auth Modal */}
        <AuthModal
          open={authModalOpen}
          initialTab={authModalTab}
          logoUrl={siteConfig.logoUrl}
          onClose={() => setAuthModalOpen(false)}
          onSuccess={(wantsAdmin) => {
            if (wantsAdmin) navigateTo('admin');
          }}
        />
      </div>
    </div>
  );
}
