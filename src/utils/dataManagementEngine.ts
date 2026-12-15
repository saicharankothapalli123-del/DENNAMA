import type {
  Announcement,
  ChampionRecord,
  DuoMatch,
  DuoTeam,
  HistoricalImportPayload,
  Match,
  Player,
  PlayerPerformance,
  PlayerStatus,
  PlayerStatusHistoryEntry,
  RecentUpdateEntityType,
  RecentUpdateRecord,
  Season,
  SeasonAward,
  Team,
} from '../types/cricket';
import {
  calculateDuoPointsTable,
  calculatePointsTable,
  isValidCricketOvers,
} from './cricketEngine';
import { extractSeasonNumber, normalizePlayerKey } from './playerCareerEngine';

function parseSeasonNumberFromLabel(label: string): number {
  const m = (label || '').match(/(?:season|s)\s*#?\s*(\d+)/i);
  if (m) {
    const parsed = Number(m[1]);
    if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 200) return parsed;
  }
  return 1;
}

export const PLAYER_STATUS_OPTIONS: PlayerStatus[] = [
  'Active',
  'Retired',
  'Left DCPL',
  'Inactive',
  'Suspended',
];

const VALID_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const VALID_PLAYER_ROLES = new Set(['batsman', 'bowler', 'all-rounder', 'wicket-keeper']);
const VALID_SEASON_STATUSES = new Set(['upcoming', 'active', 'completed']);
const VALID_MATCH_STAGES = new Set(['league', 'qualifier1', 'eliminator', 'qualifier2', 'final']);
const VALID_MATCH_STATUSES = new Set(['scheduled', 'live', 'completed', 'cancelled']);
const VALID_DUO_STATUSES = new Set(['scheduled', 'completed', 'cancelled']);
const VALID_ANN_CATEGORIES = new Set(['general', 'schedule', 'result', 'season', 'important']);

export function isValidFirestoreId(value: unknown): value is string {
  return typeof value === 'string' && VALID_ID_RE.test(value);
}

export function normalizePlayerStatus(status?: unknown): PlayerStatus {
  if (typeof status === 'string' && (PLAYER_STATUS_OPTIONS as string[]).includes(status)) {
    return status as PlayerStatus;
  }
  return 'Active';
}

export function isPlayerSelectableForNewMatches(
  player: { status?: PlayerStatus | null } | null | undefined,
  allowNonActiveOverride = false,
): boolean {
  if (!player) return false;
  if (allowNonActiveOverride) return true;
  return normalizePlayerStatus(player.status) === 'Active';
}

export function buildPlayerStatusUpdate(
  player: Pick<Player, 'status' | 'statusHistory'>,
  nextStatus: PlayerStatus,
  reason = '',
  actorName = 'DCPL Administrator',
  timestampIso = new Date().toISOString(),
): {
  status: PlayerStatus;
  statusUpdatedAt: string;
  statusReason: string;
  statusHistory: PlayerStatusHistoryEntry[];
} {
  const safeStatus = normalizePlayerStatus(nextStatus);
  const safeReason = reason.trim().slice(0, 240);
  const existingHistory = Array.isArray(player.statusHistory) ? player.statusHistory : [];
  const nextEntry: PlayerStatusHistoryEntry = {
    status: safeStatus,
    changedAt: timestampIso.slice(0, 40),
    ...(safeReason ? { reason: safeReason } : {}),
    changedBy: actorName.slice(0, 80),
  };
  const updatedHistory = [...existingHistory, nextEntry].slice(-25);

  return {
    status: safeStatus,
    statusUpdatedAt: timestampIso.slice(0, 40),
    statusReason: safeReason,
    statusHistory: updatedHistory,
  };
}

export function generateHistoricalImportTemplate(): HistoricalImportPayload {
  return {
    version: '2.3-historical-import',
    exportedAt: new Date().toISOString(),
    seasons: [
      {
        id: 'season_1',
        name: 'DCPL Season 1',
        year: 2024,
        status: 'completed',
        oversPerInnings: 20,
        startDate: '2024-03-01',
        endDate: '2024-04-15',
        championTeamId: 's1_team_alpha',
        runnerUpTeamId: 's1_team_bravo',
        mvpPlayerId: 's1_player_alpha',
      },
      {
        id: 'season_2',
        name: 'DCPL Season 2',
        year: 2025,
        status: 'completed',
        oversPerInnings: 20,
        startDate: '2025-03-01',
        endDate: '2025-04-20',
        championTeamId: 's2_team_bravo',
        runnerUpTeamId: 's2_team_charlie',
        mvpPlayerId: 's2_player_bravo',
      },
    ],
    teams: [
      {
        id: 's1_team_alpha',
        seasonId: 'season_1',
        name: 'Example Strikers',
        shortName: 'EST',
        primaryColor: '#F59E0B',
        secondaryColor: '#0F172A',
        captainName: 'Example Player One',
        homeGround: 'DCPL Central Arena',
        titlesCount: 1,
      },
      {
        id: 's1_team_bravo',
        seasonId: 'season_1',
        name: 'Example Titans',
        shortName: 'ETI',
        primaryColor: '#38BDF8',
        secondaryColor: '#0F172A',
        captainName: 'Example Player Two',
        homeGround: 'DCPL Central Arena',
        titlesCount: 0,
      },
      {
        id: 's2_team_bravo',
        seasonId: 'season_2',
        name: 'Example Titans',
        shortName: 'ETI',
        primaryColor: '#38BDF8',
        secondaryColor: '#0F172A',
        captainName: 'Example Player Two',
        homeGround: 'DCPL Central Arena',
        titlesCount: 1,
      },
      {
        id: 's2_team_charlie',
        seasonId: 'season_2',
        name: 'Example Royals',
        shortName: 'ERO',
        primaryColor: '#A855F7',
        secondaryColor: '#0F172A',
        captainName: 'Example Player Three',
        homeGround: 'DCPL Central Arena',
        titlesCount: 0,
      },
    ],
    players: [
      {
        id: 's1_player_alpha',
        careerId: 'example_player_one',
        seasonId: 'season_1',
        teamId: 's1_team_alpha',
        name: 'Example Player One',
        role: 'all-rounder',
        battingStyle: 'Right-hand bat',
        bowlingStyle: 'Right-arm medium',
        jerseyNumber: 7,
        bio: 'Template example — replace with real historical DCPL player details.',
        hatTricks: 0,
        isHallOfFame: true,
        hallOfFameNote: 'Inaugural Season Champion',
        status: 'Retired',
        statusUpdatedAt: '2025-02-01',
        statusReason: 'Retired after Season 1',
        statusHistory: [
          { status: 'Active', changedAt: '2024-03-01', reason: 'Registered for Season 1' },
          { status: 'Retired', changedAt: '2025-02-01', reason: 'Retired after Season 1' },
        ],
      },
      {
        id: 's1_player_bravo',
        careerId: 'example_player_two',
        seasonId: 'season_1',
        teamId: 's1_team_bravo',
        name: 'Example Player Two',
        role: 'batsman',
        status: 'Active',
      },
      {
        id: 's2_player_bravo',
        careerId: 'example_player_two',
        seasonId: 'season_2',
        teamId: 's2_team_bravo',
        name: 'Example Player Two',
        role: 'batsman',
        status: 'Active',
      },
      {
        id: 's2_player_charlie',
        careerId: 'example_player_three',
        seasonId: 'season_2',
        teamId: 's2_team_charlie',
        name: 'Example Player Three',
        role: 'bowler',
        status: 'Left DCPL',
        statusUpdatedAt: '2025-05-01',
        statusReason: 'Left DCPL after Season 2',
      },
    ],
    matches: [
      {
        id: 's1_match_1',
        seasonId: 'season_1',
        matchNumber: 1,
        stage: 'final',
        teamAId: 's1_team_alpha',
        teamBId: 's1_team_bravo',
        venue: 'DCPL Central Arena',
        scheduledAt: '2024-04-15T18:30:00Z',
        status: 'completed',
        oversLimit: 20,
        tossWinnerId: 's1_team_alpha',
        tossDecision: 'bat',
        winnerTeamId: 's1_team_alpha',
        resultSummary: 'Example Strikers won by 14 runs',
        manOfTheMatchId: 's1_player_alpha',
        inningsA: {
          battingTeamId: 's1_team_alpha',
          runs: 178,
          wickets: 6,
          overs: 20,
          allOut: false,
        },
        inningsB: {
          battingTeamId: 's1_team_bravo',
          runs: 164,
          wickets: 8,
          overs: 20,
          allOut: false,
        },
      },
      {
        id: 's2_match_1',
        seasonId: 'season_2',
        matchNumber: 1,
        stage: 'final',
        teamAId: 's2_team_bravo',
        teamBId: 's2_team_charlie',
        venue: 'DCPL Central Arena',
        scheduledAt: '2025-04-20T18:30:00Z',
        status: 'completed',
        oversLimit: 20,
        winnerTeamId: 's2_team_bravo',
        resultSummary: 'Example Titans won by 5 wickets',
        manOfTheMatchId: 's2_player_bravo',
        inningsA: {
          battingTeamId: 's2_team_charlie',
          runs: 152,
          wickets: 9,
          overs: 20,
          allOut: false,
        },
        inningsB: {
          battingTeamId: 's2_team_bravo',
          runs: 155,
          wickets: 5,
          overs: 18.4,
          allOut: false,
        },
      },
    ],
    performances: [
      {
        id: 's1_match_1_s1_player_alpha',
        matchId: 's1_match_1',
        seasonId: 'season_1',
        teamId: 's1_team_alpha',
        playerId: 's1_player_alpha',
        runs: 74,
        ballsFaced: 48,
        fours: 7,
        sixes: 3,
        dismissal: 'not out',
        oversBowled: 4,
        runsConceded: 28,
        wickets: 2,
        maidens: 0,
        catches: 1,
        stumpings: 0,
        runOuts: 0,
        hatTricks: 0,
        playerOfTheMatch: true,
      },
      {
        id: 's1_match_1_s1_player_bravo',
        matchId: 's1_match_1',
        seasonId: 'season_1',
        teamId: 's1_team_bravo',
        playerId: 's1_player_bravo',
        runs: 62,
        ballsFaced: 44,
        fours: 6,
        sixes: 2,
        dismissal: 'b Example Player One',
        oversBowled: 3,
        runsConceded: 31,
        wickets: 1,
        maidens: 0,
        catches: 0,
        stumpings: 0,
        runOuts: 0,
        hatTricks: 0,
        playerOfTheMatch: false,
      },
    ],
    duoTeams: [],
    duoMatches: [],
    champions: [
      {
        id: 'champ_season_1_normal',
        seasonId: 'season_1',
        seasonName: 'DCPL Season 1',
        seasonNumber: 1,
        year: 2024,
        competition: 'normal',
        championTeamId: 's1_team_alpha',
        championTeamName: 'Example Strikers',
        championPlayers: ['Example Player One'],
        runnerUpTeamName: 'Example Titans',
        notes: 'Won the Season 1 Final by 14 runs.',
        confirmed: true,
        published: true,
      },
      {
        id: 'champ_season_2_normal',
        seasonId: 'season_2',
        seasonName: 'DCPL Season 2',
        seasonNumber: 2,
        year: 2025,
        competition: 'normal',
        championTeamId: 's2_team_bravo',
        championTeamName: 'Example Titans',
        championPlayers: ['Example Player Two'],
        runnerUpTeamName: 'Example Royals',
        notes: 'Chased 153 in 18.4 overs.',
        confirmed: true,
        published: true,
      },
    ],
    seasonAwards: [
      {
        id: 'award_season_1',
        seasonId: 'season_1',
        seasonName: 'DCPL Season 1',
        seasonNumber: 1,
        year: 2024,
        playerId: 's1_player_alpha',
        careerId: 'example_player_one',
        playerName: 'Example Player One',
        teamName: 'Example Strikers',
        runs: 312,
        wickets: 11,
        matchesPlayed: 8,
        winPercentage: 75,
        description: 'Player of the Season for all-round dominance.',
        published: true,
      },
    ],
    announcements: [],
    pointsTableReference: [],
  };
}

export interface ExistingDataset {
  seasons: Season[];
  teams: Team[];
  duoTeams: DuoTeam[];
  players: Player[];
  matches: Match[];
  duoMatches: DuoMatch[];
  performances: PlayerPerformance[];
  champions: ChampionRecord[];
  seasonAwards: SeasonAward[];
  announcements: Announcement[];
}

export interface EntityImportCount {
  total: number;
  newCount: number;
  duplicateCount: number;
}

export interface ImportDuplicateDetail {
  entityType: string;
  id: string;
  label: string;
  source: 'existing_db' | 'within_file';
}

export interface ImportSeasonBreakdown {
  seasonId: string;
  seasonName: string;
  year: number;
  isExistingSeason: boolean;
  teamsCount: number;
  playersCount: number;
  matchesCount: number;
  performancesCount: number;
  championsCount: number;
  awardsCount: number;
}

export interface HistoricalImportPlan {
  valid: boolean;
  errors: string[];
  warnings: string[];
  counts: {
    seasons: EntityImportCount;
    teams: EntityImportCount;
    duoTeams: EntityImportCount;
    players: EntityImportCount;
    matches: EntityImportCount;
    duoMatches: EntityImportCount;
    performances: EntityImportCount;
    champions: EntityImportCount;
    seasonAwards: EntityImportCount;
    announcements: EntityImportCount;
  };
  totalRecords: number;
  totalNewRecords: number;
  totalDuplicateRecords: number;
  duplicates: ImportDuplicateDetail[];
  seasonBreakdown: ImportSeasonBreakdown[];
  normalizedPayload: HistoricalImportPayload | null;
  existingIdSets: {
    seasons: Set<string>;
    teams: Set<string>;
    duoTeams: Set<string>;
    players: Set<string>;
    matches: Set<string>;
    duoMatches: Set<string>;
    performances: Set<string>;
    champions: Set<string>;
    seasonAwards: Set<string>;
    announcements: Set<string>;
  };
}

function makeEmptyCount(): EntityImportCount {
  return { total: 0, newCount: 0, duplicateCount: 0 };
}

export function analyzeHistoricalImport(
  rawInput: unknown,
  existing: ExistingDataset,
): HistoricalImportPlan {
  const errors: string[] = [];
  const warnings: string[] = [];
  const duplicates: ImportDuplicateDetail[] = [];

  const existingIdSets = {
    seasons: new Set(existing.seasons.map((s) => s.id)),
    teams: new Set(existing.teams.map((t) => t.id)),
    duoTeams: new Set(existing.duoTeams.map((t) => t.id)),
    players: new Set(existing.players.map((p) => p.id)),
    matches: new Set(existing.matches.map((m) => m.id)),
    duoMatches: new Set(existing.duoMatches.map((m) => m.id)),
    performances: new Set(existing.performances.map((p) => p.id)),
    champions: new Set(existing.champions.map((c) => c.id)),
    seasonAwards: new Set(existing.seasonAwards.map((a) => a.id)),
    announcements: new Set(existing.announcements.map((a) => a.id)),
  };

  const counts = {
    seasons: makeEmptyCount(),
    teams: makeEmptyCount(),
    duoTeams: makeEmptyCount(),
    players: makeEmptyCount(),
    matches: makeEmptyCount(),
    duoMatches: makeEmptyCount(),
    performances: makeEmptyCount(),
    champions: makeEmptyCount(),
    seasonAwards: makeEmptyCount(),
    announcements: makeEmptyCount(),
  };

  const failPlan = (): HistoricalImportPlan => ({
    valid: false,
    errors,
    warnings,
    counts,
    totalRecords: 0,
    totalNewRecords: 0,
    totalDuplicateRecords: 0,
    duplicates,
    seasonBreakdown: [],
    normalizedPayload: null,
    existingIdSets,
  });

  if (!rawInput || typeof rawInput !== 'object' || Array.isArray(rawInput)) {
    errors.push('Import file must be a valid JSON object.');
    return failPlan();
  }

  const obj = rawInput as Record<string, unknown>;
  const seasonsArr = Array.isArray(obj.seasons) ? obj.seasons : [];
  const teamsArr = Array.isArray(obj.teams) ? obj.teams : [];
  const duoTeamsArr = Array.isArray(obj.duoTeams) ? obj.duoTeams : [];
  const playersArr = Array.isArray(obj.players) ? obj.players : [];
  const matchesArr = Array.isArray(obj.matches) ? obj.matches : [];
  const duoMatchesArr = Array.isArray(obj.duoMatches) ? obj.duoMatches : [];
  const perfsArr = Array.isArray(obj.performances) ? obj.performances : [];
  const champsArr = Array.isArray(obj.champions) ? obj.champions : [];
  const awardsArr = Array.isArray(obj.seasonAwards) ? obj.seasonAwards : [];
  const annsArr = Array.isArray(obj.announcements) ? obj.announcements : [];

  const totalProvided =
    seasonsArr.length +
    teamsArr.length +
    duoTeamsArr.length +
    playersArr.length +
    matchesArr.length +
    duoMatchesArr.length +
    perfsArr.length +
    champsArr.length +
    awardsArr.length +
    annsArr.length;

  if (totalProvided === 0) {
    errors.push('Import JSON contains zero records across seasons, teams, players, matches, performances, champions, and awards.');
    return failPlan();
  }

  const fileSeasonIds = new Set<string>();
  const knownSeasonIds = new Set<string>(existingIdSets.seasons);
  const normalizedSeasons: Season[] = [];

  for (let i = 0; i < seasonsArr.length; i++) {
    const raw = seasonsArr[i] as Partial<Season>;
    const prefix = `seasons[${i}]`;
    if (!isValidFirestoreId(raw?.id)) {
      errors.push(`${prefix}: invalid or missing id (letters, numbers, _ and - only).`);
      continue;
    }
    if (typeof raw.name !== 'string' || raw.name.trim().length < 2 || raw.name.trim().length > 80) {
      errors.push(`${prefix} (${raw.id}): name must be 2–80 characters.`);
    }
    if (typeof raw.year !== 'number' || raw.year < 2000 || raw.year > 2100) {
      errors.push(`${prefix} (${raw.id}): year must be a number between 2000 and 2100.`);
    }
    if (!VALID_SEASON_STATUSES.has(String(raw.status))) {
      errors.push(`${prefix} (${raw.id}): status must be "upcoming", "active", or "completed".`);
    }
    if (typeof raw.oversPerInnings !== 'number' || raw.oversPerInnings < 1 || raw.oversPerInnings > 50) {
      errors.push(`${prefix} (${raw.id}): oversPerInnings must be 1–50.`);
    }
    if (fileSeasonIds.has(raw.id)) {
      errors.push(`${prefix}: duplicate season id "${raw.id}" inside the import file.`);
      duplicates.push({ entityType: 'season', id: raw.id, label: raw.name || raw.id, source: 'within_file' });
      continue;
    }
    fileSeasonIds.add(raw.id);
    knownSeasonIds.add(raw.id);
    counts.seasons.total += 1;
    if (existingIdSets.seasons.has(raw.id)) {
      counts.seasons.duplicateCount += 1;
      duplicates.push({ entityType: 'season', id: raw.id, label: raw.name || raw.id, source: 'existing_db' });
    } else {
      counts.seasons.newCount += 1;
    }
    normalizedSeasons.push({
      id: raw.id,
      name: String(raw.name || '').trim().slice(0, 80),
      year: Number(raw.year),
      status: raw.status as Season['status'],
      oversPerInnings: Number(raw.oversPerInnings),
      ...(raw.championTeamId ? { championTeamId: String(raw.championTeamId).slice(0, 128) } : {}),
      ...(raw.runnerUpTeamId ? { runnerUpTeamId: String(raw.runnerUpTeamId).slice(0, 128) } : {}),
      ...(raw.mvpPlayerId ? { mvpPlayerId: String(raw.mvpPlayerId).slice(0, 128) } : {}),
      ...(raw.startDate ? { startDate: String(raw.startDate).slice(0, 32) } : {}),
      ...(raw.endDate ? { endDate: String(raw.endDate).slice(0, 32) } : {}),
      isDemo: false,
    });
  }

  // Validate Teams
  const fileTeamIds = new Set<string>();
  const knownTeamIds = new Set<string>(existingIdSets.teams);
  const normalizedTeams: Team[] = [];
  for (let i = 0; i < teamsArr.length; i++) {
    const raw = teamsArr[i] as Partial<Team>;
    const prefix = `teams[${i}]`;
    if (!isValidFirestoreId(raw?.id)) {
      errors.push(`${prefix}: invalid or missing id.`);
      continue;
    }
    if (!isValidFirestoreId(raw.seasonId) || !knownSeasonIds.has(raw.seasonId)) {
      errors.push(`${prefix} (${raw.id}): seasonId "${raw.seasonId ?? ''}" does not exist in this file or Firestore.`);
    }
    if (typeof raw.name !== 'string' || raw.name.trim().length < 2 || raw.name.trim().length > 80) {
      errors.push(`${prefix} (${raw.id}): name must be 2–80 characters.`);
    }
    if (typeof raw.shortName !== 'string' || raw.shortName.trim().length < 2 || raw.shortName.trim().length > 8) {
      errors.push(`${prefix} (${raw.id}): shortName must be 2–8 characters.`);
    }
    if (fileTeamIds.has(raw.id)) {
      errors.push(`${prefix}: duplicate team id "${raw.id}" inside the import file.`);
      duplicates.push({ entityType: 'team', id: raw.id, label: raw.name || raw.id, source: 'within_file' });
      continue;
    }
    fileTeamIds.add(raw.id);
    knownTeamIds.add(raw.id);
    counts.teams.total += 1;
    if (existingIdSets.teams.has(raw.id)) {
      counts.teams.duplicateCount += 1;
      duplicates.push({ entityType: 'team', id: raw.id, label: raw.name || raw.id, source: 'existing_db' });
    } else {
      counts.teams.newCount += 1;
    }
    normalizedTeams.push({
      id: raw.id,
      seasonId: String(raw.seasonId),
      name: String(raw.name || '').trim().slice(0, 80),
      shortName: String(raw.shortName || '').trim().toUpperCase().slice(0, 8),
      primaryColor: typeof raw.primaryColor === 'string' && raw.primaryColor.trim().length >= 3 ? raw.primaryColor.trim().slice(0, 20) : '#F59E0B',
      ...(raw.secondaryColor ? { secondaryColor: String(raw.secondaryColor).slice(0, 20) } : {}),
      ...(raw.logoUrl ? { logoUrl: String(raw.logoUrl).slice(0, 600) } : {}),
      ...(raw.captainName ? { captainName: String(raw.captainName).trim().slice(0, 80) } : {}),
      ...(raw.homeGround ? { homeGround: String(raw.homeGround).trim().slice(0, 100) } : {}),
      ...(typeof raw.titlesCount === 'number' ? { titlesCount: Math.max(0, Math.min(50, Math.round(raw.titlesCount))) } : {}),
      isDemo: false,
    });
  }

  // Validate Duo Teams
  const fileDuoTeamIds = new Set<string>();
  const knownDuoTeamIds = new Set<string>(existingIdSets.duoTeams);
  const normalizedDuoTeams: DuoTeam[] = [];
  for (let i = 0; i < duoTeamsArr.length; i++) {
    const raw = duoTeamsArr[i] as Partial<DuoTeam>;
    const prefix = `duoTeams[${i}]`;
    if (!isValidFirestoreId(raw?.id)) {
      errors.push(`${prefix}: invalid or missing id.`);
      continue;
    }
    if (!isValidFirestoreId(raw.seasonId) || !knownSeasonIds.has(raw.seasonId)) {
      errors.push(`${prefix} (${raw.id}): seasonId "${raw.seasonId ?? ''}" not found.`);
    }
    if (typeof raw.name !== 'string' || raw.name.trim().length < 2 || raw.name.trim().length > 80) {
      errors.push(`${prefix} (${raw.id}): name must be 2–80 characters.`);
    }
    if (typeof raw.shortName !== 'string' || raw.shortName.trim().length < 2 || raw.shortName.trim().length > 8) {
      errors.push(`${prefix} (${raw.id}): shortName must be 2–8 characters.`);
    }
    if (typeof raw.player1Name !== 'string' || raw.player1Name.trim().length < 2 || typeof raw.player2Name !== 'string' || raw.player2Name.trim().length < 2) {
      errors.push(`${prefix} (${raw.id}): player1Name and player2Name are required (min 2 chars).`);
    } else if (raw.player1Name.trim().toLowerCase() === raw.player2Name.trim().toLowerCase()) {
      errors.push(`${prefix} (${raw.id}): player1Name and player2Name must be different.`);
    }
    if (fileDuoTeamIds.has(raw.id)) {
      errors.push(`${prefix}: duplicate duoTeam id "${raw.id}" inside the import file.`);
      continue;
    }
    fileDuoTeamIds.add(raw.id);
    knownDuoTeamIds.add(raw.id);
    counts.duoTeams.total += 1;
    if (existingIdSets.duoTeams.has(raw.id)) {
      counts.duoTeams.duplicateCount += 1;
      duplicates.push({ entityType: 'duoTeam', id: raw.id, label: raw.name || raw.id, source: 'existing_db' });
    } else {
      counts.duoTeams.newCount += 1;
    }
    normalizedDuoTeams.push({
      id: raw.id,
      seasonId: String(raw.seasonId),
      name: String(raw.name || '').trim().slice(0, 80),
      shortName: String(raw.shortName || '').trim().toUpperCase().slice(0, 8),
      primaryColor: typeof raw.primaryColor === 'string' && raw.primaryColor.trim().length >= 3 ? raw.primaryColor.trim().slice(0, 20) : '#F59E0B',
      player1Name: String(raw.player1Name || '').trim().slice(0, 80),
      player2Name: String(raw.player2Name || '').trim().slice(0, 80),
      ...(raw.homeGround ? { homeGround: String(raw.homeGround).trim().slice(0, 100) } : {}),
      ...(raw.logoUrl ? { logoUrl: String(raw.logoUrl).slice(0, 600) } : {}),
      isDemo: false,
    });
  }

  // Validate Players
  const filePlayerIds = new Set<string>();
  const knownPlayerIds = new Set<string>(existingIdSets.players);
  const normalizedPlayers: Player[] = [];
  for (let i = 0; i < playersArr.length; i++) {
    const raw = playersArr[i] as Partial<Player>;
    const prefix = `players[${i}]`;
    if (!isValidFirestoreId(raw?.id)) {
      errors.push(`${prefix}: invalid or missing id.`);
      continue;
    }
    if (!isValidFirestoreId(raw.seasonId) || !knownSeasonIds.has(raw.seasonId)) {
      errors.push(`${prefix} (${raw.id}): seasonId "${raw.seasonId ?? ''}" not found.`);
    }
    if (!isValidFirestoreId(raw.teamId) || !knownTeamIds.has(raw.teamId)) {
      errors.push(`${prefix} (${raw.id}): teamId "${raw.teamId ?? ''}" not found in teams.`);
    }
    if (typeof raw.name !== 'string' || raw.name.trim().length < 2 || raw.name.trim().length > 80) {
      errors.push(`${prefix} (${raw.id}): name must be 2–80 characters.`);
    }
    if (!VALID_PLAYER_ROLES.has(String(raw.role))) {
      errors.push(`${prefix} (${raw.id}): role must be batsman, bowler, all-rounder, or wicket-keeper.`);
    }
    if (raw.status !== undefined && !(PLAYER_STATUS_OPTIONS as string[]).includes(String(raw.status))) {
      errors.push(`${prefix} (${raw.id}): status must be one of ${PLAYER_STATUS_OPTIONS.join(', ')}.`);
    }
    if (filePlayerIds.has(raw.id)) {
      errors.push(`${prefix}: duplicate player id "${raw.id}" inside the import file.`);
      continue;
    }
    filePlayerIds.add(raw.id);
    knownPlayerIds.add(raw.id);
    counts.players.total += 1;
    if (existingIdSets.players.has(raw.id)) {
      counts.players.duplicateCount += 1;
      duplicates.push({ entityType: 'player', id: raw.id, label: raw.name || raw.id, source: 'existing_db' });
    } else {
      counts.players.newCount += 1;
    }
    const fallbackCareerKey = normalizePlayerKey(String(raw.name || ''));
    const resolvedCareerId =
      raw.careerId && isValidFirestoreId(raw.careerId)
        ? raw.careerId
        : isValidFirestoreId(fallbackCareerKey)
          ? fallbackCareerKey
          : raw.id;
    const safeStatus = normalizePlayerStatus(raw.status);
    normalizedPlayers.push({
      id: raw.id,
      careerId: resolvedCareerId,
      seasonId: String(raw.seasonId),
      teamId: String(raw.teamId),
      name: String(raw.name || '').trim().slice(0, 80),
      role: raw.role as Player['role'],
      ...(raw.battingStyle ? { battingStyle: String(raw.battingStyle).slice(0, 60) } : {}),
      ...(raw.bowlingStyle ? { bowlingStyle: String(raw.bowlingStyle).slice(0, 60) } : {}),
      ...(typeof raw.jerseyNumber === 'number' ? { jerseyNumber: Math.max(0, Math.min(999, Math.round(raw.jerseyNumber))) } : {}),
      ...(raw.photoUrl ? { photoUrl: String(raw.photoUrl).slice(0, 600) } : {}),
      ...(raw.bio ? { bio: String(raw.bio).slice(0, 300) } : {}),
      ...(typeof raw.hatTricks === 'number' ? { hatTricks: Math.max(0, Math.min(50, Math.round(raw.hatTricks))) } : {}),
      ...(typeof raw.isHallOfFame === 'boolean' ? { isHallOfFame: raw.isHallOfFame } : {}),
      ...(raw.hallOfFameNote ? { hallOfFameNote: String(raw.hallOfFameNote).slice(0, 240) } : {}),
      status: safeStatus,
      ...(raw.statusUpdatedAt ? { statusUpdatedAt: String(raw.statusUpdatedAt).slice(0, 40) } : {}),
      ...(raw.statusReason ? { statusReason: String(raw.statusReason).slice(0, 240) } : {}),
      ...(Array.isArray(raw.statusHistory)
        ? {
            statusHistory: raw.statusHistory.slice(-25).map((h) => ({
              status: normalizePlayerStatus(h?.status),
              changedAt: String(h?.changedAt || new Date().toISOString()).slice(0, 40),
              ...(h?.reason ? { reason: String(h.reason).slice(0, 240) } : {}),
              ...(h?.changedBy ? { changedBy: String(h.changedBy).slice(0, 80) } : {}),
            })),
          }
        : {}),
      isDemo: false,
    });
  }

  // Validate Matches
  const fileMatchIds = new Set<string>();
  const knownMatchIds = new Set<string>(existingIdSets.matches);
  const existingSeasonMatchKeys = new Set(existing.matches.map((m) => `${m.seasonId}::${m.matchNumber}`));
  const normalizedMatches: Match[] = [];

  for (let i = 0; i < matchesArr.length; i++) {
    const raw = matchesArr[i] as Partial<Match>;
    const prefix = `matches[${i}]`;
    if (!isValidFirestoreId(raw?.id)) {
      errors.push(`${prefix}: invalid or missing id.`);
      continue;
    }
    if (!isValidFirestoreId(raw.seasonId) || !knownSeasonIds.has(raw.seasonId)) {
      errors.push(`${prefix} (${raw.id}): seasonId "${raw.seasonId ?? ''}" not found.`);
    }
    if (typeof raw.matchNumber !== 'number' || raw.matchNumber < 1 || raw.matchNumber > 500) {
      errors.push(`${prefix} (${raw.id}): matchNumber must be 1–500.`);
    }
    if (!VALID_MATCH_STAGES.has(String(raw.stage))) {
      errors.push(`${prefix} (${raw.id}): stage must be league, qualifier1, eliminator, qualifier2, or final.`);
    }
    if (!isValidFirestoreId(raw.teamAId) || !knownTeamIds.has(raw.teamAId)) {
      errors.push(`${prefix} (${raw.id}): teamAId "${raw.teamAId ?? ''}" not found in teams.`);
    }
    if (!isValidFirestoreId(raw.teamBId) || !knownTeamIds.has(raw.teamBId)) {
      errors.push(`${prefix} (${raw.id}): teamBId "${raw.teamBId ?? ''}" not found in teams.`);
    }
    if (raw.teamAId && raw.teamAId === raw.teamBId) {
      errors.push(`${prefix} (${raw.id}): teamAId and teamBId cannot be the same team.`);
    }
    if (!VALID_MATCH_STATUSES.has(String(raw.status))) {
      errors.push(`${prefix} (${raw.id}): invalid match status "${String(raw.status)}".`);
    }
    if (typeof raw.oversLimit !== 'number' || raw.oversLimit < 1 || raw.oversLimit > 50) {
      errors.push(`${prefix} (${raw.id}): oversLimit must be 1–50.`);
    }
    const limitOvers = typeof raw.oversLimit === 'number' && raw.oversLimit >= 1 ? raw.oversLimit : 50;
    if (raw.inningsA && !isValidCricketOvers(Number(raw.inningsA.overs), limitOvers)) {
      errors.push(`${prefix} (${raw.id}): inningsA.overs (${raw.inningsA.overs}) is not valid cricket overs notation (.0 to .5) within ${limitOvers} overs.`);
    }
    if (raw.inningsB && !isValidCricketOvers(Number(raw.inningsB.overs), limitOvers)) {
      errors.push(`${prefix} (${raw.id}): inningsB.overs (${raw.inningsB.overs}) is not valid cricket overs notation (.0 to .5) within ${limitOvers} overs.`);
    }
    if (fileMatchIds.has(raw.id)) {
      errors.push(`${prefix}: duplicate match id "${raw.id}" inside the import file.`);
      continue;
    }
    fileMatchIds.add(raw.id);
    knownMatchIds.add(raw.id);
    counts.matches.total += 1;
    if (existingIdSets.matches.has(raw.id)) {
      counts.matches.duplicateCount += 1;
      duplicates.push({ entityType: 'match', id: raw.id, label: `Match #${raw.matchNumber} (${raw.seasonId})`, source: 'existing_db' });
    } else {
      counts.matches.newCount += 1;
      if (existingSeasonMatchKeys.has(`${raw.seasonId}::${raw.matchNumber}`)) {
        warnings.push(`Match #${raw.matchNumber} in ${raw.seasonId} has a different ID (${raw.id}) but the same matchNumber as an existing match.`);
      }
    }
    const normalizedToss =
      typeof raw.tossDecision === 'string' ? raw.tossDecision.trim().toLowerCase() : '';
    const safeTossDecision: '' | 'bat' | 'bowl' =
      normalizedToss === 'bat' || normalizedToss === 'bowl' ? normalizedToss : '';
    normalizedMatches.push({
      id: raw.id,
      seasonId: String(raw.seasonId),
      matchNumber: Number(raw.matchNumber),
      stage: raw.stage as Match['stage'],
      teamAId: String(raw.teamAId),
      teamBId: String(raw.teamBId),
      venue: typeof raw.venue === 'string' && raw.venue.trim().length >= 2 ? raw.venue.trim().slice(0, 120) : 'DCPL Central Arena',
      scheduledAt: typeof raw.scheduledAt === 'string' && raw.scheduledAt.trim().length >= 4 ? raw.scheduledAt.trim().slice(0, 40) : `${new Date().getFullYear()}-01-01T18:00:00Z`,
      status: raw.status as Match['status'],
      oversLimit: Number(raw.oversLimit),
      ...(raw.tossWinnerId ? { tossWinnerId: String(raw.tossWinnerId).slice(0, 128) } : {}),
      ...(safeTossDecision ? { tossDecision: safeTossDecision } : {}),
      ...(typeof raw.winnerTeamId === 'string' ? { winnerTeamId: raw.winnerTeamId.trim().slice(0, 128) } : {}),
      ...(raw.resultSummary ? { resultSummary: String(raw.resultSummary).slice(0, 200) } : {}),
      ...(raw.manOfTheMatchId ? { manOfTheMatchId: String(raw.manOfTheMatchId).slice(0, 128) } : {}),
      ...(raw.inningsA ? { inningsA: raw.inningsA } : {}),
      ...(raw.inningsB ? { inningsB: raw.inningsB } : {}),
      isDemo: false,
    });
  }

  // Validate Duo Matches
  const fileDuoMatchIds = new Set<string>();
  const normalizedDuoMatches: DuoMatch[] = [];
  for (let i = 0; i < duoMatchesArr.length; i++) {
    const raw = duoMatchesArr[i] as Partial<DuoMatch>;
    const prefix = `duoMatches[${i}]`;
    if (!isValidFirestoreId(raw?.id)) {
      errors.push(`${prefix}: invalid or missing id.`);
      continue;
    }
    if (!isValidFirestoreId(raw.seasonId) || !knownSeasonIds.has(raw.seasonId)) {
      errors.push(`${prefix} (${raw.id}): seasonId not found.`);
    }
    if (!isValidFirestoreId(raw.duoTeamAId) || !knownDuoTeamIds.has(raw.duoTeamAId) || !isValidFirestoreId(raw.duoTeamBId) || !knownDuoTeamIds.has(raw.duoTeamBId)) {
      errors.push(`${prefix} (${raw.id}): duoTeamAId and duoTeamBId must reference valid duoTeams.`);
    }
    if (raw.duoTeamAId && raw.duoTeamAId === raw.duoTeamBId) {
      errors.push(`${prefix} (${raw.id}): duoTeamAId and duoTeamBId must differ.`);
    }
    if (!VALID_DUO_STATUSES.has(String(raw.status))) {
      errors.push(`${prefix} (${raw.id}): invalid duo match status.`);
    }
    if (fileDuoMatchIds.has(raw.id)) {
      errors.push(`${prefix}: duplicate duoMatch id "${raw.id}" inside the import file.`);
      continue;
    }
    fileDuoMatchIds.add(raw.id);
    counts.duoMatches.total += 1;
    if (existingIdSets.duoMatches.has(raw.id)) {
      counts.duoMatches.duplicateCount += 1;
      duplicates.push({ entityType: 'duoMatch', id: raw.id, label: `Duo Match #${raw.matchNumber}`, source: 'existing_db' });
    } else {
      counts.duoMatches.newCount += 1;
    }
    const safeDuoMatchNumber = Math.max(1, Math.min(500, Math.round(Number(raw.matchNumber || i + 1))));
    const safeDuoOversLimit = Math.max(1, Math.min(50, Number(raw.oversLimit || 10)));
    const safePlayerA =
      typeof raw.teamAPlayerName === 'string' && raw.teamAPlayerName.trim().length >= 2
        ? raw.teamAPlayerName.trim().slice(0, 80)
        : 'Player 1';
    const safePlayerB =
      typeof raw.teamBPlayerName === 'string' && raw.teamBPlayerName.trim().length >= 2
        ? raw.teamBPlayerName.trim().slice(0, 80)
        : 'Player 1';
    const safeVenue =
      typeof raw.venue === 'string' && raw.venue.trim().length >= 2
        ? raw.venue.trim().slice(0, 120)
        : 'DCPL Central Arena';
    const safeScheduled =
      typeof raw.scheduledAt === 'string' && raw.scheduledAt.trim().length >= 4
        ? raw.scheduledAt.trim().slice(0, 40)
        : `${new Date().getFullYear()}-01-01T18:00:00Z`;
    normalizedDuoMatches.push({
      id: raw.id,
      seasonId: String(raw.seasonId),
      matchNumber: safeDuoMatchNumber,
      stage: (VALID_MATCH_STAGES.has(String(raw.stage)) ? raw.stage : 'league') as DuoMatch['stage'],
      duoTeamAId: String(raw.duoTeamAId),
      duoTeamBId: String(raw.duoTeamBId),
      teamAPlayerSlot: raw.teamAPlayerSlot === 2 ? 2 : 1,
      teamAPlayerName: safePlayerA,
      teamBPlayerSlot: raw.teamBPlayerSlot === 2 ? 2 : 1,
      teamBPlayerName: safePlayerB,
      venue: safeVenue,
      scheduledAt: safeScheduled,
      status: raw.status as DuoMatch['status'],
      oversLimit: safeDuoOversLimit,
      ...(typeof raw.winnerTeamId === 'string' ? { winnerTeamId: raw.winnerTeamId.trim().slice(0, 128) } : {}),
      ...(raw.resultSummary ? { resultSummary: String(raw.resultSummary).slice(0, 200) } : {}),
      ...(raw.inningsA ? { inningsA: raw.inningsA } : {}),
      ...(raw.inningsB ? { inningsB: raw.inningsB } : {}),
      isDemo: false,
    });
  }

  // Validate Performances
  const filePerfIds = new Set<string>();
  const normalizedPerfs: PlayerPerformance[] = [];
  for (let i = 0; i < perfsArr.length; i++) {
    const raw = perfsArr[i] as Partial<PlayerPerformance>;
    const prefix = `performances[${i}]`;
    const resolvedId = isValidFirestoreId(raw?.id)
      ? raw.id
      : isValidFirestoreId(raw?.matchId) && isValidFirestoreId(raw?.playerId)
        ? `${raw.matchId}_${raw.playerId}`
        : '';
    if (!resolvedId) {
      errors.push(`${prefix}: invalid or missing id / matchId / playerId.`);
      continue;
    }
    if (!isValidFirestoreId(raw.matchId) || !knownMatchIds.has(raw.matchId)) {
      errors.push(`${prefix} (${resolvedId}): matchId "${raw.matchId ?? ''}" not found in matches.`);
    }
    if (!isValidFirestoreId(raw.playerId) || !knownPlayerIds.has(raw.playerId)) {
      errors.push(`${prefix} (${resolvedId}): playerId "${raw.playerId ?? ''}" not found in players.`);
    }
    if (!isValidFirestoreId(raw.seasonId) || !knownSeasonIds.has(raw.seasonId)) {
      errors.push(`${prefix} (${resolvedId}): seasonId "${raw.seasonId ?? ''}" not found.`);
    }
    if (!isValidFirestoreId(raw.teamId) || !knownTeamIds.has(raw.teamId)) {
      errors.push(`${prefix} (${resolvedId}): teamId "${raw.teamId ?? ''}" not found.`);
    }
    if (typeof raw.runs !== 'number' || raw.runs < 0 || raw.runs > 500) {
      errors.push(`${prefix} (${resolvedId}): runs must be 0–500.`);
    }
    if (typeof raw.ballsFaced !== 'number' || raw.ballsFaced < 0 || raw.ballsFaced > 400) {
      errors.push(`${prefix} (${resolvedId}): ballsFaced must be 0–400.`);
    }
    if (typeof raw.oversBowled !== 'number' || !isValidCricketOvers(raw.oversBowled, 50)) {
      errors.push(`${prefix} (${resolvedId}): oversBowled (${raw.oversBowled}) must be valid cricket overs (.0 to .5).`);
    }
    if (typeof raw.wickets !== 'number' || raw.wickets < 0 || raw.wickets > 10) {
      errors.push(`${prefix} (${resolvedId}): wickets must be 0–10.`);
    }
    if (filePerfIds.has(resolvedId)) {
      errors.push(`${prefix}: duplicate performance id "${resolvedId}" inside the import file.`);
      continue;
    }
    filePerfIds.add(resolvedId);
    counts.performances.total += 1;
    if (existingIdSets.performances.has(resolvedId)) {
      counts.performances.duplicateCount += 1;
      duplicates.push({ entityType: 'performance', id: resolvedId, label: `${raw.playerId} in ${raw.matchId}`, source: 'existing_db' });
    } else {
      counts.performances.newCount += 1;
    }
    if (raw.runsConceded !== undefined && (typeof raw.runsConceded !== 'number' || raw.runsConceded < 0 || raw.runsConceded > 300)) {
      errors.push(`${prefix} (${resolvedId}): runsConceded must be 0–300.`);
    }
    normalizedPerfs.push({
      id: resolvedId,
      matchId: String(raw.matchId),
      seasonId: String(raw.seasonId),
      teamId: String(raw.teamId),
      playerId: String(raw.playerId),
      runs: Math.max(0, Math.min(500, Math.round(Number(raw.runs)))),
      ballsFaced: Math.max(0, Math.min(400, Math.round(Number(raw.ballsFaced)))),
      fours: Math.max(0, Math.min(100, Math.round(Number(raw.fours ?? 0)))),
      sixes: Math.max(0, Math.min(100, Math.round(Number(raw.sixes ?? 0)))),
      dismissal: typeof raw.dismissal === 'string' ? raw.dismissal.slice(0, 100) : '',
      oversBowled: Math.max(0, Math.min(50, Number(raw.oversBowled))),
      runsConceded: Math.max(0, Math.min(300, Math.round(Number(raw.runsConceded ?? 0)))),
      wickets: Math.max(0, Math.min(10, Math.round(Number(raw.wickets)))),
      maidens: Math.max(0, Math.min(50, Math.round(Number(raw.maidens ?? 0)))),
      catches: Math.max(0, Math.min(10, Math.round(Number(raw.catches ?? 0)))),
      stumpings: Math.max(0, Math.min(10, Math.round(Number(raw.stumpings ?? 0)))),
      runOuts: Math.max(0, Math.min(10, Math.round(Number(raw.runOuts ?? 0)))),
      hatTricks: Math.max(0, Math.min(5, Math.round(Number(raw.hatTricks ?? 0)))),
      playerOfTheMatch: Boolean(raw.playerOfTheMatch),
      isDemo: false,
    });
  }

  // Validate Champions
  const fileChampIds = new Set<string>();
  const existingChampKeys = new Set(existing.champions.map((c) => `${c.seasonId}::${c.competition}`));
  const normalizedChampions: ChampionRecord[] = [];
  for (let i = 0; i < champsArr.length; i++) {
    const raw = champsArr[i] as Partial<ChampionRecord>;
    const prefix = `champions[${i}]`;
    const comp = raw?.competition === 'duo' ? 'duo' : 'normal';
    const resolvedId = isValidFirestoreId(raw?.id)
      ? raw.id
      : isValidFirestoreId(raw?.seasonId)
        ? `champ_${raw.seasonId}_${comp}`
        : '';
    if (!resolvedId) {
      errors.push(`${prefix}: invalid or missing id / seasonId.`);
      continue;
    }
    if (!isValidFirestoreId(raw.seasonId) || !knownSeasonIds.has(raw.seasonId)) {
      errors.push(`${prefix} (${resolvedId}): seasonId "${raw.seasonId ?? ''}" not found.`);
    }
    if (!isValidFirestoreId(raw.championTeamId)) {
      errors.push(`${prefix} (${resolvedId}): valid championTeamId is required.`);
    }
    if (typeof raw.championTeamName !== 'string' || raw.championTeamName.trim().length < 2) {
      errors.push(`${prefix} (${resolvedId}): championTeamName is required.`);
    }
    if (fileChampIds.has(resolvedId)) {
      errors.push(`${prefix}: duplicate champion id "${resolvedId}" inside the import file.`);
      continue;
    }
    fileChampIds.add(resolvedId);
    counts.champions.total += 1;
    const isDup =
      existingIdSets.champions.has(resolvedId) ||
      existingChampKeys.has(`${raw.seasonId}::${comp}`);
    if (isDup) {
      counts.champions.duplicateCount += 1;
      duplicates.push({
        entityType: 'champion',
        id: resolvedId,
        label: `${raw.seasonName || raw.seasonId} (${comp}) — ${raw.championTeamName}`,
        source: 'existing_db',
      });
    } else {
      counts.champions.newCount += 1;
    }
    normalizedChampions.push({
      id: resolvedId,
      seasonId: String(raw.seasonId),
      seasonName: String(raw.seasonName || raw.seasonId).slice(0, 80),
      seasonNumber: Number(raw.seasonNumber || parseSeasonNumberFromLabel(String(raw.seasonName || raw.seasonId))),
      year: Number(raw.year || new Date().getFullYear()),
      competition: comp,
      championTeamId: String(raw.championTeamId),
      championTeamName: String(raw.championTeamName || '').trim().slice(0, 80),
      championPlayers: Array.isArray(raw.championPlayers)
        ? raw.championPlayers.map((p) => String(p).trim()).filter(Boolean).slice(0, 12)
        : [],
      ...(raw.runnerUpTeamName ? { runnerUpTeamName: String(raw.runnerUpTeamName).trim().slice(0, 80) } : {}),
      ...(raw.notes ? { notes: String(raw.notes).trim().slice(0, 400) } : {}),
      confirmed: raw.confirmed !== false,
      published: raw.published !== false,
      isDemo: false,
    });
  }

  // Validate Season Awards
  const fileAwardIds = new Set<string>();
  const normalizedAwards: SeasonAward[] = [];
  for (let i = 0; i < awardsArr.length; i++) {
    const raw = awardsArr[i] as Partial<SeasonAward>;
    const prefix = `seasonAwards[${i}]`;
    const resolvedId = isValidFirestoreId(raw?.id)
      ? raw.id
      : isValidFirestoreId(raw?.seasonId)
        ? `award_${raw.seasonId}`
        : '';
    if (!resolvedId) {
      errors.push(`${prefix}: invalid or missing id / seasonId.`);
      continue;
    }
    if (!isValidFirestoreId(raw.seasonId) || !knownSeasonIds.has(raw.seasonId)) {
      errors.push(`${prefix} (${resolvedId}): seasonId not found.`);
    }
    if (!isValidFirestoreId(raw.playerId)) {
      errors.push(`${prefix} (${resolvedId}): valid playerId is required.`);
    }
    if (typeof raw.playerName !== 'string' || raw.playerName.trim().length < 2) {
      errors.push(`${prefix} (${resolvedId}): playerName is required.`);
    }
    if (typeof raw.description !== 'string' || raw.description.trim().length < 3) {
      errors.push(`${prefix} (${resolvedId}): description must be at least 3 characters.`);
    }
    if (fileAwardIds.has(resolvedId)) {
      errors.push(`${prefix}: duplicate award id "${resolvedId}" inside the import file.`);
      continue;
    }
    fileAwardIds.add(resolvedId);
    counts.seasonAwards.total += 1;
    if (existingIdSets.seasonAwards.has(resolvedId)) {
      counts.seasonAwards.duplicateCount += 1;
      duplicates.push({ entityType: 'seasonAward', id: resolvedId, label: `${raw.seasonName || raw.seasonId} — ${raw.playerName}`, source: 'existing_db' });
    } else {
      counts.seasonAwards.newCount += 1;
    }
    const awardFallbackKey = normalizePlayerKey(String(raw.playerName || ''));
    const safeAwardCareerId =
      raw.careerId && isValidFirestoreId(raw.careerId)
        ? raw.careerId
        : isValidFirestoreId(awardFallbackKey)
          ? awardFallbackKey
          : String(raw.playerId);
    const safeAwardSeasonName = String(raw.seasonName || raw.seasonId || 'Season').trim();
    normalizedAwards.push({
      id: resolvedId,
      seasonId: String(raw.seasonId),
      seasonName: (safeAwardSeasonName.length >= 2 ? safeAwardSeasonName : `Season ${raw.seasonId}`).slice(0, 80),
      seasonNumber: Math.max(1, Math.min(200, Math.round(Number(raw.seasonNumber || parseSeasonNumberFromLabel(String(raw.seasonName || raw.seasonId)))))),
      year: Math.max(2000, Math.min(2100, Math.round(Number(raw.year || new Date().getFullYear())))),
      playerId: String(raw.playerId),
      careerId: safeAwardCareerId,
      playerName: String(raw.playerName || '').trim().slice(0, 80),
      teamName: raw.teamName ? String(raw.teamName).trim().slice(0, 80) : '',
      runs: Math.max(0, Math.min(20000, Math.round(Number(raw.runs || 0)))),
      wickets: Math.max(0, Math.min(1000, Math.round(Number(raw.wickets || 0)))),
      matchesPlayed: Math.max(1, Math.min(500, Math.round(Number(raw.matchesPlayed || 1)))),
      winPercentage: Math.max(0, Math.min(100, Number(raw.winPercentage || 0))),
      description: String(raw.description || '').trim().slice(0, 500),
      published: raw.published !== false,
      isDemo: false,
    });
  }

  // Validate Optional Announcements
  const fileAnnIds = new Set<string>();
  const normalizedAnns: Announcement[] = [];
  for (let i = 0; i < annsArr.length; i++) {
    const raw = annsArr[i] as Partial<Announcement>;
    const prefix = `announcements[${i}]`;
    if (!isValidFirestoreId(raw?.id)) {
      errors.push(`${prefix}: invalid or missing id.`);
      continue;
    }
    if (typeof raw.title !== 'string' || raw.title.trim().length < 3) {
      errors.push(`${prefix} (${raw.id}): title must be at least 3 characters.`);
    }
    if (typeof raw.body !== 'string' || raw.body.trim().length < 3) {
      errors.push(`${prefix} (${raw.id}): body must be at least 3 characters.`);
    }
    if (fileAnnIds.has(raw.id)) {
      errors.push(`${prefix}: duplicate announcement id "${raw.id}" inside file.`);
      continue;
    }
    fileAnnIds.add(raw.id);
    counts.announcements.total += 1;
    if (existingIdSets.announcements.has(raw.id)) {
      counts.announcements.duplicateCount += 1;
      duplicates.push({ entityType: 'announcement', id: raw.id, label: raw.title || raw.id, source: 'existing_db' });
    } else {
      counts.announcements.newCount += 1;
    }
    normalizedAnns.push({
      id: raw.id,
      ...(raw.seasonId ? { seasonId: String(raw.seasonId).slice(0, 128) } : {}),
      title: String(raw.title || '').trim().slice(0, 140),
      body: String(raw.body || '').trim().slice(0, 2000),
      category: (VALID_ANN_CATEGORIES.has(String(raw.category)) ? raw.category : 'general') as Announcement['category'],
      ...(raw.imageUrl ? { imageUrl: String(raw.imageUrl).slice(0, 600) } : {}),
      pinned: Boolean(raw.pinned),
      createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : new Date().toISOString(),
      isDemo: false,
    });
  }

  // Season breakdown for preview table
  const touchedSeasonIds = new Set<string>([
    ...normalizedSeasons.map((s) => s.id),
    ...normalizedTeams.map((t) => t.seasonId),
    ...normalizedPlayers.map((p) => p.seasonId),
    ...normalizedMatches.map((m) => m.seasonId),
    ...normalizedPerfs.map((pf) => pf.seasonId),
    ...normalizedChampions.map((c) => c.seasonId),
    ...normalizedAwards.map((a) => a.seasonId),
  ]);

  const seasonBreakdown: ImportSeasonBreakdown[] = [...touchedSeasonIds].map((sid) => {
    const fromFile = normalizedSeasons.find((s) => s.id === sid);
    const fromDb = existing.seasons.find((s) => s.id === sid);
    return {
      seasonId: sid,
      seasonName: fromFile?.name || fromDb?.name || sid,
      year: fromFile?.year || fromDb?.year || new Date().getFullYear(),
      isExistingSeason: existingIdSets.seasons.has(sid),
      teamsCount: normalizedTeams.filter((t) => t.seasonId === sid).length + normalizedDuoTeams.filter((t) => t.seasonId === sid).length,
      playersCount: normalizedPlayers.filter((p) => p.seasonId === sid).length,
      matchesCount: normalizedMatches.filter((m) => m.seasonId === sid).length + normalizedDuoMatches.filter((m) => m.seasonId === sid).length,
      performancesCount: normalizedPerfs.filter((pf) => pf.seasonId === sid).length,
      championsCount: normalizedChampions.filter((c) => c.seasonId === sid).length,
      awardsCount: normalizedAwards.filter((a) => a.seasonId === sid).length,
    };
  });

  const allCountValues = Object.values(counts);
  const totalRecords = allCountValues.reduce((sum, c) => sum + c.total, 0);
  const totalNewRecords = allCountValues.reduce((sum, c) => sum + c.newCount, 0);
  const totalDuplicateRecords = allCountValues.reduce((sum, c) => sum + c.duplicateCount, 0);

  if (totalDuplicateRecords > 0) {
    warnings.push(
      `${totalDuplicateRecords} record(s) already exist in Firestore. By default, existing records are strictly skipped unless you explicitly confirm overwrite.`,
    );
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    counts,
    totalRecords,
    totalNewRecords,
    totalDuplicateRecords,
    duplicates,
    seasonBreakdown,
    normalizedPayload:
      errors.length === 0
        ? {
            version: typeof obj.version === 'string' ? obj.version : '2.3-historical-import',
            exportedAt: typeof obj.exportedAt === 'string' ? obj.exportedAt : new Date().toISOString(),
            seasons: normalizedSeasons,
            teams: normalizedTeams,
            duoTeams: normalizedDuoTeams,
            players: normalizedPlayers,
            matches: normalizedMatches,
            duoMatches: normalizedDuoMatches,
            performances: normalizedPerfs,
            champions: normalizedChampions,
            seasonAwards: normalizedAwards,
            announcements: normalizedAnns,
          }
        : null,
    existingIdSets,
  };
}

export type ImportConflictPolicy = 'skip_duplicates' | 'overwrite_confirmed';

export function selectRecordsForImport(
  plan: HistoricalImportPlan,
  conflictPolicy: ImportConflictPolicy = 'skip_duplicates',
): HistoricalImportPayload {
  const payload = plan.normalizedPayload;
  if (!payload) {
    return {
      version: '2.3-historical-import',
      seasons: [],
      teams: [],
      duoTeams: [],
      players: [],
      matches: [],
      duoMatches: [],
      performances: [],
      champions: [],
      seasonAwards: [],
      announcements: [],
    };
  }
  if (conflictPolicy === 'overwrite_confirmed') {
    return payload;
  }

  const { existingIdSets } = plan;
  return {
    version: payload.version,
    exportedAt: payload.exportedAt,
    seasons: payload.seasons.filter((s) => !existingIdSets.seasons.has(s.id)),
    teams: payload.teams.filter((t) => !existingIdSets.teams.has(t.id)),
    duoTeams: (payload.duoTeams || []).filter((t) => !existingIdSets.duoTeams.has(t.id)),
    players: payload.players.filter((p) => !existingIdSets.players.has(p.id)),
    matches: payload.matches.filter((m) => !existingIdSets.matches.has(m.id)),
    duoMatches: (payload.duoMatches || []).filter((m) => !existingIdSets.duoMatches.has(m.id)),
    performances: payload.performances.filter((pf) => !existingIdSets.performances.has(pf.id)),
    champions: (payload.champions || []).filter((c) => !existingIdSets.champions.has(c.id)),
    seasonAwards: (payload.seasonAwards || []).filter((a) => !existingIdSets.seasonAwards.has(a.id)),
    announcements: (payload.announcements || []).filter((a) => !existingIdSets.announcements.has(a.id)),
  };
}

// ==================== AUTOMATIC CHAMPIONS DETECTION ====================

export interface AutoChampionDetectionResult {
  seasonId: string;
  seasonName: string;
  seasonNumber: number;
  year: number;
  competition: 'normal' | 'duo';
  status: 'detected' | 'incomplete';
  confidence?: 'final_match' | 'standings_leader';
  reason: string;
  alreadyExists: boolean;
  existingChampionId?: string;
  candidate?: {
    championTeamId: string;
    championTeamName: string;
    championPlayers: string[];
    runnerUpTeamName: string;
    notes: string;
  };
}

export function detectSeasonChampion(
  season: Season,
  competition: 'normal' | 'duo',
  teams: Team[],
  duoTeams: DuoTeam[],
  matches: Match[],
  duoMatches: DuoMatch[],
  existingChampions: ChampionRecord[],
): AutoChampionDetectionResult {
  const seasonNumber = extractSeasonNumber(season, 0);
  const existing = existingChampions.find(
    (c) => c.seasonId === season.id && c.competition === competition && c.isDemo !== true,
  );

  const base = {
    seasonId: season.id,
    seasonName: season.name,
    seasonNumber,
    year: season.year,
    competition,
    alreadyExists: Boolean(existing),
    existingChampionId: existing?.id,
  };

  if (competition === 'normal') {
    const seasonTeams = teams.filter((t) => t.seasonId === season.id && t.isDemo !== true);
    const seasonMatches = matches.filter((m) => m.seasonId === season.id && m.isDemo !== true);
    const completedFinals = seasonMatches.filter(
      (m) => m.stage === 'final' && m.status === 'completed' && Boolean(m.winnerTeamId),
    );

    if (completedFinals.length > 0) {
      const finalMatch = completedFinals[completedFinals.length - 1];
      const winnerTeam = seasonTeams.find((t) => t.id === finalMatch.winnerTeamId);
      const runnerUpId =
        finalMatch.teamAId === finalMatch.winnerTeamId ? finalMatch.teamBId : finalMatch.teamAId;
      const runnerUpTeam = seasonTeams.find((t) => t.id === runnerUpId);
      if (winnerTeam) {
        return {
          ...base,
          status: 'detected',
          confidence: 'final_match',
          reason: `Detected from completed Final Match #${finalMatch.matchNumber}: ${finalMatch.resultSummary || `${winnerTeam.name} won`}.`,
          candidate: {
            championTeamId: winnerTeam.id,
            championTeamName: winnerTeam.name,
            championPlayers: winnerTeam.captainName ? [winnerTeam.captainName] : [winnerTeam.name],
            runnerUpTeamName: runnerUpTeam?.name || '',
            notes: finalMatch.resultSummary || `Won DCPL ${season.name} Final.`,
          },
        };
      }
    }

    // Fallback: Completed season with finished league matches and an unambiguous #1 in points table
    const completedMatches = seasonMatches.filter((m) => m.status === 'completed');
    const unfinishedMatches = seasonMatches.filter(
      (m) => m.status === 'scheduled' || m.status === 'live',
    );
    if (season.status !== 'completed' || completedMatches.length === 0 || unfinishedMatches.length > 0) {
      return {
        ...base,
        status: 'incomplete',
        reason:
          unfinishedMatches.length > 0
            ? `Season has ${unfinishedMatches.length} scheduled/live match(es) remaining and no completed Final.`
            : completedMatches.length === 0
              ? 'No completed Normal DCPL matches recorded for this season yet.'
              : 'Season is still active/upcoming and has no completed Final match.',
      };
    }

    const standings = calculatePointsTable(season.id, seasonTeams, completedMatches);
    if (standings.length === 0 || standings[0].played === 0) {
      return {
        ...base,
        status: 'incomplete',
        reason: 'Standings do not contain completed match records yet.',
      };
    }
    if (
      standings.length >= 2 &&
      standings[0].points === standings[1].points &&
      standings[0].won === standings[1].won &&
      Math.abs(standings[0].netRunRate - standings[1].netRunRate) < 0.0005
    ) {
      return {
        ...base,
        status: 'incomplete',
        reason: 'Top two teams are completely tied on points, wins, and NRR with no Final played.',
      };
    }

    const leaderTeam = seasonTeams.find((t) => t.id === standings[0].teamId);
    const secondTeam = standings[1] ? seasonTeams.find((t) => t.id === standings[1].teamId) : undefined;
    if (!leaderTeam) {
      return { ...base, status: 'incomplete', reason: 'Leading team record could not be resolved.' };
    }

    return {
      ...base,
      status: 'detected',
      confidence: 'standings_leader',
      reason: `Detected from completed season standings (#1: ${leaderTeam.name} with ${standings[0].points} pts, NRR ${standings[0].netRunRate >= 0 ? '+' : ''}${standings[0].netRunRate.toFixed(3)}). Confirm before saving.`,
      candidate: {
        championTeamId: leaderTeam.id,
        championTeamName: leaderTeam.name,
        championPlayers: leaderTeam.captainName ? [leaderTeam.captainName] : [leaderTeam.name],
        runnerUpTeamName: secondTeam?.name || '',
        notes: `Finished #1 in ${season.name} standings (${standings[0].won}W, ${standings[0].points} pts).`,
      },
    };
  }

  // Duo Championship detection
  const seasonDuoTeams = duoTeams.filter((t) => t.seasonId === season.id && t.isDemo !== true);
  const seasonDuoMatches = duoMatches.filter((m) => m.seasonId === season.id && m.isDemo !== true);
  const completedDuoFinals = seasonDuoMatches.filter(
    (m) => m.stage === 'final' && m.status === 'completed' && Boolean(m.winnerTeamId),
  );

  if (completedDuoFinals.length > 0) {
    const finalMatch = completedDuoFinals[completedDuoFinals.length - 1];
    const winnerTeam = seasonDuoTeams.find((t) => t.id === finalMatch.winnerTeamId);
    const runnerUpId =
      finalMatch.duoTeamAId === finalMatch.winnerTeamId ? finalMatch.duoTeamBId : finalMatch.duoTeamAId;
    const runnerUpTeam = seasonDuoTeams.find((t) => t.id === runnerUpId);
    if (winnerTeam) {
      return {
        ...base,
        status: 'detected',
        confidence: 'final_match',
        reason: `Detected from completed Duo Final Match #${finalMatch.matchNumber}: ${finalMatch.resultSummary || `${winnerTeam.name} won`}.`,
        candidate: {
          championTeamId: winnerTeam.id,
          championTeamName: winnerTeam.name,
          championPlayers: [winnerTeam.player1Name, winnerTeam.player2Name].filter(Boolean),
          runnerUpTeamName: runnerUpTeam?.name || '',
          notes: finalMatch.resultSummary || `Won DCPL ${season.name} Duo Final.`,
        },
      };
    }
  }

  const completedDuo = seasonDuoMatches.filter((m) => m.status === 'completed');
  const unfinishedDuo = seasonDuoMatches.filter((m) => m.status === 'scheduled');
  if (season.status !== 'completed' || completedDuo.length === 0 || unfinishedDuo.length > 0) {
    return {
      ...base,
      status: 'incomplete',
      reason:
        completedDuo.length === 0
          ? 'No completed Duo Championship matches recorded for this season.'
          : 'Duo Championship season is incomplete and has no completed Final match.',
    };
  }

  const duoStandings = calculateDuoPointsTable(season.id, seasonDuoTeams, completedDuo);
  if (duoStandings.length === 0 || duoStandings[0].played === 0) {
    return { ...base, status: 'incomplete', reason: 'Duo standings have no completed matches yet.' };
  }
  const leaderDuo = seasonDuoTeams.find((t) => t.id === duoStandings[0].duoTeamId);
  const secondDuo = duoStandings[1]
    ? seasonDuoTeams.find((t) => t.id === duoStandings[1].duoTeamId)
    : undefined;
  if (!leaderDuo) {
    return { ...base, status: 'incomplete', reason: 'Leading Duo team record could not be resolved.' };
  }

  return {
    ...base,
    status: 'detected',
    confidence: 'standings_leader',
    reason: `Detected from completed Duo standings (#1: ${leaderDuo.name} with ${duoStandings[0].points} pts). Confirm before saving.`,
    candidate: {
      championTeamId: leaderDuo.id,
      championTeamName: leaderDuo.name,
      championPlayers: [leaderDuo.player1Name, leaderDuo.player2Name].filter(Boolean),
      runnerUpTeamName: secondDuo?.name || '',
      notes: `Finished #1 in ${season.name} Duo standings (${duoStandings[0].won}W, ${duoStandings[0].points} pts).`,
    },
  };
}

// ==================== PLAYER LEAVING DCPL — SELECTIVE PERFORMANCE REMOVAL ====================

export interface SelectivePerformanceRemovalPlan {
  careerId: string;
  playerName: string;
  matchedPlayerIds: string[];
  performancesToDelete: PlayerPerformance[];
  affectedMatches: Array<{
    matchId: string;
    seasonId: string;
    matchNumber: number | null;
    resultSummary: string;
    runs: number;
    wickets: number;
    oversBowled: number;
  }>;
  preservesMatchResults: true;
  preservesTeamPoints: true;
  preservesOtherPlayers: true;
}

export function planSelectivePlayerPerformanceRemoval(
  careerId: string,
  players: Player[],
  performances: PlayerPerformance[],
  matches: Match[],
): SelectivePerformanceRemovalPlan {
  const canonicalTarget = normalizePlayerKey(careerId);
  const matchingPlayers = players.filter(
    (p) => normalizePlayerKey(p.careerId || p.name) === canonicalTarget,
  );
  const playerIdSet = new Set(matchingPlayers.map((p) => p.id));
  const perfsToDelete = performances.filter((pf) => playerIdSet.has(pf.playerId));
  const matchMap = new Map(matches.map((m) => [m.id, m]));

  return {
    careerId: canonicalTarget,
    playerName: matchingPlayers[0]?.name || careerId,
    matchedPlayerIds: [...playerIdSet],
    performancesToDelete: perfsToDelete,
    affectedMatches: perfsToDelete.map((pf) => {
      const m = matchMap.get(pf.matchId);
      return {
        matchId: pf.matchId,
        seasonId: pf.seasonId,
        matchNumber: m?.matchNumber ?? null,
        resultSummary: m?.resultSummary || 'Match record preserved untouched',
        runs: pf.runs,
        wickets: pf.wickets,
        oversBowled: pf.oversBowled,
      };
    }),
    preservesMatchResults: true,
    preservesTeamPoints: true,
    preservesOtherPlayers: true,
  };
}

// ==================== REAL DATABASE DELETION IMPACT PREVIEW ====================

export interface DeletionImpactPreview {
  entityType: Exclude<RecentUpdateEntityType, 'import_batch'>;
  entityId: string;
  label: string;
  warning: string;
  recalculatesStandings: boolean;
  preservesMatchResults: boolean;
  relatedCounts: Array<{ label: string; count: number; willDelete: boolean }>;
}

export function planRealDeletionImpact(
  entityType: Exclude<RecentUpdateEntityType, 'import_batch'>,
  entityId: string,
  dataset: ExistingDataset,
): DeletionImpactPreview {
  switch (entityType) {
    case 'season': {
      const season = dataset.seasons.find((s) => s.id === entityId);
      const tCount = dataset.teams.filter((t) => t.seasonId === entityId).length;
      const dtCount = dataset.duoTeams.filter((t) => t.seasonId === entityId).length;
      const pCount = dataset.players.filter((p) => p.seasonId === entityId).length;
      const mCount = dataset.matches.filter((m) => m.seasonId === entityId).length;
      const dmCount = dataset.duoMatches.filter((m) => m.seasonId === entityId).length;
      const pfCount = dataset.performances.filter((pf) => pf.seasonId === entityId).length;
      return {
        entityType,
        entityId,
        label: season ? `${season.name} (${season.year})` : entityId,
        warning:
          'Permanently deletes this Season document from Firestore. Related teams/matches/performances are listed below so you know the full scope.',
        recalculatesStandings: false,
        preservesMatchResults: false,
        relatedCounts: [
          { label: 'Teams in season', count: tCount + dtCount, willDelete: false },
          { label: 'Players in season', count: pCount, willDelete: false },
          { label: 'Matches in season', count: mCount + dmCount, willDelete: false },
          { label: 'Performance scorecards', count: pfCount, willDelete: false },
        ],
      };
    }
    case 'player': {
      const player = dataset.players.find((p) => p.id === entityId);
      const pfCount = dataset.performances.filter((pf) => pf.playerId === entityId).length;
      return {
        entityType,
        entityId,
        label: player ? `${player.name} (${player.id})` : entityId,
        warning:
          'Permanently deletes this player profile document from Firestore. Historical match results, team points tables, and other players remain strictly protected.',
        recalculatesStandings: false,
        preservesMatchResults: true,
        relatedCounts: [
          { label: 'Player performance scorecards (kept unless removed separately)', count: pfCount, willDelete: false },
        ],
      };
    }
    case 'performance': {
      const pf = dataset.performances.find((p) => p.id === entityId);
      const pl = pf ? dataset.players.find((p) => p.id === pf.playerId) : undefined;
      return {
        entityType,
        entityId,
        label: pf ? `${pl?.name || pf.playerId} — ${pf.runs}r / ${pf.wickets}w (${pf.matchId})` : entityId,
        warning:
          'Permanently deletes this individual performance scorecard. Match final scores, winners, and team points tables are NOT modified.',
        recalculatesStandings: false,
        preservesMatchResults: true,
        relatedCounts: [],
      };
    }
    case 'team': {
      const team = dataset.teams.find((t) => t.id === entityId);
      const mCount = dataset.matches.filter((m) => m.teamAId === entityId || m.teamBId === entityId).length;
      return {
        entityType,
        entityId,
        label: team ? `${team.name} (${team.shortName})` : entityId,
        warning:
          'Permanently deletes this team from Firestore and recalculates the season Points Table.',
        recalculatesStandings: true,
        preservesMatchResults: true,
        relatedCounts: [{ label: 'Matches referencing this team', count: mCount, willDelete: false }],
      };
    }
    case 'duoTeam': {
      const dt = dataset.duoTeams.find((t) => t.id === entityId);
      const dmCount = dataset.duoMatches.filter((m) => m.duoTeamAId === entityId || m.duoTeamBId === entityId).length;
      return {
        entityType,
        entityId,
        label: dt ? `${dt.name} (${dt.player1Name} & ${dt.player2Name})` : entityId,
        warning: 'Permanently deletes this Duo Team and recalculates the Duo Points Table.',
        recalculatesStandings: true,
        preservesMatchResults: true,
        relatedCounts: [{ label: 'Duo matches referencing this team', count: dmCount, willDelete: false }],
      };
    }
    case 'match': {
      const m = dataset.matches.find((item) => item.id === entityId);
      const pfCount = dataset.performances.filter((pf) => pf.matchId === entityId).length;
      return {
        entityType,
        entityId,
        label: m ? `Match #${m.matchNumber} (${m.stage}) — ${m.resultSummary || m.status}` : entityId,
        warning:
          'Permanently deletes this match from Firestore and immediately recalculates the Normal DCPL Points Table.',
        recalculatesStandings: true,
        preservesMatchResults: false,
        relatedCounts: [{ label: 'Performance scorecards linked to match', count: pfCount, willDelete: false }],
      };
    }
    case 'duoMatch': {
      const dm = dataset.duoMatches.find((item) => item.id === entityId);
      return {
        entityType,
        entityId,
        label: dm ? `Duo Match #${dm.matchNumber} (${dm.teamAPlayerName} vs ${dm.teamBPlayerName})` : entityId,
        warning: 'Permanently deletes this Duo match and recalculates the Duo Points Table.',
        recalculatesStandings: true,
        preservesMatchResults: false,
        relatedCounts: [],
      };
    }
    case 'champion': {
      const ch = dataset.champions.find((c) => c.id === entityId);
      return {
        entityType,
        entityId,
        label: ch ? `Season ${ch.seasonNumber} Champion — ${ch.championTeamName}` : entityId,
        warning: 'Permanently removes this championship archive record from Firestore.',
        recalculatesStandings: false,
        preservesMatchResults: true,
        relatedCounts: [],
      };
    }
    case 'seasonAward': {
      const aw = dataset.seasonAwards.find((a) => a.id === entityId);
      return {
        entityType,
        entityId,
        label: aw ? `Season ${aw.seasonNumber} Player of the Season — ${aw.playerName}` : entityId,
        warning: 'Permanently removes this Player of the Season award record from Firestore.',
        recalculatesStandings: false,
        preservesMatchResults: true,
        relatedCounts: [],
      };
    }
    case 'announcement': {
      const ann = dataset.announcements.find((a) => a.id === entityId);
      return {
        entityType,
        entityId,
        label: ann ? ann.title : entityId,
        warning: 'Permanently removes this announcement from Firestore.',
        recalculatesStandings: false,
        preservesMatchResults: true,
        relatedCounts: [],
      };
    }
    case 'manualPlayerStat': {
      return {
        entityType,
        entityId,
        label: entityId,
        warning:
          'Permanently removes this manual player statistics entry. Match results and other players remain untouched.',
        recalculatesStandings: false,
        preservesMatchResults: true,
        relatedCounts: [],
      };
    }
    case 'standing':
    case 'duoStanding':
    default: {
      return {
        entityType,
        entityId,
        label: entityId,
        warning: 'Permanently removes or resets this record in Firestore.',
        recalculatesStandings: true,
        preservesMatchResults: true,
        relatedCounts: [],
      };
    }
  }
}

export function validateUndoCapability(record: RecentUpdateRecord): {
  allowed: boolean;
  operation: 'delete_created' | 'restore_snapshot' | 'revert_import_batch' | 'none';
  reason: string;
} {
  if (record.undone) {
    return { allowed: false, operation: 'none', reason: 'This update has already been undone.' };
  }
  if (!record.canUndo) {
    return { allowed: false, operation: 'none', reason: 'Undo is not available for this record.' };
  }
  if (record.action === 'create') {
    return {
      allowed: Boolean(record.collectionName && record.collectionName !== 'multi' && record.entityId),
      operation: 'delete_created',
      reason: 'Will permanently delete the recently added record from Firestore.',
    };
  }
  if (record.action === 'delete' || record.action === 'update' || record.action === 'status_change') {
    if (!record.beforeSnapshot || Object.keys(record.beforeSnapshot).length === 0) {
      return { allowed: false, operation: 'none', reason: 'No previous snapshot is stored for this update.' };
    }
    return {
      allowed: true,
      operation: 'restore_snapshot',
      reason:
        record.action === 'delete'
          ? 'Will restore the deleted record back into Firestore from its saved snapshot.'
          : record.action === 'status_change'
            ? 'Will revert the player status and status history to the previous snapshot.'
            : 'Will revert this record to its previous state in Firestore.',
    };
  }
  if (record.action === 'import') {
    if (!Array.isArray(record.batchDocRefs) || record.batchDocRefs.length === 0) {
      return { allowed: false, operation: 'none', reason: 'No newly created document references recorded for this import.' };
    }
    return {
      allowed: true,
      operation: 'revert_import_batch',
      reason: `Will delete the ${record.batchDocRefs.length} newly imported document(s) from Firestore while preserving pre-existing records.`,
    };
  }
  return { allowed: false, operation: 'none', reason: 'Restore/revert entries cannot be undone again directly.' };
}

export function validateRedoCapability(record: RecentUpdateRecord): {
  allowed: boolean;
  reason: string;
} {
  if (!record.undone) {
    return { allowed: false, reason: 'This update is currently active.' };
  }
  if (record.action !== 'create' && record.action !== 'update') {
    return { allowed: false, reason: 'Only undone added or edited records can be restored again.' };
  }
  if (!record.collectionName || record.collectionName === 'multi' || !record.entityId) {
    return { allowed: false, reason: 'Missing target collection or document ID.' };
  }
  if (!record.afterSnapshot || Object.keys(record.afterSnapshot).length === 0) {
    return { allowed: false, reason: 'No saved snapshot is stored to re-apply this record.' };
  }
  return {
    allowed: true,
    reason: `Will restore "${record.recordName}" back into Firestore from its saved snapshot so it is active again in stats and rankings.`,
  };
}

