import test from 'node:test';
import assert from 'node:assert/strict';
import type {
  ChampionRecord,
  DuoMatch,
  DuoTeam,
  Match,
  Player,
  PlayerPerformance,
  Season,
  SeasonAward,
  Team,
} from '../types/cricket';
import {
  buildChampionsHistory,
  buildPlayerCareerProfiles,
  calculatePlayerRankings,
  normalizePlayerKey,
  validatePlayerRegistration,
  validateSeasonAwardInput,
} from './playerCareerEngine';

const SEASONS: Season[] = [
  {
    id: 'season-1',
    name: 'DCPL Season 1',
    year: 2025,
    status: 'completed',
    oversPerInnings: 10,
    championTeamId: 's1-krypton',
    startDate: '2025-04-01',
  },
  {
    id: 'season-2',
    name: 'DCPL Season 2',
    year: 2026,
    status: 'active',
    oversPerInnings: 10,
    startDate: '2026-04-01',
  },
];

const TEAMS: Team[] = [
  { id: 's1-krypton', seasonId: 'season-1', name: 'Krypton XI', shortName: 'KRY', primaryColor: '#38BDF8', captainName: 'Krypton' },
  { id: 's1-zotsai', seasonId: 'season-1', name: 'ZOTSAI Strikers', shortName: 'ZOT', primaryColor: '#F59E0B', captainName: 'ZOTSAI' },
  { id: 's2-krypton', seasonId: 'season-2', name: 'Krypton XI', shortName: 'KRY', primaryColor: '#38BDF8', captainName: 'Krypton' },
  { id: 's2-zotsai', seasonId: 'season-2', name: 'ZOTSAI Strikers', shortName: 'ZOT', primaryColor: '#F59E0B', captainName: 'ZOTSAI' },
  { id: 's2-gaurang', seasonId: 'season-2', name: 'Gaurang Titans', shortName: 'GAU', primaryColor: '#10B981', captainName: 'Gaurang' },
  // Demo team that must be excluded
  { id: 'demo-team', seasonId: 'season-2', name: 'Demo FC', shortName: 'DEM', primaryColor: '#EF4444', captainName: 'Fake Demo Player', isDemo: true },
];

const PLAYERS: Player[] = [
  { id: 'p-s1-krypton', careerId: 'krypton', seasonId: 'season-1', teamId: 's1-krypton', name: 'Krypton', role: 'all-rounder' },
  { id: 'p-s2-krypton', careerId: 'krypton', seasonId: 'season-2', teamId: 's2-krypton', name: 'Krypton', role: 'all-rounder' },
  { id: 'p-s2-zotsai', careerId: 'zotsai', seasonId: 'season-2', teamId: 's2-zotsai', name: 'ZOTSAI', role: 'batsman' },
  { id: 'p-s2-gaurang', careerId: 'gaurang', seasonId: 'season-2', teamId: 's2-gaurang', name: 'Gaurang', role: 'bowler' },
  { id: 'p-demo', seasonId: 'season-2', teamId: 'demo-team', name: 'Fake Demo Player', role: 'batsman', isDemo: true },
];

const DUO_TEAMS: DuoTeam[] = [
  { id: 's2-duo-1', seasonId: 'season-2', name: 'Sky Duo', shortName: 'SKY', primaryColor: '#38BDF8', player1Name: 'Krypton', player2Name: 'Gaurang' },
  { id: 's2-duo-2', seasonId: 'season-2', name: 'Gold Duo', shortName: 'GLD', primaryColor: '#F59E0B', player1Name: 'ZOTSAI', player2Name: 'Rohan' },
];

const MATCHES: Match[] = [
  {
    id: 's1-m1',
    seasonId: 'season-1',
    matchNumber: 1,
    stage: 'final',
    teamAId: 's1-krypton',
    teamBId: 's1-zotsai',
    venue: 'DCPL Central Arena',
    scheduledAt: '2025-05-01T18:00:00Z',
    status: 'completed',
    oversLimit: 10,
    winnerTeamId: 's1-krypton',
    manOfTheMatchId: 'p-s1-krypton',
    resultSummary: 'Krypton XI won by 15 runs',
    inningsA: { battingTeamId: 's1-krypton', runs: 120, wickets: 4, overs: 10 },
    inningsB: { battingTeamId: 's1-zotsai', runs: 105, wickets: 6, overs: 10 },
  },
  {
    id: 's2-m1',
    seasonId: 'season-2',
    matchNumber: 1,
    stage: 'league',
    teamAId: 's2-krypton',
    teamBId: 's2-gaurang',
    venue: 'DCPL Central Arena',
    scheduledAt: '2026-04-10T18:00:00Z',
    status: 'completed',
    oversLimit: 10,
    winnerTeamId: 's2-gaurang',
    resultSummary: 'Gaurang Titans won by 6 wickets',
    inningsA: { battingTeamId: 's2-krypton', runs: 108, wickets: 7, overs: 10 },
    inningsB: { battingTeamId: 's2-gaurang', runs: 111, wickets: 4, overs: 9.2 },
  },
  // Match with NO individual performances logged — must NOT fabricate runs/wickets from team totals!
  {
    id: 's2-m2',
    seasonId: 'season-2',
    matchNumber: 2,
    stage: 'league',
    teamAId: 's2-zotsai',
    teamBId: 's2-gaurang',
    venue: 'DCPL Central Arena',
    scheduledAt: '2026-04-12T18:00:00Z',
    status: 'completed',
    oversLimit: 10,
    winnerTeamId: 's2-zotsai',
    resultSummary: 'ZOTSAI Strikers won by 12 runs',
    inningsA: { battingTeamId: 's2-zotsai', runs: 140, wickets: 3, overs: 10 },
    inningsB: { battingTeamId: 's2-gaurang', runs: 128, wickets: 6, overs: 10 },
  },
];

const DUO_MATCHES: DuoMatch[] = [
  {
    id: 's2-dm1',
    seasonId: 'season-2',
    matchNumber: 1,
    stage: 'league',
    duoTeamAId: 's2-duo-1',
    duoTeamBId: 's2-duo-2',
    teamAPlayerSlot: 1,
    teamAPlayerName: 'Krypton',
    teamBPlayerSlot: 1,
    teamBPlayerName: 'ZOTSAI',
    venue: 'DCPL Arena',
    scheduledAt: '2026-04-15T18:00:00Z',
    status: 'completed',
    oversLimit: 10,
    winnerTeamId: 's2-duo-1',
    resultSummary: 'Sky Duo won by 10 runs',
  },
];

const PERFORMANCES: PlayerPerformance[] = [
  {
    id: 's1-m1_p-s1-krypton',
    matchId: 's1-m1',
    seasonId: 'season-1',
    teamId: 's1-krypton',
    playerId: 'p-s1-krypton',
    runs: 72,
    ballsFaced: 38,
    dismissal: 'not out',
    oversBowled: 2,
    runsConceded: 14,
    wickets: 3,
    maidens: 0,
    catches: 1,
    stumpings: 0,
    runOuts: 0,
    hatTricks: 1,
    playerOfTheMatch: true,
  },
  {
    id: 's2-m1_p-s2-krypton',
    matchId: 's2-m1',
    seasonId: 'season-2',
    teamId: 's2-krypton',
    playerId: 'p-s2-krypton',
    runs: 48,
    ballsFaced: 29,
    dismissal: 'b Gaurang',
    oversBowled: 2,
    runsConceded: 20,
    wickets: 1,
    maidens: 0,
    catches: 0,
    stumpings: 0,
    runOuts: 0,
  },
  {
    id: 's2-m1_p-s2-gaurang',
    matchId: 's2-m1',
    seasonId: 'season-2',
    teamId: 's2-gaurang',
    playerId: 'p-s2-gaurang',
    runs: 48,
    ballsFaced: 31,
    dismissal: 'not out',
    oversBowled: 2,
    runsConceded: 18,
    wickets: 3,
    maidens: 0,
    catches: 1,
    stumpings: 0,
    runOuts: 0,
    playerOfTheMatch: true,
  },
];

const AWARDS: SeasonAward[] = [
  {
    id: 'award-s1',
    seasonId: 'season-1',
    seasonName: 'DCPL Season 1',
    seasonNumber: 1,
    year: 2025,
    playerId: 'p-s1-krypton',
    careerId: 'krypton',
    playerName: 'Krypton',
    teamName: 'Krypton XI',
    runs: 72,
    wickets: 3,
    matchesPlayed: 1,
    winPercentage: 100,
    description: 'Dominant all-round display with 72* and 3/14 including a hat-trick in the Season 1 Final.',
    published: true,
  },
];

const CHAMPIONS: ChampionRecord[] = [
  {
    id: 'champ-s1-normal',
    seasonId: 'season-1',
    seasonName: 'DCPL Season 1',
    seasonNumber: 1,
    year: 2025,
    competition: 'normal',
    championTeamId: 's1-krypton',
    championTeamName: 'Krypton XI',
    championPlayers: ['Krypton'],
    runnerUpTeamName: 'ZOTSAI Strikers',
    confirmed: true,
    published: true,
  },
];

test('normalizePlayerKey canonicalizes player names cleanly across seasons', () => {
  assert.equal(normalizePlayerKey('  Krypton  '), 'krypton');
  assert.equal(normalizePlayerKey('ZOTSAI'), 'zotsai');
  assert.equal(normalizePlayerKey('Gaurang Sharma'), 'gaurang-sharma');
});

test('buildPlayerCareerProfiles deduplicates players across seasons/formats, excludes demo players, and never fabricates individual stats', () => {
  const profiles = buildPlayerCareerProfiles({
    seasons: SEASONS,
    teams: TEAMS,
    duoTeams: DUO_TEAMS,
    players: PLAYERS,
    matches: MATCHES,
    duoMatches: DUO_MATCHES,
    performances: PERFORMANCES,
    seasonAwards: AWARDS,
    champions: CHAMPIONS,
    activeSeasonId: 'season-2',
  });

  // 4 real players: Krypton, ZOTSAI, Gaurang, Rohan (Fake Demo Player excluded)
  assert.equal(profiles.length, 4);
  assert.equal(profiles.some((p) => p.name.includes('Demo')), false);

  const krypton = profiles.find((p) => p.careerId === 'krypton')!;
  assert.ok(krypton);
  assert.equal(krypton.matchesPlayed, 3); // s1-m1, s2-m1, s2-dm1
  assert.equal(krypton.wins, 2); // s1-m1, s2-dm1
  assert.equal(krypton.losses, 1); // s2-m1
  assert.equal(krypton.winPercentage, 66.7);
  assert.equal(krypton.runsScored, 120); // 72 + 48 (actual performances only)
  assert.equal(krypton.wicketsTaken, 4); // 3 + 1
  assert.equal(krypton.highestScoreLabel, '72*');
  assert.equal(krypton.bestBowlingLabel, '3/14');
  assert.equal(krypton.seasonsPlayed, 2);
  assert.equal(krypton.championshipsWon, 1); // Deduplicated across champions + season.championTeamId
  assert.equal(krypton.records.playerOfTheMatchAwards, 1);
  assert.equal(krypton.records.playerOfTheSeasonAwards, 1);
  assert.equal(krypton.records.hatTricks, 1);
  assert.equal(krypton.missingPerformanceMatches, 1); // s2-dm1 had no performance scorecard

  // Verify ZOTSAI has 0 fabricated runs even though his team scored 140 in s2-m2
  const zotsai = profiles.find((p) => p.careerId === 'zotsai')!;
  assert.ok(zotsai);
  assert.equal(zotsai.matchesPlayed, 3); // s1-m1, s2-m2, s2-dm1
  assert.equal(zotsai.wins, 1);
  assert.equal(zotsai.losses, 2);
  assert.equal(zotsai.runsScored, 0, 'Must NEVER fabricate individual runs from team total 140');
  assert.equal(zotsai.wicketsTaken, 0);
  assert.equal(zotsai.highestScoreLabel, '—');
  assert.equal(zotsai.missingPerformanceMatches, 3);

  // Verify Rohan (registered in Duo Team only, 0 completed matches) gets null ranking (never fake rank)
  const rohan = profiles.find((p) => p.careerId === 'rohan')!;
  assert.ok(rohan);
  assert.equal(rohan.matchesPlayed, 0);
  assert.equal(rohan.overallRanking, null);

  // Verify Season-by-Season history preserves Season 1 alongside Season 2
  assert.equal(krypton.seasonHistory.length, 2);
  assert.equal(krypton.seasonHistory[0].seasonId, 'season-2');
  assert.equal(krypton.seasonHistory[1].seasonId, 'season-1');
  assert.equal(krypton.seasonHistory[1].runs, 72);
  assert.equal(krypton.seasonHistory[1].seasonRanking, 1);
});

test('calculatePlayerRankings handles tied rankings (1, 1, 3), timeframe scopes, and excludes zero-stat players', () => {
  const profiles = buildPlayerCareerProfiles({
    seasons: SEASONS,
    teams: TEAMS,
    duoTeams: DUO_TEAMS,
    players: PLAYERS,
    matches: MATCHES,
    duoMatches: DUO_MATCHES,
    performances: PERFORMANCES,
    seasonAwards: AWARDS,
    champions: CHAMPIONS,
    activeSeasonId: 'season-2',
  });

  // In Season 2, both Krypton (48) and Gaurang (48) are tied for Most Runs -> both must be Rank #1 with isTied=true
  const s2Runs = calculatePlayerRankings(profiles, {
    category: 'runs',
    scope: 'current_season',
    activeSeasonId: 'season-2',
  });
  assert.equal(s2Runs.length, 2);
  assert.equal(s2Runs[0].rank, 1);
  assert.equal(s2Runs[1].rank, 1);
  assert.equal(s2Runs[0].isTied, true);
  assert.equal(s2Runs[1].isTied, true);

  // Previous Seasons (Season 1) returns Krypton's 72 runs cleanly without mixing Season 2
  const prevRuns = calculatePlayerRankings(profiles, {
    category: 'runs',
    scope: 'previous_season',
    activeSeasonId: 'season-2',
    previousSeasonId: 'season-1',
  });
  assert.equal(prevRuns.length, 1);
  assert.equal(prevRuns[0].playerName, 'Krypton');
  assert.equal(prevRuns[0].runs, 72);

  // All-time overall excludes 0-match player Rohan
  const overall = calculatePlayerRankings(profiles, {
    category: 'overall',
    scope: 'all_time',
  });
  assert.equal(overall.some((r) => r.playerName === 'Rohan'), false);
  assert.equal(overall[0].playerName, 'Krypton');
});

test('buildChampionsHistory merges records without duplicating legacy season champions and highlights latest', () => {
  const history = buildChampionsHistory({
    seasons: SEASONS,
    teams: TEAMS,
    duoTeams: DUO_TEAMS,
    champions: [
      ...CHAMPIONS,
      {
        id: 'champ-s2-duo',
        seasonId: 'season-2',
        seasonName: 'DCPL Season 2',
        seasonNumber: 2,
        year: 2026,
        competition: 'duo',
        championTeamId: 's2-duo-1',
        championTeamName: 'Sky Duo',
        championPlayers: ['Krypton', 'Gaurang'],
        confirmed: true,
        published: true,
      },
    ],
  });

  assert.equal(history.length, 2); // Season 1 NOT duplicated from legacy championTeamId
  assert.equal(history[0].seasonNumber, 2);
  assert.equal(history[0].isLatest, true);
  assert.equal(history[1].seasonNumber, 1);
  assert.equal(history[1].isLatest, false);
});

test('validatePlayerRegistration blocks duplicate registrations and validateSeasonAwardInput enforces sufficient data', () => {
  const dup = validatePlayerRegistration({
    name: '  krypton ',
    seasonId: 'season-2',
    teamId: 's2-krypton',
    existingPlayers: PLAYERS,
  });
  assert.equal(dup.valid, false);

  const editSelf = validatePlayerRegistration({
    name: 'Krypton',
    seasonId: 'season-2',
    teamId: 's2-krypton',
    existingPlayers: PLAYERS,
    editingPlayerId: 'p-s2-krypton',
  });
  assert.equal(editSelf.valid, true);

  const emptyAward = validateSeasonAwardInput({
    seasonId: 'season-2',
    playerName: 'Rohan',
    matchesPlayed: 0,
    runs: 0,
    wickets: 0,
    wins: 0,
    description: 'Attempted award without data',
  });
  assert.equal(emptyAward.valid, false);

  const validAward = validateSeasonAwardInput({
    seasonId: 'season-1',
    playerName: 'Krypton',
    matchesPlayed: 1,
    runs: 72,
    wickets: 3,
    wins: 1,
    description: 'Outstanding Season 1 all-round performance.',
  });
  assert.equal(validAward.valid, true);
});

test('Retired and Left DCPL players preserve 100% of career stats, awards, championships, and rankings while exposing status history', () => {
  const playersWithStatuses: Player[] = PLAYERS.map((p) => {
    if (p.id === 'p-s2-krypton') {
      return {
        ...p,
        status: 'Retired',
        statusUpdatedAt: '2026-06-01T12:00:00Z',
        statusReason: 'Retired after Season 2',
        statusHistory: [
          {
            status: 'Retired',
            changedAt: '2026-06-01T12:00:00Z',
            reason: 'Retired after Season 2',
            changedBy: 'DCPL Administrator',
          },
        ],
      };
    }
    if (p.id === 'p-s2-gaurang') {
      return {
        ...p,
        status: 'Left DCPL',
        statusUpdatedAt: '2026-06-02T12:00:00Z',
        statusReason: 'Moved to another city',
      };
    }
    return p;
  });

  const profiles = buildPlayerCareerProfiles({
    seasons: SEASONS,
    teams: TEAMS,
    duoTeams: DUO_TEAMS,
    players: playersWithStatuses,
    matches: MATCHES,
    duoMatches: DUO_MATCHES,
    performances: PERFORMANCES,
    seasonAwards: AWARDS,
    champions: CHAMPIONS,
    activeSeasonId: 'season-2',
  });

  const krypton = profiles.find((p) => p.careerId === 'krypton')!;
  assert.equal(krypton.status, 'Retired');
  assert.equal(krypton.statusReason, 'Retired after Season 2');
  assert.equal(krypton.statusHistory.length, 1);
  assert.equal(krypton.runsScored, 120);
  assert.equal(krypton.wicketsTaken, 4);
  assert.equal(krypton.championshipsWon, 1);
  assert.equal(krypton.records.playerOfTheSeasonAwards, 1);

  const gaurang = profiles.find((p) => p.careerId === 'gaurang')!;
  assert.equal(gaurang.status, 'Left DCPL');
  assert.equal(gaurang.runsScored, 48);
  assert.equal(gaurang.wicketsTaken, 3);

  const rankings = calculatePlayerRankings(profiles, {
    category: 'overall',
    scope: 'all_time',
  });
  const rankedKrypton = rankings.find((r) => r.careerId === 'krypton')!;
  assert.ok(rankedKrypton);
  assert.equal(rankedKrypton.playerStatus, 'Retired');
  const rankedGaurang = rankings.find((r) => r.careerId === 'gaurang')!;
  assert.ok(rankedGaurang);
  assert.equal(rankedGaurang.playerStatus, 'Left DCPL');
});

