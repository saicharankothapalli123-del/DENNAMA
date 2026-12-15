import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  analyzeHistoricalImport,
  generateHistoricalImportTemplate,
  type ExistingDataset,
} from './dataManagementEngine';
import { calculateDuoPointsTable, calculatePointsTable } from './cricketEngine';
import {
  buildAnnouncementWritePayload,
  buildBackupWritePayload,
  buildChampionWritePayload,
  buildDuoMatchWritePayload,
  buildDuoStandingWritePayload,
  buildDuoTeamWritePayload,
  buildManualPlayerStatWritePayload,
  buildMatchWritePayload,
  buildPerformanceWritePayload,
  buildPlayerWritePayload,
  buildSeasonAwardWritePayload,
  buildSeasonWritePayload,
  buildStandingWritePayload,
  buildTeamWritePayload,
  evaluateAdminWriteAccess,
  formatReadableFirestoreError,
} from './firestorePayloadSanitizer';

const rulesSource = fs.readFileSync('firestore.rules', 'utf8');

/**
 * Extracts the exact `data.keys().hasOnly([...])` and `data.keys().hasAll([...])`
 * field lists directly from `firestore.rules` for a given `isValid*` helper function,
 * proving 1-to-1 mathematical synchronicity between our TypeScript payload builders
 * and the deployed Firestore Security Rules!
 */
function extractRuleKeys(validatorName: string): { hasAll: string[]; hasOnly: string[] } {
  const start = rulesSource.indexOf(`function ${validatorName}(data)`);
  assert.ok(start !== -1, `Validator ${validatorName} not found in firestore.rules`);
  const end = rulesSource.indexOf('\n    }', start);
  const body = rulesSource.slice(start, end);

  const parseList = (method: 'hasAll' | 'hasOnly'): string[] => {
    const regex = new RegExp(`data\\.keys\\(\\)\\.${method}\\(\\[([\\s\\S]*?)\\]\\)`);
    const match = body.match(regex);
    assert.ok(match, `${method} missing in ${validatorName}`);
    return [...match[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  };

  return {
    hasAll: parseList('hasAll'),
    hasOnly: parseList('hasOnly'),
  };
}

function extractUpdateAffectedKeys(collectionName: string): string[] {
  const start = rulesSource.indexOf(`match /${collectionName}/`);
  assert.ok(start !== -1, `match /${collectionName}/ not found in firestore.rules`);
  const updateStart = rulesSource.indexOf('allow update:', start);
  const end = rulesSource.indexOf('allow delete:', updateStart);
  const block = rulesSource.slice(updateStart, end);
  const match = block.match(/affectedKeys\(\)\.hasOnly\(\[([\s\S]*?)\]\)/);
  assert.ok(match, `affectedKeys().hasOnly(...) missing in ${collectionName} allow update`);
  return [...match[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
}

function assertMatchesRules(
  validatorName: string,
  payload: Record<string, unknown>,
  timestampFields: string[],
  collectionForUpdate?: string,
  updatePayload?: Record<string, unknown>,
) {
  const { hasAll, hasOnly } = extractRuleKeys(validatorName);
  const createKeys = [...Object.keys(payload), ...timestampFields];

  for (const reqKey of hasAll) {
    assert.ok(
      createKeys.includes(reqKey),
      `${validatorName}: required key "${reqKey}" missing from payload (${createKeys.join(', ')})`,
    );
  }
  for (const key of createKeys) {
    assert.ok(
      hasOnly.includes(key),
      `${validatorName}: disallowed/shadow key "${key}" present in payload! Allowed: ${hasOnly.join(', ')}`,
    );
  }

  if (collectionForUpdate) {
    const allowedUpdateKeys = extractUpdateAffectedKeys(collectionForUpdate);
    const updObj = updatePayload ? { ...updatePayload } : { ...payload };
    delete updObj.id;
    delete updObj.createdAt;
    delete updObj.updatedAt;
    for (const key of [...Object.keys(updObj), 'updatedAt']) {
      assert.ok(
        allowedUpdateKeys.includes(key),
        `${collectionForUpdate} allow update: key "${key}" is NOT in affectedKeys().hasOnly([${allowedUpdateKeys.join(', ')}])`,
      );
    }
  }
}

const emptyDataset: ExistingDataset = {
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

test('every collection payload emitted by Historical JSON Import strictly satisfies firestore.rules hasAll, hasOnly, and allow update affectedKeys', () => {
  const template = generateHistoricalImportTemplate();
  const plan = analyzeHistoricalImport(template, emptyDataset);
  assert.equal(plan.valid, true, `Template must validate cleanly: ${plan.errors.join('; ')}`);
  assert.ok(plan.normalizedPayload, 'normalizedPayload should exist');

  const p = plan.normalizedPayload;

  for (const s of p.seasons) {
    assertMatchesRules('isValidSeason', buildSeasonWritePayload(s), ['createdAt', 'updatedAt'], 'seasons');
  }
  for (const t of p.teams) {
    assertMatchesRules('isValidTeam', buildTeamWritePayload(t), ['createdAt', 'updatedAt'], 'teams');
  }
  for (const dt of p.duoTeams || []) {
    assertMatchesRules('isValidDuoTeam', buildDuoTeamWritePayload(dt), ['createdAt', 'updatedAt'], 'duoTeams');
  }
  for (const pl of p.players) {
    assertMatchesRules('isValidPlayer', buildPlayerWritePayload(pl), ['createdAt', 'updatedAt'], 'players');
  }
  for (const m of p.matches) {
    assertMatchesRules('isValidMatch', buildMatchWritePayload(m), ['createdAt', 'updatedAt'], 'matches');
  }
  for (const dm of p.duoMatches || []) {
    assertMatchesRules('isValidDuoMatch', buildDuoMatchWritePayload(dm), ['createdAt', 'updatedAt'], 'duoMatches');
  }
  for (const pf of p.performances) {
    assertMatchesRules(
      'isValidPerformance',
      buildPerformanceWritePayload(pf, false),
      ['createdAt', 'updatedAt'],
      'performances',
      buildPerformanceWritePayload(pf, true),
    );
  }
  for (const ch of p.champions || []) {
    assertMatchesRules('isValidChampionRecord', buildChampionWritePayload(ch), ['createdAt', 'updatedAt'], 'champions');
  }
  for (const aw of p.seasonAwards || []) {
    assertMatchesRules('isValidSeasonAward', buildSeasonAwardWritePayload(aw), ['createdAt', 'updatedAt'], 'seasonAwards');
  }
  for (const ann of p.announcements || []) {
    assertMatchesRules('isValidAnnouncement', buildAnnouncementWritePayload(ann), ['createdAt', 'updatedAt'], 'announcements');
  }

  // Backup metadata
  const backup = buildBackupWritePayload({
    id: 'pre_import_12345',
    label: 'Pre-historical-import backup (2026-12-15)',
    seasonCount: 1,
    teamCount: 2,
    matchCount: 1,
  });
  assertMatchesRules('isValidBackupSnapshot', backup, ['createdAt']);
});

test('standings and duoStandings payload builders strip UI-only shortName & primaryColor so firestore.rules NEVER denies stBatch.commit()', () => {
  const template = generateHistoricalImportTemplate();
  const plan = analyzeHistoricalImport(template, emptyDataset);
  assert.ok(plan.normalizedPayload);
  const p = plan.normalizedPayload;

  for (const s of p.seasons) {
    const standings = calculatePointsTable(s.id, p.teams, p.matches);
    assert.ok(standings.length > 0, `Expected calculated standings for ${s.id}`);
    for (const st of standings) {
      // Prove raw Standing object DOES carry shortName/primaryColor (the original bug!)
      assert.ok('shortName' in st && 'primaryColor' in st, 'Raw Standing has UI-only fields');
      const clean = buildStandingWritePayload(st);
      assert.equal('shortName' in clean, false, 'shortName must be stripped from Firestore standings write');
      assert.equal('primaryColor' in clean, false, 'primaryColor must be stripped from Firestore standings write');
      assertMatchesRules('isValidStanding', clean, ['updatedAt']);
    }

    const duoStandings = calculateDuoPointsTable(s.id, p.duoTeams || [], p.duoMatches || []);
    for (const dst of duoStandings) {
      const clean = buildDuoStandingWritePayload(dst);
      assert.equal('shortName' in clean, false, 'shortName must be stripped from Firestore duoStandings write');
      assert.equal('primaryColor' in clean, false, 'primaryColor must be stripped from Firestore duoStandings write');
      assertMatchesRules('isValidDuoStanding', clean, ['updatedAt']);
    }
  }
});

test('admin write access gate strictly allows verified admin and blocks normal, unverified, and unauthenticated users', () => {
  assert.equal(
    evaluateAdminWriteAccess({ signedIn: true, emailVerified: true, isAuthorizedAdmin: true }).allowed,
    true,
  );

  const unauth = evaluateAdminWriteAccess({ signedIn: false, emailVerified: false, isAuthorizedAdmin: false });
  assert.equal(unauth.allowed, false);
  assert.match(unauth.reason || '', /sign-in is required/i);

  const unverified = evaluateAdminWriteAccess({ signedIn: true, emailVerified: false, isAuthorizedAdmin: true });
  assert.equal(unverified.allowed, false);
  assert.match(unverified.reason || '', /not verified/i);

  const normalUser = evaluateAdminWriteAccess({ signedIn: true, emailVerified: true, isAuthorizedAdmin: false });
  assert.equal(normalUser.allowed, false);
  assert.match(normalUser.reason || '', /does not have DCPL Administrator permissions/i);
});

test('formatReadableFirestoreError extracts exact failing operation & collection path cleanly', () => {
  const err = new Error(
    JSON.stringify({
      error: 'Missing or insufficient permissions.',
      operationType: 'write',
      path: 'standings/season-1_team-1',
      authInfo: { userId: 'uid123', emailVerified: true },
    }),
  );
  const formatted = formatReadableFirestoreError(err);
  assert.match(formatted, /WRITE/);
  assert.match(formatted, /standings\/season-1_team-1/);
  assert.match(formatted, /Permission denied/);
});

test('firestore.rules checks bootstrapped admin email case-insensitively while requiring email_verified == true', () => {
  assert.ok(
    rulesSource.includes("request.auth.token.email.lower() == 'kothapallesaicharan18@gmail.com'"),
    'isBootstrappedAdmin must compare email case-insensitively',
  );
  assert.ok(
    rulesSource.includes('request.auth.token.email_verified == true'),
    'isVerified must strictly enforce email_verified == true',
  );
});

test('manualPlayerStats, manualOverride standings, and awardType seasonAwards payloads strictly match firestore.rules', () => {
  const manualStatPayload = buildManualPlayerStatWritePayload({
    id: 'mstat_krypton_season-2027-mxoj1p39',
    careerId: 'krypton',
    playerId: 'player_krypton',
    playerName: 'KRYPTON',
    seasonId: 'season-2027-mxoj1p39',
    seasonName: 'SEASON 01',
    teamName: 'CHARANZ',
    matchesPlayed: 8,
    matchesWon: 6,
    matchesLost: 2,
    runs: 342,
    wickets: 11,
    battingAverage: 48.86,
    strikeRate: 152.4,
    bowlingAverage: 17.5,
    economyRate: 7.2,
    highestScore: 89,
    highestScoreNotOut: true,
    bestBowlingWickets: 3,
    bestBowlingRuns: 19,
    playerOfTheMatchAwards: 3,
    hatTricks: 1,
    fifties: 3,
    hundreds: 0,
    catches: 4,
    manualRankOverride: 1,
    manualRatingOverride: 912.5,
    notes: 'Verified from official scoresheet',
    overrideAutoCalc: true,
    isDemo: false,
  });
  assertMatchesRules(
    'isValidManualPlayerStat',
    manualStatPayload,
    ['createdAt', 'updatedAt'],
    'manualPlayerStats',
  );

  const manualStandingPayload = buildStandingWritePayload({
    id: 'season-2027-mxoj1p39_cz',
    seasonId: 'season-2027-mxoj1p39',
    teamId: 'cz',
    teamName: 'CHARANZ',
    shortName: 'CZ',
    primaryColor: '#38BDF8',
    played: 5,
    won: 4,
    lost: 1,
    tied: 0,
    noResult: 0,
    points: 8,
    runsScored: 640,
    oversFaced: 50,
    runsConceded: 590,
    oversBowled: 50,
    netRunRate: 1.0,
    form: ['W', 'W', 'L', 'W', 'W'],
    manualOverride: true,
    manualNote: 'Adjusted +2 penalty reversal',
  });
  assert.equal(manualStandingPayload.manualOverride, true);
  assertMatchesRules('isValidStanding', manualStandingPayload, ['updatedAt']);

  const manualDuoStandingPayload = buildDuoStandingWritePayload({
    id: 'season-2027-mxoj1p39_duo1',
    seasonId: 'season-2027-mxoj1p39',
    duoTeamId: 'duo1',
    duoTeamName: 'CHARANZ DUO',
    shortName: 'CZD',
    primaryColor: '#F59E0B',
    player1Name: 'KRYPTON',
    player2Name: 'SAI',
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
    manualOverride: true,
    manualNote: 'Verified duo table adjustment',
  });
  assert.equal(manualDuoStandingPayload.manualOverride, true);
  assertMatchesRules('isValidDuoStanding', manualDuoStandingPayload, ['updatedAt']);

  const awardPayload = buildSeasonAwardWritePayload({
    id: 'award_season-2027_orange',
    seasonId: 'season-2027-mxoj1p39',
    seasonName: 'SEASON 01',
    seasonNumber: 1,
    year: 2027,
    awardType: 'Orange Cap',
    playerId: 'player_krypton',
    careerId: 'krypton',
    playerName: 'KRYPTON',
    teamName: 'CHARANZ',
    runs: 342,
    wickets: 11,
    matchesPlayed: 8,
    winPercentage: 75,
    description: 'Leading run-scorer of Season 01.',
    published: true,
    isDemo: false,
  });
  assert.equal(awardPayload.awardType, 'Orange Cap');
  assertMatchesRules('isValidSeasonAward', awardPayload, ['createdAt', 'updatedAt'], 'seasonAwards');
});

