import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeHistoricalImport,
  buildPlayerStatusUpdate,
  detectSeasonChampion,
  generateHistoricalImportTemplate,
  isPlayerSelectableForNewMatches,
  planRealDeletionImpact,
  planSelectivePlayerPerformanceRemoval,
  selectRecordsForImport,
  validateRedoCapability,
  validateUndoCapability,
  type ExistingDataset,
} from './dataManagementEngine';
import type { Match, Player, PlayerPerformance, RecentUpdateRecord, Season, Team } from '../types/cricket';

const emptyDb: ExistingDataset = {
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

test('generateHistoricalImportTemplate passes strict validation with zero errors on empty DB', () => {
  const tpl = generateHistoricalImportTemplate();
  const plan = analyzeHistoricalImport(tpl, emptyDb);
  assert.equal(plan.valid, true, `Expected valid template, got errors: ${plan.errors.join('; ')}`);
  assert.equal(plan.counts.seasons.newCount, 2);
  assert.equal(plan.counts.players.newCount, 4);
  assert.equal(plan.counts.matches.newCount, 2);
  assert.equal(plan.counts.performances.newCount, 2);
  assert.equal(plan.counts.champions.newCount, 2);
  assert.equal(plan.counts.seasonAwards.newCount, 1);
  assert.equal(plan.totalDuplicateRecords, 0);
});

test('analyzeHistoricalImport detects duplicates and skips them unless overwrite is explicitly confirmed', () => {
  const tpl = generateHistoricalImportTemplate();
  const existingWithSeason1: ExistingDataset = {
    ...emptyDb,
    seasons: [tpl.seasons[0]],
    teams: [tpl.teams[0]],
    players: [tpl.players[0]],
    matches: [tpl.matches[0]],
  };

  const plan = analyzeHistoricalImport(tpl, existingWithSeason1);
  assert.equal(plan.valid, true);
  assert.equal(plan.counts.seasons.duplicateCount, 1);
  assert.equal(plan.counts.seasons.newCount, 1);
  assert.equal(plan.counts.teams.duplicateCount, 1);
  assert.equal(plan.counts.players.duplicateCount, 1);
  assert.equal(plan.counts.matches.duplicateCount, 1);

  const safeOnly = selectRecordsForImport(plan, 'skip_duplicates');
  assert.equal(safeOnly.seasons.length, 1);
  assert.equal(safeOnly.seasons[0].id, 'season_2');
  assert.equal(safeOnly.teams.some((t) => t.id === 's1_team_alpha'), false);

  const withOverwrite = selectRecordsForImport(plan, 'overwrite_confirmed');
  assert.equal(withOverwrite.seasons.length, 2);
});

test('analyzeHistoricalImport rejects invalid overs, bad IDs, and self-playing matches', () => {
  const broken = {
    version: '2.3-historical-import',
    seasons: [{ id: 'bad season id!', name: 'S1', year: 2024, status: 'completed', oversPerInnings: 20 }],
    teams: [{ id: 't1', seasonId: 'missing_season', name: 'Team One', shortName: 'T1', primaryColor: '#fff' }],
    players: [],
    matches: [
      {
        id: 'm1',
        seasonId: 'missing_season',
        matchNumber: 1,
        stage: 'final',
        teamAId: 't1',
        teamBId: 't1',
        venue: 'Arena',
        scheduledAt: '2024-04-01',
        status: 'completed',
        oversLimit: 20,
        inningsA: { battingTeamId: 't1', runs: 120, wickets: 4, overs: 19.7 },
      },
    ],
    performances: [],
  };

  const plan = analyzeHistoricalImport(broken, emptyDb);
  assert.equal(plan.valid, false);
  assert.ok(plan.errors.some((e) => e.includes('invalid or missing id')));
  assert.ok(plan.errors.some((e) => e.includes('cannot be the same team')));
  assert.ok(plan.errors.some((e) => e.includes('valid cricket overs')));
});

test('detectSeasonChampion detects champion from completed Final and refuses incomplete seasons', () => {
  const season1: Season = { id: 's1', name: 'DCPL Season 1', year: 2024, status: 'completed', oversPerInnings: 20 };
  const season2: Season = { id: 's2', name: 'DCPL Season 2', year: 2025, status: 'active', oversPerInnings: 20 };
  const teams: Team[] = [
    { id: 't1', seasonId: 's1', name: 'Krypton XI', shortName: 'KRY', primaryColor: '#000', captainName: 'Krypton' },
    { id: 't2', seasonId: 's1', name: 'ZOTSAI XI', shortName: 'ZOT', primaryColor: '#000', captainName: 'ZOTSAI' },
  ];
  const matches: Match[] = [
    {
      id: 'm_final',
      seasonId: 's1',
      matchNumber: 10,
      stage: 'final',
      teamAId: 't1',
      teamBId: 't2',
      venue: 'Arena',
      scheduledAt: '2024-04-15',
      status: 'completed',
      oversLimit: 20,
      winnerTeamId: 't1',
      resultSummary: 'Krypton XI won by 22 runs',
    },
  ];

  const detected = detectSeasonChampion(season1, 'normal', teams, [], matches, [], []);
  assert.equal(detected.status, 'detected');
  assert.equal(detected.confidence, 'final_match');
  assert.equal(detected.candidate?.championTeamName, 'Krypton XI');
  assert.equal(detected.candidate?.runnerUpTeamName, 'ZOTSAI XI');
  assert.equal(detected.alreadyExists, false);

  const duplicateCheck = detectSeasonChampion(season1, 'normal', teams, [], matches, [], [
    {
      id: 'champ_s1_normal',
      seasonId: 's1',
      seasonName: 'DCPL Season 1',
      seasonNumber: 1,
      year: 2024,
      competition: 'normal',
      championTeamId: 't1',
      championTeamName: 'Krypton XI',
      championPlayers: ['Krypton'],
      confirmed: true,
      published: true,
    },
  ]);
  assert.equal(duplicateCheck.alreadyExists, true);

  const incomplete = detectSeasonChampion(season2, 'normal', [], [], [], [], []);
  assert.equal(incomplete.status, 'incomplete');
  assert.equal(incomplete.candidate, undefined);
});

test('player status lifecycle, retirement, Left DCPL, and Active-only match selection work safely', () => {
  const player: Player = {
    id: 'p1',
    careerId: 'krypton',
    seasonId: 's1',
    teamId: 't1',
    name: 'Krypton',
    role: 'all-rounder',
    status: 'Active',
  };

  assert.equal(isPlayerSelectableForNewMatches(player), true);

  const retired = buildPlayerStatusUpdate(player, 'Retired', 'Retired after winning title', 'DCPL Administrator', '2026-01-10T00:00:00Z');
  assert.equal(retired.status, 'Retired');
  assert.equal(retired.statusHistory.length, 1);
  assert.equal(isPlayerSelectableForNewMatches({ status: retired.status }), false);
  assert.equal(isPlayerSelectableForNewMatches({ status: retired.status }, true), true);

  const left = buildPlayerStatusUpdate(
    { status: retired.status, statusHistory: retired.statusHistory },
    'Left DCPL',
    'Relocated',
    'DCPL Administrator',
    '2026-02-01T00:00:00Z',
  );
  assert.equal(left.status, 'Left DCPL');
  assert.equal(left.statusHistory.length, 2);
});

test('selective player performance removal isolates only the target player and protects match results', () => {
  const players: Player[] = [
    { id: 'p_gaurang', careerId: 'gaurang', seasonId: 's1', teamId: 't1', name: 'Gaurang', role: 'batsman', status: 'Left DCPL' },
    { id: 'p_krypton', careerId: 'krypton', seasonId: 's1', teamId: 't2', name: 'Krypton', role: 'all-rounder', status: 'Active' },
  ];
  const performances: PlayerPerformance[] = [
    { id: 'm1_p_gaurang', matchId: 'm1', seasonId: 's1', teamId: 't1', playerId: 'p_gaurang', runs: 45, ballsFaced: 30, dismissal: 'out', oversBowled: 0, runsConceded: 0, wickets: 0, maidens: 0, catches: 0, stumpings: 0, runOuts: 0 },
    { id: 'm1_p_krypton', matchId: 'm1', seasonId: 's1', teamId: 't2', playerId: 'p_krypton', runs: 80, ballsFaced: 50, dismissal: 'not out', oversBowled: 4, runsConceded: 20, wickets: 3, maidens: 0, catches: 1, stumpings: 0, runOuts: 0 },
  ];
  const matches: Match[] = [
    { id: 'm1', seasonId: 's1', matchNumber: 1, stage: 'league', teamAId: 't1', teamBId: 't2', venue: 'Arena', scheduledAt: '2026-01-01', status: 'completed', oversLimit: 20, winnerTeamId: 't2', resultSummary: 'Krypton won by 35 runs' },
  ];

  const removalPlan = planSelectivePlayerPerformanceRemoval('gaurang', players, performances, matches);
  assert.equal(removalPlan.performancesToDelete.length, 1);
  assert.equal(removalPlan.performancesToDelete[0].id, 'm1_p_gaurang');
  assert.equal(removalPlan.affectedMatches.length, 1);
  assert.equal(removalPlan.preservesMatchResults, true);
  assert.equal(removalPlan.preservesTeamPoints, true);
  assert.equal(removalPlan.preservesOtherPlayers, true);
});

test('deletion impact preview and undo capability validate accurately', () => {
  const tpl = generateHistoricalImportTemplate();
  const db: ExistingDataset = {
    seasons: tpl.seasons,
    teams: tpl.teams,
    duoTeams: [],
    players: tpl.players,
    matches: tpl.matches,
    duoMatches: [],
    performances: tpl.performances,
    champions: tpl.champions || [],
    seasonAwards: tpl.seasonAwards || [],
    announcements: [],
  };

  const matchImpact = planRealDeletionImpact('match', 's1_match_1', db);
  assert.equal(matchImpact.recalculatesStandings, true);
  assert.equal(matchImpact.relatedCounts[0].count, 2);

  const undoDelete: RecentUpdateRecord = {
    id: 'upd_1',
    action: 'delete',
    entityType: 'champion',
    entityId: 'champ_season_1_normal',
    recordName: 'Season 1 Champion',
    summary: 'Deleted champion',
    collectionName: 'champions',
    actorName: 'DCPL Administrator',
    canUndo: true,
    undone: false,
    createdAt: '2026-12-15T00:00:00Z',
    beforeSnapshot: { id: 'champ_season_1_normal', championTeamName: 'Example Strikers' },
  };
  assert.equal(validateUndoCapability(undoDelete).operation, 'restore_snapshot');
  assert.equal(validateUndoCapability({ ...undoDelete, undone: true }).allowed, false);

  const undoImport: RecentUpdateRecord = {
    ...undoDelete,
    action: 'import',
    entityType: 'import_batch',
    collectionName: 'multi',
    beforeSnapshot: undefined,
    batchDocRefs: [{ col: 'seasons', id: 'season_1' }],
  };
  assert.equal(validateUndoCapability(undoImport).operation, 'revert_import_batch');

  const undoneManualStat: RecentUpdateRecord = {
    id: 'upd_aniket',
    action: 'create',
    entityType: 'manualPlayerStat',
    entityId: 'mstat_aniket_demo',
    recordName: 'ANIKET (SEASON (DEMO))',
    summary: 'Saved manual stats for ANIKET — SEASON (DEMO) (132M, 6134R, 130W)',
    collectionName: 'manualPlayerStats',
    actorName: 'DCPL Administrator',
    canUndo: false,
    undone: true,
    createdAt: '2026-12-15T13:22:14Z',
    afterSnapshot: { id: 'mstat_aniket_demo', playerName: 'ANIKET', runs: 6134, wickets: 130 },
  };
  assert.equal(validateRedoCapability(undoneManualStat).allowed, true);
  assert.equal(validateRedoCapability({ ...undoneManualStat, undone: false }).allowed, false);
  assert.equal(validateRedoCapability({ ...undoneManualStat, afterSnapshot: undefined }).allowed, false);
});
