export type UserRole = 'user' | 'admin';

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  photoURL?: string;
  role: UserRole;
  favoriteTeamId?: string;
  notificationsEnabled: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export type SeasonStatus = 'upcoming' | 'active' | 'completed';

export interface Season {
  id: string;
  name: string;
  year: number;
  status: SeasonStatus;
  oversPerInnings: number;
  championTeamId?: string;
  runnerUpTeamId?: string;
  mvpPlayerId?: string;
  startDate?: string;
  endDate?: string;
  isDemo?: boolean;
}

export interface Team {
  id: string;
  seasonId: string;
  name: string;
  shortName: string;
  primaryColor: string;
  secondaryColor?: string;
  logoUrl?: string;
  captainName?: string;
  homeGround?: string;
  titlesCount?: number;
  isDemo?: boolean;
}

export type PlayerRole = 'batsman' | 'bowler' | 'all-rounder' | 'wicket-keeper';
export type PlayerStatus = 'Active' | 'Retired' | 'Left DCPL' | 'Inactive' | 'Suspended';

export interface PlayerStatusHistoryEntry {
  status: PlayerStatus;
  changedAt: string;
  reason?: string;
  changedBy?: string;
}

export interface Player {
  id: string;
  careerId?: string;
  seasonId: string;
  teamId: string;
  name: string;
  role: PlayerRole;
  battingStyle?: string;
  bowlingStyle?: string;
  jerseyNumber?: number;
  photoUrl?: string;
  bio?: string;
  hatTricks?: number;
  isHallOfFame?: boolean;
  hallOfFameNote?: string;
  status?: PlayerStatus;
  statusUpdatedAt?: string;
  statusReason?: string;
  statusHistory?: PlayerStatusHistoryEntry[];
  isDemo?: boolean;
}

export type MatchStage = 'league' | 'qualifier1' | 'eliminator' | 'qualifier2' | 'final';
export type MatchStatus = 'scheduled' | 'live' | 'completed' | 'cancelled';

export interface InningsSummary {
  battingTeamId: string;
  runs: number;
  wickets: number;
  overs: number; // Cricket notation e.g. 18.4 means 18 overs 4 balls
  allOut?: boolean;
  /** @deprecated Legacy historical field only — no longer entered or displayed */
  extras?: number;
  /** @deprecated Legacy historical field only — no longer entered or displayed */
  fours?: number;
  /** @deprecated Legacy historical field only — no longer entered or displayed */
  sixes?: number;
  strikerName?: string;
  nonStrikerName?: string;
  bowlerName?: string;
  fallOfWickets?: string[];
}

export interface Match {
  id: string;
  seasonId: string;
  matchNumber: number;
  stage: MatchStage;
  teamAId: string;
  teamBId: string;
  venue: string;
  scheduledAt: string;
  status: MatchStatus;
  oversLimit: number;
  tossWinnerId?: string;
  tossDecision?: 'bat' | 'bowl' | '';
  winnerTeamId?: string;
  resultSummary?: string;
  manOfTheMatchId?: string;
  inningsA?: InningsSummary;
  inningsB?: InningsSummary;
  recentBalls?: string[];
  lastUpdatedAt?: string;
  publishedBy?: string;
  isDemo?: boolean;
}

export interface PlayerPerformance {
  id: string; // Deterministic: `${matchId}_${playerId}`
  matchId: string;
  seasonId: string;
  teamId: string;
  playerId: string;
  runs: number;
  ballsFaced: number;
  /** @deprecated Legacy historical field only */
  fours?: number;
  /** @deprecated Legacy historical field only */
  sixes?: number;
  dismissal: string; // 'not out', 'b Sharma', 'c Patel b Khan', etc.
  oversBowled: number;
  runsConceded: number;
  wickets: number;
  maidens: number;
  catches: number;
  stumpings: number;
  runOuts: number;
  hatTricks?: number;
  playerOfTheMatch?: boolean;
  isDemo?: boolean;
}

export interface Standing {
  id: string; // `${seasonId}_${teamId}`
  seasonId: string;
  teamId: string;
  teamName: string;
  shortName: string;
  primaryColor: string;
  played: number;
  won: number;
  lost: number;
  tied: number;
  noResult: number;
  points: number;
  netRunRate: number;
  runsScored: number;
  oversFaced: number;
  runsConceded: number;
  oversBowled: number;
  form: Array<'W' | 'L' | 'T' | 'NR'>;
  manualOverride?: boolean;
  manualNote?: string;
}

export interface TeamScoreRow {
  teamId: string;
  seasonId: string;
  teamName: string;
  shortName: string;
  playerName: string;
  primaryColor: string;
  matchesPlayed: number;
  runsScored: number;
  runsConceded: number;
  wins: number;
  losses: number;
  tied: number;
  noResult: number;
  points: number;
  netRunRate: number;
}

export type DuoPlayerSlot = 1 | 2;

export interface DuoTeam {
  id: string;
  seasonId: string;
  name: string;
  shortName: string;
  primaryColor: string;
  player1Name: string;
  player2Name: string;
  homeGround?: string;
  logoUrl?: string;
  isDemo?: boolean;
}

export interface DuoMatch {
  id: string;
  seasonId: string;
  matchNumber: number;
  stage: MatchStage;
  duoTeamAId: string;
  duoTeamBId: string;
  teamAPlayerSlot: DuoPlayerSlot;
  teamAPlayerName: string;
  teamBPlayerSlot: DuoPlayerSlot;
  teamBPlayerName: string;
  venue: string;
  scheduledAt: string;
  status: 'scheduled' | 'completed' | 'cancelled';
  oversLimit: number;
  winnerTeamId?: string;
  resultSummary?: string;
  inningsA?: InningsSummary;
  inningsB?: InningsSummary;
  lastUpdatedAt?: string;
  publishedBy?: string;
  isDemo?: boolean;
}

export interface DuoStanding {
  id: string; // `${seasonId}_${duoTeamId}`
  seasonId: string;
  duoTeamId: string;
  duoTeamName: string;
  shortName: string;
  primaryColor: string;
  player1Name: string;
  player2Name: string;
  played: number;
  won: number;
  lost: number;
  tied: number;
  noResult: number;
  points: number;
  netRunRate: number;
  runsScored: number;
  oversFaced: number;
  runsConceded: number;
  oversBowled: number;
  form: Array<'W' | 'L' | 'T' | 'NR'>;
  manualOverride?: boolean;
  manualNote?: string;
}

export interface DuoTeamScoreRow {
  duoTeamId: string;
  seasonId: string;
  duoTeamName: string;
  shortName: string;
  player1Name: string;
  player2Name: string;
  primaryColor: string;
  matchesPlayed: number;
  runsScored: number;
  runsConceded: number;
  wins: number;
  losses: number;
  tied: number;
  noResult: number;
  points: number;
  netRunRate: number;
}

export interface PlayerAggregatedStats {
  playerId: string;
  playerName: string;
  teamId: string;
  teamShortName: string;
  role: PlayerRole;
  matches: number;
  inningsBatted: number;
  notOuts: number;
  runs: number;
  ballsFaced: number;
  highestScore: number;
  highestScoreNotOut: boolean;
  battingAverage: number;
  strikeRate: number;
  fours: number;
  sixes: number;
  fifties: number;
  hundreds: number;
  oversBowled: number;
  runsConceded: number;
  wickets: number;
  maidens: number;
  economy: number;
  bowlingAverage: number;
  bestBowlingWickets: number;
  bestBowlingRuns: number;
  threeWicketHauls: number;
  fiveWicketHauls: number;
  catches: number;
  stumpings: number;
  runOuts: number;
  mvpPoints: number;
}

export interface CareerRecordItem {
  label: string;
  value: string;
  holderName: string;
  context: string;
}

export type AnnouncementCategory = 'general' | 'schedule' | 'result' | 'season' | 'important';

export interface Announcement {
  id: string;
  seasonId?: string;
  title: string;
  body: string;
  category: AnnouncementCategory;
  imageUrl?: string;
  pinned: boolean;
  publishedBy?: string;
  createdAt: string;
  isDemo?: boolean;
}

export type NotificationType =
  | 'new_match'
  | 'schedule_change'
  | 'cancellation'
  | 'live_update'
  | 'match_result'
  | 'announcement'
  | 'new_season'
  | 'important';

export interface NotificationItem {
  id: string;
  type: NotificationType;
  title: string;
  body: string;
  targetPath: string;
  matchId?: string;
  seasonId?: string;
  dedupeKey: string;
  createdAt: string;
  isDemo?: boolean;
}

export interface BackgroundSettings {
  id: 'backgrounds';
  mobileBackgroundUrl: string;
  desktopBackgroundUrl: string;
  defaultMobileBackgroundUrl: string;
  defaultDesktopBackgroundUrl: string;
  overlayOpacity: number;
  updatedBy?: string;
  updatedAt?: string;
}

export interface HomepageSectionsConfig {
  showFeaturedMatch: boolean;
  showQuickStats: boolean;
  showAnnouncements: boolean;
  showStandingsPreview: boolean;
  showTopPerformers: boolean;
}

export interface SiteConfig {
  id: 'site_config';
  appName: string;
  tagline: string;
  primaryColor: string;
  accentColor: string;
  logoUrl: string;
  bannerUrl: string;
  activeSeasonId: string;
  homepageSections: HomepageSectionsConfig;
  pwaInstallHeadline: string;
  pwaInstallNote: string;
  demoCleared?: boolean;
  updatedBy?: string;
  updatedAt?: string;
}

export interface RulesSection {
  id: string;
  title: string;
  summary: string;
  points: string[];
}

export interface AuditLogItem {
  id: string;
  actorUid: string;
  actorEmail: string;
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
  createdAt: string;
}

export type SeasonAwardType =
  | 'Player of the Season'
  | 'Orange Cap'
  | 'Purple Cap'
  | 'Best Batsman'
  | 'Best Bowler'
  | 'Emerging Player'
  | 'Custom Award';

export interface SeasonAward {
  id: string;
  seasonId: string;
  seasonName: string;
  seasonNumber: number;
  year: number;
  awardType?: string;
  playerId: string;
  careerId: string;
  playerName: string;
  teamName: string;
  runs: number;
  wickets: number;
  matchesPlayed: number;
  winPercentage: number;
  description: string;
  published: boolean;
  publishedBy?: string;
  isDemo?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface ManualPlayerStat {
  id: string;
  careerId: string;
  playerId?: string;
  playerName: string;
  seasonId: string; // specific seasonId or 'career_total'
  seasonName: string;
  teamName?: string;
  matchesPlayed: number;
  matchesWon: number;
  matchesLost: number;
  runs: number;
  wickets: number;
  battingAverage?: number;
  strikeRate?: number;
  bowlingAverage?: number;
  economyRate?: number;
  highestScore: number;
  highestScoreNotOut: boolean;
  bestBowlingWickets: number;
  bestBowlingRuns: number;
  playerOfTheMatchAwards: number;
  hatTricks: number;
  fifties: number;
  hundreds: number;
  catches: number;
  notes?: string;
  overrideAutoCalc: boolean;
  manualRankOverride?: number;
  manualRatingOverride?: number;
  isDemo?: boolean;
  updatedBy?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface ChampionRecord {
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
  publishedBy?: string;
  isDemo?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export type PlayerRankingCategory = 'overall' | 'runs' | 'wickets' | 'wins' | 'winPct';
export type PlayerRankingScope = 'all_time' | 'current_season' | 'previous_season';

export interface PlayerSeasonCareerRow {
  seasonId: string;
  seasonName: string;
  seasonNumber: number;
  year: number;
  status: SeasonStatus;
  teamName: string;
  matches: number;
  wins: number;
  losses: number;
  winPercentage: number;
  runs: number;
  wickets: number;
  highestScore: number;
  highestScoreNotOut: boolean;
  bestBowlingWickets: number;
  bestBowlingRuns: number;
  bestBowlingLabel: string;
  averageRunsPerMatch: number;
  averageWicketsPerMatch: number;
  playerOfMatchAwards: number;
  hatTricks: number;
  championshipWon: boolean;
  seasonRanking: number | null;
  ratingPoints: number;
  performanceRecordsCount: number;
  missingPerformanceMatches: number;
  hasManualStats?: boolean;
  battingAverage?: number;
  strikeRate?: number;
  bowlingAverage?: number;
  economyRate?: number;
  fifties?: number;
  hundreds?: number;
  catches?: number;
  manualNotes?: string;
}

export interface PlayerMatchHistoryRow {
  matchId: string;
  competition: 'normal' | 'duo';
  seasonId: string;
  seasonName: string;
  seasonYear: number;
  matchNumber: number;
  stage: MatchStage;
  scheduledAt: string;
  venue: string;
  teamName: string;
  opponentName: string;
  result: 'W' | 'L' | 'T' | 'NR';
  resultSummary: string;
  hasIndividualScorecard: boolean;
  runs: number | null;
  ballsFaced: number | null;
  dismissal: string;
  wickets: number | null;
  runsConceded: number | null;
  oversBowled: number | null;
  hatTricks: number;
  playerOfTheMatch: boolean;
}

export interface PlayerCareerRecords {
  mostRunsInSeason: { value: number; seasonName: string } | null;
  mostWicketsInSeason: { value: number; seasonName: string } | null;
  mostWinsInSeason: { value: number; seasonName: string } | null;
  bestIndividualSeason: { seasonName: string; summary: string; ratingPoints: number } | null;
  playerOfTheMatchAwards: number;
  playerOfTheSeasonAwards: number;
  hatTricks: number;
}

export interface PlayerCareerProfile {
  careerId: string;
  displayPlayerId: string;
  primaryPlayerDocId?: string;
  name: string;
  currentTeamName: string;
  currentTeamId?: string;
  currentSeasonId?: string;
  currentSeasonName: string;
  role: PlayerRole;
  battingStyle?: string;
  bowlingStyle?: string;
  jerseyNumber?: number;
  bio?: string;
  overallRanking: number | null;
  currentSeasonRanking: number | null;
  overallRatingPoints: number;
  // 12 Mandatory Career Statistics
  matchesPlayed: number;
  runsScored: number;
  wicketsTaken: number;
  wins: number;
  losses: number;
  winPercentage: number;
  averageRunsPerMatch: number;
  averageWicketsPerMatch: number;
  highestScore: number;
  highestScoreNotOut: boolean;
  highestScoreLabel: string;
  bestBowlingWickets: number;
  bestBowlingRuns: number;
  bestBowlingLabel: string;
  seasonsPlayed: number;
  championshipsWon: number;
  // Data integrity transparency
  performanceRecordsCount: number;
  missingPerformanceMatches: number;
  // Records & History
  records: PlayerCareerRecords;
  seasonHistory: PlayerSeasonCareerRow[];
  matchHistory: PlayerMatchHistoryRow[];
  seasonAwards: SeasonAward[];
  registeredSources: Array<'players' | 'teams' | 'duoTeams'>;
  // Player lifecycle status & history
  status: PlayerStatus;
  statusUpdatedAt?: string;
  statusReason?: string;
  statusHistory: PlayerStatusHistoryEntry[];
  // Manual statistics & ranking overrides
  hasManualStats?: boolean;
  battingAverage?: number;
  strikeRate?: number;
  bowlingAverage?: number;
  economyRate?: number;
  fifties?: number;
  hundreds?: number;
  catches?: number;
  manualRankOverride?: number;
  manualRatingOverride?: number;
  manualNotes?: string;
}

export interface PlayerRankingRow {
  rank: number;
  isTied: boolean;
  careerId: string;
  displayPlayerId: string;
  playerName: string;
  teamName: string;
  playerStatus?: PlayerStatus;
  matches: number;
  runs: number;
  wickets: number;
  wins: number;
  losses: number;
  winPercentage: number;
  averageRunsPerMatch: number;
  averageWicketsPerMatch: number;
  ratingPoints: number;
  primaryMetricLabel: string;
  primaryMetricValue: string;
}

export interface HistoricalImportPayload {
  version: string;
  exportedAt?: string;
  seasons: Season[];
  teams: Team[];
  players: Player[];
  matches: Match[];
  performances: PlayerPerformance[];
  duoTeams?: DuoTeam[];
  duoMatches?: DuoMatch[];
  champions?: ChampionRecord[];
  seasonAwards?: SeasonAward[];
  announcements?: Announcement[];
  pointsTableReference?: Array<{
    seasonId: string;
    teamId: string;
    teamName: string;
    played: number;
    won: number;
    lost: number;
    points: number;
    netRunRate?: number;
  }>;
}

export type RecentUpdateAction =
  | 'create'
  | 'update'
  | 'delete'
  | 'status_change'
  | 'import'
  | 'restore'
  | 'revert';

export type RecentUpdateEntityType =
  | 'season'
  | 'team'
  | 'duoTeam'
  | 'player'
  | 'match'
  | 'duoMatch'
  | 'performance'
  | 'manualPlayerStat'
  | 'standing'
  | 'duoStanding'
  | 'champion'
  | 'seasonAward'
  | 'announcement'
  | 'import_batch';

export type ManagedCollectionName =
  | 'seasons'
  | 'teams'
  | 'duoTeams'
  | 'players'
  | 'matches'
  | 'duoMatches'
  | 'performances'
  | 'manualPlayerStats'
  | 'standings'
  | 'duoStandings'
  | 'champions'
  | 'seasonAwards'
  | 'announcements'
  | 'multi';

export interface RecentUpdateRecord {
  id: string;
  action: RecentUpdateAction;
  entityType: RecentUpdateEntityType;
  entityId: string;
  recordName: string;
  summary: string;
  collectionName: ManagedCollectionName;
  actorName: string;
  canUndo: boolean;
  undone: boolean;
  undoneAt?: string;
  createdAt: string;
  beforeSnapshot?: Record<string, unknown>;
  afterSnapshot?: Record<string, unknown>;
  batchDocRefs?: Array<{ col: string; id: string }>;
}

export interface BackupPayload {
  version: string;
  exportedAt: string;
  seasons: Season[];
  teams: Team[];
  duoTeams?: DuoTeam[];
  players: Player[];
  matches: Match[];
  duoMatches?: DuoMatch[];
  performances: PlayerPerformance[];
  manualPlayerStats?: ManualPlayerStat[];
  standings?: Standing[];
  duoStandings?: DuoStanding[];
  seasonAwards?: SeasonAward[];
  champions?: ChampionRecord[];
  announcements: Announcement[];
  backgrounds: BackgroundSettings;
  siteConfig: SiteConfig;
  rulesSections: RulesSection[];
}

export type AppView =
  | 'home'
  | 'players'
  | 'rankings'
  | 'champions'
  | 'matches'
  | 'points'
  | 'teams'
  | 'duo'
  | 'stats'
  | 'community'
  | 'admin'
  | 'settings';
