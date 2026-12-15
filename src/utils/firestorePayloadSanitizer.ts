import type {
  Announcement,
  ChampionRecord,
  DuoMatch,
  DuoStanding,
  DuoTeam,
  ManualPlayerStat,
  Match,
  Player,
  PlayerPerformance,
  Season,
  SeasonAward,
  Standing,
  Team,
} from '../types/cricket';
import { normalizePlayerKey } from './playerCareerEngine';
import { normalizePlayerStatus } from './dataManagementEngine';

const VALID_ID_REGEX = /^[a-zA-Z0-9_-]+$/;

export function toValidFirestoreId(raw: string, fallbackPrefix = 'id'): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 96);
  if (cleaned && VALID_ID_REGEX.test(cleaned)) {
    return cleaned;
  }
  return `${fallbackPrefix}-${Date.now()}`;
}

function clampNumber(val: unknown, min: number, max: number, fallback: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function clampString(val: unknown, maxLen: number, fallback = ''): string {
  if (typeof val !== 'string') return fallback;
  return val.trim().slice(0, maxLen);
}

function ensureMinString(val: unknown, minLen: number, maxLen: number, fallback: string): string {
  const s = clampString(val, maxLen);
  return s.length >= minLen ? s : fallback.slice(0, maxLen);
}

/**
 * Pure admin write-access gate matching Firestore security rules semantics:
 * requires authenticated user + emailVerified === true + verified admin authorization.
 */
export function evaluateAdminWriteAccess(input: {
  signedIn: boolean;
  emailVerified: boolean;
  isAuthorizedAdmin: boolean;
}): { allowed: boolean; reason?: string } {
  if (!input.signedIn) {
    return {
      allowed: false,
      reason: 'Administrator sign-in is required before modifying DCPL database records.',
    };
  }
  if (!input.emailVerified) {
    return {
      allowed: false,
      reason: 'Your account email is not verified. Sign in with a verified Google administrator account.',
    };
  }
  if (!input.isAuthorizedAdmin) {
    return {
      allowed: false,
      reason: 'Access denied: your account does not have DCPL Administrator permissions to import or modify database records.',
    };
  }
  return { allowed: true };
}

/**
 * Strict, schema-compliant payload builders matching firestore.rules `isValid*`
 * and `firebase-blueprint.json` verbatim. Never emit UI-only or shadow fields.
 */
export function buildSeasonWritePayload(s: Season): Record<string, unknown> {
  const id = toValidFirestoreId(s.id, 'season');
  const status: Season['status'] =
    s.status === 'upcoming' || s.status === 'active' || s.status === 'completed' ? s.status : 'completed';
  const payload: Record<string, unknown> = {
    id,
    name: ensureMinString(s.name, 2, 80, `Season ${id}`),
    year: Math.round(clampNumber(s.year, 2000, 2100, new Date().getFullYear())),
    status,
    oversPerInnings: clampNumber(s.oversPerInnings, 1, 50, 20),
    isDemo: false,
  };
  if (typeof s.championTeamId === 'string' && s.championTeamId.trim()) {
    payload.championTeamId = s.championTeamId.trim().slice(0, 128);
  }
  if (typeof s.runnerUpTeamId === 'string' && s.runnerUpTeamId.trim()) {
    payload.runnerUpTeamId = s.runnerUpTeamId.trim().slice(0, 128);
  }
  if (typeof s.mvpPlayerId === 'string' && s.mvpPlayerId.trim()) {
    payload.mvpPlayerId = s.mvpPlayerId.trim().slice(0, 128);
  }
  if (typeof s.startDate === 'string' && s.startDate.trim()) {
    payload.startDate = s.startDate.trim().slice(0, 32);
  }
  if (typeof s.endDate === 'string' && s.endDate.trim()) {
    payload.endDate = s.endDate.trim().slice(0, 32);
  }
  return payload;
}

export function buildTeamWritePayload(t: Team): Record<string, unknown> {
  const id = toValidFirestoreId(t.id, 'team');
  const seasonId = toValidFirestoreId(t.seasonId, 'season');
  const name = ensureMinString(t.name, 2, 80, `Team ${id}`);
  const fallbackShort = name.replace(/[^a-zA-Z0-9]/g, '').slice(0, 4).toUpperCase() || 'TM';
  const shortName = ensureMinString(t.shortName, 2, 8, fallbackShort.padEnd(2, 'X')).toUpperCase();
  const payload: Record<string, unknown> = {
    id,
    seasonId,
    name,
    shortName,
    primaryColor: ensureMinString(t.primaryColor, 3, 20, '#F59E0B'),
    isDemo: false,
  };
  if (typeof t.secondaryColor === 'string' && t.secondaryColor.trim()) {
    payload.secondaryColor = t.secondaryColor.trim().slice(0, 20);
  }
  if (typeof t.logoUrl === 'string' && t.logoUrl.trim()) {
    payload.logoUrl = t.logoUrl.trim().slice(0, 600);
  }
  if (typeof t.captainName === 'string' && t.captainName.trim()) {
    payload.captainName = t.captainName.trim().slice(0, 80);
  }
  if (typeof t.homeGround === 'string' && t.homeGround.trim()) {
    payload.homeGround = t.homeGround.trim().slice(0, 100);
  }
  if (typeof t.titlesCount === 'number' && Number.isFinite(t.titlesCount)) {
    payload.titlesCount = Math.round(clampNumber(t.titlesCount, 0, 50, 0));
  }
  return payload;
}

export function buildDuoTeamWritePayload(dt: DuoTeam): Record<string, unknown> {
  const id = toValidFirestoreId(dt.id, 'duoteam');
  const seasonId = toValidFirestoreId(dt.seasonId, 'season');
  const name = ensureMinString(dt.name, 2, 80, `Duo ${id}`);
  const fallbackShort = name.replace(/[^a-zA-Z0-9]/g, '').slice(0, 4).toUpperCase() || 'DU';
  const shortName = ensureMinString(dt.shortName, 2, 8, fallbackShort.padEnd(2, 'X')).toUpperCase();
  const player1Name = ensureMinString(dt.player1Name, 2, 80, 'Player 1');
  let player2Name = ensureMinString(dt.player2Name, 2, 80, 'Player 2');
  if (player2Name === player1Name) {
    player2Name = `${player2Name.slice(0, 76)} (2)`;
  }
  const payload: Record<string, unknown> = {
    id,
    seasonId,
    name,
    shortName,
    primaryColor: ensureMinString(dt.primaryColor, 3, 20, '#F59E0B'),
    player1Name,
    player2Name,
    isDemo: false,
  };
  if (typeof dt.homeGround === 'string' && dt.homeGround.trim()) {
    payload.homeGround = dt.homeGround.trim().slice(0, 100);
  }
  if (typeof dt.logoUrl === 'string' && dt.logoUrl.trim()) {
    payload.logoUrl = dt.logoUrl.trim().slice(0, 600);
  }
  return payload;
}

export function buildPlayerWritePayload(p: Player): Record<string, unknown> {
  const id = toValidFirestoreId(p.id, 'player');
  const seasonId = toValidFirestoreId(p.seasonId, 'season');
  const teamId = toValidFirestoreId(p.teamId, 'team');
  const name = ensureMinString(p.name, 2, 80, `Player ${id}`);
  const careerId = toValidFirestoreId(p.careerId || normalizePlayerKey(name) || id, 'career');
  const role: Player['role'] =
    p.role === 'batsman' || p.role === 'bowler' || p.role === 'all-rounder' || p.role === 'wicket-keeper'
      ? p.role
      : 'all-rounder';

  const payload: Record<string, unknown> = {
    id,
    careerId,
    seasonId,
    teamId,
    name,
    role,
    status: normalizePlayerStatus(p.status),
    isDemo: false,
  };
  if (typeof p.battingStyle === 'string' && p.battingStyle.trim()) {
    payload.battingStyle = p.battingStyle.trim().slice(0, 60);
  }
  if (typeof p.bowlingStyle === 'string' && p.bowlingStyle.trim()) {
    payload.bowlingStyle = p.bowlingStyle.trim().slice(0, 60);
  }
  if (typeof p.jerseyNumber === 'number' && Number.isFinite(p.jerseyNumber)) {
    payload.jerseyNumber = Math.round(clampNumber(p.jerseyNumber, 0, 999, 0));
  }
  if (typeof p.photoUrl === 'string' && p.photoUrl.trim()) {
    payload.photoUrl = p.photoUrl.trim().slice(0, 600);
  }
  if (typeof p.bio === 'string' && p.bio.trim()) {
    payload.bio = p.bio.trim().slice(0, 300);
  }
  if (typeof p.hatTricks === 'number' && Number.isFinite(p.hatTricks)) {
    payload.hatTricks = Math.round(clampNumber(p.hatTricks, 0, 50, 0));
  }
  if (typeof p.isHallOfFame === 'boolean') {
    payload.isHallOfFame = p.isHallOfFame;
  }
  if (typeof p.hallOfFameNote === 'string' && p.hallOfFameNote.trim()) {
    payload.hallOfFameNote = p.hallOfFameNote.trim().slice(0, 240);
  }
  if (typeof p.statusUpdatedAt === 'string' && p.statusUpdatedAt.trim()) {
    payload.statusUpdatedAt = p.statusUpdatedAt.trim().slice(0, 40);
  }
  if (typeof p.statusReason === 'string' && p.statusReason.trim()) {
    payload.statusReason = p.statusReason.trim().slice(0, 240);
  }
  if (Array.isArray(p.statusHistory)) {
    payload.statusHistory = p.statusHistory.slice(-25).map((entry) => ({
      status: normalizePlayerStatus(entry?.status),
      changedAt: clampString(entry?.changedAt, 40, new Date().toISOString()),
      ...(entry?.reason ? { reason: clampString(entry.reason, 240) } : {}),
      ...(entry?.changedBy ? { changedBy: clampString(entry.changedBy, 80) } : {}),
    }));
  }
  return payload;
}

export function buildMatchWritePayload(m: Match, nowIso = new Date().toISOString()): Record<string, unknown> {
  const id = toValidFirestoreId(m.id, 'match');
  const seasonId = toValidFirestoreId(m.seasonId, 'season');
  const teamAId = toValidFirestoreId(m.teamAId, 'teamA');
  const teamBId = toValidFirestoreId(m.teamBId, 'teamB');
  const stage: Match['stage'] =
    m.stage === 'league' ||
    m.stage === 'qualifier1' ||
    m.stage === 'eliminator' ||
    m.stage === 'qualifier2' ||
    m.stage === 'final'
      ? m.stage
      : 'league';
  const status: Match['status'] =
    m.status === 'scheduled' || m.status === 'live' || m.status === 'completed' || m.status === 'cancelled'
      ? m.status
      : 'completed';
  const rawToss = typeof m.tossDecision === 'string' ? m.tossDecision.trim().toLowerCase() : '';
  const tossDecision: '' | 'bat' | 'bowl' = rawToss === 'bat' || rawToss === 'bowl' ? rawToss : '';

  const payload: Record<string, unknown> = {
    id,
    seasonId,
    matchNumber: Math.round(clampNumber(m.matchNumber, 1, 500, 1)),
    stage,
    teamAId,
    teamBId,
    venue: ensureMinString(m.venue, 2, 120, 'DCPL Central Arena'),
    scheduledAt: ensureMinString(m.scheduledAt, 4, 40, `${new Date().getFullYear()}-01-01T18:00:00Z`),
    status,
    oversLimit: clampNumber(m.oversLimit, 1, 50, 20),
    tossDecision,
    lastUpdatedAt: nowIso.slice(0, 40),
    publishedBy: 'DCPL Administrator',
    isDemo: false,
  };
  if (typeof m.tossWinnerId === 'string' && m.tossWinnerId.trim()) {
    payload.tossWinnerId = m.tossWinnerId.trim().slice(0, 128);
  }
  if (typeof m.winnerTeamId === 'string') {
    payload.winnerTeamId = m.winnerTeamId.trim().slice(0, 128);
  }
  if (typeof m.resultSummary === 'string' && m.resultSummary.trim()) {
    payload.resultSummary = m.resultSummary.trim().slice(0, 200);
  }
  if (typeof m.manOfTheMatchId === 'string' && m.manOfTheMatchId.trim()) {
    payload.manOfTheMatchId = m.manOfTheMatchId.trim().slice(0, 128);
  }
  if (m.inningsA && typeof m.inningsA === 'object') {
    payload.inningsA = {
      battingTeamId: toValidFirestoreId(m.inningsA.battingTeamId || teamAId, 'team'),
      runs: Math.round(clampNumber(m.inningsA.runs, 0, 999, 0)),
      wickets: Math.round(clampNumber(m.inningsA.wickets, 0, 10, 0)),
      overs: clampNumber(m.inningsA.overs, 0, 50, 0),
      allOut: Boolean(m.inningsA.allOut || Number(m.inningsA.wickets) >= 10),
    };
  }
  if (m.inningsB && typeof m.inningsB === 'object') {
    payload.inningsB = {
      battingTeamId: toValidFirestoreId(m.inningsB.battingTeamId || teamBId, 'team'),
      runs: Math.round(clampNumber(m.inningsB.runs, 0, 999, 0)),
      wickets: Math.round(clampNumber(m.inningsB.wickets, 0, 10, 0)),
      overs: clampNumber(m.inningsB.overs, 0, 50, 0),
      allOut: Boolean(m.inningsB.allOut || Number(m.inningsB.wickets) >= 10),
    };
  }
  if (Array.isArray(m.recentBalls)) {
    payload.recentBalls = m.recentBalls
      .filter((b): b is string => typeof b === 'string')
      .map((b) => b.slice(0, 16))
      .slice(0, 30);
  }
  return payload;
}

export function buildDuoMatchWritePayload(dm: DuoMatch, nowIso = new Date().toISOString()): Record<string, unknown> {
  const id = toValidFirestoreId(dm.id, 'duomatch');
  const seasonId = toValidFirestoreId(dm.seasonId, 'season');
  const duoTeamAId = toValidFirestoreId(dm.duoTeamAId, 'duoteamA');
  const duoTeamBId = toValidFirestoreId(dm.duoTeamBId, 'duoteamB');
  const stage: DuoMatch['stage'] =
    dm.stage === 'league' ||
    dm.stage === 'qualifier1' ||
    dm.stage === 'eliminator' ||
    dm.stage === 'qualifier2' ||
    dm.stage === 'final'
      ? dm.stage
      : 'league';
  const status: DuoMatch['status'] =
    dm.status === 'scheduled' || dm.status === 'completed' || dm.status === 'cancelled' ? dm.status : 'completed';

  const payload: Record<string, unknown> = {
    id,
    seasonId,
    matchNumber: Math.round(clampNumber(dm.matchNumber, 1, 500, 1)),
    stage,
    duoTeamAId,
    duoTeamBId,
    teamAPlayerSlot: dm.teamAPlayerSlot === 2 ? 2 : 1,
    teamAPlayerName: ensureMinString(dm.teamAPlayerName, 2, 80, 'Player 1'),
    teamBPlayerSlot: dm.teamBPlayerSlot === 2 ? 2 : 1,
    teamBPlayerName: ensureMinString(dm.teamBPlayerName, 2, 80, 'Player 1'),
    venue: ensureMinString(dm.venue, 2, 120, 'DCPL Central Arena'),
    scheduledAt: ensureMinString(dm.scheduledAt, 4, 40, `${new Date().getFullYear()}-01-01T18:00:00Z`),
    status,
    oversLimit: clampNumber(dm.oversLimit, 1, 50, 10),
    lastUpdatedAt: nowIso.slice(0, 40),
    publishedBy: 'DCPL Administrator',
    isDemo: false,
  };
  if (typeof dm.winnerTeamId === 'string') {
    payload.winnerTeamId = dm.winnerTeamId.trim().slice(0, 128);
  }
  if (typeof dm.resultSummary === 'string' && dm.resultSummary.trim()) {
    payload.resultSummary = dm.resultSummary.trim().slice(0, 200);
  }
  if (dm.inningsA && typeof dm.inningsA === 'object') {
    payload.inningsA = {
      battingTeamId: toValidFirestoreId(dm.inningsA.battingTeamId || duoTeamAId, 'duoteam'),
      runs: Math.round(clampNumber(dm.inningsA.runs, 0, 999, 0)),
      wickets: Math.round(clampNumber(dm.inningsA.wickets, 0, 10, 0)),
      overs: clampNumber(dm.inningsA.overs, 0, 50, 0),
      allOut: Boolean(dm.inningsA.allOut || Number(dm.inningsA.wickets) >= 10),
    };
  }
  if (dm.inningsB && typeof dm.inningsB === 'object') {
    payload.inningsB = {
      battingTeamId: toValidFirestoreId(dm.inningsB.battingTeamId || duoTeamBId, 'duoteam'),
      runs: Math.round(clampNumber(dm.inningsB.runs, 0, 999, 0)),
      wickets: Math.round(clampNumber(dm.inningsB.wickets, 0, 10, 0)),
      overs: clampNumber(dm.inningsB.overs, 0, 50, 0),
      allOut: Boolean(dm.inningsB.allOut || Number(dm.inningsB.wickets) >= 10),
    };
  }
  return payload;
}

export function buildPerformanceWritePayload(pf: PlayerPerformance, forUpdate = false): Record<string, unknown> {
  const mutableFields: Record<string, unknown> = {
    runs: Math.round(clampNumber(pf.runs, 0, 500, 0)),
    ballsFaced: Math.round(clampNumber(pf.ballsFaced, 0, 400, 0)),
    fours: Math.round(clampNumber(pf.fours, 0, 100, 0)),
    sixes: Math.round(clampNumber(pf.sixes, 0, 100, 0)),
    dismissal: clampString(pf.dismissal, 100),
    oversBowled: clampNumber(pf.oversBowled, 0, 50, 0),
    runsConceded: Math.round(clampNumber(pf.runsConceded, 0, 300, 0)),
    wickets: Math.round(clampNumber(pf.wickets, 0, 10, 0)),
    maidens: Math.round(clampNumber(pf.maidens, 0, 50, 0)),
    catches: Math.round(clampNumber(pf.catches, 0, 10, 0)),
    stumpings: Math.round(clampNumber(pf.stumpings, 0, 10, 0)),
    runOuts: Math.round(clampNumber(pf.runOuts, 0, 10, 0)),
    hatTricks: Math.round(clampNumber(pf.hatTricks, 0, 5, 0)),
    playerOfTheMatch: Boolean(pf.playerOfTheMatch),
    isDemo: false,
  };

  if (forUpdate) {
    // Firestore performances update rule keeps id, matchId, seasonId, playerId immutable
    return mutableFields;
  }

  return {
    id: toValidFirestoreId(pf.id || `${pf.matchId}_${pf.playerId}`, 'perf'),
    matchId: toValidFirestoreId(pf.matchId, 'match'),
    seasonId: toValidFirestoreId(pf.seasonId, 'season'),
    teamId: toValidFirestoreId(pf.teamId, 'team'),
    playerId: toValidFirestoreId(pf.playerId, 'player'),
    ...mutableFields,
  };
}

export function buildChampionWritePayload(ch: ChampionRecord): Record<string, unknown> {
  const id = toValidFirestoreId(ch.id, 'champ');
  const seasonId = toValidFirestoreId(ch.seasonId, 'season');
  const competition: 'normal' | 'duo' = ch.competition === 'duo' ? 'duo' : 'normal';
  const cleanPlayers = Array.isArray(ch.championPlayers)
    ? ch.championPlayers
        .map((p) => String(p || '').trim().slice(0, 80))
        .filter(Boolean)
        .slice(0, 12)
    : [];

  const payload: Record<string, unknown> = {
    id,
    seasonId,
    seasonName: ensureMinString(ch.seasonName, 2, 80, ensureMinString(seasonId, 2, 80, 'Season')),
    seasonNumber: Math.round(clampNumber(ch.seasonNumber, 1, 200, 1)),
    year: Math.round(clampNumber(ch.year, 2000, 2100, new Date().getFullYear())),
    competition,
    championTeamId: toValidFirestoreId(ch.championTeamId, 'team'),
    championTeamName: ensureMinString(ch.championTeamName, 2, 80, 'DCPL Champion'),
    championPlayers: cleanPlayers,
    confirmed: ch.confirmed !== false,
    published: ch.published !== false,
    publishedBy: 'DCPL Administrator',
    isDemo: false,
  };
  if (typeof ch.runnerUpTeamName === 'string' && ch.runnerUpTeamName.trim()) {
    payload.runnerUpTeamName = ch.runnerUpTeamName.trim().slice(0, 80);
  }
  if (typeof ch.notes === 'string' && ch.notes.trim()) {
    payload.notes = ch.notes.trim().slice(0, 400);
  }
  return payload;
}

export function buildSeasonAwardWritePayload(aw: SeasonAward): Record<string, unknown> {
  const id = toValidFirestoreId(aw.id, 'award');
  const seasonId = toValidFirestoreId(aw.seasonId, 'season');
  const playerId = toValidFirestoreId(aw.playerId, 'player');
  const playerName = ensureMinString(aw.playerName, 2, 80, 'DCPL Player');
  const careerId = toValidFirestoreId(aw.careerId || normalizePlayerKey(playerName) || playerId, 'career');

  const payload: Record<string, unknown> = {
    id,
    seasonId,
    seasonName: ensureMinString(aw.seasonName, 2, 80, ensureMinString(seasonId, 2, 80, 'Season')),
    seasonNumber: Math.round(clampNumber(aw.seasonNumber, 1, 200, 1)),
    year: Math.round(clampNumber(aw.year, 2000, 2100, new Date().getFullYear())),
    awardType: ensureMinString(aw.awardType, 2, 60, 'Player of the Season'),
    playerId,
    careerId,
    playerName,
    teamName: clampString(aw.teamName, 80),
    runs: Math.round(clampNumber(aw.runs, 0, 20000, 0)),
    wickets: Math.round(clampNumber(aw.wickets, 0, 1000, 0)),
    matchesPlayed: Math.round(clampNumber(aw.matchesPlayed, 0, 500, 0)),
    winPercentage: Number(clampNumber(aw.winPercentage, 0, 100, 0).toFixed(2)),
    description: ensureMinString(aw.description, 3, 500, 'Player of the Season'),
    published: aw.published !== false,
    publishedBy: 'DCPL Administrator',
    isDemo: false,
  };
  return payload;
}

export function buildManualPlayerStatWritePayload(stat: ManualPlayerStat): Record<string, unknown> {
  const id = toValidFirestoreId(stat.id, 'mstat');
  const playerName = ensureMinString(stat.playerName, 2, 80, 'DCPL Player');
  const careerId = toValidFirestoreId(stat.careerId || normalizePlayerKey(playerName) || id, 'career');
  const seasonId = toValidFirestoreId(stat.seasonId || 'career_total', 'season');
  const seasonName = ensureMinString(
    stat.seasonName,
    2,
    80,
    seasonId === 'career_total' ? 'All-Time Career Override' : seasonId
  );

  const matchesPlayed = Math.round(clampNumber(stat.matchesPlayed, 0, 2000, 0));
  const matchesWon = Math.round(clampNumber(stat.matchesWon, 0, matchesPlayed, 0));
  const matchesLost = Math.round(clampNumber(stat.matchesLost, 0, Math.max(0, matchesPlayed - matchesWon), 0));

  const payload: Record<string, unknown> = {
    id,
    careerId,
    playerName,
    seasonId,
    seasonName,
    matchesPlayed,
    matchesWon,
    matchesLost,
    runs: Math.round(clampNumber(stat.runs, 0, 100000, 0)),
    wickets: Math.round(clampNumber(stat.wickets, 0, 5000, 0)),
    highestScore: Math.round(clampNumber(stat.highestScore, 0, 500, 0)),
    highestScoreNotOut: Boolean(stat.highestScoreNotOut),
    bestBowlingWickets: Math.round(clampNumber(stat.bestBowlingWickets, 0, 10, 0)),
    bestBowlingRuns: Math.round(clampNumber(stat.bestBowlingRuns, 0, 300, 0)),
    playerOfTheMatchAwards: Math.round(clampNumber(stat.playerOfTheMatchAwards, 0, 500, 0)),
    hatTricks: Math.round(clampNumber(stat.hatTricks, 0, 100, 0)),
    fifties: Math.round(clampNumber(stat.fifties, 0, 500, 0)),
    hundreds: Math.round(clampNumber(stat.hundreds, 0, 500, 0)),
    catches: Math.round(clampNumber(stat.catches, 0, 1000, 0)),
    overrideAutoCalc: stat.overrideAutoCalc !== false,
    updatedBy: 'DCPL Administrator',
    isDemo: false,
  };

  if (typeof stat.playerId === 'string' && stat.playerId.trim()) {
    payload.playerId = toValidFirestoreId(stat.playerId, 'player');
  }
  if (typeof stat.teamName === 'string' && stat.teamName.trim()) {
    payload.teamName = stat.teamName.trim().slice(0, 80);
  }
  if (typeof stat.battingAverage === 'number' && Number.isFinite(stat.battingAverage) && stat.battingAverage >= 0) {
    payload.battingAverage = Number(clampNumber(stat.battingAverage, 0, 1000, 0).toFixed(2));
  }
  if (typeof stat.strikeRate === 'number' && Number.isFinite(stat.strikeRate) && stat.strikeRate >= 0) {
    payload.strikeRate = Number(clampNumber(stat.strikeRate, 0, 1000, 0).toFixed(2));
  }
  if (typeof stat.bowlingAverage === 'number' && Number.isFinite(stat.bowlingAverage) && stat.bowlingAverage >= 0) {
    payload.bowlingAverage = Number(clampNumber(stat.bowlingAverage, 0, 1000, 0).toFixed(2));
  }
  if (typeof stat.economyRate === 'number' && Number.isFinite(stat.economyRate) && stat.economyRate >= 0) {
    payload.economyRate = Number(clampNumber(stat.economyRate, 0, 100, 0).toFixed(2));
  }
  if (typeof stat.notes === 'string' && stat.notes.trim()) {
    payload.notes = stat.notes.trim().slice(0, 400);
  }
  if (typeof stat.manualRankOverride === 'number' && Number.isFinite(stat.manualRankOverride) && stat.manualRankOverride >= 1) {
    payload.manualRankOverride = Math.round(clampNumber(stat.manualRankOverride, 1, 500, 1));
  }
  if (typeof stat.manualRatingOverride === 'number' && Number.isFinite(stat.manualRatingOverride) && stat.manualRatingOverride >= 0) {
    payload.manualRatingOverride = Number(clampNumber(stat.manualRatingOverride, 0, 100000, 0).toFixed(1));
  }

  return payload;
}

export function buildAnnouncementWritePayload(ann: Announcement): Record<string, unknown> {
  const id = toValidFirestoreId(ann.id, 'ann');
  const category: Announcement['category'] =
    ann.category === 'general' ||
    ann.category === 'schedule' ||
    ann.category === 'result' ||
    ann.category === 'season' ||
    ann.category === 'important'
      ? ann.category
      : 'general';

  const payload: Record<string, unknown> = {
    id,
    title: ensureMinString(ann.title, 3, 140, 'DCPL Update'),
    body: ensureMinString(ann.body, 3, 2000, 'Official DCPL announcement.'),
    category,
    pinned: Boolean(ann.pinned),
    publishedBy: 'DCPL Administrator',
    isDemo: false,
  };
  if (typeof ann.seasonId === 'string' && ann.seasonId.trim()) {
    payload.seasonId = ann.seasonId.trim().slice(0, 128);
  }
  if (typeof ann.imageUrl === 'string' && ann.imageUrl.trim()) {
    payload.imageUrl = ann.imageUrl.trim().slice(0, 600);
  }
  return payload;
}

/**
 * Strips UI-only fields (shortName, primaryColor) so standings/{id} strictly passes
 * firestore.rules `isValidStanding` `hasOnly(...)` validation.
 */
export function buildStandingWritePayload(st: Standing): Record<string, unknown> {
  const id = toValidFirestoreId(st.id || `${st.seasonId}_${st.teamId}`, 'standing');
  const payload: Record<string, unknown> = {
    id,
    seasonId: toValidFirestoreId(st.seasonId, 'season'),
    teamId: toValidFirestoreId(st.teamId, 'team'),
    teamName: clampString(st.teamName, 80),
    played: Math.round(clampNumber(st.played, 0, 200, 0)),
    won: Math.round(clampNumber(st.won, 0, 200, 0)),
    lost: Math.round(clampNumber(st.lost, 0, 200, 0)),
    tied: Math.round(clampNumber(st.tied, 0, 100, 0)),
    noResult: Math.round(clampNumber(st.noResult, 0, 100, 0)),
    points: Math.round(clampNumber(st.points, 0, 500, 0)),
    netRunRate: Number(clampNumber(st.netRunRate, -50, 50, 0).toFixed(3)),
    runsScored: Math.round(clampNumber(st.runsScored, 0, 100000, 0)),
    oversFaced: Number(clampNumber(st.oversFaced, 0, 5000, 0).toFixed(3)),
    runsConceded: Math.round(clampNumber(st.runsConceded, 0, 100000, 0)),
    oversBowled: Number(clampNumber(st.oversBowled, 0, 5000, 0).toFixed(3)),
    form: Array.isArray(st.form)
      ? st.form.filter((f) => typeof f === 'string').slice(-10)
      : [],
    manualOverride: Boolean(st.manualOverride),
  };
  if (typeof st.manualNote === 'string' && st.manualNote.trim()) {
    payload.manualNote = st.manualNote.trim().slice(0, 200);
  }
  return payload;
}

/**
 * Strips UI-only fields (shortName, primaryColor) so duoStandings/{id} strictly passes
 * firestore.rules `isValidDuoStanding` `hasOnly(...)` validation.
 */
export function buildDuoStandingWritePayload(dst: DuoStanding): Record<string, unknown> {
  const id = toValidFirestoreId(dst.id || `${dst.seasonId}_${dst.duoTeamId}`, 'duostanding');
  const payload: Record<string, unknown> = {
    id,
    seasonId: toValidFirestoreId(dst.seasonId, 'season'),
    duoTeamId: toValidFirestoreId(dst.duoTeamId, 'duoteam'),
    duoTeamName: clampString(dst.duoTeamName, 80),
    player1Name: clampString(dst.player1Name, 80),
    player2Name: clampString(dst.player2Name, 80),
    played: Math.round(clampNumber(dst.played, 0, 200, 0)),
    won: Math.round(clampNumber(dst.won, 0, 200, 0)),
    lost: Math.round(clampNumber(dst.lost, 0, 200, 0)),
    tied: Math.round(clampNumber(dst.tied, 0, 100, 0)),
    noResult: Math.round(clampNumber(dst.noResult, 0, 100, 0)),
    points: Math.round(clampNumber(dst.points, 0, 500, 0)),
    netRunRate: Number(clampNumber(dst.netRunRate, -50, 50, 0).toFixed(3)),
    runsScored: Math.round(clampNumber(dst.runsScored, 0, 100000, 0)),
    oversFaced: Number(clampNumber(dst.oversFaced, 0, 5000, 0).toFixed(3)),
    runsConceded: Math.round(clampNumber(dst.runsConceded, 0, 100000, 0)),
    oversBowled: Number(clampNumber(dst.oversBowled, 0, 5000, 0).toFixed(3)),
    form: Array.isArray(dst.form)
      ? dst.form.filter((f) => typeof f === 'string').slice(-10)
      : [],
    manualOverride: Boolean(dst.manualOverride),
  };
  if (typeof dst.manualNote === 'string' && dst.manualNote.trim()) {
    payload.manualNote = dst.manualNote.trim().slice(0, 200);
  }
  return payload;
}

export function buildBackupWritePayload(input: {
  id: string;
  label: string;
  seasonCount: number;
  teamCount: number;
  matchCount: number;
  createdBy?: string;
}): Record<string, unknown> {
  return {
    id: toValidFirestoreId(input.id, 'backup'),
    label: ensureMinString(input.label, 2, 120, 'DCPL Backup'),
    seasonCount: Math.max(0, Math.round(Number(input.seasonCount) || 0)),
    teamCount: Math.max(0, Math.round(Number(input.teamCount) || 0)),
    matchCount: Math.max(0, Math.round(Number(input.matchCount) || 0)),
    createdBy: ensureMinString(input.createdBy || 'DCPL Administrator', 3, 160, 'DCPL Administrator'),
  };
}

/**
 * Formats structured FirestoreErrorInfo JSON or raw Firebase errors into a clear,
 * human-readable message that identifies the exact failing operation and path.
 */
export function formatReadableFirestoreError(error: unknown, fallback = 'Firestore operation failed.'): string {
  const rawMessage = error instanceof Error ? error.message : String(error || '');
  if (!rawMessage) return fallback;

  try {
    const parsed = JSON.parse(rawMessage) as {
      error?: string;
      operationType?: string;
      path?: string | null;
      authInfo?: { userId?: string | null; emailVerified?: boolean | null };
    };
    if (parsed && typeof parsed === 'object' && typeof parsed.error === 'string') {
      const pathPart = parsed.path ? ` at "${parsed.path}"` : '';
      const opPart = parsed.operationType ? `${parsed.operationType.toUpperCase()}` : 'WRITE';
      const isPermDenied =
        parsed.error.toLowerCase().includes('missing or insufficient permissions') ||
        parsed.error.toLowerCase().includes('permission-denied');
      if (isPermDenied) {
        if (!parsed.authInfo?.userId) {
          return `Permission denied (${opPart}${pathPart}): Please sign in with your verified DCPL Administrator account.`;
        }
        if (parsed.authInfo?.emailVerified === false) {
          return `Permission denied (${opPart}${pathPart}): Your signed-in email is not verified. Sign in via Google with an authorized admin account.`;
        }
        return `Permission denied (${opPart}${pathPart}): ${parsed.error}. Verify you are signed in as an authorized DCPL Administrator and that all record fields satisfy schema validation.`;
      }
      return `${opPart}${pathPart} failed: ${parsed.error}`;
    }
  } catch {
    // Not structured JSON; return cleaned plain message
  }

  return rawMessage;
}
