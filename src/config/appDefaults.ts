import type { BackgroundSettings, RulesSection, SiteConfig } from '../types/cricket';
import { DEFAULT_DESKTOP_BACKGROUND, DEFAULT_MOBILE_BACKGROUND } from '../utils/cricketEngine';

/**
 * Clean application appearance & governance defaults ONLY.
 * Contains ZERO demo players, ZERO demo teams, ZERO demo matches,
 * ZERO demo seasons, ZERO demo announcements, and ZERO fallback sample records.
 */
export const DEFAULT_BACKGROUNDS: BackgroundSettings = {
  id: 'backgrounds',
  mobileBackgroundUrl: DEFAULT_MOBILE_BACKGROUND,
  desktopBackgroundUrl: DEFAULT_DESKTOP_BACKGROUND,
  defaultMobileBackgroundUrl: DEFAULT_MOBILE_BACKGROUND,
  defaultDesktopBackgroundUrl: DEFAULT_DESKTOP_BACKGROUND,
  overlayOpacity: 0.74,
  updatedAt: '2026-04-12T10:00:00Z',
};

export const DEFAULT_SITE_CONFIG: SiteConfig = {
  id: 'site_config',
  appName: 'DCPL',
  tagline: 'Official Cricket Tournament Hub · Season 2.0',
  primaryColor: '#070B18',
  accentColor: '#F59E0B',
  logoUrl: '/assets/aistudio/IMG-20261215-WA0004_7b6b78b6.jpg',
  bannerUrl: DEFAULT_DESKTOP_BACKGROUND,
  activeSeasonId: '',
  homepageSections: {
    showFeaturedMatch: true,
    showQuickStats: true,
    showAnnouncements: true,
    showStandingsPreview: true,
    showTopPerformers: true,
  },
  pwaInstallHeadline: 'Install DCPL on Android & Desktop',
  pwaInstallNote: 'Get instant full-screen access, offline match summaries, and tournament notifications.',
  demoCleared: true,
  updatedAt: '2026-04-12T10:00:00Z',
};

export const DEFAULT_RULES_SECTIONS: RulesSection[] = [
  {
    id: 'rule-format',
    title: '01. Match Format & Overs',
    summary: 'Standard floodlit tournament format with clear powerplay and over-rate governance.',
    points: [
      'Each innings follows the configured season overs limit with fielding restrictions.',
      'Each bowler may bowl up to the league-configured quota of overs per innings.',
      'Minimum completed overs are required to constitute an official rain-affected match.',
    ],
  },
  {
    id: 'rule-points',
    title: '02. Points Table & Net Run Rate',
    summary: 'Official cricket points and NRR tie-breakers recalculated after verified match results or admin adjustments.',
    points: [
      'Win = 2 points, Loss = 0 points, Tie or No Result = 1 point each.',
      'If a batting side is bowled out before completing the full overs quota, NRR uses the full overs quota.',
      'Tie-breakers: Total Points, Net Run Rate (NRR), Total Wins, and Head-to-Head result.',
    ],
  },
  {
    id: 'rule-playoffs',
    title: '03. Playoffs & Championship Path',
    summary: 'Top four league finishers advance to the Page Playoff bracket.',
    points: [
      'Qualifier 1: #1 vs #2 — Winner advances directly to the DCPL Final.',
      'Eliminator: #3 vs #4 — Winner advances to Qualifier 2; loser is eliminated.',
      'Qualifier 2: Loser of Qualifier 1 vs Winner of Eliminator — Winner meets Qualifier 1 winner in the Final.',
    ],
  },
  {
    id: 'rule-conduct',
    title: '04. Official Scoring & Administration',
    summary: 'Verified administrator management ensures a single source of truth across all devices.',
    points: [
      'Only verified tournament administrators may create, edit, or delete official records.',
      'Manual player career statistics and points table corrections are preserved until updated by an administrator.',
      'All administrative edits and deletions are recorded in the Audit Log and Recent Activity history.',
    ],
  },
];
