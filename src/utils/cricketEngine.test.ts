import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ballsToOvers,
  calculateCareerRecords,
  calculateDuoPointsTable,
  calculateDuoTeamScores,
  calculatePlayerStats,
  calculatePointsTable,
  calculateRankings,
  calculateRunRate,
  calculateTeamRecords,
  calculateTeamScores,
  computeSimplifiedMatchOutcome,
  DEFAULT_DESKTOP_BACKGROUND,
  DEFAULT_MOBILE_BACKGROUND,
  formatNRR,
  getInningsForTeam,
  isValidCricketOvers,
  LOGO_MAX_BYTES,
  oversToBalls,
  planDemoDataCleanup,
  resolveEffectiveBackgrounds,
  validateBackupPayload,
  validateDuoMatch,
  validateDuoTeamRegistration,
  validateLogoFile,
  validateMatchResult,
  validateNewMatch,
  validateTeamRegistration,
} from './cricketEngine';
import { LEGACY_DEMO_RECORD_IDS } from './demoAuditEngine';
import type { DuoMatch, DuoTeam, Match, Player, PlayerPerformance, Season, Team } from '../types/cricket';

const teams: Team[] = [
  { id: 't1', seasonId: 's2', name: 'Royal Strikers', shortName: 'RST', primaryColor: '#F59E0B' },
  { id: 't2', seasonId: 's2', name: 'Deccan Titans', shortName: 'DTN', primaryColor: '#3B82F6' },
  { id: 't3', seasonId: 's2', name: 'Metro Hurricanes', shortName: 'MHR', primaryColor: '#10B981' },
];

const players: Player[] = [
  { id: 'p1', seasonId: 's2', teamId: 't1', name: 'Arjun Varma', role: 'batsman' },
  { id: 'p2', seasonId: 's2', teamId: 't2', name: 'Vikram Nair', role: 'bowler' },
];

const sampleMatches: Match[] = [
  {
    id: 'm1',
    seasonId: 's2',
    matchNumber: 1,
    stage: 'league',
    teamAId: 't1',
    teamBId: 't2',
    venue: 'DCPL Main Arena',
    scheduledAt: '2026-04-10T18:30:00Z',
    status: 'completed',
    oversLimit: 20,
    winnerTeamId: 't1',
    resultSummary: 'Royal Strikers won by 32 runs',
    inningsA: { battingTeamId: 't1', runs: 180, wickets: 5, overs: 20.0, extras: 8, fours: 16, sixes: 8 },
    inningsB: { battingTeamId: 't2', runs: 148, wickets: 10, overs: 18.2, allOut: true, extras: 6, fours: 12, sixes: 4 },
  },
  {
    id: 'm2',
    seasonId: 's2',
    matchNumber: 2,
    stage: 'league',
    teamAId: 't2',
    teamBId: 't3',
    venue: 'DCPL Main Arena',
    scheduledAt: '2026-04-11T18:30:00Z',
    status: 'live', // Live matches must NOT count toward points table
    oversLimit: 20,
    inningsA: { battingTeamId: 't2', runs: 120, wickets: 4, overs: 14.3, extras: 4, fours: 10, sixes: 4 },
  },
];

test('overs notation converts cleanly to and from legal balls', () => {
  assert.equal(oversToBalls(18.4), 112);
  assert.equal(ballsToOvers(112), 18.4);
  assert.equal(oversToBalls(20.0), 120);
  assert.equal(ballsToOvers(120), 20);
});

test('points table applies ICC all-out NRR rule and excludes live matches', () => {
  const standings = calculatePointsTable('s2', teams, sampleMatches);
  assert.equal(standings[0].teamId, 't1');
  assert.equal(standings[0].points, 2);
  assert.equal(standings[0].played, 1);
  // t1 scored 180/20 = 9.00, conceded 148/20 (all out in 18.2 counts as full 20 overs!) = 7.40 => NRR = +1.600
  assert.equal(standings[0].netRunRate, 1.6);
  assert.equal(formatNRR(standings[0].netRunRate), '+1.600');

  const t2Row = standings.find((s) => s.teamId === 't2')!;
  assert.equal(t2Row.played, 1);
  assert.equal(t2Row.netRunRate, -1.6);

  const t3Row = standings.find((s) => s.teamId === 't3')!;
  assert.equal(t3Row.played, 0);
  assert.equal(t3Row.points, 0);
});

test('editing or deleting a completed match recalculates standings without double-counting', () => {
  // Flip winner of m1 to t2
  const editedMatches: Match[] = [
    {
      ...sampleMatches[0],
      winnerTeamId: 't2',
      inningsA: { battingTeamId: 't1', runs: 150, wickets: 7, overs: 20.0, extras: 5, fours: 12, sixes: 5 },
      inningsB: { battingTeamId: 't2', runs: 151, wickets: 4, overs: 19.0, extras: 4, fours: 13, sixes: 6 },
    },
  ];
  const afterEdit = calculatePointsTable('s2', teams, editedMatches);
  assert.equal(afterEdit[0].teamId, 't2');
  assert.equal(afterEdit[0].points, 2);
  assert.equal(afterEdit[0].played, 1);

  const afterDelete = calculatePointsTable('s2', teams, []);
  assert.equal(afterDelete.every((s) => s.played === 0 && s.points === 0), true);
});

test('player statistics, rankings, and career records compute accurately', () => {
  const performances: PlayerPerformance[] = [
    {
      id: 'm1_p1',
      matchId: 'm1',
      seasonId: 's2',
      teamId: 't1',
      playerId: 'p1',
      runs: 82,
      ballsFaced: 48,
      fours: 8,
      sixes: 4,
      dismissal: 'not out',
      oversBowled: 0,
      runsConceded: 0,
      wickets: 0,
      maidens: 0,
      catches: 1,
      stumpings: 0,
      runOuts: 0,
    },
    {
      id: 'm1_p2',
      matchId: 'm1',
      seasonId: 's2',
      teamId: 't2',
      playerId: 'p2',
      runs: 12,
      ballsFaced: 10,
      fours: 1,
      sixes: 0,
      dismissal: 'b Rao',
      oversBowled: 4.0,
      runsConceded: 24,
      wickets: 3,
      maidens: 1,
      catches: 0,
      stumpings: 0,
      runOuts: 0,
    },
  ];

  const stats = calculatePlayerStats(players, performances, teams, 's2');
  const arjun = stats.find((s) => s.playerId === 'p1')!;
  assert.equal(arjun.runs, 82);
  assert.equal(arjun.highestScoreNotOut, true);
  assert.equal(arjun.fifties, 1);
  assert.equal(arjun.strikeRate, 170.83);

  const vikram = stats.find((s) => s.playerId === 'p2')!;
  assert.equal(vikram.wickets, 3);
  assert.equal(vikram.economy, 6);
  assert.equal(vikram.threeWicketHauls, 1);

  const rankings = calculateRankings(stats);
  assert.equal(rankings.orangeCap[0].playerId, 'p1');
  assert.equal(rankings.purpleCap[0].playerId, 'p2');

  const seasons: Season[] = [{ id: 's2', name: 'DCPL Season 2', year: 2026, status: 'active', oversPerInnings: 20 }];
  const records = calculateCareerRecords(players, performances, sampleMatches, teams, seasons);
  assert.ok(records.some((r) => r.label === 'All-Time Leading Run Scorer' && r.holderName === 'Arjun Varma'));
  assert.ok(records.some((r) => r.label === 'Highest Team Innings Total' && r.value === '180'));
  assert.equal(records.some((r) => /six|four|boundar/i.test(`${r.label} ${r.value} ${r.context}`)), false);
});

test('responsive background resolution keeps mobile and desktop strictly independent', () => {
  const defaults = resolveEffectiveBackgrounds(null);
  assert.equal(defaults.mobileUrl, DEFAULT_MOBILE_BACKGROUND);
  assert.equal(defaults.desktopUrl, DEFAULT_DESKTOP_BACKGROUND);
  assert.notEqual(defaults.mobileUrl, defaults.desktopUrl);

  // Removing mobile background should NOT fall back to desktop background
  const mobileRemoved = resolveEffectiveBackgrounds({
    mobileBackgroundUrl: '',
    desktopBackgroundUrl: DEFAULT_DESKTOP_BACKGROUND,
  });
  assert.equal(mobileRemoved.mobileUrl, '');
  assert.equal(mobileRemoved.desktopUrl, DEFAULT_DESKTOP_BACKGROUND);
});

test('backup payload validation rejects malformed JSON and accepts complete exports', () => {
  assert.equal(validateBackupPayload(null).valid, false);
  assert.equal(validateBackupPayload({ seasons: [] }).valid, false);
  const ok = validateBackupPayload({
    version: '2.0',
    exportedAt: '2026-04-12T00:00:00Z',
    seasons: [{ id: 's2', name: 'DCPL 2', year: 2026, status: 'active', oversPerInnings: 20 }],
    teams,
    players,
    matches: sampleMatches,
    performances: [],
  });
  assert.equal(ok.valid, true);
  assert.equal(ok.summary?.teams, 3);
});

test('getInningsForTeam maps scores strictly by battingTeamId when teamB bats first', () => {
  const chasedMatch: Match = {
    id: 'm-chase',
    seasonId: 's2',
    matchNumber: 2,
    stage: 'league',
    teamAId: 't2',
    teamBId: 't3',
    venue: 'DCPL Main Arena',
    scheduledAt: '2026-04-12T18:30:00Z',
    status: 'completed',
    oversLimit: 20,
    winnerTeamId: 't2',
    resultSummary: 'Deccan Titans won by 6 wickets',
    inningsA: { battingTeamId: 't3', runs: 152, wickets: 10, overs: 19.1, allOut: true, extras: 6, fours: 13, sixes: 5 },
    inningsB: { battingTeamId: 't2', runs: 155, wickets: 4, overs: 18.3, extras: 9, fours: 14, sixes: 6 },
  };
  assert.equal(getInningsForTeam(chasedMatch, 't2')?.runs, 155);
  assert.equal(getInningsForTeam(chasedMatch, 't3')?.runs, 152);
});

test('calculateTeamScores computes runs scored/conceded, wins, losses, points and isolates seasons', () => {
  const multiSeasonTeams: Team[] = [
    { id: 's2-t1', seasonId: 'season-2026', name: 'Royal Strikers', shortName: 'RST', primaryColor: '#F59E0B', captainName: 'Arjun Varma' },
    { id: 's2-t2', seasonId: 'season-2026', name: 'Deccan Titans', shortName: 'DTN', primaryColor: '#3B82F6', captainName: 'Rohan Deshmukh' },
    { id: 's1-t1', seasonId: 'season-2025', name: 'Royal Strikers', shortName: 'RST', primaryColor: '#F59E0B', captainName: 'Arjun Varma' },
    { id: 's1-t2', seasonId: 'season-2025', name: 'Deccan Titans', shortName: 'DTN', primaryColor: '#3B82F6', captainName: 'Rohan Deshmukh' },
  ];

  const multiSeasonMatches: Match[] = [
    {
      id: 'm-s2-1',
      seasonId: 'season-2026',
      matchNumber: 1,
      stage: 'league',
      teamAId: 's2-t1',
      teamBId: 's2-t2',
      venue: 'Arena',
      scheduledAt: '2026-04-10T18:30:00Z',
      status: 'completed',
      oversLimit: 20,
      winnerTeamId: 's2-t2',
      resultSummary: 'Deccan Titans won by 6 wickets',
      inningsA: { battingTeamId: 's2-t1', runs: 160, wickets: 7, overs: 20.0, extras: 5, fours: 14, sixes: 5 },
      inningsB: { battingTeamId: 's2-t2', runs: 164, wickets: 4, overs: 18.5, extras: 6, fours: 15, sixes: 7 },
    },
    {
      id: 'm-s2-upcoming',
      seasonId: 'season-2026',
      matchNumber: 2,
      stage: 'league',
      teamAId: 's2-t1',
      teamBId: 's2-t2',
      venue: 'Arena',
      scheduledAt: '2026-04-20T18:30:00Z',
      status: 'scheduled',
      oversLimit: 20,
    },
    {
      id: 'm-s1-1',
      seasonId: 'season-2025',
      matchNumber: 1,
      stage: 'final',
      teamAId: 's1-t1',
      teamBId: 's1-t2',
      venue: 'Arena',
      scheduledAt: '2025-05-12T18:30:00Z',
      status: 'completed',
      oversLimit: 20,
      winnerTeamId: 's1-t1',
      resultSummary: 'Royal Strikers won by 25 runs',
      inningsA: { battingTeamId: 's1-t1', runs: 200, wickets: 5, overs: 20.0, extras: 8, fours: 18, sixes: 9 },
      inningsB: { battingTeamId: 's1-t2', runs: 175, wickets: 8, overs: 20.0, extras: 5, fours: 14, sixes: 6 },
    },
  ];

  const s2Scores = calculateTeamScores('season-2026', multiSeasonTeams, multiSeasonMatches);
  assert.equal(s2Scores.length, 2);
  assert.equal(s2Scores[0].teamId, 's2-t2');
  assert.equal(s2Scores[0].playerName, 'Rohan Deshmukh');
  assert.equal(s2Scores[0].matchesPlayed, 1);
  assert.equal(s2Scores[0].runsScored, 164);
  assert.equal(s2Scores[0].runsConceded, 160);
  assert.equal(s2Scores[0].wins, 1);
  assert.equal(s2Scores[0].losses, 0);
  assert.equal(s2Scores[0].points, 2);

  // Season 1 must remain strictly isolated from Season 2
  const s1Scores = calculateTeamScores('season-2025', multiSeasonTeams, multiSeasonMatches);
  assert.equal(s1Scores.length, 2);
  assert.equal(s1Scores[0].teamId, 's1-t1');
  assert.equal(s1Scores[0].matchesPlayed, 1);
  assert.equal(s1Scores[0].runsScored, 200);
  assert.equal(s1Scores[0].runsConceded, 175);
  assert.equal(s1Scores[0].wins, 1);
  assert.equal(s1Scores[0].points, 2);

  // Team records work strictly from matches + teams without player collections
  const recs = calculateTeamRecords(multiSeasonMatches, multiSeasonTeams, [
    { id: 'season-2026', name: 'Season 2', year: 2026, status: 'active', oversPerInnings: 20 },
    { id: 'season-2025', name: 'Season 1', year: 2025, status: 'completed', oversPerInnings: 20 },
  ]);
  assert.ok(recs.some((r) => r.label === 'Highest Team Score' && r.value === '200 runs'));
});

test('validateLogoFile allows PNG/JPG/JPEG/WebP up to 2MB and blocks invalid types or oversized files', () => {
  assert.equal(validateLogoFile({ name: 'dcpl-logo.png', type: 'image/png', size: 120_000 }).valid, true);
  assert.equal(validateLogoFile({ name: 'dcpl-logo.jpg', type: 'image/jpeg', size: 250_000 }).valid, true);
  assert.equal(validateLogoFile({ name: 'dcpl-logo.jpeg', type: 'image/jpeg', size: 250_000 }).valid, true);
  assert.equal(validateLogoFile({ name: 'dcpl-logo.webp', type: 'image/webp', size: 500_000 }).valid, true);

  assert.equal(validateLogoFile({ name: 'xss.svg', type: 'image/svg+xml', size: 1024 }).valid, false);
  assert.equal(validateLogoFile({ name: 'anim.gif', type: 'image/gif', size: 50_000 }).valid, false);
  assert.equal(validateLogoFile({ name: 'doc.pdf', type: 'application/pdf', size: 50_000 }).valid, false);
  assert.equal(validateLogoFile({ name: 'huge.png', type: 'image/png', size: LOGO_MAX_BYTES + 1 }).valid, false);
  assert.equal(validateLogoFile({ name: 'empty.png', type: 'image/png', size: 0 }).valid, false);
  assert.equal(validateLogoFile({ name: 'spoof.exe', type: 'image/png', size: 1024 }).valid, false);
});

test('validateTeamRegistration enforces 1 Team = 1 Player and blocks duplicate teams in the same season', () => {
  const existing: Team[] = [
    { id: 't1', seasonId: 's2', name: 'Royal Strikers', shortName: 'RST', primaryColor: '#F59E0B', captainName: 'Arjun' },
    { id: 't-old', seasonId: 's1', name: 'Valley Kings', shortName: 'VLK', primaryColor: '#10B981', captainName: 'Raju' },
  ];

  // Duplicate name in same season blocked (case-insensitive)
  const dupName = validateTeamRegistration(
    { name: 'royal strikers', shortName: 'RYS', playerName: 'Kiran', seasonId: 's2' },
    existing,
  );
  assert.equal(dupName.valid, false);

  // Duplicate short code in same season blocked
  const dupShort = validateTeamRegistration(
    { name: 'New Strikers', shortName: 'rst', playerName: 'Kiran', seasonId: 's2' },
    existing,
  );
  assert.equal(dupShort.valid, false);

  // Missing single player name blocked
  const missingPlayer = validateTeamRegistration(
    { name: 'New Strikers', shortName: 'NST', playerName: '', seasonId: 's2' },
    existing,
  );
  assert.equal(missingPlayer.valid, false);

  // Same name in a different season is allowed
  const differentSeason = validateTeamRegistration(
    { name: 'Valley Kings', shortName: 'VLK', playerName: 'Raju', seasonId: 's2' },
    existing,
  );
  assert.equal(differentSeason.valid, true);

  // Editing existing team allows keeping its own name & shortName
  const selfEdit = validateTeamRegistration(
    { name: 'Royal Strikers', shortName: 'RST', playerName: 'Arjun Varma', seasonId: 's2', editingTeamId: 't1' },
    existing,
  );
  assert.equal(selfEdit.valid, true);
});

test('validateMatchResult & validateNewMatch reject invalid cricket overs, bad scores, and duplicate fixtures', () => {
  assert.equal(isValidCricketOvers(19.5, 20), true);
  assert.equal(isValidCricketOvers(20.0, 20), true);
  assert.equal(isValidCricketOvers(18.6, 20), false); // .6 balls is invalid in cricket
  assert.equal(isValidCricketOvers(20.1, 20), false); // exceeds 20 overs limit

  const invalidOvers = validateMatchResult({
    status: 'completed',
    oversLimit: 20,
    teamAId: 't1',
    teamBId: 't2',
    teamARuns: 150,
    teamAWickets: 6,
    teamAOvers: 18.7,
    teamBRuns: 140,
    teamBWickets: 8,
    teamBOvers: 20.0,
    winnerTeamId: 't1',
  });
  assert.equal(invalidOvers.valid, false);

  const emptyCompleted = validateMatchResult({
    status: 'completed',
    oversLimit: 20,
    teamAId: 't1',
    teamBId: 't2',
    teamARuns: 0,
    teamAWickets: 0,
    teamAOvers: 0,
    teamBRuns: 0,
    teamBWickets: 0,
    teamBOvers: 0,
  });
  assert.equal(emptyCompleted.valid, false);

  const validCompleted = validateMatchResult({
    status: 'completed',
    oversLimit: 20,
    teamAId: 't1',
    teamBId: 't2',
    teamARuns: 175,
    teamAWickets: 5,
    teamAOvers: 20.0,
    teamBRuns: 176,
    teamBWickets: 4,
    teamBOvers: 19.3,
    winnerTeamId: 't2',
  });
  assert.equal(validCompleted.valid, true);

  // Duplicate same-day match blocked (regardless of teamA/teamB order)
  const dupFixture = validateNewMatch(
    {
      seasonId: 's2',
      teamAId: 't2',
      teamBId: 't1',
      venue: 'DCPL Main Arena',
      scheduledAt: '2026-04-10T19:00:00Z',
      stage: 'league',
    },
    sampleMatches,
  );
  assert.equal(dupFixture.valid, false);

  // Different day is allowed
  const nextDayFixture = validateNewMatch(
    {
      seasonId: 's2',
      teamAId: 't2',
      teamBId: 't1',
      venue: 'DCPL Main Arena',
      scheduledAt: '2026-04-15T19:00:00Z',
      stage: 'league',
    },
    sampleMatches,
  );
  assert.equal(nextDayFixture.valid, true);
});

test('planDemoDataCleanup deletes ONLY demo records and preserves all real teams, matches, and seasons', () => {
  const plan = planDemoDataCleanup(
    {
      seasons: [
        { id: 'season-2026', isDemo: true },
        { id: 'season-2025' }, // legacy starter seed ID without explicit flag
        { id: 'season-2027-real', isDemo: false },
        { id: 'season-2024-archive' }, // real historical season without isDemo flag
      ],
      teams: [
        { id: 's2-royal-strikers', isDemo: true },
        { id: 'real-team-1', isDemo: false },
        { id: 's1-royal-strikers', isDemo: false }, // explicitly marked real -> must be preserved!
      ],
      players: [{ id: 's2-p1', isDemo: true }],
      matches: [
        { id: 's2-m1', isDemo: true },
        { id: 'real-match-1', isDemo: false },
      ],
      performances: [{ id: 's2-m1_s2-p1', isDemo: true }],
      announcements: [
        { id: 'ann-1', isDemo: true },
        { id: 'real-ann-1', isDemo: false },
      ],
      notifications: [{ id: 'notif-1', isDemo: true }],
    },
    LEGACY_DEMO_RECORD_IDS,
  );

  assert.deepEqual(plan.demoIds.seasons, ['season-2026', 'season-2025']);
  assert.deepEqual(plan.demoIds.teams, ['s2-royal-strikers']);
  assert.deepEqual(plan.demoIds.matches, ['s2-m1']);
  assert.deepEqual(plan.demoIds.announcements, ['ann-1']);
  assert.equal(plan.preservedCounts.seasons, 2);
  assert.equal(plan.preservedCounts.teams, 2);
  assert.equal(plan.preservedCounts.matches, 1);
  assert.equal(plan.preservedCounts.announcements, 1);
  assert.equal(plan.totalDemoRecords, 8);
});

test('simplified match scoring auto-calculates outcomes, blocks invalid inputs, and stays compatible with legacy historical records', () => {
  // 1. Auto-calculate Team A win by runs
  const teamAWin = computeSimplifiedMatchOutcome({
    status: 'completed',
    matchNumber: 7,
    teamAId: 't1',
    teamAName: 'Royal Strikers',
    teamARuns: 168,
    teamAWickets: 6,
    teamBId: 't2',
    teamBName: 'Deccan Titans',
    teamBRuns: 150,
    teamBWickets: 9,
  });
  assert.equal(teamAWin.winnerTeamId, 't1');
  assert.equal(teamAWin.resultSummary, 'Royal Strikers won by 18 runs');

  // 2. Auto-calculate Team B chase win by wickets (singular & plural)
  const teamBChase = computeSimplifiedMatchOutcome({
    status: 'completed',
    teamAId: 't1',
    teamAName: 'Royal Strikers',
    teamARuns: 150,
    teamAWickets: 8,
    teamBId: 't2',
    teamBName: 'Deccan Titans',
    teamBRuns: 151,
    teamBWickets: 4,
  });
  assert.equal(teamBChase.winnerTeamId, 't2');
  assert.equal(teamBChase.resultSummary, 'Deccan Titans won by 6 wickets');

  // 3. Tied match and optional tie-breaker winner
  const tied = computeSimplifiedMatchOutcome({
    status: 'completed',
    teamAId: 't1',
    teamAName: 'Royal Strikers',
    teamARuns: 160,
    teamAWickets: 7,
    teamBId: 't2',
    teamBName: 'Deccan Titans',
    teamBRuns: 160,
    teamBWickets: 8,
  });
  assert.equal(tied.winnerTeamId, '');
  assert.equal(tied.resultSummary, 'Match tied');
  assert.equal(tied.isTie, true);

  const tieBreaker = computeSimplifiedMatchOutcome({
    status: 'completed',
    teamAId: 't1',
    teamAName: 'Royal Strikers',
    teamARuns: 160,
    teamAWickets: 7,
    teamBId: 't2',
    teamBName: 'Deccan Titans',
    teamBRuns: 160,
    teamBWickets: 8,
    selectedWinnerTeamId: 't2',
  });
  assert.equal(tieBreaker.winnerTeamId, 't2');
  assert.equal(tieBreaker.resultSummary, 'Deccan Titans won (Tie-breaker)');

  // 4. Reject impossible scores (runs in 0.0 overs, or contradictory winning team)
  const runsInZeroOvers = validateMatchResult({
    status: 'completed',
    oversLimit: 20,
    teamAId: 't1',
    teamBId: 't2',
    teamARuns: 120,
    teamAWickets: 4,
    teamAOvers: 0,
    teamBRuns: 100,
    teamBWickets: 8,
    teamBOvers: 20.0,
    winnerTeamId: 't1',
  });
  assert.equal(runsInZeroOvers.valid, false);

  const wrongWinner = validateMatchResult({
    status: 'completed',
    oversLimit: 20,
    teamAId: 't1',
    teamBId: 't2',
    teamARuns: 180,
    teamAWickets: 5,
    teamAOvers: 20.0,
    teamBRuns: 140,
    teamBWickets: 8,
    teamBOvers: 20.0,
    winnerTeamId: 't2', // contradicts runs!
  });
  assert.equal(wrongWinner.valid, false);

  // 5. Simplified innings without extras/fours/sixes compute identical team scores alongside legacy records
  const mixedMatches: Match[] = [
    sampleMatches[0], // legacy match containing extras/fours/sixes
    {
      id: 'm-simplified-new',
      seasonId: 's2',
      matchNumber: 3,
      stage: 'league',
      teamAId: 't1',
      teamBId: 't3',
      venue: 'DCPL Main Arena',
      scheduledAt: '2026-04-16T18:30:00Z',
      status: 'completed',
      oversLimit: 20,
      winnerTeamId: 't3',
      resultSummary: 'Metro Hurricanes won by 5 wickets',
      inningsA: { battingTeamId: 't1', runs: 140, wickets: 8, overs: 20.0 },
      inningsB: { battingTeamId: 't3', runs: 144, wickets: 5, overs: 18.4 },
    },
  ];

  const scores = calculateTeamScores('s2', teams, mixedMatches);
  const t1Score = scores.find((s) => s.teamId === 't1')!;
  const t3Score = scores.find((s) => s.teamId === 't3')!;
  assert.equal(t1Score.matchesPlayed, 2);
  assert.equal(t1Score.runsScored, 320); // 180 (legacy) + 140 (simplified)
  assert.equal(t1Score.runsConceded, 292); // 148 + 144
  assert.equal(t1Score.wins, 1);
  assert.equal(t1Score.losses, 1);
  assert.equal(t1Score.points, 2);
  assert.equal(t3Score.matchesPlayed, 1);
  assert.equal(t3Score.wins, 1);
  assert.equal(t3Score.points, 2);
});

test('validateDuoTeamRegistration enforces 1 combined Duo team = 2 distinct players and prevents duplicates', () => {
  const existingDuo: DuoTeam[] = [
    {
      id: 's2-duo-thunder',
      seasonId: 'season-2026',
      name: 'Team Thunder Duo',
      shortName: 'THD',
      primaryColor: '#F59E0B',
      player1Name: 'Rahul',
      player2Name: 'Charan',
    },
  ];

  // Identical Player 1 & Player 2 rejected
  assert.equal(
    validateDuoTeamRegistration(
      {
        name: 'Double Trouble',
        shortName: 'DBL',
        player1Name: 'Kiran',
        player2Name: 'kiran',
        seasonId: 'season-2026',
      },
      existingDuo,
    ).valid,
    false,
  );

  // Duplicate Duo team name rejected
  assert.equal(
    validateDuoTeamRegistration(
      {
        name: 'team thunder duo',
        shortName: 'TTD',
        player1Name: 'Kiran',
        player2Name: 'Surya',
        seasonId: 'season-2026',
      },
      existingDuo,
    ).valid,
    false,
  );

  // Duplicate player already in another Duo team rejected
  assert.equal(
    validateDuoTeamRegistration(
      {
        name: 'Blaze Duo',
        shortName: 'BLZ',
        player1Name: 'Charan',
        player2Name: 'Surya',
        seasonId: 'season-2026',
      },
      existingDuo,
    ).valid,
    false,
  );

  // Valid second Duo team accepted
  assert.equal(
    validateDuoTeamRegistration(
      {
        name: 'Firestorm Duo',
        shortName: 'FSD',
        player1Name: 'Vikram',
        player2Name: 'Siddharth',
        seasonId: 'season-2026',
      },
      existingDuo,
    ).valid,
    true,
  );

  // Same Duo team name & players allowed in a different season
  assert.equal(
    validateDuoTeamRegistration(
      {
        name: 'Team Thunder Duo',
        shortName: 'THD',
        player1Name: 'Rahul',
        player2Name: 'Charan',
        seasonId: 'season-2027',
      },
      existingDuo,
    ).valid,
    true,
  );
});

test('validateDuoMatch enforces 2 separate league matches per Duo team and blocks duplicates', () => {
  const duoTeams: DuoTeam[] = [
    {
      id: 'd1',
      seasonId: 's2',
      name: 'Team Thunder Duo',
      shortName: 'THD',
      primaryColor: '#F59E0B',
      player1Name: 'Rahul',
      player2Name: 'Charan',
    },
    {
      id: 'd2',
      seasonId: 's2',
      name: 'Firestorm Duo',
      shortName: 'FSD',
      primaryColor: '#EF4444',
      player1Name: 'Vikram',
      player2Name: 'Siddharth',
    },
    {
      id: 'd3',
      seasonId: 's2',
      name: 'Velocity Duo',
      shortName: 'VLD',
      primaryColor: '#10B981',
      player1Name: 'Karthik',
      player2Name: 'Pranav',
    },
  ];

  const existingMatches: DuoMatch[] = [
    {
      id: 'dm1',
      seasonId: 's2',
      matchNumber: 1,
      stage: 'league',
      duoTeamAId: 'd1',
      duoTeamBId: 'd2',
      teamAPlayerSlot: 1,
      teamAPlayerName: 'Rahul',
      teamBPlayerSlot: 1,
      teamBPlayerName: 'Vikram',
      venue: 'DCPL Main Arena',
      scheduledAt: '2026-04-12T17:00:00Z',
      status: 'completed',
      oversLimit: 10,
      winnerTeamId: 'd1',
      resultSummary: 'Team Thunder Duo won by 12 runs',
      inningsA: { battingTeamId: 'd1', runs: 110, wickets: 4, overs: 10.0 },
      inningsB: { battingTeamId: 'd2', runs: 98, wickets: 7, overs: 10.0 },
    },
    {
      id: 'dm2',
      seasonId: 's2',
      matchNumber: 2,
      stage: 'league',
      duoTeamAId: 'd1',
      duoTeamBId: 'd3',
      teamAPlayerSlot: 2,
      teamAPlayerName: 'Charan',
      teamBPlayerSlot: 1,
      teamBPlayerName: 'Karthik',
      venue: 'DCPL Main Arena',
      scheduledAt: '2026-04-13T17:00:00Z',
      status: 'completed',
      oversLimit: 10,
      winnerTeamId: 'd1',
      resultSummary: 'Team Thunder Duo won by 15 runs',
      inningsA: { battingTeamId: 'd1', runs: 115, wickets: 3, overs: 10.0 },
      inningsB: { battingTeamId: 'd3', runs: 100, wickets: 6, overs: 10.0 },
    },
  ];

  // d1 already has 2 separate league matches -> 3rd league match MUST be blocked
  const thirdLeague = validateDuoMatch(
    {
      seasonId: 's2',
      duoTeamAId: 'd1',
      duoTeamBId: 'd2',
      teamAPlayerSlot: 2,
      teamBPlayerSlot: 2,
      venue: 'DCPL Main Arena',
      scheduledAt: '2026-04-14T17:00:00Z',
      stage: 'league',
    },
    duoTeams,
    existingMatches,
  );
  assert.equal(thirdLeague.valid, false);

  // d2 vs d3 (each only has 1 league match so far) MUST be allowed
  const secondForD2D3 = validateDuoMatch(
    {
      seasonId: 's2',
      duoTeamAId: 'd2',
      duoTeamBId: 'd3',
      teamAPlayerSlot: 2,
      teamBPlayerSlot: 2,
      venue: 'DCPL Main Arena',
      scheduledAt: '2026-04-14T17:00:00Z',
      stage: 'league',
    },
    duoTeams,
    existingMatches,
  );
  assert.equal(secondForD2D3.valid, true);

  // Playoff Final allowed even after 2 league matches
  const duoFinal = validateDuoMatch(
    {
      seasonId: 's2',
      duoTeamAId: 'd1',
      duoTeamBId: 'd2',
      teamAPlayerSlot: 1,
      teamBPlayerSlot: 1,
      venue: 'DCPL Main Arena',
      scheduledAt: '2026-04-20T17:00:00Z',
      stage: 'final',
    },
    duoTeams,
    existingMatches,
  );
  assert.equal(duoFinal.valid, true);
});

test('calculateDuoPointsTable & calculateDuoTeamScores produce 1 combined row per Duo team, isolate seasons, and never mix with Normal DCPL', () => {
  const duoTeams: DuoTeam[] = [
    {
      id: 's2-d1',
      seasonId: 'season-2026',
      name: 'Team Thunder Duo',
      shortName: 'THD',
      primaryColor: '#F59E0B',
      player1Name: 'Rahul',
      player2Name: 'Charan',
    },
    {
      id: 's2-d2',
      seasonId: 'season-2026',
      name: 'Firestorm Duo',
      shortName: 'FSD',
      primaryColor: '#EF4444',
      player1Name: 'Vikram',
      player2Name: 'Siddharth',
    },
    {
      id: 's1-d1',
      seasonId: 'season-2025',
      name: 'Team Thunder Duo',
      shortName: 'THD',
      primaryColor: '#F59E0B',
      player1Name: 'Rahul',
      player2Name: 'Charan',
    },
    {
      id: 's1-d2',
      seasonId: 'season-2025',
      name: 'Firestorm Duo',
      shortName: 'FSD',
      primaryColor: '#EF4444',
      player1Name: 'Vikram',
      player2Name: 'Siddharth',
    },
  ];

  const duoMatches: DuoMatch[] = [
    {
      id: 's2-dm1',
      seasonId: 'season-2026',
      matchNumber: 1,
      stage: 'league',
      duoTeamAId: 's2-d1',
      duoTeamBId: 's2-d2',
      teamAPlayerSlot: 1,
      teamAPlayerName: 'Rahul',
      teamBPlayerSlot: 1,
      teamBPlayerName: 'Vikram',
      venue: 'Arena',
      scheduledAt: '2026-04-12T17:00:00Z',
      status: 'completed',
      oversLimit: 10,
      winnerTeamId: 's2-d1',
      resultSummary: 'Team Thunder Duo won by 20 runs',
      inningsA: { battingTeamId: 's2-d1', runs: 120, wickets: 4, overs: 10.0 },
      inningsB: { battingTeamId: 's2-d2', runs: 100, wickets: 7, overs: 10.0 },
    },
    {
      id: 's2-dm2',
      seasonId: 'season-2026',
      matchNumber: 2,
      stage: 'league',
      duoTeamAId: 's2-d1',
      duoTeamBId: 's2-d2',
      teamAPlayerSlot: 2,
      teamAPlayerName: 'Charan',
      teamBPlayerSlot: 2,
      teamBPlayerName: 'Siddharth',
      venue: 'Arena',
      scheduledAt: '2026-04-14T17:00:00Z',
      status: 'completed',
      oversLimit: 10,
      winnerTeamId: 's2-d2',
      resultSummary: 'Firestorm Duo won by 6 wickets',
      inningsA: { battingTeamId: 's2-d1', runs: 90, wickets: 6, overs: 10.0 },
      inningsB: { battingTeamId: 's2-d2', runs: 92, wickets: 4, overs: 9.0 },
    },
    {
      id: 's1-dm1',
      seasonId: 'season-2025',
      matchNumber: 1,
      stage: 'league',
      duoTeamAId: 's1-d1',
      duoTeamBId: 's1-d2',
      teamAPlayerSlot: 1,
      teamAPlayerName: 'Rahul',
      teamBPlayerSlot: 1,
      teamBPlayerName: 'Vikram',
      venue: 'Arena',
      scheduledAt: '2025-05-01T17:00:00Z',
      status: 'completed',
      oversLimit: 10,
      winnerTeamId: 's1-d2',
      resultSummary: 'Firestorm Duo won by 10 runs',
      inningsA: { battingTeamId: 's1-d2', runs: 130, wickets: 5, overs: 10.0 },
      inningsB: { battingTeamId: 's1-d1', runs: 120, wickets: 8, overs: 10.0 },
    },
  ];

  // Strictly 2 rows in Season 2 (1 row per combined Duo team, never 4 rows for individual players)
  const s2Table = calculateDuoPointsTable('season-2026', duoTeams, duoMatches);
  assert.equal(s2Table.length, 2);
  const thunder = s2Table.find((r) => r.duoTeamId === 's2-d1')!;
  const firestorm = s2Table.find((r) => r.duoTeamId === 's2-d2')!;

  assert.equal(thunder.player1Name, 'Rahul');
  assert.equal(thunder.player2Name, 'Charan');
  assert.equal(thunder.played, 2);
  assert.equal(thunder.won, 1);
  assert.equal(thunder.lost, 1);
  assert.equal(thunder.points, 2);
  assert.equal(thunder.runsScored, 210); // 120 (Rahul) + 90 (Charan) combined!
  assert.equal(firestorm.played, 2);
  assert.equal(firestorm.runsScored, 192);

  // Season 1 strictly isolated
  const s1Table = calculateDuoPointsTable('season-2025', duoTeams, duoMatches);
  assert.equal(s1Table.length, 2);
  assert.equal(s1Table[0].duoTeamId, 's1-d2');
  assert.equal(s1Table[0].points, 2);
  assert.equal(s1Table[0].played, 1);

  // Duo team scores match combined totals
  const s2DuoScores = calculateDuoTeamScores('season-2026', duoTeams, duoMatches);
  assert.equal(s2DuoScores.length, 2);
  assert.equal(s2DuoScores.find((r) => r.duoTeamId === 's2-d1')?.runsScored, 210);

  // planDemoDataCleanup separates demo vs real Duo Championship records cleanly
  const cleanup = planDemoDataCleanup(
    {
      seasons: [],
      teams: [],
      duoTeams: [
        { id: 's2-duo-thunder', isDemo: true },
        { id: 'real-duo-team-1', isDemo: false },
      ],
      players: [],
      matches: [],
      duoMatches: [
        { id: 's2-duo-m1', isDemo: true },
        { id: 'real-duo-match-1', isDemo: false },
      ],
      performances: [],
      announcements: [],
      notifications: [],
    },
    LEGACY_DEMO_RECORD_IDS,
  );
  assert.deepEqual(cleanup.demoIds.duoTeams, ['s2-duo-thunder']);
  assert.deepEqual(cleanup.demoIds.duoMatches, ['s2-duo-m1']);
  assert.equal(cleanup.preservedCounts.duoTeams, 1);
  assert.equal(cleanup.preservedCounts.duoMatches, 1);
});

test('19.4 overs equals 118 legal balls (not 19.4 decimal) and multi-decimal overs like 19.45 are rejected', () => {
  assert.equal(oversToBalls(19.4), 118);
  assert.equal(ballsToOvers(118), 19.4);
  // 189 runs in 19.4 overs (118 balls) => 189 / (118 / 6) = 9.610169... -> 9.61 (NOT 189 / 19.4 = 9.74)
  assert.equal(calculateRunRate(189, 19.4), 9.61);
  assert.equal(isValidCricketOvers(19.4, 20), true);
  assert.equal(isValidCricketOvers(19.45, 20), false);
  assert.equal(isValidCricketOvers(19.6, 20), false);
});

test('No-Result matches award 1 point each and do NOT distort NRR in Normal DCPL or Duo Championship', () => {
  const nrMatches: Match[] = [
    sampleMatches[0], // t1 beat t2 with NRR +1.600 / -1.600
    {
      id: 'm-nr',
      seasonId: 's2',
      matchNumber: 3,
      stage: 'league',
      teamAId: 't1',
      teamBId: 't3',
      venue: 'DCPL Main Arena',
      scheduledAt: '2026-04-12T18:30:00Z',
      status: 'completed',
      oversLimit: 20,
      resultSummary: 'No Result (Abandoned due to rain)',
      inningsA: { battingTeamId: 't1', runs: 42, wickets: 1, overs: 4.0 },
    },
  ];

  const standings = calculatePointsTable('s2', teams, nrMatches);
  const t1 = standings.find((s) => s.teamId === 't1')!;
  const t3 = standings.find((s) => s.teamId === 't3')!;
  assert.equal(t1.points, 3);
  assert.equal(t1.noResult, 1);
  assert.equal(t1.netRunRate, 1.6); // unchanged by abandoned match!
  assert.equal(t3.points, 1);
  assert.equal(t3.noResult, 1);
  assert.equal(t3.netRunRate, 0);

  const scores = calculateTeamScores('s2', teams, nrMatches);
  assert.equal(scores.find((s) => s.teamId === 't1')!.netRunRate, 1.6);
  assert.equal(scores.find((s) => s.teamId === 't3')!.netRunRate, 0);

  const duoTeams: DuoTeam[] = [
    { id: 'd1', seasonId: 's2', name: 'Duo One', shortName: 'DU1', primaryColor: '#F59E0B', player1Name: 'A', player2Name: 'B' },
    { id: 'd2', seasonId: 's2', name: 'Duo Two', shortName: 'DU2', primaryColor: '#3B82F6', player1Name: 'C', player2Name: 'D' },
  ];
  const duoNrMatches: DuoMatch[] = [
    {
      id: 'dm-nr',
      seasonId: 's2',
      matchNumber: 1,
      stage: 'league',
      duoTeamAId: 'd1',
      duoTeamBId: 'd2',
      teamAPlayerSlot: 1,
      teamAPlayerName: 'A',
      teamBPlayerSlot: 1,
      teamBPlayerName: 'C',
      venue: 'Arena',
      scheduledAt: '2026-04-12T18:30:00Z',
      status: 'completed',
      oversLimit: 10,
      resultSummary: 'No Result',
      inningsA: { battingTeamId: 'd1', runs: 30, wickets: 1, overs: 3.0 },
    },
  ];
  const duoTable = calculateDuoPointsTable('s2', duoTeams, duoNrMatches);
  assert.equal(duoTable[0].points, 1);
  assert.equal(duoTable[0].noResult, 1);
  assert.equal(duoTable[0].netRunRate, 0);
  const duoScores = calculateDuoTeamScores('s2', duoTeams, duoNrMatches);
  assert.equal(duoScores[0].netRunRate, 0);
});

test('calculatePlayerStats accumulates fours and sixes accurately across innings', () => {
  const perfList: PlayerPerformance[] = [
    {
      id: 'p1-m1',
      matchId: 'm1',
      seasonId: 's2',
      teamId: 't1',
      playerId: 'p1',
      runs: 54,
      ballsFaced: 30,
      fours: 6,
      sixes: 3,
      dismissal: 'c Nair b Rao',
      oversBowled: 0,
      runsConceded: 0,
      wickets: 0,
      maidens: 0,
      catches: 0,
      stumpings: 0,
      runOuts: 0,
    },
    {
      id: 'p1-m2',
      matchId: 'm2',
      seasonId: 's2',
      teamId: 't1',
      playerId: 'p1',
      runs: 28,
      ballsFaced: 18,
      fours: 2,
      sixes: 2,
      dismissal: 'not out',
      oversBowled: 0,
      runsConceded: 0,
      wickets: 0,
      maidens: 0,
      catches: 0,
      stumpings: 0,
      runOuts: 0,
    },
  ];
  const stats = calculatePlayerStats(players, perfList, teams, 's2');
  const p1 = stats.find((s) => s.playerId === 'p1')!;
  assert.equal(p1.fours, 8);
  assert.equal(p1.sixes, 5);
});
