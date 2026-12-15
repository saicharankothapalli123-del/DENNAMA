import { normalizePlayerKey } from './playerCareerEngine';
import type {
  Announcement,
  ChampionRecord,
  DuoMatch,
  DuoStanding,
  DuoTeam,
  ManualPlayerStat,
  Match,
  NotificationItem,
  Player,
  PlayerPerformance,
  Season,
  SeasonAward,
  Standing,
  Team,
} from '../types/cricket';

/**
 * Exact ordered list of tournament collections wiped by a Full Project Reset
 * ("Start Fresh From Beginning"). Deliberately excludes `admins`, `users`,
 * `auditLogs`, `backups`, and `settings` so admin access, branding, rules,
 * and immutable logs are always preserved.
 */
export const ALL_TOURNAMENT_RESET_COLLECTIONS = [
  'seasons',
  'teams',
  'duoTeams',
  'players',
  'matches',
  'duoMatches',
  'performances',
  'manualPlayerStats',
  'standings',
  'duoStandings',
  'champions',
  'seasonAwards',
  'announcements',
  'notifications',
  'recentUpdates',
] as const;

export type TournamentResetCollectionName = (typeof ALL_TOURNAMENT_RESET_COLLECTIONS)[number];

/**
 * Compact registry of legacy starter-seed and sample-template document IDs ONLY.
 * Used exclusively by the Demo Data Audit & Safe Cleanup tool to detect leftover
 * demo records in Firestore without containing any hardcoded demo data objects.
 */
export const LEGACY_DEMO_RECORD_IDS = {
  seasons: new Set([
    'season-2026',
    'season-2025',
    'dcpl-s1',
  ]),
  teams: new Set([
    's2-royal-strikers',
    's2-deccan-titans',
    's2-metro-hurricanes',
    's2-thunder-knights',
    's2-coastal-blazers',
    's2-apex-wolves',
    's1-royal-strikers',
    's1-deccan-titans',
    's1-metro-hurricanes',
    's1-thunder-knights',
    'team-rahul',
    'team-charan',
  ]),
  duoTeams: new Set([
    's2-duo-thunder',
    's2-duo-blaze',
    's2-duo-vortex',
    's2-duo-apex',
    's1-duo-thunder',
    's1-duo-blaze',
    'duo-thunder',
    'duo-blazers',
  ]),
  players: new Set([
    's2-p1', 's2-p2', 's2-p3', 's2-p4', 's2-p5', 's2-p6', 's2-p7', 's2-p8', 's2-p9', 's2-p10',
    's2-p11', 's2-p12', 's2-p13', 's2-p14', 's2-p15', 's2-p16', 's2-p17', 's2-p18', 's2-p19', 's2-p20',
    's1-p1', 's1-p2', 's1-p3', 's1-p4',
    'pl_arjun_dcpl-s1',
    'pl_rahul_dcpl-s1',
  ]),
  matches: new Set([
    's2-m1', 's2-m2', 's2-m3', 's2-m4', 's2-m5', 's2-m6', 's2-m7', 's2-m8',
    's1-m1', 's1-m2', 's1-final',
    'match-1',
  ]),
  duoMatches: new Set([
    's2-dm1', 's2-dm2', 's2-dm3', 's2-dm4', 's1-dm1', 's1-dm2',
    'duo-match-1',
  ]),
  performances: new Set([
    's2-m1_s2-p1', 's2-m1_s2-p2', 's2-m1_s2-p3', 's2-m1_s2-p4', 's2-m1_s2-p9', 's2-m1_s2-p10', 's2-m1_s2-p11',
    's2-m2_s2-p5', 's2-m2_s2-p6', 's2-m2_s2-p7', 's2-m2_s2-p13', 's2-m2_s2-p15',
    's2-m3_s2-p16', 's2-m3_s2-p17', 's2-m3_s2-p19', 's2-m3_s2-p20',
    's2-m4_s2-p9', 's2-m4_s2-p12', 's2-m4_s2-p13', 's2-m4_s2-p14',
    's2-m5_s2-p1', 's2-m5_s2-p4', 's2-m5_s2-p19',
    's2-m6_s2-p1', 's2-m6_s2-p5', 's2-m6_s2-p6',
    's1-final_s1-p1', 's1-final_s1-p2', 's1-final_s1-p3', 's1-final_s1-p4',
  ]),
  announcements: new Set(['ann-1', 'ann-2', 'ann-3']),
  notifications: new Set(['notif-1', 'notif-2', 'notif-3']),
};

export interface DemoAuditDocumentSummary {
  collection: string;
  id: string;
  label: string;
  seasonId?: string;
  reason: string;
}

export interface DemoAuditCollectionReport {
  collection: string;
  total: number;
  demoCount: number;
  realCount: number;
  demoDocs: DemoAuditDocumentSummary[];
  realDocs: Array<{ id: string; label: string; seasonId?: string }>;
}

export interface DatabaseDemoAuditReport {
  collections: DemoAuditCollectionReport[];
  totalDocumentsScanned: number;
  totalDemoProposedForDeletion: number;
  totalRealPreserved: number;
  demoIdsByCollection: {
    seasons: string[];
    teams: string[];
    duoTeams: string[];
    players: string[];
    matches: string[];
    duoMatches: string[];
    performances: string[];
    standings: string[];
    duoStandings: string[];
    champions: string[];
    seasonAwards: string[];
    announcements: string[];
    notifications: string[];
    manualPlayerStats: string[];
  };
}

function classifyDemoReason(
  col: keyof typeof LEGACY_DEMO_RECORD_IDS | 'standings' | 'duoStandings' | 'champions' | 'seasonAwards' | 'manualPlayerStats',
  doc: { id: string; isDemo?: boolean; seasonId?: string; title?: string; teamId?: string; duoTeamId?: string; teamAId?: string; teamBId?: string; duoTeamAId?: string; duoTeamBId?: string; matchId?: string },
): string | null {
  if (doc.isDemo === true) {
    return 'Explicitly flagged isDemo: true';
  }

  // Known legacy template/sample doc IDs (even when imported earlier with isDemo unset or false)
  if (col in LEGACY_DEMO_RECORD_IDS) {
    const idSet = LEGACY_DEMO_RECORD_IDS[col as keyof typeof LEGACY_DEMO_RECORD_IDS];
    if (idSet.has(doc.id)) {
      // Preserve legacy IDs ONLY if the user explicitly created a real non-template record (not dcpl-s1 template)
      const isTemplateDcplS1 =
        doc.seasonId === 'dcpl-s1' ||
        doc.id === 'dcpl-s1' ||
        doc.id === 'team-rahul' ||
        doc.id === 'team-charan' ||
        doc.id === 'duo-thunder' ||
        doc.id === 'duo-blazers' ||
        doc.id === 'pl_arjun_dcpl-s1' ||
        doc.id === 'pl_rahul_dcpl-s1' ||
        doc.id === 'match-1' ||
        doc.id === 'duo-match-1';
      if (isTemplateDcplS1 || doc.isDemo !== false) {
        return isTemplateDcplS1
          ? 'Starter sample template record (dcpl-s1)'
          : 'Legacy starter seed ID';
      }
    }
  }

  // Standings linked to demo/template teams
  if (col === 'standings') {
    if (doc.teamId && LEGACY_DEMO_RECORD_IDS.teams.has(doc.teamId)) {
      return `Standing linked to demo team "${doc.teamId}"`;
    }
  }
  if (col === 'duoStandings') {
    if (doc.duoTeamId && LEGACY_DEMO_RECORD_IDS.duoTeams.has(doc.duoTeamId)) {
      return `Duo standing linked to demo duo team "${doc.duoTeamId}"`;
    }
  }

  // Notifications triggered by the template RST vs THK match on dcpl-s1
  if (col === 'notifications') {
    if (
      doc.seasonId === 'dcpl-s1' &&
      ((doc.matchId && LEGACY_DEMO_RECORD_IDS.matches.has(doc.matchId)) ||
        (doc.title && doc.title.includes('RST vs THK')))
    ) {
      return 'Notification generated from sample dcpl-s1 match (RST vs THK)';
    }
  }

  return null;
}

export function isDemoTeamRecord(team: { id: string; isDemo?: boolean; seasonId?: string }): boolean {
  return classifyDemoReason('teams', team) !== null;
}

export function isDemoDuoTeamRecord(duoTeam: { id: string; isDemo?: boolean; seasonId?: string }): boolean {
  return classifyDemoReason('duoTeams', duoTeam) !== null;
}

export function isDemoPlayerRecord(player: { id: string; isDemo?: boolean; seasonId?: string }): boolean {
  return classifyDemoReason('players', player) !== null;
}

export interface PlayerDeletionScopePlan {
  careerKey: string;
  isDemoPlayer: boolean;
  playerDocs: Player[];
  linkedPerformances: PlayerPerformance[];
  linkedManualStats: ManualPlayerStat[];
  linkedAwards: SeasonAward[];
  linkedDemoTeams: Team[];
  linkedRealTeams: Team[];
  linkedDemoDuoTeams: DuoTeam[];
  linkedRealDuoTeams: DuoTeam[];
  linkedDemoMatches: Match[];
  linkedDemoDuoMatches: DuoMatch[];
  totalTeamLinks: number;
}

/**
 * Computes every document across `players`, `teams`, `duoTeams`, `matches`,
 * `duoMatches`, `performances`, `manualPlayerStats`, and `seasonAwards`
 * linked to a given player so permanent deletion removes demo & team-derived
 * players cleanly without disturbing real teams, real matches, or unrelated players.
 */
export function planPlayerDeletionScope(input: {
  careerId: string;
  playerName: string;
  players: Player[];
  teams: Team[];
  duoTeams: DuoTeam[];
  matches: Match[];
  duoMatches: DuoMatch[];
  performances: PlayerPerformance[];
  manualPlayerStats: ManualPlayerStat[];
  seasonAwards: SeasonAward[];
}): PlayerDeletionScopePlan {
  const careerKey = normalizePlayerKey(input.careerId || input.playerName);
  const playerDocs = input.players.filter(
    (p) => normalizePlayerKey(p.careerId || p.name) === careerKey,
  );
  const matchedPlayerIds = new Set<string>([
    careerKey,
    input.careerId,
    ...playerDocs.map((p) => p.id),
  ]);

  const linkedPerformances = input.performances.filter(
    (pf) => matchedPlayerIds.has(pf.playerId) || normalizePlayerKey(pf.playerId) === careerKey,
  );
  const linkedManualStats = input.manualPlayerStats.filter(
    (ms) => normalizePlayerKey(ms.careerId || ms.playerName) === careerKey,
  );
  const linkedAwards = input.seasonAwards.filter(
    (aw) => normalizePlayerKey(aw.careerId || aw.playerName) === careerKey,
  );

  const matchingTeams = input.teams.filter(
    (t) => t.captainName && normalizePlayerKey(t.captainName) === careerKey,
  );
  const linkedDemoTeams = matchingTeams.filter((t) => isDemoTeamRecord(t));
  const linkedRealTeams = matchingTeams.filter((t) => !isDemoTeamRecord(t));

  const matchingDuoTeams = input.duoTeams.filter(
    (dt) =>
      normalizePlayerKey(dt.player1Name || '') === careerKey ||
      normalizePlayerKey(dt.player2Name || '') === careerKey,
  );
  const linkedDemoDuoTeams = matchingDuoTeams.filter((dt) => isDemoDuoTeamRecord(dt));
  const linkedRealDuoTeams = matchingDuoTeams.filter((dt) => !isDemoDuoTeamRecord(dt));

  const demoTeamIds = new Set(linkedDemoTeams.map((t) => t.id));
  const linkedDemoMatches = input.matches.filter(
    (m) =>
      (demoTeamIds.has(m.teamAId) || demoTeamIds.has(m.teamBId)) &&
      (classifyDemoReason('matches', m) !== null || m.seasonId === 'dcpl-s1'),
  );

  const demoDuoTeamIds = new Set(linkedDemoDuoTeams.map((dt) => dt.id));
  const linkedDemoDuoMatches = input.duoMatches.filter(
    (dm) =>
      (demoDuoTeamIds.has(dm.duoTeamAId) || demoDuoTeamIds.has(dm.duoTeamBId)) &&
      (classifyDemoReason('duoMatches', dm) !== null || dm.seasonId === 'dcpl-s1'),
  );

  const hasDemoPlayerDoc = playerDocs.some((p) => isDemoPlayerRecord(p));
  const hasRealPlayerDoc = playerDocs.some((p) => !isDemoPlayerRecord(p));
  const isDemoPlayer =
    hasDemoPlayerDoc ||
    (!hasRealPlayerDoc &&
      linkedRealTeams.length === 0 &&
      linkedRealDuoTeams.length === 0 &&
      (linkedDemoTeams.length > 0 || linkedDemoDuoTeams.length > 0));

  const totalTeamLinks =
    linkedDemoTeams.length +
    linkedRealTeams.length +
    linkedDemoDuoTeams.length +
    linkedRealDuoTeams.length;

  return {
    careerKey,
    isDemoPlayer,
    playerDocs,
    linkedPerformances,
    linkedManualStats,
    linkedAwards,
    linkedDemoTeams,
    linkedRealTeams,
    linkedDemoDuoTeams,
    linkedRealDuoTeams,
    linkedDemoMatches,
    linkedDemoDuoMatches,
    totalTeamLinks,
  };
}

export interface DemoAuditInput {
  seasons: Season[];
  teams: Team[];
  duoTeams: DuoTeam[];
  players: Player[];
  matches: Match[];
  duoMatches: DuoMatch[];
  performances: PlayerPerformance[];
  standings?: Standing[];
  duoStandings?: DuoStanding[];
  champions?: ChampionRecord[];
  seasonAwards?: SeasonAward[];
  announcements: Announcement[];
  notifications: NotificationItem[];
  manualPlayerStats?: ManualPlayerStat[];
}

export function auditDatabaseDemoRecords(input: DemoAuditInput): DatabaseDemoAuditReport {
  const demoIdsByCollection: DatabaseDemoAuditReport['demoIdsByCollection'] = {
    seasons: [],
    teams: [],
    duoTeams: [],
    players: [],
    matches: [],
    duoMatches: [],
    performances: [],
    standings: [],
    duoStandings: [],
    champions: [],
    seasonAwards: [],
    announcements: [],
    notifications: [],
    manualPlayerStats: [],
  };

  const collections: DemoAuditCollectionReport[] = [];

  const scan = <T extends { id: string; isDemo?: boolean; seasonId?: string }>(
    colKey: keyof DatabaseDemoAuditReport['demoIdsByCollection'],
    items: T[],
    getLabel: (item: T) => string,
  ) => {
    const demoDocs: DemoAuditDocumentSummary[] = [];
    const realDocs: Array<{ id: string; label: string; seasonId?: string }> = [];

    for (const item of items) {
      const reason = classifyDemoReason(colKey, item as unknown as Parameters<typeof classifyDemoReason>[1]);
      if (reason) {
        demoIdsByCollection[colKey].push(item.id);
        demoDocs.push({
          collection: colKey,
          id: item.id,
          label: getLabel(item),
          seasonId: item.seasonId,
          reason,
        });
      } else {
        realDocs.push({
          id: item.id,
          label: getLabel(item),
          seasonId: item.seasonId,
        });
      }
    }

    collections.push({
      collection: colKey,
      total: items.length,
      demoCount: demoDocs.length,
      realCount: realDocs.length,
      demoDocs,
      realDocs,
    });
  };

  scan('seasons', input.seasons, (s) => `${s.name} (${s.year})`);
  scan('teams', input.teams, (t) => `${t.name}${t.captainName ? ` (${t.captainName})` : ''}`);
  scan('duoTeams', input.duoTeams, (t) => `${t.name} (${t.player1Name} & ${t.player2Name})`);
  scan('players', input.players, (p) => `${p.name} [${p.status || 'Active'}]`);
  scan('matches', input.matches, (m) => `Match #${m.matchNumber}: ${m.teamAId} vs ${m.teamBId}`);
  scan('duoMatches', input.duoMatches, (m) => `Duo #${m.matchNumber}: ${m.teamAPlayerName} vs ${m.teamBPlayerName}`);
  scan('performances', input.performances, (pf) => `${pf.playerId} (${pf.runs}r / ${pf.wickets}w)`);
  scan('standings', input.standings || [], (st) => `${st.teamName || st.teamId} (${st.points} pts)`);
  scan('duoStandings', input.duoStandings || [], (st) => `${st.duoTeamName || st.duoTeamId} (${st.points} pts)`);
  scan('champions', input.champions || [], (c) => `S${c.seasonNumber} ${c.championTeamName}`);
  scan('seasonAwards', input.seasonAwards || [], (a) => `${a.awardType || 'Player of the Season'} — ${a.playerName}`);
  scan('announcements', input.announcements, (a) => a.title);
  scan('notifications', input.notifications, (n) => n.title);
  scan('manualPlayerStats', input.manualPlayerStats || [], (ms) => `${ms.playerName} (${ms.seasonName})`);

  const totalDocumentsScanned = collections.reduce((s, c) => s + c.total, 0);
  const totalDemoProposedForDeletion = collections.reduce((s, c) => s + c.demoCount, 0);
  const totalRealPreserved = collections.reduce((s, c) => s + c.realCount, 0);

  return {
    collections,
    totalDocumentsScanned,
    totalDemoProposedForDeletion,
    totalRealPreserved,
    demoIdsByCollection,
  };
}
