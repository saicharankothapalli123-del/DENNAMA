import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_TOURNAMENT_RESET_COLLECTIONS,
  auditDatabaseDemoRecords,
  planPlayerDeletionScope,
} from './demoAuditEngine';
import {
  mergeDuoStandingsWithManualOverrides,
  mergeStandingsWithManualOverrides,
  validateManualPlayerStatInput,
} from './manualStatsEngine';
import {
  buildPlayerCareerProfiles,
  calculatePlayerRankings,
  validateSeasonAwardInput,
} from './playerCareerEngine';
import type {
  ChampionRecord,
  DuoStanding,
  ManualPlayerStat,
  Player,
  Season,
  Standing,
  Team,
} from '../types/cricket';

test('auditDatabaseDemoRecords cleanly separates real DCPL production records from starter demo/template records', () => {
  const report = auditDatabaseDemoRecords({
    seasons: [
      {
        id: 'season-2027-mxoj1p39',
        name: 'SEASON 01',
        year: 2027,
        oversPerInnings: 10,
        status: 'active',
        startDate: '2027-01-01',
        isDemo: false,
      },
    ],
    teams: [
      {
        id: 'season-2027-mxoj1p39_cz_mxolzvt7',
        seasonId: 'season-2027-mxoj1p39',
        name: 'CHARANZ',
        shortName: 'CZ',
        primaryColor: '#38BDF8',
        captainName: 'SAI',
        isDemo: false,
      },
      {
        id: 'team-rahul',
        seasonId: 'dcpl-s1',
        name: 'Royal Strikers',
        shortName: 'RST',
        primaryColor: '#F59E0B',
        captainName: 'Rahul',
        isDemo: false,
      },
    ],
    duoTeams: [
      {
        id: 'duo-blazers',
        seasonId: 'dcpl-s1',
        name: 'Team Blazers Duo',
        shortName: 'BLZ',
        primaryColor: '#10B981',
        player1Name: 'Kiran',
        player2Name: 'Teja',
        isDemo: false,
      },
    ],
    players: [
      { id: 'player_krypton', seasonId: 'season-2027-mxoj1p39', teamId: 'season-2027-mxoj1p39_cz_mxolzvt7', name: 'KRYPTON', role: 'all-rounder', isDemo: false },
      { id: 'pl_arjun_dcpl-s1', seasonId: 'dcpl-s1', teamId: 'team-rahul', name: 'Arjun', role: 'batsman', isDemo: false },
    ],
    matches: [
      {
        id: 'match-1',
        seasonId: 'dcpl-s1',
        matchNumber: 1,
        stage: 'league',
        teamAId: 'team-rahul',
        teamBId: 'team-charan',
        venue: 'DCPL Main Arena',
        scheduledAt: '2026-04-01T10:00:00Z',
        status: 'completed',
        oversLimit: 10,
      },
    ],
    duoMatches: [],
    performances: [],
    standings: [
      {
        id: 'dcpl-s1_team-rahul',
        seasonId: 'dcpl-s1',
        teamId: 'team-rahul',
        teamName: 'Royal Strikers',
        shortName: 'RST',
        primaryColor: '#F59E0B',
        played: 1,
        won: 1,
        lost: 0,
        tied: 0,
        noResult: 0,
        points: 2,
        runsScored: 100,
        oversFaced: 10,
        runsConceded: 80,
        oversBowled: 10,
        netRunRate: 2.0,
        form: ['W'],
      },
    ],
    duoStandings: [],
    champions: [
      {
        id: 'champion_01',
        seasonId: 'season_1',
        seasonName: 'DCPL Season 1',
        seasonNumber: 1,
        year: 2021,
        competition: 'normal',
        championTeamId: 'season_1_krypton',
        championTeamName: 'KRYPTON',
        championPlayers: ['KRYPTON'],
        confirmed: true,
        published: true,
        isDemo: false,
      },
    ],
    seasonAwards: [],
    announcements: [],
    notifications: [
      {
        id: 'notif_real',
        type: 'announcement',
        title: 'New Season Announced: SEASON 01',
        body: 'Welcome to SEASON 01',
        targetPath: '/announcements',
        dedupeKey: 'notif_real',
        createdAt: '2026-12-15T00:00:00Z',
        seasonId: 'season-2027-mxoj1p39',
      },
      {
        id: 'notif_demo_match',
        type: 'match_result',
        title: 'Match #1 Result: RST vs THK',
        body: 'Royal Strikers won',
        targetPath: '/matches',
        dedupeKey: 'notif_demo_match',
        createdAt: '2026-12-15T00:00:00Z',
        seasonId: 'dcpl-s1',
        matchId: 'match-1',
      },
    ],
  });

  assert.deepEqual(report.demoIdsByCollection.seasons, []);
  assert.deepEqual(report.demoIdsByCollection.teams, ['team-rahul']);
  assert.deepEqual(report.demoIdsByCollection.duoTeams, ['duo-blazers']);
  assert.deepEqual(report.demoIdsByCollection.players, ['pl_arjun_dcpl-s1']);
  assert.deepEqual(report.demoIdsByCollection.matches, ['match-1']);
  assert.deepEqual(report.demoIdsByCollection.standings, ['dcpl-s1_team-rahul']);
  assert.deepEqual(report.demoIdsByCollection.champions, []);
  assert.deepEqual(report.demoIdsByCollection.notifications, ['notif_demo_match']);
  assert.equal(report.totalDemoProposedForDeletion, 6);
  assert.equal(report.totalRealPreserved, 5);
});

test('validateManualPlayerStatInput blocks invalid metrics & duplicate (player, season) entries while allowing edits of existing record', () => {
  const existing: ManualPlayerStat[] = [
    {
      id: 'mstat_krypton_s1',
      careerId: 'krypton',
      playerName: 'KRYPTON',
      seasonId: 's1',
      seasonName: 'SEASON 01',
      matchesPlayed: 5,
      matchesWon: 3,
      matchesLost: 2,
      runs: 200,
      wickets: 5,
      highestScore: 70,
      highestScoreNotOut: false,
      bestBowlingWickets: 2,
      bestBowlingRuns: 18,
      playerOfTheMatchAwards: 1,
      hatTricks: 0,
      fifties: 2,
      hundreds: 0,
      catches: 2,
      overrideAutoCalc: true,
    },
  ];

  // Duplicate blocked on create
  const dupRes = validateManualPlayerStatInput(
    {
      careerId: 'krypton',
      playerName: 'KRYPTON',
      seasonId: 's1',
      matchesPlayed: 6,
      matchesWon: 4,
      matchesLost: 2,
      runs: 250,
      wickets: 6,
      highestScore: 75,
      bestBowlingWickets: 3,
      bestBowlingRuns: 20,
      playerOfTheMatchAwards: 2,
      hatTricks: 0,
      fifties: 2,
      hundreds: 0,
      catches: 3,
    },
    existing,
  );
  assert.equal(dupRes.valid, false);
  assert.match(dupRes.error || '', /already exists/i);

  // Editing the same ID is allowed
  const editRes = validateManualPlayerStatInput(
    {
      careerId: 'krypton',
      playerName: 'KRYPTON',
      seasonId: 's1',
      matchesPlayed: 6,
      matchesWon: 4,
      matchesLost: 2,
      runs: 250,
      wickets: 6,
      highestScore: 75,
      bestBowlingWickets: 3,
      bestBowlingRuns: 20,
      playerOfTheMatchAwards: 2,
      hatTricks: 0,
      fifties: 2,
      hundreds: 0,
      catches: 3,
    },
    existing,
    'mstat_krypton_s1',
  );
  assert.equal(editRes.valid, true);

  // Wins + Losses > Played blocked
  const badWL = validateManualPlayerStatInput(
    {
      careerId: 'sai',
      playerName: 'SAI',
      seasonId: 's1',
      matchesPlayed: 3,
      matchesWon: 2,
      matchesLost: 2,
      runs: 100,
      wickets: 1,
      highestScore: 50,
      bestBowlingWickets: 1,
      bestBowlingRuns: 10,
      playerOfTheMatchAwards: 0,
      hatTricks: 0,
      fifties: 1,
      hundreds: 0,
      catches: 0,
    },
    existing,
  );
  assert.equal(badWL.valid, false);
  assert.match(badWL.error || '', /cannot exceed matches played/i);

  // Highest score > Total runs blocked
  const badHS = validateManualPlayerStatInput(
    {
      careerId: 'sai',
      playerName: 'SAI',
      seasonId: 's1',
      matchesPlayed: 3,
      matchesWon: 2,
      matchesLost: 1,
      runs: 40,
      wickets: 1,
      highestScore: 55,
      bestBowlingWickets: 1,
      bestBowlingRuns: 10,
      playerOfTheMatchAwards: 0,
      hatTricks: 0,
      fifties: 0,
      hundreds: 0,
      catches: 0,
    },
    existing,
  );
  assert.equal(badHS.valid, false);
  assert.match(badHS.error || '', /Highest score/i);
});

test('buildPlayerCareerProfiles & calculatePlayerRankings honor manualPlayerStats and manualRankOverride without auto-overwrite', () => {
  const seasons: Season[] = [
    { id: 's1', name: 'SEASON 01', year: 2027, oversPerInnings: 10, status: 'active', startDate: '2027-01-01' },
  ];
  const teams: Team[] = [
    { id: 't1', seasonId: 's1', name: 'CHARANZ', shortName: 'CZ', primaryColor: '#38BDF8', captainName: 'SAI' },
    { id: 't2', seasonId: 's1', name: 'TITANS', shortName: 'TTN', primaryColor: '#F59E0B', captainName: 'KRYPTON' },
  ];
  const players: Player[] = [
    { id: 'p_sai', seasonId: 's1', teamId: 't1', name: 'SAI', role: 'all-rounder', status: 'Active' },
    { id: 'p_krypton', seasonId: 's1', teamId: 't2', name: 'KRYPTON', role: 'batsman', status: 'Active' },
  ];
  const champions: ChampionRecord[] = [];
  const manualPlayerStats: ManualPlayerStat[] = [
    {
      id: 'mstat_sai_s1',
      careerId: 'sai',
      playerName: 'SAI',
      seasonId: 's1',
      seasonName: 'SEASON 01',
      teamName: 'CHARANZ',
      matchesPlayed: 6,
      matchesWon: 5,
      matchesLost: 1,
      runs: 280,
      wickets: 9,
      battingAverage: 56.0,
      strikeRate: 148.5,
      bowlingAverage: 14.2,
      economyRate: 6.8,
      highestScore: 84,
      highestScoreNotOut: true,
      bestBowlingWickets: 3,
      bestBowlingRuns: 15,
      playerOfTheMatchAwards: 2,
      hatTricks: 1,
      fifties: 2,
      hundreds: 0,
      catches: 4,
      manualRankOverride: 1,
      notes: 'Official manual stats verified',
      overrideAutoCalc: true,
    },
    {
      id: 'mstat_krypton_career',
      careerId: 'krypton',
      playerName: 'KRYPTON',
      seasonId: 'career_total',
      seasonName: 'All-Time Career Override',
      teamName: 'TITANS',
      matchesPlayed: 12,
      matchesWon: 9,
      matchesLost: 3,
      runs: 510,
      wickets: 4,
      battingAverage: 51.0,
      highestScore: 102,
      highestScoreNotOut: false,
      bestBowlingWickets: 2,
      bestBowlingRuns: 14,
      playerOfTheMatchAwards: 4,
      hatTricks: 0,
      fifties: 3,
      hundreds: 1,
      catches: 5,
      manualRankOverride: 2,
      overrideAutoCalc: true,
    },
  ];

  const profiles = buildPlayerCareerProfiles({
    seasons,
    teams,
    duoTeams: [],
    players,
    matches: [],
    duoMatches: [],
    performances: [],
    champions,
    seasonAwards: [],
    manualPlayerStats,
    activeSeasonId: 's1',
  });

  const sai = profiles.find((p) => p.careerId === 'sai')!;
  const krypton = profiles.find((p) => p.careerId === 'krypton')!;

  assert.equal(sai.hasManualStats, true);
  assert.equal(sai.runsScored, 280);
  assert.equal(sai.wicketsTaken, 9);
  assert.equal(sai.battingAverage, 56.0);
  assert.equal(sai.strikeRate, 148.5);
  assert.equal(sai.highestScoreLabel, '84*');
  assert.equal(sai.bestBowlingLabel, '3/15');
  assert.equal(sai.records.hatTricks, 1);

  assert.equal(krypton.hasManualStats, true);
  assert.equal(krypton.runsScored, 510);
  assert.equal(krypton.hundreds, 1);

  // Overall rankings must honor manualRankOverride (#1 SAI over #2 KRYPTON despite KRYPTON having higher raw runs)
  const overall = calculatePlayerRankings(profiles, {
    category: 'overall',
    scope: 'all_time',
    activeSeasonId: 's1',
  });
  assert.equal(overall[0].careerId, 'sai');
  assert.equal(overall[0].rank, 1);
  assert.equal(overall[1].careerId, 'krypton');
  assert.equal(overall[1].rank, 2);

  // Manual historical award entry validation allows Orange Cap without prior match data when allowManualOverride=true
  const awardVal = validateSeasonAwardInput({
    seasonId: seasons[0].id,
    playerName: 'KRYPTON',
    awardType: 'Orange Cap',
    description: 'Historical leading run scorer',
    matchesPlayed: 0,
    runs: 0,
    wickets: 0,
    allowManualOverride: true,
  });
  assert.equal(awardVal.valid, true);
});

test('mergeStandingsWithManualOverrides & mergeDuoStandingsWithManualOverrides preserve manual admin corrections and re-sort table', () => {
  const autoStandings: Standing[] = [
    {
      id: 's1_t1',
      seasonId: 's1',
      teamId: 't1',
      teamName: 'CHARANZ',
      shortName: 'CZ',
      primaryColor: '#38BDF8',
      played: 2,
      won: 2,
      lost: 0,
      tied: 0,
      noResult: 0,
      points: 4,
      runsScored: 220,
      oversFaced: 20,
      runsConceded: 180,
      oversBowled: 20,
      netRunRate: 2.0,
      form: ['W', 'W'],
    },
    {
      id: 's1_t2',
      seasonId: 's1',
      teamId: 't2',
      teamName: 'TITANS',
      shortName: 'TTN',
      primaryColor: '#F59E0B',
      played: 2,
      won: 0,
      lost: 2,
      tied: 0,
      noResult: 0,
      points: 0,
      runsScored: 180,
      oversFaced: 20,
      runsConceded: 220,
      oversBowled: 20,
      netRunRate: -2.0,
      form: ['L', 'L'],
    },
  ];

  const storedOverrides: Standing[] = [
    {
      ...autoStandings[1],
      played: 3,
      won: 3,
      lost: 0,
      points: 6,
      netRunRate: 2.45,
      manualOverride: true,
      manualNote: 'Historical manual points adjustment',
    },
  ];

  const merged = mergeStandingsWithManualOverrides(autoStandings, storedOverrides);
  assert.equal(merged[0].teamId, 't2');
  assert.equal(merged[0].points, 6);
  assert.equal(merged[0].manualOverride, true);
  assert.equal(merged[1].teamId, 't1');
  assert.equal(merged[1].manualOverride, undefined);

  const autoDuo: DuoStanding[] = [
    {
      id: 's1_d1',
      seasonId: 's1',
      duoTeamId: 'd1',
      duoTeamName: 'DUO ONE',
      shortName: 'D1',
      primaryColor: '#38BDF8',
      player1Name: 'A',
      player2Name: 'B',
      played: 1,
      won: 0,
      lost: 1,
      tied: 0,
      noResult: 0,
      points: 0,
      runsScored: 80,
      oversFaced: 10,
      runsConceded: 100,
      oversBowled: 10,
      netRunRate: -2.0,
      form: ['L'],
    },
  ];
  const mergedDuo = mergeDuoStandingsWithManualOverrides(autoDuo, [
    { ...autoDuo[0], points: 2, won: 1, lost: 0, manualOverride: true, manualNote: 'Walkover awarded' },
  ]);
  assert.equal(mergedDuo[0].points, 2);
  assert.equal(mergedDuo[0].manualOverride, true);
});

test('planPlayerDeletionScope resolves demo players, team-derived captains, and duo-derived players while strictly protecting real teams and matches', () => {
  const players: Player[] = [
    { id: 'pl_rahul_dcpl-s1', seasonId: 'dcpl-s1', teamId: 'team-rahul', name: 'Rahul', role: 'all-rounder', isDemo: true },
    { id: 'pl_arjun_dcpl-s1', seasonId: 'dcpl-s1', teamId: 'team-rahul', name: 'Arjun', role: 'batsman', isDemo: false },
    { id: 'player_sai', seasonId: 'season-2027-real', teamId: 'team-charanz', name: 'SAI', role: 'all-rounder', isDemo: false },
  ];
  const teams: Team[] = [
    { id: 'team-rahul', seasonId: 'dcpl-s1', name: 'Royal Strikers', shortName: 'RST', primaryColor: '#F59E0B', captainName: 'Rahul', isDemo: false },
    { id: 'team-charan', seasonId: 'dcpl-s1', name: 'Thunder Knights', shortName: 'THK', primaryColor: '#38BDF8', captainName: 'Charan', isDemo: false },
    { id: 'team-charanz', seasonId: 'season-2027-real', name: 'CHARANZ', shortName: 'CZ', primaryColor: '#38BDF8', captainName: 'SAI', isDemo: false },
  ];
  const duoTeams = [
    { id: 'duo-thunder', seasonId: 'dcpl-s1', name: 'Team Thunder Duo', shortName: 'THD', primaryColor: '#F59E0B', player1Name: 'Rahul', player2Name: 'Charan', isDemo: false },
    { id: 'duo-blazers', seasonId: 'dcpl-s1', name: 'Team Blazers Duo', shortName: 'BLZ', primaryColor: '#10B981', player1Name: 'Kiran', player2Name: 'Teja', isDemo: false },
  ];
  const matches = [
    {
      id: 'match-1',
      seasonId: 'dcpl-s1',
      matchNumber: 1,
      stage: 'league' as const,
      teamAId: 'team-rahul',
      teamBId: 'team-charan',
      venue: 'Main Arena',
      scheduledAt: '2026-04-01T10:00:00Z',
      status: 'completed' as const,
      oversLimit: 10,
    },
    {
      id: 'real-match-1',
      seasonId: 'season-2027-real',
      matchNumber: 1,
      stage: 'league' as const,
      teamAId: 'team-charanz',
      teamBId: 'team-other',
      venue: 'Real Arena',
      scheduledAt: '2027-01-10T10:00:00Z',
      status: 'completed' as const,
      oversLimit: 10,
    },
  ];
  const duoMatches = [
    {
      id: 'duo-match-1',
      seasonId: 'dcpl-s1',
      matchNumber: 1,
      stage: 'league' as const,
      duoTeamAId: 'duo-thunder',
      duoTeamBId: 'duo-blazers',
      teamAPlayerSlot: 1 as const,
      teamAPlayerName: 'Rahul',
      teamBPlayerSlot: 1 as const,
      teamBPlayerName: 'Kiran',
      venue: 'Main Arena',
      scheduledAt: '2026-04-02T10:00:00Z',
      status: 'completed' as const,
      oversLimit: 10,
    },
  ];

  // 1. Demo player Rahul (has isDemo: true player doc + demo normal team + demo duo team + demo matches)
  const rahulScope = planPlayerDeletionScope({
    careerId: 'rahul',
    playerName: 'Rahul',
    players,
    teams,
    duoTeams,
    matches,
    duoMatches,
    performances: [],
    manualPlayerStats: [],
    seasonAwards: [],
  });
  assert.equal(rahulScope.isDemoPlayer, true);
  assert.deepEqual(rahulScope.playerDocs.map((p) => p.id), ['pl_rahul_dcpl-s1']);
  assert.deepEqual(rahulScope.linkedDemoTeams.map((t) => t.id), ['team-rahul']);
  assert.deepEqual(rahulScope.linkedDemoDuoTeams.map((dt) => dt.id), ['duo-thunder']);
  assert.deepEqual(rahulScope.linkedDemoMatches.map((m) => m.id), ['match-1']);
  assert.deepEqual(rahulScope.linkedDemoDuoMatches.map((dm) => dm.id), ['duo-match-1']);
  assert.deepEqual(rahulScope.linkedRealTeams, []);

  // 2. Team/Duo-derived demo player Kiran (0 playerDocs, appears ONLY via duo-blazers)
  const kiranScope = planPlayerDeletionScope({
    careerId: 'kiran',
    playerName: 'Kiran',
    players,
    teams,
    duoTeams,
    matches,
    duoMatches,
    performances: [],
    manualPlayerStats: [],
    seasonAwards: [],
  });
  assert.equal(kiranScope.isDemoPlayer, true);
  assert.equal(kiranScope.playerDocs.length, 0);
  assert.deepEqual(kiranScope.linkedDemoDuoTeams.map((dt) => dt.id), ['duo-blazers']);
  assert.deepEqual(kiranScope.linkedDemoDuoMatches.map((dm) => dm.id), ['duo-match-1']);

  // 3. Real player SAI on real team CHARANZ: NEVER classified as demo, NEVER deletes real team or real match
  const saiScope = planPlayerDeletionScope({
    careerId: 'sai',
    playerName: 'SAI',
    players,
    teams,
    duoTeams,
    matches,
    duoMatches,
    performances: [],
    manualPlayerStats: [],
    seasonAwards: [],
  });
  assert.equal(saiScope.isDemoPlayer, false);
  assert.deepEqual(saiScope.playerDocs.map((p) => p.id), ['player_sai']);
  assert.deepEqual(saiScope.linkedDemoTeams, []);
  assert.deepEqual(saiScope.linkedRealTeams.map((t) => t.id), ['team-charanz']);
  assert.deepEqual(saiScope.linkedDemoMatches, []);
});

test('ALL_TOURNAMENT_RESET_COLLECTIONS covers all 15 tournament collections and strictly excludes protected system collections', () => {
  const cols = new Set<string>(ALL_TOURNAMENT_RESET_COLLECTIONS);
  assert.equal(cols.size, 15);
  for (const required of [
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
  ]) {
    assert.equal(cols.has(required), true, `Expected ${required} in reset collections`);
  }
  for (const protectedCol of ['admins', 'users', 'auditLogs', 'backups', 'settings']) {
    assert.equal(cols.has(protectedCol), false, `Protected collection ${protectedCol} must NEVER be reset`);
  }
});

