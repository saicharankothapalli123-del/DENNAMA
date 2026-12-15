import type {
  ChampionRecord,
  DuoMatch,
  DuoTeam,
  ManualPlayerStat,
  Match,
  Player,
  PlayerCareerProfile,
  PlayerMatchHistoryRow,
  PlayerPerformance,
  PlayerRankingCategory,
  PlayerRankingRow,
  PlayerRankingScope,
  PlayerRole,
  PlayerSeasonCareerRow,
  PlayerStatus,
  PlayerStatusHistoryEntry,
  Season,
  SeasonAward,
  Team,
} from '../types/cricket';

const ALLOWED_STATUSES: PlayerStatus[] = ['Active', 'Retired', 'Left DCPL', 'Inactive', 'Suspended'];
function safeStatus(val?: unknown): PlayerStatus {
  return typeof val === 'string' && (ALLOWED_STATUSES as string[]).includes(val)
    ? (val as PlayerStatus)
    : 'Active';
}

/**
 * Produces a deterministic, URL-safe canonical career ID from a player's name
 * so the same DCPL player across Season 1, Season 2, Normal DCPL, and Duo Championship
 * resolves to a single unified career profile without duplicates or stat mixing.
 */
export function normalizePlayerKey(name: string): string {
  const cleaned = (name || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return cleaned;
}

export function formatDisplayPlayerId(careerId: string, primaryPlayerDocId?: string): string {
  if (primaryPlayerDocId && primaryPlayerDocId.trim()) {
    return primaryPlayerDocId.toUpperCase();
  }
  const slug = (careerId || 'PLAYER').replace(/[^a-zA-Z0-9]+/g, '').toUpperCase().slice(0, 10);
  return `DCPL-${slug || 'PLAYER'}`;
}

export function extractSeasonNumber(season: Season, chronologicalIndex: number): number {
  const match = season.name.match(/(?:season|s)\s*#?\s*(\d+)/i);
  if (match) {
    const parsed = Number(match[1]);
    if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 200) {
      return parsed;
    }
  }
  return chronologicalIndex + 1;
}

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

function computeRatingPoints(input: {
  runs: number;
  wickets: number;
  wins: number;
  matches: number;
  winPercentage: number;
  potmAwards: number;
  championships: number;
}): number {
  if (input.matches === 0 && input.runs === 0 && input.wickets === 0) return 0;
  return Math.round(
    input.runs * 1 +
      input.wickets * 22 +
      input.wins * 15 +
      input.potmAwards * 25 +
      input.championships * 40 +
      (input.matches > 0 ? input.winPercentage * 0.5 : 0),
  );
}

function isBetterBowling(w: number, r: number, bestW: number, bestR: number): boolean {
  if (w > bestW) return true;
  if (w === bestW && w > 0 && r < bestR) return true;
  return false;
}

function assignCompetitionRanks<T>(
  items: T[],
  getPrimaryMetric: (item: T) => number,
): Array<{ item: T; rank: number; isTied: boolean }> {
  const result: Array<{ item: T; rank: number; isTied: boolean }> = [];
  for (let i = 0; i < items.length; i += 1) {
    const metric = getPrimaryMetric(items[i]);
    let rank = i + 1;
    if (i > 0 && getPrimaryMetric(items[i - 1]) === metric) {
      rank = result[i - 1].rank;
    }
    result.push({ item: items[i], rank, isTied: false });
  }
  const counts = new Map<number, number>();
  for (const row of result) {
    counts.set(row.rank, (counts.get(row.rank) || 0) + 1);
  }
  for (const row of result) {
    row.isTied = (counts.get(row.rank) || 0) > 1;
  }
  return result;
}

export interface CareerEngineInput {
  seasons: Season[];
  teams: Team[];
  duoTeams: DuoTeam[];
  players: Player[];
  matches: Match[];
  duoMatches: DuoMatch[];
  performances: PlayerPerformance[];
  manualPlayerStats?: ManualPlayerStat[];
  seasonAwards: SeasonAward[];
  champions: ChampionRecord[];
  activeSeasonId?: string;
}

interface InternalPlayerBucket {
  careerId: string;
  name: string;
  primaryPlayerDocId?: string;
  role: PlayerRole;
  battingStyle?: string;
  bowlingStyle?: string;
  jerseyNumber?: number;
  bio?: string;
  manualHatTricks: number;
  registeredSources: Set<'players' | 'teams' | 'duoTeams'>;
  playerDocIds: Set<string>;
  seasonTeamMap: Map<string, { teamId?: string; teamName: string; seasonOrder: number }>;
  matchHistory: PlayerMatchHistoryRow[];
  seenMatchKeys: Set<string>;
  potmMatchIds: Set<string>;
  championshipKeys: Set<string>;
  seasonChampionshipIds: Set<string>;
  status: PlayerStatus;
  statusExplicit: boolean;
  statusUpdatedAt?: string;
  statusReason?: string;
  statusHistory: PlayerStatusHistoryEntry[];
}

/**
 * Computes complete, deduplicated career profiles for every registered real DCPL player
 * from actual Firebase records. Strictly excludes isDemo records and NEVER fabricates
 * individual runs/wickets from team totals.
 */
export function buildPlayerCareerProfiles(input: CareerEngineInput): PlayerCareerProfile[] {
  const realSeasons = input.seasons.filter((s) => s.isDemo !== true);
  const realTeams = input.teams.filter((t) => t.isDemo !== true);
  const realDuoTeams = input.duoTeams.filter((t) => t.isDemo !== true);
  const realPlayers = input.players.filter((p) => p.isDemo !== true);
  const realMatches = input.matches.filter((m) => m.isDemo !== true);
  const realDuoMatches = input.duoMatches.filter((m) => m.isDemo !== true);
  const realPerformances = input.performances.filter((pf) => pf.isDemo !== true);
  const realManualStats = (input.manualPlayerStats ?? []).filter((ms) => ms.isDemo !== true);
  const realAwards = input.seasonAwards.filter((a) => a.isDemo !== true && a.published);
  const realChampions = input.champions.filter((c) => c.isDemo !== true && c.confirmed && c.published);

  // Order seasons chronologically (oldest -> newest) so Season 1, Season 2, ... stay stable
  const chronoSeasons = [...realSeasons].sort((a, b) => {
    if (a.year !== b.year) return a.year - b.year;
    return (a.startDate || a.id).localeCompare(b.startDate || b.id);
  });

  const seasonMeta = new Map<string, { season: Season; seasonNumber: number; order: number }>();
  chronoSeasons.forEach((season, idx) => {
    seasonMeta.set(season.id, {
      season,
      seasonNumber: extractSeasonNumber(season, idx),
      order: idx,
    });
  });

  const activeSeason =
    realSeasons.find((s) => s.id === input.activeSeasonId) ||
    [...chronoSeasons].reverse().find((s) => s.status === 'active') ||
    chronoSeasons[chronoSeasons.length - 1];

  const teamById = new Map(realTeams.map((t) => [t.id, t]));
  const duoTeamById = new Map(realDuoTeams.map((t) => [t.id, t]));

  const buckets = new Map<string, InternalPlayerBucket>();
  const playerDocToCareerId = new Map<string, string>();

  const ensureBucket = (
    rawName: string,
    explicitCareerId?: string,
    source?: 'players' | 'teams' | 'duoTeams',
  ): InternalPlayerBucket | null => {
    const cleanName = (rawName || '').trim();
    if (cleanName.length < 2) return null;
    const careerId = (explicitCareerId || '').trim() || normalizePlayerKey(cleanName);
    if (!careerId) return null;

    let bucket = buckets.get(careerId);
    if (!bucket) {
      bucket = {
        careerId,
        name: cleanName,
        role: 'all-rounder',
        manualHatTricks: 0,
        registeredSources: new Set(),
        playerDocIds: new Set(),
        seasonTeamMap: new Map(),
        matchHistory: [],
        seenMatchKeys: new Set(),
        potmMatchIds: new Set(),
        championshipKeys: new Set(),
        seasonChampionshipIds: new Set(),
        status: 'Active',
        statusExplicit: false,
        statusHistory: [],
      };
      buckets.set(careerId, bucket);
    }
    if (source) bucket.registeredSources.add(source);
    return bucket;
  };

  const registerSeasonTeam = (
    bucket: InternalPlayerBucket,
    seasonId: string,
    teamName: string,
    teamId?: string,
  ) => {
    const meta = seasonMeta.get(seasonId);
    const order = meta ? meta.order : -1;
    const existing = bucket.seasonTeamMap.get(seasonId);
    if (!existing || !existing.teamId) {
      bucket.seasonTeamMap.set(seasonId, { teamId, teamName, seasonOrder: order });
    }
  };

  // 1. Register players from `players` collection (highest fidelity metadata)
  const sortedPlayers = [...realPlayers].sort((a, b) => {
    const ao = seasonMeta.get(a.seasonId)?.order ?? -1;
    const bo = seasonMeta.get(b.seasonId)?.order ?? -1;
    return bo - ao; // newest season first so latest role/team wins for profile header
  });

  for (const p of sortedPlayers) {
    const bucket = ensureBucket(p.name, p.careerId, 'players');
    if (!bucket) continue;
    playerDocToCareerId.set(p.id, bucket.careerId);
    bucket.playerDocIds.add(p.id);

    if (!bucket.primaryPlayerDocId) {
      bucket.primaryPlayerDocId = p.id;
      bucket.name = p.name.trim();
      bucket.role = p.role;
      bucket.battingStyle = p.battingStyle;
      bucket.bowlingStyle = p.bowlingStyle;
      bucket.jerseyNumber = p.jerseyNumber;
      bucket.bio = p.bio;
    } else {
      if (!bucket.battingStyle && p.battingStyle) bucket.battingStyle = p.battingStyle;
      if (!bucket.bowlingStyle && p.bowlingStyle) bucket.bowlingStyle = p.bowlingStyle;
      if (!bucket.jerseyNumber && p.jerseyNumber) bucket.jerseyNumber = p.jerseyNumber;
      if (!bucket.bio && p.bio) bucket.bio = p.bio;
    }
    if (typeof p.hatTricks === 'number' && p.hatTricks > 0) {
      bucket.manualHatTricks += p.hatTricks;
    }

    if (!bucket.statusExplicit && p.status) {
      bucket.status = safeStatus(p.status);
      bucket.statusExplicit = true;
      bucket.statusUpdatedAt = p.statusUpdatedAt;
      bucket.statusReason = p.statusReason;
    } else if (p.status && p.statusUpdatedAt && (!bucket.statusUpdatedAt || p.statusUpdatedAt > bucket.statusUpdatedAt)) {
      bucket.status = safeStatus(p.status);
      bucket.statusUpdatedAt = p.statusUpdatedAt;
      bucket.statusReason = p.statusReason;
    }
    if (Array.isArray(p.statusHistory) && p.statusHistory.length > 0) {
      for (const entry of p.statusHistory) {
        if (!entry || !entry.changedAt) continue;
        const already = bucket.statusHistory.some(
          (e) => e.status === entry.status && e.changedAt === entry.changedAt && (e.reason || '') === (entry.reason || ''),
        );
        if (!already) {
          bucket.statusHistory.push({
            status: safeStatus(entry.status),
            changedAt: entry.changedAt,
            reason: entry.reason,
            changedBy: entry.changedBy,
          });
        }
      }
    }

    const team = teamById.get(p.teamId);
    registerSeasonTeam(bucket, p.seasonId, team?.name || 'DCPL Squad', p.teamId);
  }

  // 2. Register players from Normal DCPL teams (1 Team = 1 Player via captainName)
  for (const t of realTeams) {
    if (!t.captainName || t.captainName.trim().length < 2) continue;
    const bucket = ensureBucket(t.captainName, undefined, 'teams');
    if (!bucket) continue;
    registerSeasonTeam(bucket, t.seasonId, t.name, t.id);
  }

  // 3. Register players from Duo Championship teams (player1Name & player2Name)
  for (const dt of realDuoTeams) {
    for (const pname of [dt.player1Name, dt.player2Name]) {
      if (!pname || pname.trim().length < 2) continue;
      const bucket = ensureBucket(pname, undefined, 'duoTeams');
      if (!bucket) continue;
      registerSeasonTeam(bucket, dt.seasonId, dt.name, dt.id);
    }
  }

  // 3b. Index ManualPlayerStats by canonical careerId & seasonId, ensuring referenced players exist
  const manualStatsByCareer = new Map<string, ManualPlayerStat[]>();
  for (const ms of realManualStats) {
    const cid = normalizePlayerKey(ms.careerId || ms.playerName);
    if (!cid) continue;
    const bucket = ensureBucket(ms.playerName, cid, 'players');
    if (bucket && ms.seasonId !== 'career_total' && ms.teamName) {
      registerSeasonTeam(bucket, ms.seasonId, ms.teamName);
    }
    const list = manualStatsByCareer.get(cid) || [];
    list.push(ms);
    manualStatsByCareer.set(cid, list);
  }

  // Index performances by (matchId, careerId)
  const perfByMatchAndCareer = new Map<string, PlayerPerformance>();
  const perfsByMatch = new Map<string, Array<{ careerId: string; perf: PlayerPerformance }>>();
  for (const pf of realPerformances) {
    const careerId =
      playerDocToCareerId.get(pf.playerId) ||
      (buckets.has(pf.playerId) ? pf.playerId : normalizePlayerKey(pf.playerId));
    if (!careerId || !buckets.has(careerId)) continue;
    const key = `${pf.matchId}__${careerId}`;
    perfByMatchAndCareer.set(key, pf);
    const list = perfsByMatch.get(pf.matchId) || [];
    list.push({ careerId, perf: pf });
    perfsByMatch.set(pf.matchId, list);
  }

  // 4. Attribute completed Normal DCPL matches
  for (const m of realMatches) {
    if (m.status !== 'completed') continue;
    const teamA = teamById.get(m.teamAId);
    const teamB = teamById.get(m.teamBId);
    const sMeta = seasonMeta.get(m.seasonId);
    const seasonName = sMeta?.season.name || m.seasonId;
    const seasonYear = sMeta?.season.year || new Date(m.scheduledAt).getFullYear() || 2026;

    const matchPerfs = perfsByMatch.get(m.id) || [];
    const participants: Array<{ careerId: string; teamId: string; perf?: PlayerPerformance }> = [];
    const seenInMatch = new Set<string>();

    // First include every player with a recorded scorecard performance in this match
    for (const item of matchPerfs) {
      if (seenInMatch.has(item.careerId)) continue;
      seenInMatch.add(item.careerId);
      participants.push({
        careerId: item.careerId,
        teamId: item.perf.teamId,
        perf: item.perf,
      });
    }

    // For 1-player Normal DCPL teams without explicit performance docs, attribute via captainName
    for (const team of [teamA, teamB]) {
      if (!team?.captainName) continue;
      const cid = normalizePlayerKey(team.captainName);
      if (!cid || seenInMatch.has(cid) || !buckets.has(cid)) continue;
      // Only auto-attribute captain if no other performances were already logged for this team in this match
      const teamHasPerf = participants.some((p) => p.teamId === team.id);
      if (!teamHasPerf) {
        seenInMatch.add(cid);
        participants.push({ careerId: cid, teamId: team.id });
      }
    }

    for (const part of participants) {
      const bucket = buckets.get(part.careerId);
      if (!bucket) continue;
      const matchKey = `normal:${m.id}`;
      if (bucket.seenMatchKeys.has(matchKey)) continue;
      bucket.seenMatchKeys.add(matchKey);

      const isTeamA = part.teamId === m.teamAId;
      const myTeam = isTeamA ? teamA : teamB;
      const oppTeam = isTeamA ? teamB : teamA;
      let result: 'W' | 'L' | 'T' | 'NR' = 'NR';
      if (m.winnerTeamId) {
        result = m.winnerTeamId === part.teamId ? 'W' : 'L';
      } else if (m.resultSummary?.toLowerCase().includes('tie')) {
        result = 'T';
      }

      const isPotm = Boolean(
        part.perf?.playerOfTheMatch ||
          (m.manOfTheMatchId &&
            (m.manOfTheMatchId === bucket.careerId || bucket.playerDocIds.has(m.manOfTheMatchId))),
      );
      if (isPotm) {
        bucket.potmMatchIds.add(matchKey);
      }

      bucket.matchHistory.push({
        matchId: m.id,
        competition: 'normal',
        seasonId: m.seasonId,
        seasonName,
        seasonYear,
        matchNumber: m.matchNumber,
        stage: m.stage,
        scheduledAt: m.scheduledAt,
        venue: m.venue,
        teamName: myTeam?.name || 'DCPL Team',
        opponentName: oppTeam?.name || 'Opponent',
        result,
        resultSummary: m.resultSummary || (result === 'W' ? 'Won' : result === 'L' ? 'Lost' : 'Completed'),
        hasIndividualScorecard: Boolean(part.perf),
        runs: part.perf ? Number(part.perf.runs) : null,
        ballsFaced: part.perf ? Number(part.perf.ballsFaced) : null,
        dismissal: part.perf?.dismissal || '',
        wickets: part.perf ? Number(part.perf.wickets) : null,
        runsConceded: part.perf ? Number(part.perf.runsConceded) : null,
        oversBowled: part.perf ? Number(part.perf.oversBowled) : null,
        hatTricks: Number(part.perf?.hatTricks || 0),
        playerOfTheMatch: isPotm,
      });
    }
  }

  // 5. Attribute completed Duo Championship matches strictly to the playing player in each slot
  for (const dm of realDuoMatches) {
    if (dm.status !== 'completed') continue;
    const teamA = duoTeamById.get(dm.duoTeamAId);
    const teamB = duoTeamById.get(dm.duoTeamBId);
    const sMeta = seasonMeta.get(dm.seasonId);
    const seasonName = sMeta?.season.name || dm.seasonId;
    const seasonYear = sMeta?.season.year || new Date(dm.scheduledAt).getFullYear() || 2026;

    const duoParticipants = [
      {
        name: dm.teamAPlayerName,
        teamId: dm.duoTeamAId,
        teamName: teamA?.name || 'Duo Team A',
        oppName: teamB?.name || 'Duo Team B',
      },
      {
        name: dm.teamBPlayerName,
        teamId: dm.duoTeamBId,
        teamName: teamB?.name || 'Duo Team B',
        oppName: teamA?.name || 'Duo Team A',
      },
    ];

    for (const part of duoParticipants) {
      const cid = normalizePlayerKey(part.name);
      if (!cid) continue;
      const bucket = buckets.get(cid);
      if (!bucket) continue;
      const matchKey = `duo:${dm.id}`;
      if (bucket.seenMatchKeys.has(matchKey)) continue;
      bucket.seenMatchKeys.add(matchKey);

      const perf = perfByMatchAndCareer.get(`${dm.id}__${cid}`);
      let result: 'W' | 'L' | 'T' | 'NR' = 'NR';
      if (dm.winnerTeamId) {
        result = dm.winnerTeamId === part.teamId ? 'W' : 'L';
      } else if (dm.resultSummary?.toLowerCase().includes('tie')) {
        result = 'T';
      }

      const isPotm = Boolean(perf?.playerOfTheMatch);
      if (isPotm) {
        bucket.potmMatchIds.add(matchKey);
      }

      bucket.matchHistory.push({
        matchId: dm.id,
        competition: 'duo',
        seasonId: dm.seasonId,
        seasonName,
        seasonYear,
        matchNumber: dm.matchNumber,
        stage: dm.stage,
        scheduledAt: dm.scheduledAt,
        venue: dm.venue,
        teamName: part.teamName,
        opponentName: part.oppName,
        result,
        resultSummary: dm.resultSummary || (result === 'W' ? 'Won' : result === 'L' ? 'Lost' : 'Completed'),
        hasIndividualScorecard: Boolean(perf),
        runs: perf ? Number(perf.runs) : null,
        ballsFaced: perf ? Number(perf.ballsFaced) : null,
        dismissal: perf?.dismissal || '',
        wickets: perf ? Number(perf.wickets) : null,
        runsConceded: perf ? Number(perf.runsConceded) : null,
        oversBowled: perf ? Number(perf.oversBowled) : null,
        hatTricks: Number(perf?.hatTricks || 0),
        playerOfTheMatch: isPotm,
      });
    }
  }

  // 6. Attribute Championships Won (from explicit ChampionRecords + legacy Season.championTeamId, deduplicated)
  const explicitNormalChampionSeasons = new Set<string>();
  for (const ch of realChampions) {
    if (ch.competition === 'normal') {
      explicitNormalChampionSeasons.add(ch.seasonId);
    }
    const champKey = `${ch.seasonId}:${ch.competition}`;
    const playerKeys = new Set(ch.championPlayers.map((n) => normalizePlayerKey(n)).filter(Boolean));
    for (const bucket of buckets.values()) {
      const playedForChampTeam = bucket.seasonTeamMap.get(ch.seasonId)?.teamId === ch.championTeamId;
      if (playerKeys.has(bucket.careerId) || (playerKeys.size === 0 && playedForChampTeam)) {
        bucket.championshipKeys.add(champKey);
        bucket.seasonChampionshipIds.add(ch.seasonId);
      }
    }
  }

  for (const s of realSeasons) {
    if (!s.championTeamId || explicitNormalChampionSeasons.has(s.id)) continue;
    const champKey = `${s.id}:normal`;
    const champTeam = teamById.get(s.championTeamId);
    const captainKey = champTeam?.captainName ? normalizePlayerKey(champTeam.captainName) : '';
    for (const bucket of buckets.values()) {
      const playedForChampTeam = bucket.seasonTeamMap.get(s.id)?.teamId === s.championTeamId;
      if (playedForChampTeam || (captainKey && bucket.careerId === captainKey)) {
        bucket.championshipKeys.add(champKey);
        bucket.seasonChampionshipIds.add(s.id);
      }
    }
  }

  // 7. Build per-season breakdown for each player
  const profiles: PlayerCareerProfile[] = [];

  for (const bucket of buckets.values()) {
    const playerManualList = manualStatsByCareer.get(bucket.careerId) || [];
    const manualBySeason = new Map<string, ManualPlayerStat>();
    let careerTotalManual: ManualPlayerStat | undefined;
    for (const ms of playerManualList) {
      if (ms.seasonId === 'career_total') {
        careerTotalManual = ms;
      } else {
        manualBySeason.set(ms.seasonId, ms);
      }
    }

    const seasonIds = new Set<string>([
      ...bucket.seasonTeamMap.keys(),
      ...bucket.matchHistory.map((m) => m.seasonId),
      ...manualBySeason.keys(),
    ]);

    const seasonRows: PlayerSeasonCareerRow[] = [];

    for (const sid of seasonIds) {
      const meta = seasonMeta.get(sid);
      const manualRow = manualBySeason.get(sid);
      const useManualOverride = Boolean(manualRow && manualRow.overrideAutoCalc !== false);

      const sMatches = bucket.matchHistory.filter((m) => m.seasonId === sid);
      let matchesCount = sMatches.length;
      let wins = sMatches.filter((m) => m.result === 'W').length;
      let losses = sMatches.filter((m) => m.result === 'L').length;

      let runs = 0;
      let wickets = 0;
      let highestScore = 0;
      let highestScoreNotOut = false;
      let bestBowlingWickets = 0;
      let bestBowlingRuns = 9999;
      let potm = 0;
      let hatTricks = 0;
      let perfCount = 0;
      let fifties = 0;
      let hundreds = 0;
      let catches = 0;

      for (const m of sMatches) {
        if (m.playerOfTheMatch) potm += 1;
        if (m.hasIndividualScorecard) {
          perfCount += 1;
          const r = m.runs ?? 0;
          const w = m.wickets ?? 0;
          const rc = m.runsConceded ?? 0;
          runs += r;
          wickets += w;
          hatTricks += m.hatTricks;
          if (r >= 100) hundreds += 1;
          else if (r >= 50) fifties += 1;
          const isNo = m.dismissal.toLowerCase().includes('not out');
          if (r > highestScore || (r === highestScore && r > 0 && isNo && !highestScoreNotOut)) {
            highestScore = r;
            highestScoreNotOut = isNo;
          }
          if (isBetterBowling(w, rc, bestBowlingWickets, bestBowlingRuns)) {
            bestBowlingWickets = w;
            bestBowlingRuns = rc;
          }
        }
      }

      if (useManualOverride && manualRow) {
        matchesCount = Number(manualRow.matchesPlayed || 0);
        wins = Number(manualRow.matchesWon || 0);
        losses = Number(manualRow.matchesLost || 0);
        runs = Number(manualRow.runs || 0);
        wickets = Number(manualRow.wickets || 0);
        highestScore = Number(manualRow.highestScore || 0);
        highestScoreNotOut = Boolean(manualRow.highestScoreNotOut);
        bestBowlingWickets = Number(manualRow.bestBowlingWickets || 0);
        bestBowlingRuns = bestBowlingWickets > 0 ? Number(manualRow.bestBowlingRuns || 0) : 9999;
        potm = Number(manualRow.playerOfTheMatchAwards || 0);
        hatTricks = Number(manualRow.hatTricks || 0);
        fifties = Number(manualRow.fifties || 0);
        hundreds = Number(manualRow.hundreds || 0);
        catches = Number(manualRow.catches || 0);
        perfCount = Math.max(perfCount, matchesCount);
      } else if (manualRow) {
        fifties = Math.max(fifties, Number(manualRow.fifties || 0));
        hundreds = Math.max(hundreds, Number(manualRow.hundreds || 0));
        catches = Math.max(catches, Number(manualRow.catches || 0));
      }

      const decided = wins + losses;
      const winPct = decided > 0 ? round1((wins / decided) * 100) : 0;

      const teamEntry = bucket.seasonTeamMap.get(sid);
      const teamName = manualRow?.teamName || teamEntry?.teamName || sMatches[0]?.teamName || 'DCPL Player';
      const champWon = bucket.seasonChampionshipIds.has(sid);
      const computedRating = computeRatingPoints({
        runs,
        wickets,
        wins,
        matches: matchesCount,
        winPercentage: winPct,
        potmAwards: potm,
        championships: champWon ? 1 : 0,
      });
      const ratingPoints =
        useManualOverride && typeof manualRow?.manualRatingOverride === 'number'
          ? manualRow.manualRatingOverride
          : computedRating;

      seasonRows.push({
        seasonId: sid,
        seasonName: meta?.season.name || manualRow?.seasonName || sid,
        seasonNumber: meta?.seasonNumber ?? 1,
        year: meta?.season.year ?? new Date().getFullYear(),
        status: meta?.season.status ?? 'active',
        teamName,
        matches: matchesCount,
        wins,
        losses,
        winPercentage: winPct,
        runs,
        wickets,
        highestScore,
        highestScoreNotOut,
        bestBowlingWickets,
        bestBowlingRuns: bestBowlingWickets > 0 ? bestBowlingRuns : 0,
        bestBowlingLabel: bestBowlingWickets > 0 ? `${bestBowlingWickets}/${bestBowlingRuns}` : '—',
        averageRunsPerMatch: matchesCount > 0 ? round2(runs / matchesCount) : 0,
        averageWicketsPerMatch: matchesCount > 0 ? round2(wickets / matchesCount) : 0,
        playerOfMatchAwards: potm,
        hatTricks,
        championshipWon: champWon,
        seasonRanking: null,
        ratingPoints,
        performanceRecordsCount: perfCount,
        missingPerformanceMatches: useManualOverride ? 0 : Math.max(0, matchesCount - perfCount),
        hasManualStats: Boolean(manualRow),
        battingAverage: manualRow?.battingAverage,
        strikeRate: manualRow?.strikeRate,
        bowlingAverage: manualRow?.bowlingAverage,
        economyRate: manualRow?.economyRate,
        fifties,
        hundreds,
        catches,
        manualNotes: manualRow?.notes,
      });
    }

    // Sort season history newest first
    seasonRows.sort((a, b) => {
      if (b.seasonNumber !== a.seasonNumber) return b.seasonNumber - a.seasonNumber;
      return b.year - a.year;
    });

    // Sort match history newest first
    bucket.matchHistory.sort((a, b) => {
      const tDiff = new Date(b.scheduledAt).getTime() - new Date(a.scheduledAt).getTime();
      if (Number.isFinite(tDiff) && tDiff !== 0) return tDiff;
      return b.matchNumber - a.matchNumber;
    });

    // Roll up career totals across all seasons (seamlessly integrating season-level manual stats!)
    let matchesPlayed = seasonRows.reduce((s, r) => s + r.matches, 0);
    let wins = seasonRows.reduce((s, r) => s + r.wins, 0);
    let losses = seasonRows.reduce((s, r) => s + r.losses, 0);
    let runsScored = seasonRows.reduce((s, r) => s + r.runs, 0);
    let wicketsTaken = seasonRows.reduce((s, r) => s + r.wickets, 0);
    let highestScore = 0;
    let highestScoreNotOut = false;
    let bestBowlingWickets = 0;
    let bestBowlingRuns = 9999;
    let perfRecordsCount = seasonRows.reduce((s, r) => s + r.performanceRecordsCount, 0);
    let seasonHatTricks = seasonRows.reduce((s, r) => s + r.hatTricks, 0);
    let potmTotal = seasonRows.reduce((s, r) => s + r.playerOfMatchAwards, 0);
    let fiftiesTotal = seasonRows.reduce((s, r) => s + (r.fifties || 0), 0);
    let hundredsTotal = seasonRows.reduce((s, r) => s + (r.hundreds || 0), 0);
    let catchesTotal = seasonRows.reduce((s, r) => s + (r.catches || 0), 0);

    for (const sr of seasonRows) {
      if (
        sr.highestScore > highestScore ||
        (sr.highestScore === highestScore && sr.highestScore > 0 && sr.highestScoreNotOut && !highestScoreNotOut)
      ) {
        highestScore = sr.highestScore;
        highestScoreNotOut = sr.highestScoreNotOut;
      }
      if (sr.bestBowlingWickets > 0 && isBetterBowling(sr.bestBowlingWickets, sr.bestBowlingRuns, bestBowlingWickets, bestBowlingRuns)) {
        bestBowlingWickets = sr.bestBowlingWickets;
        bestBowlingRuns = sr.bestBowlingRuns;
      }
    }

    let battingAverage: number | undefined = seasonRows.find((r) => typeof r.battingAverage === 'number')?.battingAverage;
    let strikeRate: number | undefined = seasonRows.find((r) => typeof r.strikeRate === 'number')?.strikeRate;
    let bowlingAverage: number | undefined = seasonRows.find((r) => typeof r.bowlingAverage === 'number')?.bowlingAverage;
    let economyRate: number | undefined = seasonRows.find((r) => typeof r.economyRate === 'number')?.economyRate;
    let manualNotes: string | undefined = seasonRows.find((r) => r.manualNotes)?.manualNotes;
    let manualRankOverride: number | undefined = playerManualList.find((m) => typeof m.manualRankOverride === 'number')?.manualRankOverride;
    let manualRatingOverride: number | undefined = playerManualList.find((m) => typeof m.manualRatingOverride === 'number')?.manualRatingOverride;
    const hasManualStats = playerManualList.length > 0;

    let totalHatTricks = seasonHatTricks + bucket.manualHatTricks;

    // If an explicit 'career_total' manual override exists, apply it cleanly without ever letting auto-calc overwrite it
    if (careerTotalManual && careerTotalManual.overrideAutoCalc !== false) {
      matchesPlayed = Number(careerTotalManual.matchesPlayed || 0);
      wins = Number(careerTotalManual.matchesWon || 0);
      losses = Number(careerTotalManual.matchesLost || 0);
      runsScored = Number(careerTotalManual.runs || 0);
      wicketsTaken = Number(careerTotalManual.wickets || 0);
      highestScore = Number(careerTotalManual.highestScore || 0);
      highestScoreNotOut = Boolean(careerTotalManual.highestScoreNotOut);
      bestBowlingWickets = Number(careerTotalManual.bestBowlingWickets || 0);
      bestBowlingRuns = bestBowlingWickets > 0 ? Number(careerTotalManual.bestBowlingRuns || 0) : 9999;
      potmTotal = Number(careerTotalManual.playerOfTheMatchAwards || 0);
      totalHatTricks = Number(careerTotalManual.hatTricks || 0);
      fiftiesTotal = Number(careerTotalManual.fifties || 0);
      hundredsTotal = Number(careerTotalManual.hundreds || 0);
      catchesTotal = Number(careerTotalManual.catches || 0);
      perfRecordsCount = Math.max(perfRecordsCount, matchesPlayed);
      if (typeof careerTotalManual.battingAverage === 'number') battingAverage = careerTotalManual.battingAverage;
      if (typeof careerTotalManual.strikeRate === 'number') strikeRate = careerTotalManual.strikeRate;
      if (typeof careerTotalManual.bowlingAverage === 'number') bowlingAverage = careerTotalManual.bowlingAverage;
      if (typeof careerTotalManual.economyRate === 'number') economyRate = careerTotalManual.economyRate;
      if (careerTotalManual.notes) manualNotes = careerTotalManual.notes;
      if (typeof careerTotalManual.manualRankOverride === 'number') manualRankOverride = careerTotalManual.manualRankOverride;
      if (typeof careerTotalManual.manualRatingOverride === 'number') manualRatingOverride = careerTotalManual.manualRatingOverride;
    }

    const decided = wins + losses;
    const winPercentage = decided > 0 ? round1((wins / decided) * 100) : 0;

    const playerAwards = realAwards.filter(
      (a) => a.careerId === bucket.careerId || normalizePlayerKey(a.playerName) === bucket.careerId,
    );

    const championshipsWon = bucket.championshipKeys.size;

    // Career Records
    const topRunsSeason = [...seasonRows].filter((s) => s.runs > 0).sort((a, b) => b.runs - a.runs)[0];
    const topWicketsSeason = [...seasonRows].filter((s) => s.wickets > 0).sort((a, b) => b.wickets - a.wickets)[0];
    const topWinsSeason = [...seasonRows].filter((s) => s.wins > 0).sort((a, b) => b.wins - a.wins)[0];
    const bestSeason = [...seasonRows]
      .filter((s) => s.ratingPoints > 0)
      .sort((a, b) => b.ratingPoints - a.ratingPoints)[0];

    const latestSeasonEntry =
      (activeSeason && bucket.seasonTeamMap.get(activeSeason.id)) ||
      [...bucket.seasonTeamMap.values()].sort((a, b) => b.seasonOrder - a.seasonOrder)[0];

    const latestSeasonRow =
      (activeSeason && seasonRows.find((r) => r.seasonId === activeSeason.id)) || seasonRows[0];

    const computedOverallRating = computeRatingPoints({
      runs: runsScored,
      wickets: wicketsTaken,
      wins,
      matches: matchesPlayed,
      winPercentage,
      potmAwards: potmTotal,
      championships: championshipsWon,
    });
    const overallRatingPoints =
      typeof manualRatingOverride === 'number' ? manualRatingOverride : computedOverallRating;

    const showHighestScore = perfRecordsCount > 0 || hasManualStats;

    profiles.push({
      careerId: bucket.careerId,
      displayPlayerId: formatDisplayPlayerId(bucket.careerId, bucket.primaryPlayerDocId),
      primaryPlayerDocId: bucket.primaryPlayerDocId,
      name: bucket.name,
      currentTeamName:
        careerTotalManual?.teamName || latestSeasonEntry?.teamName || latestSeasonRow?.teamName || 'Independent',
      currentTeamId: latestSeasonEntry?.teamId,
      currentSeasonId: activeSeason?.id || latestSeasonRow?.seasonId,
      currentSeasonName: activeSeason?.name || latestSeasonRow?.seasonName || 'Current Season',
      role: bucket.role,
      battingStyle: bucket.battingStyle,
      bowlingStyle: bucket.bowlingStyle,
      jerseyNumber: bucket.jerseyNumber,
      bio: bucket.bio,
      overallRanking: null,
      currentSeasonRanking: null,
      overallRatingPoints,
      matchesPlayed,
      runsScored,
      wicketsTaken,
      wins,
      losses,
      winPercentage,
      averageRunsPerMatch: matchesPlayed > 0 ? round2(runsScored / matchesPlayed) : 0,
      averageWicketsPerMatch: matchesPlayed > 0 ? round2(wicketsTaken / matchesPlayed) : 0,
      highestScore,
      highestScoreNotOut,
      highestScoreLabel:
        showHighestScore && highestScore > 0
          ? `${highestScore}${highestScoreNotOut ? '*' : ''}`
          : showHighestScore
            ? '0'
            : '—',
      bestBowlingWickets,
      bestBowlingRuns: bestBowlingWickets > 0 ? bestBowlingRuns : 0,
      bestBowlingLabel: bestBowlingWickets > 0 ? `${bestBowlingWickets}/${bestBowlingRuns}` : '—',
      seasonsPlayed: seasonRows.length,
      championshipsWon,
      performanceRecordsCount: perfRecordsCount,
      missingPerformanceMatches: hasManualStats ? 0 : Math.max(0, matchesPlayed - perfRecordsCount),
      records: {
        mostRunsInSeason: topRunsSeason
          ? { value: topRunsSeason.runs, seasonName: topRunsSeason.seasonName }
          : null,
        mostWicketsInSeason: topWicketsSeason
          ? { value: topWicketsSeason.wickets, seasonName: topWicketsSeason.seasonName }
          : null,
        mostWinsInSeason: topWinsSeason
          ? { value: topWinsSeason.wins, seasonName: topWinsSeason.seasonName }
          : null,
        bestIndividualSeason: bestSeason
          ? {
              seasonName: bestSeason.seasonName,
              summary: `${bestSeason.matches}M · ${bestSeason.wins}W${bestSeason.runs > 0 ? ` · ${bestSeason.runs}R` : ''}${bestSeason.wickets > 0 ? ` · ${bestSeason.wickets}Wkt` : ''}`,
              ratingPoints: bestSeason.ratingPoints,
            }
          : null,
        playerOfTheMatchAwards: potmTotal,
        playerOfTheSeasonAwards: playerAwards.length,
        hatTricks: totalHatTricks,
      },
      seasonHistory: seasonRows,
      matchHistory: bucket.matchHistory,
      seasonAwards: playerAwards,
      registeredSources: [...bucket.registeredSources],
      status: bucket.status,
      statusUpdatedAt: bucket.statusUpdatedAt,
      statusReason: bucket.statusReason,
      statusHistory: [...bucket.statusHistory].sort((a, b) => b.changedAt.localeCompare(a.changedAt)),
      hasManualStats,
      battingAverage,
      strikeRate,
      bowlingAverage,
      economyRate,
      fifties: fiftiesTotal,
      hundreds: hundredsTotal,
      catches: catchesTotal,
      manualRankOverride,
      manualRatingOverride,
      manualNotes,
    });
  }

  // 8. Compute Overall Rankings (respecting admin manualRankOverride when set, otherwise tied competition ranking)
  const overallEligible = profiles
    .filter((p) => p.overallRatingPoints > 0 || typeof p.manualRankOverride === 'number')
    .sort((a, b) => {
      const aMan = typeof a.manualRankOverride === 'number';
      const bMan = typeof b.manualRankOverride === 'number';
      if (aMan && bMan && a.manualRankOverride !== b.manualRankOverride) {
        return (a.manualRankOverride as number) - (b.manualRankOverride as number);
      }
      if (aMan && !bMan) return -1;
      if (!aMan && bMan) return 1;
      if (b.overallRatingPoints !== a.overallRatingPoints) return b.overallRatingPoints - a.overallRatingPoints;
      if (b.wins !== a.wins) return b.wins - a.wins;
      if (b.runsScored !== a.runsScored) return b.runsScored - a.runsScored;
      return a.name.localeCompare(b.name);
    });
  const overallRanked = assignCompetitionRanks(overallEligible, (p) =>
    typeof p.manualRankOverride === 'number' ? -p.manualRankOverride : p.overallRatingPoints,
  );
  for (const { item, rank } of overallRanked) {
    item.overallRanking = typeof item.manualRankOverride === 'number' ? item.manualRankOverride : rank;
  }

  // 9. Compute per-season rankings across every season so Season History shows actual season rank
  const allSeasonIds = new Set<string>();
  for (const p of profiles) {
    for (const row of p.seasonHistory) allSeasonIds.add(row.seasonId);
  }
  for (const sid of allSeasonIds) {
    const entries: Array<{ profile: PlayerCareerProfile; row: PlayerSeasonCareerRow }> = [];
    for (const p of profiles) {
      const row = p.seasonHistory.find((r) => r.seasonId === sid);
      if (row && row.ratingPoints > 0) {
        entries.push({ profile: p, row });
      }
    }
    entries.sort((a, b) => {
      if (b.row.ratingPoints !== a.row.ratingPoints) return b.row.ratingPoints - a.row.ratingPoints;
      if (b.row.wins !== a.row.wins) return b.row.wins - a.row.wins;
      return a.profile.name.localeCompare(b.profile.name);
    });
    const ranked = assignCompetitionRanks(entries, (e) => e.row.ratingPoints);
    for (const { item, rank } of ranked) {
      item.row.seasonRanking = rank;
      if (activeSeason && sid === activeSeason.id) {
        item.profile.currentSeasonRanking = rank;
      }
    }
  }

  // Final deterministic directory order: ranked players first (rank asc), then unranked alphabetically
  profiles.sort((a, b) => {
    if (a.overallRanking !== null && b.overallRanking !== null) {
      if (a.overallRanking !== b.overallRanking) return a.overallRanking - b.overallRanking;
    } else if (a.overallRanking !== null) {
      return -1;
    } else if (b.overallRanking !== null) {
      return 1;
    }
    return a.name.localeCompare(b.name);
  });

  return profiles;
}

/**
 * Generates ICC-inspired DCPL Player Ranking tables for any category and timeframe scope.
 * Handles tied rankings accurately (1, 1, 3) and NEVER produces fake rankings for zero-activity players.
 */
export function calculatePlayerRankings(
  profiles: PlayerCareerProfile[],
  options: {
    category: PlayerRankingCategory;
    scope: PlayerRankingScope;
    activeSeasonId?: string;
    previousSeasonId?: string; // specific previous seasonId or 'all_previous'
  },
): PlayerRankingRow[] {
  interface Candidate {
    careerId: string;
    displayPlayerId: string;
    playerName: string;
    teamName: string;
    playerStatus: PlayerStatus;
    matches: number;
    runs: number;
    wickets: number;
    wins: number;
    losses: number;
    winPercentage: number;
    averageRunsPerMatch: number;
    averageWicketsPerMatch: number;
    ratingPoints: number;
    manualRankOverride?: number;
  }

  const candidates: Candidate[] = [];

  for (const p of profiles) {
    if (options.scope === 'all_time') {
      candidates.push({
        careerId: p.careerId,
        displayPlayerId: p.displayPlayerId,
        playerName: p.name,
        teamName: p.currentTeamName,
        playerStatus: p.status,
        matches: p.matchesPlayed,
        runs: p.runsScored,
        wickets: p.wicketsTaken,
        wins: p.wins,
        losses: p.losses,
        winPercentage: p.winPercentage,
        averageRunsPerMatch: p.averageRunsPerMatch,
        averageWicketsPerMatch: p.averageWicketsPerMatch,
        ratingPoints: p.overallRatingPoints,
        manualRankOverride: p.manualRankOverride,
      });
    } else if (options.scope === 'current_season') {
      const targetSid = options.activeSeasonId || p.currentSeasonId;
      const row = p.seasonHistory.find((s) => s.seasonId === targetSid);
      if (!row) continue;
      candidates.push({
        careerId: p.careerId,
        displayPlayerId: p.displayPlayerId,
        playerName: p.name,
        teamName: row.teamName,
        playerStatus: p.status,
        matches: row.matches,
        runs: row.runs,
        wickets: row.wickets,
        wins: row.wins,
        losses: row.losses,
        winPercentage: row.winPercentage,
        averageRunsPerMatch: row.averageRunsPerMatch,
        averageWicketsPerMatch: row.averageWicketsPerMatch,
        ratingPoints: row.ratingPoints,
      });
    } else {
      // Previous Seasons scope
      const prevRows =
        options.previousSeasonId && options.previousSeasonId !== 'all_previous'
          ? p.seasonHistory.filter((s) => s.seasonId === options.previousSeasonId)
          : p.seasonHistory.filter((s) => s.seasonId !== options.activeSeasonId);

      if (prevRows.length === 0) continue;
      const matches = prevRows.reduce((s, r) => s + r.matches, 0);
      const runs = prevRows.reduce((s, r) => s + r.runs, 0);
      const wickets = prevRows.reduce((s, r) => s + r.wickets, 0);
      const wins = prevRows.reduce((s, r) => s + r.wins, 0);
      const losses = prevRows.reduce((s, r) => s + r.losses, 0);
      const potm = prevRows.reduce((s, r) => s + r.playerOfMatchAwards, 0);
      const champs = prevRows.reduce((s, r) => s + (r.championshipWon ? 1 : 0), 0);
      const decided = wins + losses;
      const winPct = decided > 0 ? round1((wins / decided) * 100) : 0;
      const ratingPoints = computeRatingPoints({
        runs,
        wickets,
        wins,
        matches,
        winPercentage: winPct,
        potmAwards: potm,
        championships: champs,
      });

      candidates.push({
        careerId: p.careerId,
        displayPlayerId: p.displayPlayerId,
        playerName: p.name,
        teamName: prevRows[0].teamName,
        playerStatus: p.status,
        matches,
        runs,
        wickets,
        wins,
        losses,
        winPercentage: winPct,
        averageRunsPerMatch: matches > 0 ? round2(runs / matches) : 0,
        averageWicketsPerMatch: matches > 0 ? round2(wickets / matches) : 0,
        ratingPoints,
      });
    }
  }

  // Filter strictly to candidates with actual qualifying stats (or explicit manual rank override on overall all-time)
  const qualified = candidates.filter((c) => {
    switch (options.category) {
      case 'overall':
        return c.ratingPoints > 0 || (options.scope === 'all_time' && typeof c.manualRankOverride === 'number');
      case 'runs':
        return c.runs > 0;
      case 'wickets':
        return c.wickets > 0;
      case 'wins':
        return c.wins > 0;
      case 'winPct':
        return c.wins + c.losses > 0;
    }
  });

  const metricOf = (c: Candidate): number => {
    switch (options.category) {
      case 'overall':
        return c.ratingPoints;
      case 'runs':
        return c.runs;
      case 'wickets':
        return c.wickets;
      case 'wins':
        return c.wins;
      case 'winPct':
        return c.winPercentage;
    }
  };

  qualified.sort((a, b) => {
    if (options.category === 'overall' && options.scope === 'all_time') {
      const aMan = typeof a.manualRankOverride === 'number';
      const bMan = typeof b.manualRankOverride === 'number';
      if (aMan && bMan && a.manualRankOverride !== b.manualRankOverride) {
        return (a.manualRankOverride as number) - (b.manualRankOverride as number);
      }
      if (aMan && !bMan) return -1;
      if (!aMan && bMan) return 1;
    }
    const diff = metricOf(b) - metricOf(a);
    if (diff !== 0) return diff;
    if (b.wins !== a.wins) return b.wins - a.wins;
    if (b.matches !== a.matches) return b.matches - a.matches;
    return a.playerName.localeCompare(b.playerName);
  });

  const ranked = assignCompetitionRanks(qualified, metricOf);

  return ranked.map(({ item, rank, isTied }) => {
    let primaryMetricLabel = 'Rating';
    let primaryMetricValue = String(item.ratingPoints);
    if (options.category === 'runs') {
      primaryMetricLabel = 'Runs';
      primaryMetricValue = String(item.runs);
    } else if (options.category === 'wickets') {
      primaryMetricLabel = 'Wickets';
      primaryMetricValue = String(item.wickets);
    } else if (options.category === 'wins') {
      primaryMetricLabel = 'Wins';
      primaryMetricValue = String(item.wins);
    } else if (options.category === 'winPct') {
      primaryMetricLabel = 'Win %';
      primaryMetricValue = `${item.winPercentage.toFixed(1)}%`;
    }

    const finalRank =
      options.category === 'overall' && options.scope === 'all_time' && typeof item.manualRankOverride === 'number'
        ? item.manualRankOverride
        : rank;

    return {
      rank: finalRank,
      isTied: typeof item.manualRankOverride === 'number' && options.category === 'overall' ? false : isTied,
      careerId: item.careerId,
      displayPlayerId: item.displayPlayerId,
      playerName: item.playerName,
      teamName: item.teamName,
      playerStatus: item.playerStatus,
      matches: item.matches,
      runs: item.runs,
      wickets: item.wickets,
      wins: item.wins,
      losses: item.losses,
      winPercentage: item.winPercentage,
      averageRunsPerMatch: item.averageRunsPerMatch,
      averageWicketsPerMatch: item.averageWicketsPerMatch,
      ratingPoints: item.ratingPoints,
      primaryMetricLabel,
      primaryMetricValue,
    };
  });
}

export interface ChampionHistoryViewItem {
  id: string;
  seasonId: string;
  seasonName: string;
  seasonNumber: number;
  year: number;
  competition: 'normal' | 'duo';
  championTeamId: string;
  championTeamName: string;
  championPlayers: string[];
  runnerUpTeamName?: string;
  notes?: string;
  confirmed: boolean;
  published: boolean;
  isLatest: boolean;
  source: 'champions_collection' | 'season_legacy';
}

/**
 * Merges permanent `champions` collection records with legacy `seasons.championTeamId`
 * (without duplicating any season), sorted newest-first with the latest champion highlighted.
 */
export function buildChampionsHistory(input: {
  seasons: Season[];
  teams: Team[];
  duoTeams: DuoTeam[];
  champions: ChampionRecord[];
  includeDrafts?: boolean;
}): ChampionHistoryViewItem[] {
  const realSeasons = input.seasons.filter((s) => s.isDemo !== true);
  const realTeams = input.teams.filter((t) => t.isDemo !== true);
  const realChampions = input.champions.filter(
    (c) => c.isDemo !== true && (input.includeDrafts || (c.confirmed && c.published)),
  );

  const chronoSeasons = [...realSeasons].sort((a, b) => {
    if (a.year !== b.year) return a.year - b.year;
    return (a.startDate || a.id).localeCompare(b.startDate || b.id);
  });
  const seasonNumMap = new Map<string, number>();
  chronoSeasons.forEach((s, i) => seasonNumMap.set(s.id, extractSeasonNumber(s, i)));

  const teamById = new Map(realTeams.map((t) => [t.id, t]));
  const items: ChampionHistoryViewItem[] = [];
  const coveredNormalSeasons = new Set<string>();

  for (const ch of realChampions) {
    if (ch.competition === 'normal') coveredNormalSeasons.add(ch.seasonId);
    items.push({
      id: ch.id,
      seasonId: ch.seasonId,
      seasonName: ch.seasonName,
      seasonNumber: ch.seasonNumber,
      year: ch.year,
      competition: ch.competition,
      championTeamId: ch.championTeamId,
      championTeamName: ch.championTeamName,
      championPlayers: ch.championPlayers,
      runnerUpTeamName: ch.runnerUpTeamName,
      notes: ch.notes,
      confirmed: ch.confirmed,
      published: ch.published,
      isLatest: false,
      source: 'champions_collection',
    });
  }

  for (const s of realSeasons) {
    if (!s.championTeamId || coveredNormalSeasons.has(s.id)) continue;
    const team = teamById.get(s.championTeamId);
    if (!team) continue;
    const runnerUp = s.runnerUpTeamId ? teamById.get(s.runnerUpTeamId) : undefined;
    items.push({
      id: `legacy_${s.id}_normal`,
      seasonId: s.id,
      seasonName: s.name,
      seasonNumber: seasonNumMap.get(s.id) ?? 1,
      year: s.year,
      competition: 'normal',
      championTeamId: team.id,
      championTeamName: team.name,
      championPlayers: team.captainName ? [team.captainName] : [],
      runnerUpTeamName: runnerUp?.name,
      confirmed: true,
      published: true,
      isLatest: false,
      source: 'season_legacy',
    });
  }

  items.sort((a, b) => {
    if (b.seasonNumber !== a.seasonNumber) return b.seasonNumber - a.seasonNumber;
    if (b.year !== a.year) return b.year - a.year;
    if (a.competition !== b.competition) return a.competition === 'normal' ? -1 : 1;
    return a.id.localeCompare(b.id);
  });

  if (items.length > 0) {
    const topSeasonNumber = items[0].seasonNumber;
    const topYear = items[0].year;
    for (const item of items) {
      if (item.seasonNumber === topSeasonNumber && item.year === topYear && item.published && item.confirmed) {
        item.isLatest = true;
      }
    }
  }

  return items;
}

/**
 * Validates Player creation/editing to prevent duplicate player entries in the same season
 * and enforce schema boundaries.
 */
export function validatePlayerRegistration(input: {
  name: string;
  seasonId: string;
  teamId: string;
  existingPlayers: Player[];
  editingPlayerId?: string;
}): { valid: boolean; error?: string } {
  const cleanName = input.name.trim();
  if (cleanName.length < 2 || cleanName.length > 80) {
    return { valid: false, error: 'Player name must be between 2 and 80 characters.' };
  }
  if (!input.seasonId.trim()) {
    return { valid: false, error: 'Please select a valid season.' };
  }
  if (!input.teamId.trim()) {
    return { valid: false, error: 'Please select a valid team.' };
  }
  const key = normalizePlayerKey(cleanName);
  const duplicate = input.existingPlayers.find(
    (p) =>
      p.isDemo !== true &&
      p.id !== input.editingPlayerId &&
      p.seasonId === input.seasonId &&
      normalizePlayerKey(p.name) === key,
  );
  if (duplicate) {
    return {
      valid: false,
      error: `Player "${cleanName}" is already registered in this season. Edit the existing profile instead of creating a duplicate.`,
    };
  }
  return { valid: true };
}

/**
 * Enforces that Player of the Season awards are ONLY granted when genuine season performance
 * data exists (never automatically or for a player with 0 matches/stats).
 */
export function validateSeasonAwardInput(input: {
  seasonId: string;
  playerName: string;
  awardType?: string;
  matchesPlayed: number;
  runs: number;
  wickets: number;
  wins?: number;
  description: string;
  allowManualOverride?: boolean;
}): { valid: boolean; error?: string } {
  if (!input.seasonId.trim()) {
    return { valid: false, error: 'Select a season before publishing an award.' };
  }
  if (input.playerName.trim().length < 2) {
    return { valid: false, error: 'Select a valid registered DCPL player.' };
  }
  if (!input.allowManualOverride) {
    if (input.matchesPlayed < 1) {
      return {
        valid: false,
        error: 'Insufficient performance data: Player must have played at least 1 completed match in this season (or enable Manual Entry Override for historical awards).',
      };
    }
    if (input.runs <= 0 && input.wickets <= 0 && (input.wins ?? 0) <= 0) {
      return {
        valid: false,
        error: 'Insufficient performance data: Player must have recorded runs, wickets, or match wins in this season.',
      };
    }
  }
  if (input.description.trim().length < 3 || input.description.trim().length > 500) {
    return { valid: false, error: 'Award description must be between 3 and 500 characters.' };
  }
  return { valid: true };
}
