import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const rules = fs.readFileSync('firestore.rules', 'utf8');
const blueprint = JSON.parse(fs.readFileSync('firebase-blueprint.json', 'utf8'));

test('firestore.rules includes default-deny global safety net first', () => {
  const firstMatchIdx = rules.indexOf('match /{document=**}');
  assert.ok(firstMatchIdx > 0, 'Global safety net match block missing');
  assert.ok(rules.includes('allow read, write: if false;'), 'Default deny rule missing');
});

test('every collection in firebase-blueprint.json has an explicit match block in firestore.rules', () => {
  const paths = Object.keys(blueprint.firestore);
  for (const pathKey of paths) {
    const cleanPath = pathKey.replace(/^\//, '');
    assert.ok(
      rules.includes(`match /${cleanPath}`),
      `Collection ${cleanPath} from firebase-blueprint.json is missing a match block in firestore.rules`,
    );
  }
});

test('Dirty Dozen #1 & #2: users cannot self-assign or escalate role to admin', () => {
  assert.ok(rules.includes("(isOwner(userId) && incoming().role == 'user')"), 'Self-create role gate missing');
  assert.ok(rules.includes('incoming().role == existing().role'), 'Update role immutability missing');
});

test('Dirty Dozen #3 & #8 & #9: strict keys, ID regex, and size guards exist', () => {
  assert.ok(rules.includes("id.matches('^[a-zA-Z0-9_\\\\-]+$')"), 'ID regex guard missing');
  assert.ok(rules.includes('data.keys().hasOnly('), 'Strict key allowlisting missing');
  assert.ok(rules.includes('affectedKeys().hasOnly('), 'Update affectedKeys allowlisting missing');
});

test('Dirty Dozen #4 & #11: PII collections isolate reads to owner or admin', () => {
  assert.ok(
    rules.includes('match /users/{userId}') &&
      rules.includes('allow get: if isValidId(userId) && (isOwner(userId) || isAdmin());'),
    'Users PII get isolation missing',
  );
  assert.ok(
    rules.includes('match /pushSubscriptions/{subId}') &&
      rules.includes('allow list: if isSignedIn() && (resource.data.uid == request.auth.uid || isAdmin());'),
    'Push subscription list owner isolation missing',
  );
});

test('Dirty Dozen #5: admin email check strictly requires email_verified == true', () => {
  assert.ok(rules.includes('request.auth.token.email_verified == true'), 'Email verification check missing');
  assert.ok(rules.includes('isBootstrappedAdmin()'), 'Bootstrapped admin helper missing');
});

test('Dirty Dozen #6 & #7: matches and settings writes strictly require isAdmin()', () => {
  const settingsBlock = rules.slice(rules.indexOf('match /settings/{settingId}'));
  assert.ok(settingsBlock.includes('&& isAdmin();'), 'Settings write must require isAdmin()');
  const matchesBlock = rules.slice(rules.indexOf('match /matches/{matchId}'), rules.indexOf('match /performances/{performanceId}'));
  assert.ok(matchesBlock.includes('&& isAdmin();'), 'Matches write must require isAdmin()');
});

test('Dirty Dozen #10: auditLogs are strictly append-only (no update/delete)', () => {
  const auditBlock = rules.slice(rules.indexOf('match /auditLogs/{logId}'), rules.indexOf('match /backups/{backupId}'));
  assert.ok(auditBlock.includes('allow update, delete: if false;'), 'Audit log immutability missing');
});

test('Dirty Dozen #12: timestamps enforced via request.time and createdAt immutable', () => {
  assert.ok(rules.includes('incoming().createdAt == request.time'), 'Create server timestamp gate missing');
  assert.ok(rules.includes('incoming().updatedAt == request.time'), 'Update server timestamp gate missing');
  assert.ok(rules.includes('incoming().createdAt == existing().createdAt'), 'Immutable createdAt gate missing');
});

test('demo-vs-production schema markers (isDemo & demoCleared) are strictly validated as booleans', () => {
  assert.ok(rules.includes('function isOptionalBool(data, key)'), 'isOptionalBool helper missing');
  assert.ok(rules.includes("isOptionalBool(data, 'isDemo')"), 'isDemo boolean validation missing');
  assert.ok(rules.includes("isOptionalBool(data, 'demoCleared')"), 'demoCleared boolean validation missing');
});

test('storage.rules exists and enforces default-deny, admin-only writes, PNG/JPEG/WebP MIME, and 2MB logo cap', () => {
  const storageRules = fs.readFileSync('storage.rules', 'utf8');
  assert.ok(storageRules.includes('match /{allPaths=**}'), 'Storage default-deny catch-all missing');
  assert.ok(storageRules.includes('allow read, write: if false;'), 'Storage default deny missing');
  assert.ok(storageRules.includes('request.auth.token.email_verified == true'), 'Storage email verification missing');
  assert.ok(storageRules.includes("image/(png|jpeg|webp)"), 'Storage MIME allowlist missing');
  assert.ok(storageRules.includes('match /branding/{fileName}'), 'Storage branding/logo match missing');
  assert.ok(storageRules.includes('2 * 1024 * 1024'), 'Storage 2MB logo size cap missing');
});

test('Duo Championship collections (duoTeams, duoMatches, duoStandings) enforce strict admin-only writes and schema validation', () => {
  assert.ok(rules.includes('function isValidDuoTeam(data)'), 'isValidDuoTeam validator missing');
  assert.ok(rules.includes('function isValidDuoMatch(data)'), 'isValidDuoMatch validator missing');
  assert.ok(rules.includes('function isValidDuoStanding(data)'), 'isValidDuoStanding validator missing');
  assert.ok(rules.includes('data.player1Name != data.player2Name'), 'Duo distinct player guard missing');
  assert.ok(rules.includes('data.teamAPlayerSlot in [1, 2]'), 'Duo player slot validation missing');
  const duoBlock = rules.slice(rules.indexOf('match /duoTeams/{duoTeamId}'), rules.indexOf('match /announcements/{announcementId}'));
  assert.ok(duoBlock.includes('match /duoTeams/{duoTeamId}'), 'duoTeams match block missing');
  assert.ok(duoBlock.includes('match /duoMatches/{duoMatchId}'), 'duoMatches match block missing');
  assert.ok(duoBlock.includes('match /duoStandings/{standingId}'), 'duoStandings match block missing');
  assert.ok(duoBlock.includes('&& isAdmin();'), 'Duo writes must require isAdmin()');
});

test('Player of the Season (seasonAwards) and Champions History (champions) enforce admin-only writes and schema bounds', () => {
  assert.ok(rules.includes('function isValidSeasonAward(data)'), 'isValidSeasonAward validator missing');
  assert.ok(rules.includes('function isValidChampionRecord(data)'), 'isValidChampionRecord validator missing');
  assert.ok(rules.includes('match /seasonAwards/{awardId}'), 'seasonAwards match block missing');
  assert.ok(rules.includes('match /champions/{championId}'), 'champions match block missing');
  assert.ok(rules.includes('data.matchesPlayed >= 1'), 'Player of the Season must require matchesPlayed >= 1');
  assert.ok(rules.includes('data.championPlayers.size() <= 12'), 'Champion players array bound missing');
  const awardsBlock = rules.slice(rules.indexOf('match /seasonAwards/{awardId}'));
  assert.ok(awardsBlock.includes('&& isAdmin();'), 'seasonAwards & champions writes must require isAdmin()');
});


