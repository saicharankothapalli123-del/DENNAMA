import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  BarChart3,
  Bell,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Database,
  Download,
  Edit3,
  FileJson,
  History,
  Image as ImageIcon,
  Layers,
  LayoutDashboard,
  Plus,
  RefreshCw,
  Shield,
  Sliders,
  Trash2,
  Trophy,
  Upload,
  Users,
  X,
} from 'lucide-react';
import type {
  Announcement,
  AuditLogItem,
  BackgroundSettings,
  BackupPayload,
  ChampionRecord,
  DuoMatch,
  DuoStanding,
  DuoTeam,
  DuoTeamScoreRow,
  ManualPlayerStat,
  Match,
  MatchStage,
  MatchStatus,
  NotificationItem,
  NotificationType,
  Player,
  PlayerCareerProfile,
  PlayerPerformance,
  RulesSection,
  Season,
  SeasonAward,
  SeasonStatus,
  SiteConfig,
  Standing,
  Team,
  TeamScoreRow,
  UserProfile,
} from '../types/cricket';
import { auditDatabaseDemoRecords, LEGACY_DEMO_RECORD_IDS } from '../utils/demoAuditEngine';
import {
  computeSimplifiedMatchOutcome,
  formatNRR,
  getInningsForTeam,
  planDemoDataCleanup,
  validateBackupPayload,
  validateMatchResult,
  validateNewMatch,
  validateTeamRegistration,
} from '../utils/cricketEngine';
import {
  broadcastTournamentNotification,
  clearDemoDataSafely,
  deleteAnnouncementFromFirestore,
  deleteMatchAndRecalculateStandings,
  deleteTeamFromFirestore,
  fetchAdminUsersAndLogs,
  publishAnnouncementToFirestore,
  recalculateDuoStandingsForceAutoInFirestore,
  recalculateStandingsForceAutoInFirestore,
  resetAllTournamentDataInFirestore,
  restoreBackupToFirestore,
  sanitizeId,
  saveBackgroundSettingsToFirestore,
  saveManualDuoStandingOverrideToFirestore,
  saveManualStandingOverrideToFirestore,
  saveMatchAndRecalculateStandings,
  saveSeasonToFirestore,
  saveSiteConfigToFirestore,
  saveTeamToFirestore,
  toggleUserAdminRole,
  updateAnnouncementInFirestore,
} from '../lib/dcplService';
import { uploadTournamentImage } from '../lib/mediaUpload';
import { AdminBackgroundsPanel } from './AdminBackgroundsPanel';
import { AdminDuoPanel } from './AdminDuoPanel';
import { AdminCareersAndHonoursPanel } from './AdminCareersAndHonoursPanel';
import { AdminManualStatsPanel } from './AdminManualStatsPanel';
import { AdminHistoricalImportPanel } from './AdminHistoricalImportPanel';
import { AdminDataSafetyPanel } from './AdminDataSafetyPanel';
import { GlobalDcplLogo } from './GlobalDcplLogo';
import { isPlayerSelectableForNewMatches } from '../utils/dataManagementEngine';
import { normalizePlayerKey } from '../utils/playerCareerEngine';

interface AdminDashboardViewProps {
  isAdmin: boolean;
  isOnline: boolean;
  fromFirestore: boolean;
  seasons: Season[];
  teams: Team[];
  duoTeams: DuoTeam[];
  players: Player[];
  matches: Match[];
  duoMatches: DuoMatch[];
  standings: Standing[];
  storedStandings: Standing[];
  teamScores: TeamScoreRow[];
  duoStandings: DuoStanding[];
  storedDuoStandings: DuoStanding[];
  duoTeamScores: DuoTeamScoreRow[];
  performances: PlayerPerformance[];
  manualPlayerStats: ManualPlayerStat[];
  seasonAwards: SeasonAward[];
  champions: ChampionRecord[];
  careerProfiles: PlayerCareerProfile[];
  announcements: Announcement[];
  notifications: NotificationItem[];
  backgrounds: BackgroundSettings;
  siteConfig: SiteConfig;
  rulesSections: RulesSection[];
  selectedSeasonId: string;
  onRefreshReference: () => Promise<void>;
  onOpenAuth: () => void;
}

type AdminTab =
  | 'dashboard'
  | 'careers'
  | 'manual_stats'
  | 'import'
  | 'safety'
  | 'teams'
  | 'duo'
  | 'seasons'
  | 'scoring'
  | 'tables'
  | 'backgrounds'
  | 'announcements'
  | 'system';

export const AdminDashboardView: React.FC<AdminDashboardViewProps> = ({
  isAdmin,
  isOnline,
  fromFirestore,
  seasons,
  teams,
  duoTeams,
  players,
  matches,
  duoMatches,
  standings,
  storedStandings,
  teamScores,
  duoStandings,
  storedDuoStandings,
  duoTeamScores,
  performances,
  manualPlayerStats,
  seasonAwards,
  champions,
  careerProfiles,
  announcements,
  notifications,
  backgrounds,
  siteConfig,
  rulesSections,
  selectedSeasonId,
  onRefreshReference,
  onOpenAuth,
}) => {
  const [tab, setTab] = useState<AdminTab>('dashboard');
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const seasonMatches = matches
    .filter((m) => m.seasonId === selectedSeasonId)
    .sort((a, b) => a.matchNumber - b.matchNumber);
  const seasonTeams = teams.filter((t) => t.seasonId === selectedSeasonId);
  const seasonDuoTeams = duoTeams.filter((t) => t.seasonId === selectedSeasonId);
  const seasonDuoMatches = duoMatches.filter((m) => m.seasonId === selectedSeasonId);
  const currentSeasonObj = seasons.find((s) => s.id === selectedSeasonId) || seasons[0];

  const [activeMatchId, setActiveMatchId] = useState<string>(seasonMatches[0]?.id || '');
  const activeMatch =
    seasonMatches.find((m) => m.id === activeMatchId) ||
    matches.find((m) => m.id === activeMatchId) ||
    seasonMatches[0];

  // Simplified Match Score Entry controlled form state (runs, wickets, overs, result, winning team)
  const [teamARuns, setTeamARuns] = useState('0');
  const [teamAWickets, setTeamAWickets] = useState('0');
  const [teamAOvers, setTeamAOvers] = useState('20.0');

  const [teamBRuns, setTeamBRuns] = useState('0');
  const [teamBWickets, setTeamBWickets] = useState('0');
  const [teamBOvers, setTeamBOvers] = useState('20.0');

  const [matchStatus, setMatchStatus] = useState<'scheduled' | 'completed' | 'cancelled'>('completed');
  const [matchResultType, setMatchResultType] = useState<'win' | 'tie' | 'no_result'>('win');
  const [winnerTeamId, setWinnerTeamId] = useState('');
  const [resultSummary, setResultSummary] = useState('');
  const [editMatchTeamAId, setEditMatchTeamAId] = useState('');
  const [editMatchTeamBId, setEditMatchTeamBId] = useState('');
  const [editMatchStage, setEditMatchStage] = useState<MatchStage>('league');
  const [editMatchVenue, setEditMatchVenue] = useState('');
  const [editMatchDate, setEditMatchDate] = useState('');
  const [editMatchOvers, setEditMatchOvers] = useState('20');

  // Sync editor fields whenever selected match changes
  useEffect(() => {
    if (!activeMatch) return;
    const innA = getInningsForTeam(activeMatch, activeMatch.teamAId);
    const innB = getInningsForTeam(activeMatch, activeMatch.teamBId);
    setTeamARuns(String(innA?.runs ?? 0));
    setTeamAWickets(String(innA?.wickets ?? 0));
    setTeamAOvers(String(innA?.overs ?? activeMatch.oversLimit ?? 20));

    setTeamBRuns(String(innB?.runs ?? 0));
    setTeamBWickets(String(innB?.wickets ?? 0));
    setTeamBOvers(String(innB?.overs ?? activeMatch.oversLimit ?? 20));

    setMatchStatus(activeMatch.status === 'live' ? 'completed' : activeMatch.status);
    setWinnerTeamId(activeMatch.winnerTeamId || '');
    const lowerSummary = (activeMatch.resultSummary || '').toLowerCase();
    setMatchResultType(
      activeMatch.winnerTeamId
        ? 'win'
        : lowerSummary.includes('no result')
          ? 'no_result'
          : lowerSummary.includes('tie')
            ? 'tie'
            : 'win',
    );
    setResultSummary(activeMatch.resultSummary || '');
    setEditMatchTeamAId(activeMatch.teamAId);
    setEditMatchTeamBId(activeMatch.teamBId);
    setEditMatchStage(activeMatch.stage || 'league');
    setEditMatchVenue(activeMatch.venue || 'DCPL Central Arena');
    setEditMatchOvers(String(activeMatch.oversLimit || 20));
    try {
      const dt = new Date(activeMatch.scheduledAt);
      setEditMatchDate(Number.isFinite(dt.getTime()) ? dt.toISOString().slice(0, 16) : '');
    } catch {
      setEditMatchDate('');
    }
  }, [activeMatch?.id, activeMatch?.lastUpdatedAt]);

  // Automatically sync winning team whenever Team A / Team B runs differ on a completed match
  useEffect(() => {
    if (!activeMatch || matchStatus !== 'completed') return;
    const rA = Number(teamARuns);
    const rB = Number(teamBRuns);
    if (!Number.isFinite(rA) || !Number.isFinite(rB)) return;
    if (rA > rB && winnerTeamId !== activeMatch.teamAId) {
      setWinnerTeamId(activeMatch.teamAId);
    } else if (rB > rA && winnerTeamId !== activeMatch.teamBId) {
      setWinnerTeamId(activeMatch.teamBId);
    }
  }, [teamARuns, teamBRuns, matchStatus, activeMatch?.id]);

  // New Match Form (Active players/teams by default with explicit admin override)
  const [includeInactiveForMatch, setIncludeInactiveForMatch] = useState(false);
  const selectableScheduleTeams = useMemo(() => {
    if (includeInactiveForMatch) return seasonTeams;
    const statusByKey = new Map<string, PlayerCareerProfile['status']>();
    for (const prof of careerProfiles) {
      statusByKey.set(prof.careerId, prof.status);
    }
    return seasonTeams.filter((t) => {
      const capKey = t.captainName ? normalizePlayerKey(t.captainName) : '';
      const linkedProfileStatus = capKey ? statusByKey.get(capKey) : undefined;
      if (!linkedProfileStatus) return true;
      return isPlayerSelectableForNewMatches({ status: linkedProfileStatus });
    });
  }, [seasonTeams, careerProfiles, includeInactiveForMatch]);

  const [newMatchA, setNewMatchA] = useState(selectableScheduleTeams[0]?.id || '');
  const [newMatchB, setNewMatchB] = useState(selectableScheduleTeams[1]?.id || '');
  const [newMatchVenue, setNewMatchVenue] = useState('DCPL Central Arena');
  const [newMatchStage, setNewMatchStage] = useState<MatchStage>('league');
  const [newMatchDate, setNewMatchDate] = useState('2026-04-20T18:30');

  useEffect(() => {
    if (selectableScheduleTeams.length > 0 && !selectableScheduleTeams.some((t) => t.id === newMatchA)) {
      setNewMatchA(selectableScheduleTeams[0]?.id || '');
    } else if (selectableScheduleTeams.length === 0) {
      setNewMatchA('');
    }
    if (selectableScheduleTeams.length > 1 && !selectableScheduleTeams.some((t) => t.id === newMatchB)) {
      const alt = selectableScheduleTeams.find((t) => t.id !== (selectableScheduleTeams[0]?.id || ''));
      setNewMatchB(alt?.id || selectableScheduleTeams[1]?.id || '');
    } else if (selectableScheduleTeams.length <= 1) {
      setNewMatchB('');
    }
  }, [selectedSeasonId, selectableScheduleTeams]);

  // Team Registration / Edit Form (1 Team = 1 Player + Optional Logo Upload)
  const [editingTeamId, setEditingTeamId] = useState<string | null>(null);
  const [teamName, setTeamName] = useState('');
  const [teamPlayerName, setTeamPlayerName] = useState('');
  const [teamShort, setTeamShort] = useState('');
  const [teamColor, setTeamColor] = useState('#F59E0B');
  const [teamGround, setTeamGround] = useState('DCPL Central Arena');
  const [teamLogoUrl, setTeamLogoUrl] = useState('');
  const [uploadingTeamLogo, setUploadingTeamLogo] = useState(false);

  // Season Create / Edit Form
  const [editingSeasonId, setEditingSeasonId] = useState<string | null>(null);
  const [seasonName, setSeasonName] = useState('');
  const [seasonYear, setSeasonYear] = useState('2027');
  const [seasonOvers, setSeasonOvers] = useState('20');
  const [seasonStatus, setSeasonStatus] = useState<SeasonStatus>('upcoming');
  const [seasonStartDate, setSeasonStartDate] = useState('');
  const [seasonEndDate, setSeasonEndDate] = useState('');

  // Announcement Create / Edit & Push form
  const [editingAnnId, setEditingAnnId] = useState<string | null>(null);
  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');
  const [annCategory, setAnnCategory] = useState<Announcement['category']>('important');
  const [annPinned, setAnnPinned] = useState(false);
  const [pushAlsoSend, setPushAlsoSend] = useState(true);

  // Confirmation Modals for Delete Team / Match / Announcement & Manual Points Table Editor
  const [pendingDeleteTeam, setPendingDeleteTeam] = useState<Team | null>(null);
  const [pendingDeleteMatch, setPendingDeleteMatch] = useState<Match | null>(null);
  const [pendingDeleteAnn, setPendingDeleteAnn] = useState<Announcement | null>(null);
  const [editingStanding, setEditingStanding] = useState<Standing | null>(null);
  const [editingDuoStanding, setEditingDuoStanding] = useState<DuoStanding | null>(null);
  const [pendingRecalcTable, setPendingRecalcTable] = useState<'normal' | 'duo' | null>(null);

  // Users, Audit Logs, Backup & Clear Demo Data modal state
  const [usersList, setUsersList] = useState<UserProfile[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [preserveHistorical, setPreserveHistorical] = useState(true);
  const [pendingBackup, setPendingBackup] = useState<BackupPayload | null>(null);
  const [clearDemoStep, setClearDemoStep] = useState<0 | 1 | 2>(0);
  const [clearDemoConfirmText, setClearDemoConfirmText] = useState('');
  const [showFullResetModal, setShowFullResetModal] = useState(false);
  const [fullResetConfirmChecked, setFullResetConfirmChecked] = useState(false);
  const [fullResetConfirmText, setFullResetConfirmText] = useState('');

  const demoAuditReport = useMemo(
    () =>
      auditDatabaseDemoRecords({
        seasons,
        teams,
        duoTeams,
        players,
        matches,
        duoMatches,
        performances,
        standings: storedStandings,
        duoStandings: storedDuoStandings,
        champions,
        seasonAwards,
        announcements,
        notifications,
        manualPlayerStats,
      }),
    [
      seasons,
      teams,
      duoTeams,
      players,
      matches,
      duoMatches,
      performances,
      storedStandings,
      storedDuoStandings,
      champions,
      seasonAwards,
      announcements,
      notifications,
      manualPlayerStats,
    ],
  );

  const demoCleanupPlan = useMemo(
    () =>
      planDemoDataCleanup(
        {
          seasons,
          teams,
          duoTeams,
          players,
          matches,
          duoMatches,
          performances,
          announcements,
          notifications,
        },
        LEGACY_DEMO_RECORD_IDS,
      ),
    [seasons, teams, duoTeams, players, matches, duoMatches, performances, announcements, notifications],
  );

  useEffect(() => {
    if (isAdmin && tab === 'system') {
      fetchAdminUsersAndLogs()
        .then((res) => {
          setUsersList(res.users);
          setAuditLogs(res.auditLogs);
        })
        .catch(() => {});
    }
  }, [isAdmin, tab]);

  if (!isAdmin) {
    return (
      <section className="dcpl-surface rounded-2xl p-8 max-w-xl mx-auto text-center space-y-4">
        <Shield className="w-10 h-10 text-amber-400 mx-auto" />
        <h1 className="font-display text-3xl font-bold text-white">Administrator Verification Required</h1>
        <p className="text-sm text-slate-300 leading-relaxed">
          Official match results, team registration, responsive background customization, season management, and backups are protected by Firebase Authentication and Firestore Security Rules.
        </p>
        <button
          type="button"
          onClick={onOpenAuth}
          className="min-h-[44px] px-6 py-2.5 rounded-xl bg-amber-500 text-slate-950 font-semibold text-sm hover:bg-amber-400"
        >
          Sign In as Administrator
        </button>
      </section>
    );
  }

  const runAction = async (label: string, fn: () => Promise<void>) => {
    if (!isOnline) {
      setErrorMsg('Official admin actions require an active internet connection for server confirmation.');
      return;
    }
    setBusy(true);
    setStatusMsg('');
    setErrorMsg('');
    try {
      await fn();
      setStatusMsg(label);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Operation failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveMatchResult = async () => {
    if (!activeMatch) return;
    const effectiveTeamAId = editMatchTeamAId || activeMatch.teamAId;
    const effectiveTeamBId = editMatchTeamBId || activeMatch.teamBId;
    if (effectiveTeamAId === effectiveTeamBId) {
      setStatusMsg('');
      setErrorMsg('Team A and Team B must be two different teams.');
      return;
    }
    const teamA = teams.find((t) => t.id === effectiveTeamAId);
    const teamB = teams.find((t) => t.id === effectiveTeamBId);

    const rA = Number(teamARuns);
    const wA = Number(teamAWickets);
    const oA = Number(teamAOvers);

    const rB = Number(teamBRuns);
    const wB = Number(teamBWickets);
    const oB = Number(teamBOvers);

    const effectiveOversLimit = Math.max(1, Math.min(50, Number(editMatchOvers) || activeMatch.oversLimit || 20));
    const effectiveWinnerId =
      matchStatus === 'completed' && matchResultType === 'win' ? winnerTeamId : '';

    const scoreValidation = validateMatchResult({
      status: matchStatus,
      oversLimit: effectiveOversLimit,
      teamAId: effectiveTeamAId,
      teamBId: effectiveTeamBId,
      teamARuns: rA,
      teamAWickets: wA,
      teamAOvers: oA,
      teamBRuns: rB,
      teamBWickets: wB,
      teamBOvers: oB,
      winnerTeamId: effectiveWinnerId,
    });

    if (!scoreValidation.valid) {
      setStatusMsg('');
      setErrorMsg(scoreValidation.error || 'Invalid match score values.');
      return;
    }

    const computed = computeSimplifiedMatchOutcome({
      status: matchStatus,
      matchNumber: activeMatch.matchNumber,
      teamAId: effectiveTeamAId,
      teamAName: teamA?.name || effectiveTeamAId,
      teamARuns: rA,
      teamAWickets: wA,
      teamBId: effectiveTeamBId,
      teamBName: teamB?.name || effectiveTeamBId,
      teamBRuns: rB,
      teamBWickets: wB,
      selectedWinnerTeamId: effectiveWinnerId,
    });

    const summaryByType =
      matchStatus === 'completed' && matchResultType === 'no_result'
        ? 'No Result'
        : matchStatus === 'completed' && matchResultType === 'tie'
          ? 'Match Tied'
          : computed.resultSummary;

    const finalSummary = resultSummary.trim() || summaryByType;
    const finalWinnerId =
      matchStatus === 'completed' && matchResultType === 'win' ? computed.winnerTeamId : '';

    await runAction(
      `Saved Match #${activeMatch.matchNumber} (${matchStatus}) — Team Scores & Points Table updated automatically.`,
      async () => {
        const updated: Match = {
          ...activeMatch,
          teamAId: effectiveTeamAId,
          teamBId: effectiveTeamBId,
          stage: editMatchStage,
          venue: editMatchVenue.trim() || activeMatch.venue,
          oversLimit: effectiveOversLimit,
          scheduledAt: editMatchDate
            ? new Date(editMatchDate).toISOString()
            : activeMatch.scheduledAt,
          status: matchStatus as MatchStatus,
          winnerTeamId: finalWinnerId,
          resultSummary: finalSummary,
          inningsA: {
            battingTeamId: effectiveTeamAId,
            runs: rA,
            wickets: wA,
            overs: oA,
            allOut: wA >= 10,
          },
          inningsB: {
            battingTeamId: effectiveTeamBId,
            runs: rB,
            wickets: wB,
            overs: oB,
            allOut: wB >= 10,
          },
          recentBalls: [],
        };

        await saveMatchAndRecalculateStandings(updated, teams, matches, false);

        if (matchStatus === 'completed' || matchStatus === 'cancelled') {
          const notifType: NotificationType =
            matchStatus === 'completed' ? 'match_result' : 'cancellation';
          await broadcastTournamentNotification({
            type: notifType,
            title: `${teamA?.shortName || 'TMA'} vs ${teamB?.shortName || 'TMB'}: ${matchStatus === 'completed' ? 'Official Result' : 'Cancelled'}`,
            body: finalSummary,
            targetPath: `/?view=matches&match=${activeMatch.id}`,
            matchId: activeMatch.id,
            seasonId: activeMatch.seasonId,
            dedupeKey: `match-${activeMatch.id}-${matchStatus}-${Date.now()}`,
          });
        }
      },
    );
  };

  const handleEditTeam = (team: Team) => {
    setEditingTeamId(team.id);
    setTeamName(team.name);
    setTeamPlayerName(team.captainName || '');
    setTeamShort(team.shortName);
    setTeamColor(team.primaryColor || '#F59E0B');
    setTeamGround(team.homeGround || 'DCPL Central Arena');
    setTeamLogoUrl(team.logoUrl || '');
  };

  const resetTeamForm = () => {
    setEditingTeamId(null);
    setTeamName('');
    setTeamPlayerName('');
    setTeamShort('');
    setTeamColor('#F59E0B');
    setTeamGround('DCPL Central Arena');
    setTeamLogoUrl('');
  };

  const handleTeamLogoUpload = async (file: File | undefined) => {
    if (!file) return;
    if (!isOnline) {
      setErrorMsg('Connect to the internet to upload a team logo.');
      return;
    }
    setUploadingTeamLogo(true);
    setErrorMsg('');
    try {
      const slug = sanitizeId(teamShort || teamName || `team_${Date.now()}`);
      const res = await uploadTournamentImage(file, 'teams', `team_logo_${slug}`);
      setTeamLogoUrl(res.url);
      setStatusMsg('Team logo uploaded cleanly. Click Save Team to persist it.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Team logo upload failed.');
    } finally {
      setUploadingTeamLogo(false);
    }
  };

  const resetSeasonForm = () => {
    setEditingSeasonId(null);
    setSeasonName('');
    setSeasonYear(String(new Date().getFullYear()));
    setSeasonOvers('20');
    setSeasonStatus('upcoming');
    setSeasonStartDate('');
    setSeasonEndDate('');
  };

  const handleEditSeason = (s: Season) => {
    setEditingSeasonId(s.id);
    setSeasonName(s.name);
    setSeasonYear(String(s.year));
    setSeasonOvers(String(s.oversPerInnings || 20));
    setSeasonStatus(s.status);
    setSeasonStartDate(s.startDate || '');
    setSeasonEndDate(s.endDate || '');
  };

  const resetAnnForm = () => {
    setEditingAnnId(null);
    setAnnTitle('');
    setAnnBody('');
    setAnnCategory('important');
    setAnnPinned(false);
  };

  const handleExportBackup = () => {
    const payload: BackupPayload = {
      version: '2.3',
      exportedAt: new Date().toISOString(),
      seasons,
      teams,
      duoTeams,
      players,
      matches,
      duoMatches,
      performances,
      manualPlayerStats,
      standings: storedStandings,
      duoStandings: storedDuoStandings,
      seasonAwards,
      champions,
      announcements,
      backgrounds,
      siteConfig,
      rulesSections,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `dcpl-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusMsg('Exported validated JSON database backup (including Manual Stats, Standings, Careers, Awards, Champions, Normal & Duo data).');
  };

  const handleBackupFileSelect = async (file: File | undefined) => {
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const check = validateBackupPayload(parsed);
      if (!check.valid) {
        setStatusMsg(`Invalid backup file: ${check.errors.join(' ')}`);
        setPendingBackup(null);
        return;
      }
      setPendingBackup(parsed as BackupPayload);
      setStatusMsg(
        `Backup validated (${check.summary?.seasons} seasons, ${check.summary?.teams} teams, ${check.summary?.matches} matches). Review and confirm restore below.`,
      );
    } catch {
      setStatusMsg('Unable to parse JSON backup file.');
      setPendingBackup(null);
    }
  };

  const activeTeamA = activeMatch ? teams.find((t) => t.id === activeMatch.teamAId) : undefined;
  const activeTeamB = activeMatch ? teams.find((t) => t.id === activeMatch.teamBId) : undefined;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <GlobalDcplLogo
            logoUrl={siteConfig.logoUrl}
            alt="DCPL Official Logo"
            className="w-12 h-12 rounded-xl overflow-hidden bg-[#070B18] border border-sky-400/35 shrink-0"
          />
          <div>
            <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-white">
              Admin Control Studio
            </h1>
            <p className="text-sm text-slate-300 mt-1">
              Manage players, career scorecards, Player of the Season awards, Champions history, match results, logo, and backups.
            </p>
          </div>
        </div>
      </div>

      {statusMsg && (
        <div role="status" className="rounded-xl bg-emerald-500/15 border border-emerald-500/35 px-4 py-3 text-sm text-emerald-200">
          {statusMsg}
        </div>
      )}

      {errorMsg && (
        <div role="alert" className="rounded-xl bg-red-500/15 border border-red-500/35 px-4 py-3 text-sm text-red-200">
          {errorMsg}
        </div>
      )}

      {/* Admin Navigation Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {[
          { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
          { id: 'careers', label: 'Players, Awards & Champions', icon: Award },
          { id: 'manual_stats', label: 'Manual Stats & Ranks', icon: Sliders },
          { id: 'import', label: 'Historical Import', icon: FileJson },
          { id: 'safety', label: 'Delete & Recent Updates', icon: History },
          { id: 'teams', label: 'Normal Teams', icon: Users },
          { id: 'duo', label: 'Duo Championship', icon: Trophy },
          { id: 'scoring', label: 'Normal Matches & Scores', icon: ClipboardCheck },
          { id: 'seasons', label: 'Seasons', icon: Calendar },
          { id: 'tables', label: 'Tables & Corrections', icon: BarChart3 },
          { id: 'backgrounds', label: 'Settings & Logo', icon: ImageIcon },
          { id: 'announcements', label: 'Announcements', icon: Bell },
          { id: 'system', label: 'Backup & Demo Audit', icon: Database },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id as AdminTab)}
              className={`min-h-[44px] px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors ${
                tab === item.id
                  ? 'bg-amber-500 text-slate-950'
                  : 'dcpl-surface text-slate-200 hover:bg-white/10'
              }`}
            >
              <Icon className="w-4 h-4" />
              {item.label}
            </button>
          );
        })}
      </div>

      {/* TAB 0: DASHBOARD OVERVIEW */}
      {tab === 'dashboard' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <div className="dcpl-surface rounded-2xl p-4">
              <p className="text-xs text-slate-400">Selected Season</p>
              <p className="font-display text-2xl font-bold text-white mt-1 truncate">
                {currentSeasonObj?.name || 'None'}
              </p>
              <p className="text-xs text-amber-300 capitalize mt-0.5">
                Status: {currentSeasonObj?.status || '—'}
              </p>
            </div>
            <div className="dcpl-surface rounded-2xl p-4">
              <p className="text-xs text-slate-400">Normal DCPL (1P Teams)</p>
              <p className="font-mono-num text-2xl font-bold text-white mt-1">
                {seasonTeams.length} <span className="text-xs font-sans font-normal text-slate-400">teams</span>
              </p>
              <p className="text-xs text-slate-400 mt-0.5">
                {seasonMatches.length} matches ({seasonMatches.filter((m) => m.status === 'completed').length} completed)
              </p>
            </div>
            <div className="dcpl-surface rounded-2xl p-4">
              <p className="text-xs text-slate-400">Duo Championship (2P Teams)</p>
              <p className="font-mono-num text-2xl font-bold text-amber-300 mt-1">
                {seasonDuoTeams.length} <span className="text-xs font-sans font-normal text-slate-400">duo teams</span>
              </p>
              <p className="text-xs text-slate-400 mt-0.5">
                {seasonDuoMatches.length} matches ({seasonDuoMatches.filter((m) => m.status === 'completed').length} completed)
              </p>
            </div>
            <div className="dcpl-surface rounded-2xl p-4">
              <p className="text-xs text-slate-400">Demo Records Found</p>
              <p className="font-mono-num text-2xl font-bold text-white mt-1">
                {demoAuditReport.totalDemoProposedForDeletion}
              </p>
              <p className="text-xs text-emerald-300 mt-0.5">
                {demoAuditReport.totalDemoProposedForDeletion === 0 ? 'Production Clean' : 'Review in Backup & Demo Audit'}
              </p>
            </div>
          </div>

          <section className="dcpl-surface rounded-2xl p-5 space-y-4">
            <h2 className="font-display text-2xl font-bold text-white">Quick Management Actions</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {(
                [
                  { id: 'careers', title: 'Players, Status & Champions', desc: 'Add/Edit/Delete players, Status, Awards & Auto/Manual Champions' },
                  { id: 'manual_stats', title: 'Manual Player Statistics', desc: 'Enter verified runs, wickets, averages, records & rank overrides' },
                  { id: 'import', title: 'Historical Data Import', desc: 'Download JSON template, validate, preview & import old seasons' },
                  { id: 'safety', title: 'Delete & Recent Updates', desc: 'Real Firestore deletion manager & Undo / Restore recent changes' },
                  { id: 'teams', title: 'Manage Normal Teams', desc: '1 Team = 1 Player registration, logo upload & edits' },
                  { id: 'duo', title: 'Manage Duo Teams & Matches', desc: '2 Players = 1 Duo Team · 2 separate matches each' },
                  { id: 'scoring', title: 'Normal Match Scores', desc: 'Edit match details, runs, wickets, overs, Win/Tie/NR' },
                  { id: 'seasons', title: 'Manage Seasons', desc: 'Create, edit, activate, or complete seasons safely' },
                  { id: 'tables', title: 'Points Tables & Corrections', desc: 'Auto standings + Manual Points Table overrides' },
                  { id: 'backgrounds', title: 'Website Logo & Settings', desc: 'Upload logo, mobile/desktop backgrounds & theme' },
                  { id: 'announcements', title: 'Announcements & Alerts', desc: 'Create, edit & publish official tournament notices' },
                  { id: 'system', title: 'Demo Audit & Backup', desc: 'Pre-deletion Firestore audit report, backup & safe cleanup' },
                ] as const
              ).map((action) => (
                <button
                  key={action.id}
                  type="button"
                  onClick={() => setTab(action.id)}
                  className="text-left rounded-xl bg-white/[0.03] border border-white/10 hover:border-amber-400/50 hover:bg-white/[0.06] p-4 transition-colors"
                >
                  <p className="font-semibold text-sm text-white">{action.title}</p>
                  <p className="text-xs text-slate-400 mt-1">{action.desc}</p>
                </button>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* TAB: PLAYERS, CAREER STATS, AWARDS & CHAMPIONS */}
      {tab === 'careers' && (
        <AdminCareersAndHonoursPanel
          isOnline={isOnline}
          seasons={seasons}
          teams={teams}
          duoTeams={duoTeams}
          players={players}
          matches={matches}
          duoMatches={duoMatches}
          performances={performances}
          manualPlayerStats={manualPlayerStats}
          seasonAwards={seasonAwards}
          champions={champions}
          careerProfiles={careerProfiles}
          selectedSeasonId={selectedSeasonId}
          demoCount={demoAuditReport.totalDemoProposedForDeletion}
          onOpenClearDemo={() => {
            setClearDemoConfirmText('');
            setClearDemoStep(1);
          }}
          onOpenFullReset={() => {
            setFullResetConfirmChecked(false);
            setFullResetConfirmText('');
            setShowFullResetModal(true);
          }}
          onRefreshReference={onRefreshReference}
        />
      )}

      {/* TAB: MANUAL PLAYER STATISTICS & RANKING OVERRIDES */}
      {tab === 'manual_stats' && (
        <AdminManualStatsPanel
          isOnline={isOnline}
          seasons={seasons}
          careerProfiles={careerProfiles}
          manualPlayerStats={manualPlayerStats}
          selectedSeasonId={selectedSeasonId}
          onRefreshReference={onRefreshReference}
        />
      )}

      {/* TAB: HISTORICAL DATA IMPORT (JSON TEMPLATE, VALIDATION, PREVIEW & SAFE IMPORT) */}
      {tab === 'import' && (
        <AdminHistoricalImportPanel
          isOnline={isOnline}
          seasons={seasons}
          teams={teams}
          duoTeams={duoTeams}
          players={players}
          matches={matches}
          duoMatches={duoMatches}
          performances={performances}
          champions={champions}
          seasonAwards={seasonAwards}
          announcements={announcements}
          backgrounds={backgrounds}
          siteConfig={siteConfig}
          rulesSections={rulesSections}
          onRefreshReference={onRefreshReference}
        />
      )}

      {/* TAB: REAL DATABASE DELETION & RECENT UPDATES UNDO / RESTORE */}
      {tab === 'safety' && (
        <AdminDataSafetyPanel
          isOnline={isOnline}
          seasons={seasons}
          teams={teams}
          duoTeams={duoTeams}
          players={players}
          matches={matches}
          duoMatches={duoMatches}
          performances={performances}
          champions={champions}
          seasonAwards={seasonAwards}
          announcements={announcements}
          onRefreshReference={onRefreshReference}
        />
      )}

      {/* TAB: DUO CHAMPIONSHIP */}
      {tab === 'duo' && (
        <AdminDuoPanel
          selectedSeasonId={selectedSeasonId}
          duoTeams={duoTeams}
          duoMatches={duoMatches}
          isOnline={isOnline}
          busy={busy}
          onRunAction={runAction}
          onError={(msg) => {
            setStatusMsg('');
            setErrorMsg(msg);
          }}
          onRefreshReference={onRefreshReference}
        />
      )}

      {/* TAB: POINTS TABLES & MANUAL STANDINGS CORRECTIONS */}
      {tab === 'tables' && (
        <div className="space-y-6">
          <section className="dcpl-surface rounded-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-white/10 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-2xl font-bold text-white">Normal DCPL Points Table &amp; Manual Corrections</h2>
                <p className="text-xs text-slate-400">
                  Auto-calculated from Normal DCPL matches. Click Edit on any row to apply a locked manual override (preserved across match updates).
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-400">{teamScores.length} teams</span>
                <button
                  type="button"
                  disabled={busy || !isOnline || standings.length === 0}
                  onClick={() => setPendingRecalcTable('normal')}
                  className="min-h-[36px] px-3 rounded-lg bg-amber-500/15 border border-amber-400/35 text-amber-200 hover:bg-amber-500/25 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Recalculate Auto Table
                </button>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-white/10 text-[11px] uppercase tracking-wider text-slate-400">
                    <th className="py-3 px-4">#</th>
                    <th className="py-3 px-3">Team</th>
                    <th className="py-3 px-3 text-center">M</th>
                    <th className="py-3 px-3 text-center">W</th>
                    <th className="py-3 px-3 text-center">L</th>
                    <th className="py-3 px-3 text-center">T/NR</th>
                    <th className="py-3 px-3 text-right">NRR</th>
                    <th className="py-3 px-3 text-right">Pts</th>
                    <th className="py-3 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5 text-sm">
                  {standings.map((row, idx) => (
                    <tr key={row.id}>
                      <td className="py-3 px-4 font-mono-num text-slate-400">{idx + 1}</td>
                      <td className="py-3 px-3 font-semibold text-white">
                        <span>{row.teamName}</span>
                        {row.manualOverride && (
                          <span className="ml-2 text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded bg-sky-500/20 border border-sky-400/35 text-sky-200">
                            Manual
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-center font-mono-num">{row.played}</td>
                      <td className="py-3 px-3 text-center font-mono-num text-emerald-300">{row.won}</td>
                      <td className="py-3 px-3 text-center font-mono-num text-red-300">{row.lost}</td>
                      <td className="py-3 px-3 text-center font-mono-num text-slate-300">{row.tied}/{row.noResult}</td>
                      <td className="py-3 px-3 text-right font-mono-num text-slate-300">{formatNRR(row.netRunRate)}</td>
                      <td className="py-3 px-3 text-right font-mono-num font-bold text-amber-300">{row.points}</td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => setEditingStanding({ ...row })}
                          className="min-h-[32px] px-2.5 rounded-lg bg-white/10 text-slate-200 hover:bg-white/20 text-xs font-semibold inline-flex items-center gap-1"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          Edit
                        </button>
                      </td>
                    </tr>
                  ))}
                  {standings.length === 0 && (
                    <tr>
                      <td colSpan={9} className="py-8 text-center text-xs text-slate-400">
                        No teams in this season yet. Register teams in the Normal Teams tab.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <section className="dcpl-surface rounded-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-white/10 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-2xl font-bold text-white">Duo Championship Points Table &amp; Corrections</h2>
                <p className="text-xs text-slate-400">Strictly 1 row per combined Duo Team — completely isolated from Normal DCPL.</p>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs text-amber-300">{duoTeamScores.length} duo teams</span>
                <button
                  type="button"
                  disabled={busy || !isOnline || duoStandings.length === 0}
                  onClick={() => setPendingRecalcTable('duo')}
                  className="min-h-[36px] px-3 rounded-lg bg-amber-500/15 border border-amber-400/35 text-amber-200 hover:bg-amber-500/25 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Recalculate Auto Duo Table
                </button>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-white/10 text-[11px] uppercase tracking-wider text-slate-400">
                    <th className="py-3 px-4">#</th>
                    <th className="py-3 px-3">Duo Team</th>
                    <th className="py-3 px-3">Players</th>
                    <th className="py-3 px-3 text-center">M</th>
                    <th className="py-3 px-3 text-center">W</th>
                    <th className="py-3 px-3 text-center">L</th>
                    <th className="py-3 px-3 text-right">NRR</th>
                    <th className="py-3 px-3 text-right">Pts</th>
                    <th className="py-3 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5 text-sm">
                  {duoStandings.map((row, idx) => (
                    <tr key={row.id}>
                      <td className="py-3 px-4 font-mono-num text-slate-400">{idx + 1}</td>
                      <td className="py-3 px-3 font-semibold text-white">
                        <span>{row.duoTeamName}</span>
                        {row.manualOverride && (
                          <span className="ml-2 text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded bg-sky-500/20 border border-sky-400/35 text-sky-200">
                            Manual
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-xs text-slate-300">{row.player1Name} &amp; {row.player2Name}</td>
                      <td className="py-3 px-3 text-center font-mono-num">{row.played}</td>
                      <td className="py-3 px-3 text-center font-mono-num text-emerald-300">{row.won}</td>
                      <td className="py-3 px-3 text-center font-mono-num text-red-300">{row.lost}</td>
                      <td className="py-3 px-3 text-right font-mono-num text-slate-300">{formatNRR(row.netRunRate)}</td>
                      <td className="py-3 px-3 text-right font-mono-num font-bold text-amber-300">{row.points}</td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => setEditingDuoStanding({ ...row })}
                          className="min-h-[32px] px-2.5 rounded-lg bg-white/10 text-slate-200 hover:bg-white/20 text-xs font-semibold inline-flex items-center gap-1"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          Edit
                        </button>
                      </td>
                    </tr>
                  ))}
                  {duoStandings.length === 0 && (
                    <tr>
                      <td colSpan={9} className="py-8 text-center text-xs text-slate-400">
                        No Duo teams registered in this season yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* TAB 1: BACKGROUNDS & THEME */}
      {tab === 'backgrounds' && (
        <AdminBackgroundsPanel
          backgrounds={backgrounds}
          siteConfig={siteConfig}
          isOnline={isOnline}
          onSaveBackgrounds={saveBackgroundSettingsToFirestore}
          onSaveSiteConfig={saveSiteConfigToFirestore}
        />
      )}

      {/* TAB 2: MATCHES & OFFICIAL RESULT ENTRY */}
      {tab === 'scoring' && (
        <div className="space-y-6">
          {/* Official Match Result Editor */}
          <section className="dcpl-surface rounded-2xl p-5 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-2xl font-bold text-white">Match Result Entry & Editor</h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Saving or updating any match result automatically recalculates Team Scores and the Points Table.
                </p>
              </div>
              <select
                aria-label="Select match to edit"
                value={activeMatch?.id || ''}
                onChange={(e) => setActiveMatchId(e.target.value)}
                className="min-h-[44px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white"
              >
                {seasonMatches.map((m) => {
                  const a = teams.find((t) => t.id === m.teamAId)?.shortName || m.teamAId;
                  const b = teams.find((t) => t.id === m.teamBId)?.shortName || m.teamBId;
                  return (
                    <option key={m.id} value={m.id}>
                      Match #{m.matchNumber}: {a} vs {b} ({m.status})
                    </option>
                  );
                })}
              </select>
            </div>

            {activeMatch ? (
              <div className="space-y-5">
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {/* Team A Score Inputs */}
                  <div className="rounded-xl bg-white/[0.03] border border-white/10 p-4 space-y-3">
                    <p className="font-display text-xl font-bold text-white">
                      {activeTeamA?.name || activeMatch.teamAId}
                      {activeTeamA?.captainName ? (
                        <span className="text-xs font-sans font-normal text-slate-400 ml-2">
                          ({activeTeamA.captainName})
                        </span>
                      ) : null}
                    </p>
                    <div className="grid grid-cols-3 gap-2.5">
                      <div>
                        <label htmlFor="teamA-runs" className="block text-xs text-slate-400 mb-1">Total Runs</label>
                        <input
                          id="teamA-runs"
                          type="number"
                          min={0}
                          max={999}
                          value={teamARuns}
                          onChange={(e) => setTeamARuns(e.target.value)}
                          className="w-full min-h-[42px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white font-mono-num"
                        />
                      </div>
                      <div>
                        <label htmlFor="teamA-wkts" className="block text-xs text-slate-400 mb-1">Wickets</label>
                        <input
                          id="teamA-wkts"
                          type="number"
                          min={0}
                          max={10}
                          value={teamAWickets}
                          onChange={(e) => setTeamAWickets(e.target.value)}
                          className="w-full min-h-[42px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white font-mono-num"
                        />
                      </div>
                      <div>
                        <label htmlFor="teamA-overs" className="block text-xs text-slate-400 mb-1">Overs</label>
                        <input
                          id="teamA-overs"
                          type="number"
                          step="0.1"
                          min={0}
                          max={activeMatch.oversLimit || 20}
                          value={teamAOvers}
                          onChange={(e) => setTeamAOvers(e.target.value)}
                          className="w-full min-h-[42px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white font-mono-num"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Team B Score Inputs */}
                  <div className="rounded-xl bg-white/[0.03] border border-white/10 p-4 space-y-3">
                    <p className="font-display text-xl font-bold text-white">
                      {activeTeamB?.name || activeMatch.teamBId}
                      {activeTeamB?.captainName ? (
                        <span className="text-xs font-sans font-normal text-slate-400 ml-2">
                          ({activeTeamB.captainName})
                        </span>
                      ) : null}
                    </p>
                    <div className="grid grid-cols-3 gap-2.5">
                      <div>
                        <label htmlFor="teamB-runs" className="block text-xs text-slate-400 mb-1">Total Runs</label>
                        <input
                          id="teamB-runs"
                          type="number"
                          min={0}
                          max={999}
                          value={teamBRuns}
                          onChange={(e) => setTeamBRuns(e.target.value)}
                          className="w-full min-h-[42px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white font-mono-num"
                        />
                      </div>
                      <div>
                        <label htmlFor="teamB-wkts" className="block text-xs text-slate-400 mb-1">Wickets</label>
                        <input
                          id="teamB-wkts"
                          type="number"
                          min={0}
                          max={10}
                          value={teamBWickets}
                          onChange={(e) => setTeamBWickets(e.target.value)}
                          className="w-full min-h-[42px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white font-mono-num"
                        />
                      </div>
                      <div>
                        <label htmlFor="teamB-overs" className="block text-xs text-slate-400 mb-1">Overs</label>
                        <input
                          id="teamB-overs"
                          type="number"
                          step="0.1"
                          min={0}
                          max={activeMatch.oversLimit || 20}
                          value={teamBOvers}
                          onChange={(e) => setTeamBOvers(e.target.value)}
                          className="w-full min-h-[42px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white font-mono-num"
                        />
                      </div>
                    </div>
                  </div>
                </div>

                {/* Live Automatic Result Preview */}
                {matchStatus === 'completed' && (
                  <div className="rounded-xl bg-amber-500/10 border border-amber-500/25 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-slate-300">
                      Auto-calculated Result:{' '}
                      <strong className="text-amber-300">
                        {
                          computeSimplifiedMatchOutcome({
                            status: matchStatus,
                            matchNumber: activeMatch.matchNumber,
                            teamAId: activeMatch.teamAId,
                            teamAName: activeTeamA?.name || activeMatch.teamAId,
                            teamARuns: Number(teamARuns) || 0,
                            teamAWickets: Number(teamAWickets) || 0,
                            teamBId: activeMatch.teamBId,
                            teamBName: activeTeamB?.name || activeMatch.teamBId,
                            teamBRuns: Number(teamBRuns) || 0,
                            teamBWickets: Number(teamBWickets) || 0,
                            selectedWinnerTeamId: winnerTeamId,
                          }).resultSummary
                        }
                      </strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const auto = computeSimplifiedMatchOutcome({
                          status: matchStatus,
                          matchNumber: activeMatch.matchNumber,
                          teamAId: activeMatch.teamAId,
                          teamAName: activeTeamA?.name || activeMatch.teamAId,
                          teamARuns: Number(teamARuns) || 0,
                          teamAWickets: Number(teamAWickets) || 0,
                          teamBId: activeMatch.teamBId,
                          teamBName: activeTeamB?.name || activeMatch.teamBId,
                          teamBRuns: Number(teamBRuns) || 0,
                          teamBWickets: Number(teamBWickets) || 0,
                          selectedWinnerTeamId: winnerTeamId,
                        });
                        setWinnerTeamId(auto.winnerTeamId);
                        setResultSummary(auto.resultSummary);
                      }}
                      className="text-amber-300 hover:text-amber-200 font-semibold underline"
                    >
                      Apply Auto Result
                    </button>
                  </div>
                )}

                {/* Editable Match Metadata */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 rounded-xl bg-white/[0.02] border border-white/10 p-3.5">
                  <div>
                    <label htmlFor="edit-match-teamA" className="block text-[11px] text-slate-400 mb-1">Team A</label>
                    <select id="edit-match-teamA" value={editMatchTeamAId} onChange={(e) => setEditMatchTeamAId(e.target.value)} className="w-full min-h-[40px] rounded-xl bg-[#070B18] border border-white/15 px-2.5 text-xs text-white">
                      {seasonTeams.map((t) => (
                        <option key={t.id} value={t.id}>{t.name}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="edit-match-teamB" className="block text-[11px] text-slate-400 mb-1">Team B</label>
                    <select id="edit-match-teamB" value={editMatchTeamBId} onChange={(e) => setEditMatchTeamBId(e.target.value)} className="w-full min-h-[40px] rounded-xl bg-[#070B18] border border-white/15 px-2.5 text-xs text-white">
                      {seasonTeams.map((t) => (
                        <option key={t.id} value={t.id}>{t.name}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="edit-match-stage" className="block text-[11px] text-slate-400 mb-1">Stage</label>
                    <select id="edit-match-stage" value={editMatchStage} onChange={(e) => setEditMatchStage(e.target.value as MatchStage)} className="w-full min-h-[40px] rounded-xl bg-[#070B18] border border-white/15 px-2.5 text-xs text-white">
                      <option value="league">League</option>
                      <option value="qualifier1">Qualifier 1</option>
                      <option value="eliminator">Eliminator</option>
                      <option value="qualifier2">Qualifier 2</option>
                      <option value="final">Final</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="edit-match-overs" className="block text-[11px] text-slate-400 mb-1">Overs Limit</label>
                    <input id="edit-match-overs" type="number" min={1} max={50} value={editMatchOvers} onChange={(e) => setEditMatchOvers(e.target.value)} className="w-full min-h-[40px] rounded-xl bg-[#070B18] border border-white/15 px-2.5 text-xs text-white font-mono-num" />
                  </div>
                  <div>
                    <label htmlFor="edit-match-venue" className="block text-[11px] text-slate-400 mb-1">Venue</label>
                    <input id="edit-match-venue" type="text" value={editMatchVenue} onChange={(e) => setEditMatchVenue(e.target.value)} className="w-full min-h-[40px] rounded-xl bg-[#070B18] border border-white/15 px-2.5 text-xs text-white" />
                  </div>
                  <div>
                    <label htmlFor="edit-match-date" className="block text-[11px] text-slate-400 mb-1">Date &amp; Time</label>
                    <input id="edit-match-date" type="datetime-local" value={editMatchDate} onChange={(e) => setEditMatchDate(e.target.value)} className="w-full min-h-[40px] rounded-xl bg-[#070B18] border border-white/15 px-2.5 text-xs text-white" />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div>
                    <label htmlFor="match-status-select" className="block text-xs text-slate-400 mb-1">
                      Match Status
                    </label>
                    <select
                      id="match-status-select"
                      value={matchStatus}
                      onChange={(e) => setMatchStatus(e.target.value as 'scheduled' | 'completed' | 'cancelled')}
                      className="w-full min-h-[44px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white"
                    >
                      <option value="completed">Completed</option>
                      <option value="scheduled">Scheduled (Upcoming)</option>
                      <option value="cancelled">Cancelled</option>
                    </select>
                  </div>

                  <div>
                    <label htmlFor="match-result-type" className="block text-xs text-slate-400 mb-1">
                      Result Type
                    </label>
                    <select
                      id="match-result-type"
                      value={matchResultType}
                      disabled={matchStatus !== 'completed'}
                      onChange={(e) => {
                        const next = e.target.value as 'win' | 'tie' | 'no_result';
                        setMatchResultType(next);
                        if (next !== 'win') setWinnerTeamId('');
                      }}
                      className="w-full min-h-[44px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white disabled:opacity-50"
                    >
                      <option value="win">Win</option>
                      <option value="tie">Tie</option>
                      <option value="no_result">No Result</option>
                    </select>
                  </div>

                  <div>
                    <label htmlFor="match-winner-select" className="block text-xs text-slate-400 mb-1">
                      Winning Team
                    </label>
                    <select
                      id="match-winner-select"
                      value={winnerTeamId}
                      disabled={matchStatus !== 'completed' || matchResultType !== 'win'}
                      onChange={(e) => setWinnerTeamId(e.target.value)}
                      className="w-full min-h-[44px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white disabled:opacity-50"
                    >
                      <option value="">Auto-detect winner</option>
                      <option value={editMatchTeamAId || activeMatch.teamAId}>
                        {teams.find((t) => t.id === (editMatchTeamAId || activeMatch.teamAId))?.name || activeTeamA?.name || activeMatch.teamAId}
                      </option>
                      <option value={editMatchTeamBId || activeMatch.teamBId}>
                        {teams.find((t) => t.id === (editMatchTeamBId || activeMatch.teamBId))?.name || activeTeamB?.name || activeMatch.teamBId}
                      </option>
                    </select>
                  </div>

                  <div>
                    <label htmlFor="match-summary-input" className="block text-xs text-slate-400 mb-1">
                      Match Result Summary
                    </label>
                    <input
                      id="match-summary-input"
                      type="text"
                      value={resultSummary}
                      onChange={(e) => setResultSummary(e.target.value)}
                      placeholder="Auto-filled on save (or custom)"
                      className="w-full min-h-[44px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white"
                    />
                  </div>
                </div>

                <div className="pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-3">
                  <button
                    type="button"
                    disabled={busy || !isOnline}
                    onClick={handleSaveMatchResult}
                    className="min-h-[44px] px-5 rounded-xl bg-amber-500 text-slate-950 font-semibold text-sm hover:bg-amber-400 disabled:opacity-50 flex items-center gap-2"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    Save Match Details &amp; Scores
                  </button>

                  <button
                    type="button"
                    disabled={busy || !isOnline}
                    onClick={() => setPendingDeleteMatch(activeMatch)}
                    className="min-h-[42px] px-4 rounded-xl bg-red-500/20 text-red-200 font-semibold text-xs hover:bg-red-500/30 flex items-center gap-1.5"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Delete Match
                  </button>
                </div>
              </div>
            ) : (
              <p className="text-xs text-slate-400">No matches in this season yet. Create one below.</p>
            )}
          </section>

          {/* Schedule New Match */}
          <section className="dcpl-surface rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-2xl font-bold text-white">Schedule New Match / Playoff</h2>
                <p className="text-xs text-slate-400">
                  Only teams with Active players appear by default. Retired, Left DCPL, Inactive, or Suspended players are filtered out unless overridden.
                </p>
              </div>
              <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeInactiveForMatch}
                  onChange={(e) => setIncludeInactiveForMatch(e.target.checked)}
                  className="w-4 h-4 accent-amber-500"
                />
                <span>Include Retired / Left DCPL / Inactive players (Admin Override)</span>
              </label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <select value={newMatchA} onChange={(e) => setNewMatchA(e.target.value)} aria-label="Team A" className="min-h-[44px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white">
                {selectableScheduleTeams.length === 0 ? (
                  <option value="">No Active teams available</option>
                ) : (
                  selectableScheduleTeams.map((t) => (
                    <option key={t.id} value={t.id}>{t.name}</option>
                  ))
                )}
              </select>
              <select value={newMatchB} onChange={(e) => setNewMatchB(e.target.value)} aria-label="Team B" className="min-h-[44px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white">
                {selectableScheduleTeams.length === 0 ? (
                  <option value="">No Active teams available</option>
                ) : (
                  selectableScheduleTeams.map((t) => (
                    <option key={t.id} value={t.id}>{t.name}</option>
                  ))
                )}
              </select>
              <select value={newMatchStage} onChange={(e) => setNewMatchStage(e.target.value as MatchStage)} aria-label="Stage" className="min-h-[44px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white">
                <option value="league">League</option>
                <option value="qualifier1">Qualifier 1</option>
                <option value="eliminator">Eliminator</option>
                <option value="qualifier2">Qualifier 2</option>
                <option value="final">Final</option>
              </select>
              <input type="text" value={newMatchVenue} onChange={(e) => setNewMatchVenue(e.target.value)} placeholder="Venue" className="min-h-[44px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white" />
              <input type="datetime-local" value={newMatchDate} onChange={(e) => setNewMatchDate(e.target.value)} className="min-h-[44px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white" />
            </div>
            <button
              type="button"
              disabled={busy || !isOnline || !newMatchA || !newMatchB || newMatchA === newMatchB}
              onClick={() => {
                const check = validateNewMatch(
                  {
                    seasonId: selectedSeasonId,
                    teamAId: newMatchA,
                    teamBId: newMatchB,
                    venue: newMatchVenue,
                    scheduledAt: newMatchDate,
                    stage: newMatchStage,
                  },
                  matches,
                );
                if (!check.valid) {
                  setStatusMsg('');
                  setErrorMsg(check.error || 'Invalid match schedule.');
                  return;
                }
                runAction('Scheduled new match & notified subscribers.', async () => {
                  const nextNum = (seasonMatches[seasonMatches.length - 1]?.matchNumber || 0) + 1;
                  const id = sanitizeId(`${selectedSeasonId}_m${nextNum}_${Date.now().toString(36)}`);
                  await saveMatchAndRecalculateStandings(
                    {
                      id,
                      seasonId: selectedSeasonId,
                      matchNumber: nextNum,
                      stage: newMatchStage,
                      teamAId: newMatchA,
                      teamBId: newMatchB,
                      venue: newMatchVenue.trim(),
                      scheduledAt: new Date(newMatchDate).toISOString(),
                      status: 'scheduled',
                      oversLimit: 20,
                      isDemo: false,
                    },
                    teams,
                    matches,
                    true,
                  );
                  await broadcastTournamentNotification({
                    type: 'new_match',
                    title: `New Fixture Scheduled: Match #${nextNum}`,
                    body: `Venue: ${newMatchVenue.trim()}`,
                    targetPath: `/?view=matches&match=${id}`,
                    matchId: id,
                    seasonId: selectedSeasonId,
                    dedupeKey: `new-match-${id}`,
                  });
                });
              }}
              className="min-h-[44px] px-5 rounded-xl bg-amber-500 text-slate-950 font-semibold text-sm hover:bg-amber-400 disabled:opacity-50 inline-flex items-center gap-2"
            >
              <Plus className="w-4 h-4" />
              Create Match
            </button>
          </section>
        </div>
      )}

      {/* TAB 3: TEAMS REGISTRATION (STRICT 1 TEAM = 1 PLAYER) */}
      {tab === 'teams' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="dcpl-surface rounded-2xl p-5 space-y-4">
            <div>
              <h2 className="font-display text-2xl font-bold text-white">
                {editingTeamId ? 'Edit Team Details' : 'Register Team (1 Team = 1 Player)'}
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Each team has exactly one assigned player. Multiple players per team are disabled.
              </p>
            </div>
            <div className="space-y-3">
              <div>
                <label htmlFor="reg-team-name" className="block text-xs text-slate-300 mb-1">
                  Team Name
                </label>
                <input
                  id="reg-team-name"
                  type="text"
                  value={teamName}
                  onChange={(e) => setTeamName(e.target.value)}
                  placeholder="Team Name (e.g. Valley Kings)"
                  className="w-full min-h-[44px] rounded-xl bg-[#070B18] border border-white/15 px-3.5 text-sm text-white"
                />
              </div>

              <div>
                <label htmlFor="reg-player-name" className="block text-xs text-slate-300 mb-1">
                  Player Name (1 Player per Team)
                </label>
                <input
                  id="reg-player-name"
                  type="text"
                  value={teamPlayerName}
                  onChange={(e) => setTeamPlayerName(e.target.value)}
                  placeholder="Single Player Full Name"
                  className="w-full min-h-[44px] rounded-xl bg-[#070B18] border border-white/15 px-3.5 text-sm text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="reg-team-short" className="block text-xs text-slate-300 mb-1">
                    Short Code
                  </label>
                  <input
                    id="reg-team-short"
                    type="text"
                    value={teamShort}
                    onChange={(e) => setTeamShort(e.target.value)}
                    placeholder="e.g. VLK"
                    maxLength={6}
                    className="w-full min-h-[44px] rounded-xl bg-[#070B18] border border-white/15 px-3.5 text-sm text-white uppercase"
                  />
                </div>
                <div>
                  <label htmlFor="reg-team-color" className="block text-xs text-slate-300 mb-1">
                    Team Color
                  </label>
                  <input
                    id="reg-team-color"
                    type="color"
                    value={teamColor}
                    onChange={(e) => setTeamColor(e.target.value)}
                    className="w-full h-11 rounded-xl bg-transparent border border-white/15 cursor-pointer"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="reg-team-ground" className="block text-xs text-slate-300 mb-1">
                  Home Ground
                </label>
                <input
                  id="reg-team-ground"
                  type="text"
                  value={teamGround}
                  onChange={(e) => setTeamGround(e.target.value)}
                  placeholder="Home Ground"
                  className="w-full min-h-[44px] rounded-xl bg-[#070B18] border border-white/15 px-3.5 text-sm text-white"
                />
              </div>

              {/* Team Logo Upload */}
              <div className="rounded-xl bg-[#070B18] border border-white/10 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-300">Team Logo (Optional)</span>
                  {teamLogoUrl && (
                    <button
                      type="button"
                      onClick={() => setTeamLogoUrl('')}
                      className="text-[11px] text-rose-300 hover:text-rose-200 underline"
                    >
                      Remove Logo
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-3">
                  {teamLogoUrl ? (
                    <img
                      src={teamLogoUrl}
                      alt="Team logo preview"
                      className="w-11 h-11 rounded-lg object-cover border border-white/15 bg-slate-900 shrink-0"
                    />
                  ) : (
                    <span
                      className="w-11 h-11 rounded-lg flex items-center justify-center font-display text-sm font-bold text-slate-950 shrink-0"
                      style={{ backgroundColor: teamColor }}
                    >
                      {(teamShort || 'TM').toUpperCase()}
                    </span>
                  )}
                  <label className="min-h-[38px] px-3.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    {uploadingTeamLogo ? 'Uploading...' : teamLogoUrl ? 'Change Logo' : 'Upload Logo (PNG/JPG/WebP)'}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      disabled={uploadingTeamLogo || !isOnline}
                      className="hidden"
                      onChange={(e) => {
                        handleTeamLogoUpload(e.target.files?.[0]);
                        e.currentTarget.value = '';
                      }}
                    />
                  </label>
                </div>
              </div>

              <div className="flex gap-2.5">
                <button
                  type="button"
                  disabled={busy || uploadingTeamLogo || !teamName.trim() || !teamPlayerName.trim() || !teamShort.trim()}
                  onClick={() => {
                    const isNew = !editingTeamId;
                    const existing = editingTeamId ? teams.find((t) => t.id === editingTeamId) : undefined;
                    const targetSeasonId = existing?.seasonId || selectedSeasonId;

                    const check = validateTeamRegistration(
                      {
                        name: teamName,
                        shortName: teamShort,
                        playerName: teamPlayerName,
                        seasonId: targetSeasonId,
                        editingTeamId,
                      },
                      teams,
                    );
                    if (!check.valid) {
                      setStatusMsg('');
                      setErrorMsg(check.error || 'Team registration validation failed.');
                      return;
                    }

                    const id =
                      editingTeamId ||
                      sanitizeId(`${targetSeasonId}_${teamShort.trim().toLowerCase()}_${Date.now().toString(36)}`);
                    runAction(
                      isNew ? `Registered team ${teamName.trim()} (${teamPlayerName.trim()}).` : `Updated team ${teamName.trim()}.`,
                      async () => {
                        await saveTeamToFirestore(
                          {
                            id,
                            seasonId: targetSeasonId,
                            name: teamName.trim(),
                            shortName: teamShort.trim().toUpperCase(),
                            primaryColor: teamColor,
                            secondaryColor: existing?.secondaryColor || '#0F172A',
                            logoUrl: teamLogoUrl.trim(),
                            captainName: teamPlayerName.trim(),
                            homeGround: teamGround.trim(),
                            titlesCount: existing?.titlesCount || 0,
                            isDemo: isNew ? false : existing?.isDemo,
                          },
                          isNew,
                        );
                        resetTeamForm();
                        await onRefreshReference();
                      },
                    );
                  }}
                  className="flex-1 min-h-[44px] rounded-xl bg-amber-500 text-slate-950 font-semibold text-sm hover:bg-amber-400 disabled:opacity-50"
                >
                  {editingTeamId ? 'Save Team Changes' : 'Register Team'}
                </button>
                {editingTeamId && (
                  <button
                    type="button"
                    onClick={resetTeamForm}
                    className="min-h-[44px] px-4 rounded-xl bg-white/10 text-white text-sm font-semibold hover:bg-white/15"
                  >
                    Cancel
                  </button>
                )}
              </div>
            </div>
          </section>

          <section className="dcpl-surface rounded-2xl p-5 space-y-4">
            <h2 className="font-display text-2xl font-bold text-white">
              Registered Season Teams ({seasonTeams.length})
            </h2>
            <div className="divide-y divide-white/10">
              {seasonTeams.map((t) => (
                <div key={t.id} className="py-3 flex items-center justify-between gap-3 text-sm">
                  <div className="flex items-center gap-3 min-w-0">
                    {t.logoUrl ? (
                      <img
                        src={t.logoUrl}
                        alt={`${t.name} logo`}
                        className="w-9 h-9 rounded-lg object-cover border border-white/15 shrink-0"
                      />
                    ) : (
                      <span
                        className="w-9 h-9 rounded-lg flex items-center justify-center font-display text-sm font-bold text-slate-950 shrink-0"
                        style={{ backgroundColor: t.primaryColor }}
                      >
                        {t.shortName}
                      </span>
                    )}
                    <div className="min-w-0">
                      <p className="text-white font-semibold truncate">{t.name}</p>
                      <p className="text-xs text-slate-400 truncate">
                        Player: {t.captainName || 'TBA'} · {t.homeGround || 'DCPL Central Arena'}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleEditTeam(t)}
                      aria-label={`Edit ${t.name}`}
                      className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-amber-300 hover:bg-amber-500/15"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setPendingDeleteTeam(t)}
                      aria-label={`Delete ${t.name}`}
                      className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-red-300 hover:bg-red-500/15"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
              {seasonTeams.length === 0 && (
                <p className="text-xs text-slate-400 py-4">No teams registered for this season yet.</p>
              )}
            </div>
          </section>
        </div>
      )}

      {/* TAB 4: SEASONS (CREATE, EDIT, ACTIVATE, COMPLETE) */}
      {tab === 'seasons' && (
        <section className="dcpl-surface rounded-2xl p-5 space-y-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Layers className="w-5 h-5 text-amber-400" />
              <h2 className="font-display text-2xl font-bold text-white">
                {editingSeasonId ? 'Edit Season Details' : 'Season Management'}
              </h2>
            </div>
            {editingSeasonId && (
              <button type="button" onClick={resetSeasonForm} className="text-xs text-slate-300 hover:text-white underline">
                Cancel Edit
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
            <input type="text" value={seasonName} onChange={(e) => setSeasonName(e.target.value)} placeholder="Season Name (e.g. DCPL Season 3)" className="sm:col-span-2 min-h-[44px] rounded-xl bg-[#070B18] border border-white/15 px-3.5 text-sm text-white" />
            <input type="number" value={seasonYear} onChange={(e) => setSeasonYear(e.target.value)} placeholder="Year" className="min-h-[44px] rounded-xl bg-[#070B18] border border-white/15 px-3.5 text-sm text-white font-mono-num" />
            <input type="number" value={seasonOvers} onChange={(e) => setSeasonOvers(e.target.value)} placeholder="Overs" className="min-h-[44px] rounded-xl bg-[#070B18] border border-white/15 px-3.5 text-sm text-white font-mono-num" />
            <input type="date" aria-label="Start date" value={seasonStartDate} onChange={(e) => setSeasonStartDate(e.target.value)} className="min-h-[44px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-xs text-white" />
            <input type="date" aria-label="End date" value={seasonEndDate} onChange={(e) => setSeasonEndDate(e.target.value)} className="min-h-[44px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-xs text-white" />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {editingSeasonId && (
              <select
                aria-label="Season Status"
                value={seasonStatus}
                onChange={(e) => setSeasonStatus(e.target.value as SeasonStatus)}
                className="min-h-[44px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white"
              >
                <option value="upcoming">Upcoming</option>
                <option value="active">Active</option>
                <option value="completed">Completed</option>
              </select>
            )}
            <button
              type="button"
              disabled={busy || !seasonName.trim()}
              onClick={() => {
                const isNew = !editingSeasonId;
                const existing = editingSeasonId ? seasons.find((x) => x.id === editingSeasonId) : undefined;
                runAction(
                  isNew
                    ? `Created new season "${seasonName.trim()}" without altering historical seasons.`
                    : `Updated season "${seasonName.trim()}".`,
                  async () => {
                    const id = editingSeasonId || sanitizeId(`season-${seasonYear}-${Date.now().toString(36)}`);
                    await saveSeasonToFirestore(
                      {
                        ...(existing || {}),
                        id,
                        name: seasonName.trim(),
                        year: Number(seasonYear) || new Date().getFullYear(),
                        status: isNew ? 'upcoming' : seasonStatus,
                        oversPerInnings: Math.max(1, Math.min(50, Number(seasonOvers) || 20)),
                        startDate: seasonStartDate || '',
                        endDate: seasonEndDate || '',
                        isDemo: false,
                      },
                      isNew,
                    );
                    if (isNew) {
                      await broadcastTournamentNotification({
                        type: 'new_season',
                        title: `New Season Announced: ${seasonName.trim()}`,
                        body: `DCPL ${seasonYear} is now open for team registration and scheduling.`,
                        targetPath: '/?view=points',
                        seasonId: id,
                        dedupeKey: `new-season-${id}`,
                      });
                    }
                    resetSeasonForm();
                    await onRefreshReference();
                  },
                );
              }}
              className="min-h-[44px] px-5 rounded-xl bg-amber-500 text-slate-950 font-semibold text-sm hover:bg-amber-400 disabled:opacity-50"
            >
              {editingSeasonId ? 'Save Season Changes' : 'Create New Season & Notify Users'}
            </button>
          </div>

          <div className="divide-y divide-white/10 pt-2">
            {seasons.map((s) => {
              const isSiteActive = siteConfig.activeSeasonId === s.id;
              return (
                <div key={s.id} className="py-3.5 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="font-semibold text-white">{s.name}</p>
                      {s.status === 'active' && (
                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/35 text-emerald-300">
                          Active Season
                        </span>
                      )}
                      {isSiteActive && (
                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-500/35 text-amber-300">
                          Default Home Season
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-400 capitalize mt-0.5">
                      Year {s.year} · {s.oversPerInnings} overs · Status: {s.status}
                      {s.startDate ? ` · ${s.startDate}` : ''}
                      {s.endDate ? ` to ${s.endDate}` : ''}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleEditSeason(s)}
                      className="min-h-[36px] px-3 rounded-lg text-xs font-semibold bg-white/10 text-slate-200 hover:bg-white/20 inline-flex items-center gap-1"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      Edit
                    </button>
                    {s.status !== 'active' ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          runAction(
                            `Activated ${s.name} for both Normal DCPL and Duo Championship without deleting historical data.`,
                            async () => {
                              await saveSeasonToFirestore({ ...s, status: 'active' }, false);
                              await saveSiteConfigToFirestore({ ...siteConfig, activeSeasonId: s.id });
                              await onRefreshReference();
                            },
                          )
                        }
                        className="min-h-[36px] px-3.5 rounded-lg text-xs font-semibold bg-emerald-500 text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                      >
                        Activate Season
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          runAction(
                            `Deactivated ${s.name} (archived as completed — all Normal & Duo records preserved).`,
                            async () => {
                              await saveSeasonToFirestore({ ...s, status: 'completed' }, false);
                              await onRefreshReference();
                            },
                          )
                        }
                        className="min-h-[36px] px-3.5 rounded-lg text-xs font-semibold bg-amber-500/20 border border-amber-500/40 text-amber-200 hover:bg-amber-500/30 disabled:opacity-50"
                      >
                        Deactivate (Complete)
                      </button>
                    )}

                    {(['upcoming', 'completed'] as const).map((st) => (
                      <button
                        key={st}
                        type="button"
                        disabled={busy || s.status === st}
                        onClick={() =>
                          runAction(`Updated ${s.name} status to ${st}.`, async () => {
                            await saveSeasonToFirestore({ ...s, status: st }, false);
                            await onRefreshReference();
                          })
                        }
                        className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold capitalize ${
                          s.status === st
                            ? 'bg-amber-500 text-slate-950'
                            : 'bg-white/10 text-slate-300 hover:bg-white/15'
                        }`}
                      >
                        {st}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* TAB 5: ANNOUNCEMENTS (CREATE, EDIT, DELETE WITH CONFIRMATION) */}
      {tab === 'announcements' && (
        <section className="dcpl-surface rounded-2xl p-5 space-y-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-2xl font-bold text-white">
              {editingAnnId ? 'Edit Official Announcement' : 'Publish Announcement & Push Alert'}
            </h2>
            {editingAnnId && (
              <button type="button" onClick={resetAnnForm} className="text-xs text-slate-300 hover:text-white underline">
                Cancel Edit
              </button>
            )}
          </div>
          <div className="space-y-3">
            <input type="text" value={annTitle} onChange={(e) => setAnnTitle(e.target.value)} placeholder="Announcement Headline" className="w-full min-h-[44px] rounded-xl bg-[#070B18] border border-white/15 px-3.5 text-sm text-white" />
            <textarea value={annBody} onChange={(e) => setAnnBody(e.target.value)} rows={3} placeholder="Details for teams and fans..." className="w-full rounded-xl bg-[#070B18] border border-white/15 p-3.5 text-sm text-white" />
            <div className="flex flex-wrap items-center gap-4 text-xs">
              <select value={annCategory} onChange={(e) => setAnnCategory(e.target.value as Announcement['category'])} className="min-h-[42px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-white">
                <option value="important">Important</option>
                <option value="schedule">Schedule</option>
                <option value="result">Result</option>
                <option value="season">Season</option>
                <option value="general">General</option>
              </select>
              <label className="flex items-center gap-2 text-slate-200 cursor-pointer">
                <input type="checkbox" checked={annPinned} onChange={(e) => setAnnPinned(e.target.checked)} className="accent-amber-500 w-4 h-4" />
                Pin to top
              </label>
              {!editingAnnId && (
                <label className="flex items-center gap-2 text-slate-200 cursor-pointer">
                  <input type="checkbox" checked={pushAlsoSend} onChange={(e) => setPushAlsoSend(e.target.checked)} className="accent-amber-500 w-4 h-4" />
                  Also broadcast server push notification
                </label>
              )}
            </div>
            <button
              type="button"
              disabled={busy || !annTitle.trim() || !annBody.trim()}
              onClick={() => {
                if (editingAnnId) {
                  const existing = announcements.find((x) => x.id === editingAnnId);
                  runAction('Updated announcement cleanly.', async () => {
                    await updateAnnouncementInFirestore({
                      ...(existing || {
                        id: editingAnnId,
                        createdAt: new Date().toISOString(),
                      }),
                      id: editingAnnId,
                      seasonId: existing?.seasonId || selectedSeasonId,
                      title: annTitle.trim(),
                      body: annBody.trim(),
                      category: annCategory,
                      pinned: annPinned,
                    });
                    resetAnnForm();
                  });
                } else {
                  runAction('Published announcement & broadcast notification.', async () => {
                    const id = await publishAnnouncementToFirestore({
                      seasonId: selectedSeasonId,
                      title: annTitle.trim(),
                      body: annBody.trim(),
                      category: annCategory,
                      pinned: annPinned,
                    });
                    if (pushAlsoSend) {
                      await broadcastTournamentNotification({
                        type: annCategory === 'important' ? 'important' : 'announcement',
                        title: annTitle.trim(),
                        body: annBody.trim().slice(0, 240),
                        targetPath: '/?view=community',
                        seasonId: selectedSeasonId,
                        dedupeKey: `ann-${id}`,
                      });
                    }
                    resetAnnForm();
                  });
                }
              }}
              className="min-h-[44px] px-5 rounded-xl bg-amber-500 text-slate-950 font-semibold text-sm hover:bg-amber-400 disabled:opacity-50"
            >
              {editingAnnId ? 'Save Announcement Changes' : 'Publish Announcement'}
            </button>
          </div>

          <div className="pt-3 border-t border-white/10 divide-y divide-white/10">
            {announcements.length === 0 ? (
              <p className="text-xs text-slate-400 py-4">No announcements published yet.</p>
            ) : (
              announcements.map((a) => (
                <div key={a.id} className="py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-white truncate">
                      {a.pinned ? '📌 ' : ''}
                      {a.title}
                    </p>
                    <p className="text-xs text-slate-400 capitalize">{a.category}</p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingAnnId(a.id);
                        setAnnTitle(a.title);
                        setAnnBody(a.body);
                        setAnnCategory(a.category);
                        setAnnPinned(Boolean(a.pinned));
                      }}
                      aria-label={`Edit ${a.title}`}
                      className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-amber-300 hover:bg-amber-500/15"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setPendingDeleteAnn(a)}
                      aria-label={`Delete ${a.title}`}
                      className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-red-300 hover:bg-red-500/15"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      )}

      {/* TAB 6: USERS, BACKUP & AUDIT LOGS */}
      {tab === 'system' && (
        <div className="space-y-6">
          {/* Backup & Restore */}
          <section className="dcpl-surface rounded-2xl p-5 space-y-4">
            <h2 className="font-display text-2xl font-bold text-white">Database Backup & Recovery</h2>
            <p className="text-xs sm:text-sm text-slate-300">
              Export complete Firestore JSON snapshots or validate and restore a backup while protecting completed historical seasons.
            </p>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={handleExportBackup}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-amber-500 text-slate-950 font-semibold text-sm hover:bg-amber-400 flex items-center gap-2"
              >
                <Download className="w-4 h-4" />
                Export JSON Backup
              </button>

              <label className="min-h-[44px] px-4 py-2 rounded-xl bg-white/10 text-white font-semibold text-sm hover:bg-white/15 flex items-center gap-2 cursor-pointer">
                <Upload className="w-4 h-4" />
                Validate Backup JSON
                <input
                  type="file"
                  accept="application/json"
                  className="hidden"
                  onChange={(e) => handleBackupFileSelect(e.target.files?.[0])}
                />
              </label>

              <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={preserveHistorical}
                  onChange={(e) => setPreserveHistorical(e.target.checked)}
                  className="accent-amber-500 w-4 h-4"
                />
                Protect completed historical seasons during restore
              </label>
            </div>

            {pendingBackup && (
              <div className="rounded-xl bg-emerald-500/15 border border-emerald-500/35 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="text-xs text-emerald-100">
                  <p className="font-semibold text-sm">Ready to Restore Backup ({pendingBackup.exportedAt.slice(0, 10)})</p>
                  <p>{pendingBackup.seasons.length} seasons · {pendingBackup.teams.length} teams · {pendingBackup.matches.length} matches</p>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    runAction('Backup restored cleanly to Cloud Firestore.', async () => {
                      await restoreBackupToFirestore(pendingBackup, preserveHistorical);
                      setPendingBackup(null);
                      await onRefreshReference();
                    })
                  }
                  className="min-h-[42px] px-4 rounded-xl bg-emerald-500 text-slate-950 font-semibold text-xs hover:bg-emerald-400 whitespace-nowrap"
                >
                  Confirm & Restore to Firestore
                </button>
              </div>
            )}
          </section>

          {/* PRE-DELETION FIRESTORE DEMO AUDIT REPORT & SAFE CLEANUP */}
          <section className="dcpl-surface rounded-2xl p-5 space-y-4 border border-red-500/25">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-5 h-5 text-red-400 mt-0.5 shrink-0" />
                <div>
                  <h2 className="font-display text-2xl font-bold text-white">Pre-Deletion Demo Audit &amp; Safe Cleanup</h2>
                  <p className="text-xs sm:text-sm text-slate-300 mt-0.5">
                    Review every Firestore collection below before removing leftover starter/sample records. Genuine DCPL seasons, teams, players, champions, admin accounts, logo, and settings are strictly preserved.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={busy || !isOnline || demoAuditReport.totalDemoProposedForDeletion === 0}
                onClick={() => {
                  setClearDemoConfirmText('');
                  setClearDemoStep(1);
                }}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-red-500/20 border border-red-500/40 text-red-200 font-semibold text-sm hover:bg-red-500/30 disabled:opacity-50 flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
              >
                <Trash2 className="w-4 h-4" />
                Backup &amp; Clear {demoAuditReport.totalDemoProposedForDeletion} Demo Record(s)
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
              <div className="rounded-xl bg-white/[0.03] border border-white/10 p-3">
                <p className="text-slate-400">Total Docs Audited</p>
                <p className="font-mono-num text-lg font-bold text-white mt-0.5">
                  {demoAuditReport.totalDocumentsScanned}
                </p>
              </div>
              <div className="rounded-xl bg-red-500/10 border border-red-500/25 p-3">
                <p className="text-red-200">Demo Proposed for Deletion</p>
                <p className="font-mono-num text-lg font-bold text-red-300 mt-0.5">
                  {demoAuditReport.totalDemoProposedForDeletion}
                </p>
              </div>
              <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/25 p-3 col-span-2 sm:col-span-1">
                <p className="text-emerald-200">Real Production Records Preserved</p>
                <p className="font-mono-num text-lg font-bold text-emerald-300 mt-0.5">
                  {demoAuditReport.totalRealPreserved}
                </p>
              </div>
            </div>

            {/* Collection-by-Collection Pre-Deletion Audit Table */}
            <div className="overflow-x-auto rounded-xl border border-white/10 bg-[#070B18]/80">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-white/10 text-[11px] uppercase tracking-wider text-slate-400">
                    <th className="py-2.5 px-3">Collection</th>
                    <th className="py-2.5 px-3 text-center">Total</th>
                    <th className="py-2.5 px-3 text-center text-red-300">Demo (Delete)</th>
                    <th className="py-2.5 px-3 text-center text-emerald-300">Real (Keep)</th>
                    <th className="py-2.5 px-3">Demo Records Identified</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {demoAuditReport.collections.map((col) => (
                    <tr key={col.collection}>
                      <td className="py-2 px-3 font-mono-num text-white">{col.collection}</td>
                      <td className="py-2 px-3 text-center font-mono-num text-slate-300">{col.total}</td>
                      <td className="py-2 px-3 text-center font-mono-num font-bold text-red-300">{col.demoCount}</td>
                      <td className="py-2 px-3 text-center font-mono-num font-bold text-emerald-300">{col.realCount}</td>
                      <td className="py-2 px-3 text-slate-300">
                        {col.demoDocs.length === 0 ? (
                          <span className="text-emerald-400/80">None — Clean</span>
                        ) : (
                          <div className="space-y-0.5">
                            {col.demoDocs.map((d) => (
                              <p key={d.id} className="text-[11px]">
                                <span className="font-mono-num text-amber-300">{d.id}</span> ({d.label}) —{' '}
                                <span className="text-slate-400">{d.reason}</span>
                              </p>
                            ))}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {demoAuditReport.totalDemoProposedForDeletion === 0 && (
              <p className="text-xs text-emerald-300">
                Production mode clean — 0 demo records remain in Firestore, and hardcoded demo auto-seeding has been permanently removed from source code.
              </p>
            )}
          </section>

          {/* FULL PROJECT RESET — START FRESH FROM BEGINNING */}
          <section className="dcpl-surface rounded-2xl p-5 space-y-4 border border-rose-500/35">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0" />
                  <h2 className="font-display text-2xl font-bold text-white">
                    Reset Entire Project (Start Fresh From Beginning)
                  </h2>
                </div>
                <p className="text-xs text-slate-300 leading-relaxed max-w-2xl">
                  Permanently clears ALL tournament data (every season, normal &amp; duo team, player, match, scorecard, manual stat, points table, champion, award, announcement, and notification) so you can start completely fresh from Season 1. Automatically downloads a full JSON backup first and strictly preserves your Admin account, website logo, backgrounds, and tournament rules.
                </p>
              </div>
              <button
                type="button"
                disabled={busy || !isOnline}
                onClick={() => {
                  setFullResetConfirmChecked(false);
                  setFullResetConfirmText('');
                  setShowFullResetModal(true);
                }}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-rose-600 text-white font-semibold text-sm hover:bg-rose-500 disabled:opacity-50 flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
              >
                <Trash2 className="w-4 h-4" />
                Clear All Project Data
              </button>
            </div>
          </section>

          {/* Users Management (Admin emails strictly hidden) */}
          <section className="dcpl-surface rounded-2xl p-5 space-y-3">
            <h2 className="font-display text-2xl font-bold text-white">Registered Accounts & Roles</h2>
            {usersList.length === 0 ? (
              <p className="text-xs text-slate-400">No additional user accounts recorded yet.</p>
            ) : (
              <div className="divide-y divide-white/10">
                {usersList.map((u) => (
                  <div key={u.uid} className="py-3 flex flex-wrap items-center justify-between gap-3 text-sm">
                    <div>
                      <p className="font-semibold text-white">
                        {u.role === 'admin' ? 'DCPL Administrator' : u.displayName}
                      </p>
                      <p className="text-xs text-slate-400">
                        {u.role === 'admin' ? 'Protected Admin Account · Email Hidden' : `Fan Account · Role: ${u.role}`}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        runAction(`Updated role for ${u.displayName || 'account'}.`, async () => {
                          await toggleUserAdminRole(u, u.role !== 'admin');
                          const refreshed = await fetchAdminUsersAndLogs();
                          setUsersList(refreshed.users);
                          setAuditLogs(refreshed.auditLogs);
                        })
                      }
                      className="min-h-[38px] px-3.5 rounded-xl bg-white/10 text-xs font-semibold text-white hover:bg-white/15"
                    >
                      {u.role === 'admin' ? 'Revoke Admin' : 'Grant Admin'}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Audit Logs (Admin emails strictly hidden) */}
          <section className="dcpl-surface rounded-2xl p-5 space-y-3">
            <h2 className="font-display text-2xl font-bold text-white">Immutable Admin Audit Logs</h2>
            {auditLogs.length === 0 ? (
              <p className="text-xs text-slate-400">Audit records appear automatically after administrative actions.</p>
            ) : (
              <div className="divide-y divide-white/10 max-h-72 overflow-y-auto">
                {auditLogs.map((log) => (
                  <div key={log.id} className="py-2.5 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                    <div>
                      <span className="font-mono-num font-semibold text-amber-300">{log.action}</span>
                      <span className="text-slate-400"> · DCPL Administrator</span>
                      <p className="text-slate-200 mt-0.5">{log.summary}</p>
                    </div>
                    <span className="font-mono-num text-slate-400 shrink-0">
                      {new Date(log.createdAt).toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* TWO-STEP CONFIRMATION MODAL FOR CLEAR DEMO DATA */}
      {clearDemoStep > 0 && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm Clear Demo Data"
        >
          <div className="w-full max-w-lg dcpl-surface-solid rounded-2xl p-6 space-y-4 border border-red-500/35">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-5 h-5 text-red-400" />
                <h2 className="font-display text-2xl font-bold text-white">
                  {clearDemoStep === 1 ? 'Step 1 of 2: Review Demo Deletion' : 'Step 2 of 2: Final Confirmation'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setClearDemoStep(0)}
                aria-label="Close clear demo data dialog"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {clearDemoStep === 1 ? (
              <div className="space-y-3 text-xs sm:text-sm text-slate-200">
                <p>
                  Only starter sample/demo records tagged as demo data will be deleted. An automatic backup snapshot will be saved in Firestore and downloaded to your device before any deletion occurs.
                </p>
                <div className="rounded-xl bg-red-500/10 border border-red-500/25 p-3.5 space-y-1">
                  <p className="font-semibold text-red-200">Will be deleted ({demoAuditReport.totalDemoProposedForDeletion} Demo Document(s) ONLY):</p>
                  {demoAuditReport.collections
                    .filter((c) => c.demoCount > 0)
                    .map((c) => (
                      <p key={c.collection}>
                        • {c.demoCount} in <span className="font-mono-num">{c.collection}</span> ({c.demoDocs.map((d) => d.id).join(', ')})
                      </p>
                    ))}
                </div>
                <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/25 p-3.5 space-y-1">
                  <p className="font-semibold text-emerald-200">Strictly preserved ({demoAuditReport.totalRealPreserved} Real Records + Config):</p>
                  <p>• All real seasons, teams, players, champions, manual stats, and genuine matches</p>
                  <p>• Admin accounts, user accounts, website logo, responsive backgrounds, and tournament rules</p>
                </div>
                <div className="flex items-center justify-end gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={() => setClearDemoStep(0)}
                    className="min-h-[44px] px-4 rounded-xl bg-white/10 text-white text-sm font-semibold hover:bg-white/15"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => setClearDemoStep(2)}
                    className="min-h-[44px] px-5 rounded-xl bg-amber-500 text-slate-950 text-sm font-semibold hover:bg-amber-400"
                  >
                    Continue to Final Confirmation
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-4 text-xs sm:text-sm text-slate-200">
                <p>
                  To confirm backup creation and permanent removal of demo data only, type{' '}
                  <strong className="text-amber-300 font-mono-num">CLEAR DEMO DATA</strong> below:
                </p>
                <input
                  type="text"
                  value={clearDemoConfirmText}
                  onChange={(e) => setClearDemoConfirmText(e.target.value)}
                  placeholder="Type CLEAR DEMO DATA"
                  aria-label="Type CLEAR DEMO DATA to confirm"
                  className="w-full min-h-[44px] rounded-xl bg-[#070B18] border border-white/20 px-3.5 text-sm text-white font-mono-num focus:outline-none focus:ring-2 focus:ring-red-400"
                />
                <div className="flex items-center justify-between gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => setClearDemoStep(1)}
                    className="min-h-[44px] px-4 rounded-xl bg-white/10 text-white text-sm font-semibold hover:bg-white/15"
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    disabled={busy || clearDemoConfirmText.trim() !== 'CLEAR DEMO DATA'}
                    onClick={async () => {
                      await runAction(
                        'Demo data cleared safely after creating a full backup. All real data and site settings were preserved.',
                        async () => {
                          const res = await clearDemoDataSafely({
                            backgrounds,
                            siteConfig,
                            rulesSections,
                          });
                          // Automatically trigger pre-deletion JSON backup download
                          const blob = new Blob([JSON.stringify(res.backupPayload, null, 2)], {
                            type: 'application/json',
                          });
                          const url = URL.createObjectURL(blob);
                          const a = document.createElement('a');
                          a.href = url;
                          a.download = `dcpl-pre-demo-clear-backup-${new Date().toISOString().slice(0, 10)}.json`;
                          a.click();
                          URL.revokeObjectURL(url);
                          setClearDemoStep(0);
                          setClearDemoConfirmText('');
                          await onRefreshReference();
                          const refreshed = await fetchAdminUsersAndLogs();
                          setUsersList(refreshed.users);
                          setAuditLogs(refreshed.auditLogs);
                        },
                      );
                    }}
                    className="min-h-[44px] px-5 rounded-xl bg-red-600 text-white text-sm font-semibold hover:bg-red-500 disabled:opacity-40"
                  >
                    {busy ? 'Backing up & Clearing...' : 'Backup & Clear Demo Data'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* CONFIRMATION MODAL: FULL PROJECT RESET (START FRESH FROM BEGINNING) */}
      {showFullResetModal && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm Reset Entire Project"
        >
          <div className="w-full max-w-lg dcpl-surface-solid rounded-2xl p-6 space-y-4 border border-rose-500/45 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0" />
                <h2 className="font-display text-2xl font-bold text-white uppercase">
                  Reset Entire Project
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowFullResetModal(false)}
                aria-label="Close full project reset dialog"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="rounded-xl bg-rose-500/15 border border-rose-500/35 p-3.5 text-xs text-rose-100 space-y-1">
              <p className="font-semibold text-rose-200">
                Will be permanently deleted ({demoAuditReport.totalDocumentsScanned} tournament record(s)):
              </p>
              <p>
                • All Seasons ({seasons.length}), Normal Teams ({teams.length}), Duo Teams ({duoTeams.length}), Players ({players.length})
              </p>
              <p>
                • All Normal Matches ({matches.length}), Duo Matches ({duoMatches.length}), Scorecards ({performances.length}), Manual Stats ({manualPlayerStats.length})
              </p>
              <p>
                • All Points Tables, Champions ({champions.length}), Season Awards ({seasonAwards.length}), Announcements ({announcements.length}), Notifications &amp; Recent Updates
              </p>
            </div>

            <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/25 p-3.5 text-xs text-emerald-100 space-y-1">
              <p className="font-semibold text-emerald-200">Strictly preserved + Automatic Backup:</p>
              <p>• A complete JSON backup will be downloaded to your device &amp; saved in Firestore before wiping</p>
              <p>• Your Admin account, user accounts, website logo, mobile/desktop backgrounds, tournament rules, and audit logs remain intact</p>
            </div>

            <label className="flex items-start gap-2.5 text-xs text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={fullResetConfirmChecked}
                onChange={(e) => setFullResetConfirmChecked(e.target.checked)}
                className="w-4 h-4 mt-0.5 accent-rose-500 shrink-0"
              />
              <span>
                I understand this will permanently clear all tournament data so I can start fresh from the beginning.
              </span>
            </label>

            <div className="space-y-1.5">
              <label htmlFor="full-reset-confirm-input" className="block text-xs text-slate-300">
                Type <strong className="text-amber-300 font-mono-num">RESET ALL</strong> to confirm:
              </label>
              <input
                id="full-reset-confirm-input"
                type="text"
                value={fullResetConfirmText}
                onChange={(e) => setFullResetConfirmText(e.target.value)}
                placeholder="Type RESET ALL"
                className="w-full min-h-[44px] rounded-xl bg-[#070B18] border border-white/20 px-3.5 text-sm text-white font-mono-num focus:outline-none focus:ring-2 focus:ring-rose-400"
              />
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setShowFullResetModal(false)}
                className="min-h-[44px] px-4 rounded-xl bg-white/10 text-white text-sm font-semibold hover:bg-white/15"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={
                  busy ||
                  !fullResetConfirmChecked ||
                  fullResetConfirmText.trim() !== 'RESET ALL'
                }
                onClick={async () => {
                  if (!isOnline) {
                    setErrorMsg('Official admin actions require an active internet connection for server confirmation.');
                    return;
                  }
                  setBusy(true);
                  setStatusMsg('');
                  setErrorMsg('');
                  try {
                    const res = await resetAllTournamentDataInFirestore({
                      backgrounds,
                      siteConfig,
                      rulesSections,
                    });
                    const blob = new Blob([JSON.stringify(res.backupPayload, null, 2)], {
                      type: 'application/json',
                    });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = `dcpl-full-backup-before-reset-${new Date().toISOString().slice(0, 10)}.json`;
                    a.click();
                    URL.revokeObjectURL(url);

                    // Clear any stale tournament localStorage caches while keeping user prefs
                    try {
                      const keysToRemove: string[] = [];
                      for (let i = 0; i < window.localStorage.length; i += 1) {
                        const k = window.localStorage.key(i);
                        if (k && (k.startsWith('dcpl_cache') || k.startsWith('dcpl_selected_season') || k.startsWith('dcpl_demo'))) {
                          keysToRemove.push(k);
                        }
                      }
                      for (const k of keysToRemove) {
                        window.localStorage.removeItem(k);
                      }
                    } catch {
                      // ignore storage access issues
                    }

                    setShowFullResetModal(false);
                    setFullResetConfirmChecked(false);
                    setFullResetConfirmText('');
                    await onRefreshReference();
                    const refreshed = await fetchAdminUsersAndLogs();
                    setUsersList(refreshed.users);
                    setAuditLogs(refreshed.auditLogs);
                    setStatusMsg(
                      `Full project reset complete (${res.deletedCount} document(s) deleted). Automatic backup downloaded. You can now start fresh from Season 1.`,
                    );
                  } catch (err) {
                    setErrorMsg(err instanceof Error ? err.message : 'Full project reset failed.');
                  } finally {
                    setBusy(false);
                  }
                }}
                className="min-h-[44px] px-5 rounded-xl bg-rose-600 text-white text-sm font-semibold hover:bg-rose-500 disabled:opacity-40"
              >
                {busy ? 'Backing up & Clearing All...' : 'Backup & Clear Entire Project'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MANUAL POINTS TABLE CORRECTION MODAL (NORMAL DCPL) */}
      {editingStanding && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-4" role="dialog" aria-modal="true" aria-label="Edit Normal Points Table Row">
          <div className="w-full max-w-lg dcpl-surface-solid rounded-2xl p-6 space-y-4 border border-sky-400/35 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-2xl font-bold text-white uppercase">
                Manual Points Correction · {editingStanding.teamName}
              </h3>
              <button type="button" onClick={() => setEditingStanding(null)} aria-label="Close" className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl text-slate-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-slate-300">
              Saving locks this row with a Manual Override so match updates will never auto-overwrite your corrections unless you trigger &quot;Recalculate Auto Table&quot;.
            </p>
            <div className="grid grid-cols-3 gap-2.5 text-xs">
              {(
                [
                  ['played', 'Played'],
                  ['won', 'Won'],
                  ['lost', 'Lost'],
                  ['tied', 'Tied'],
                  ['noResult', 'No Result'],
                  ['points', 'Points'],
                ] as const
              ).map(([field, label]) => (
                <div key={field}>
                  <label className="block text-slate-300 mb-1">{label}</label>
                  <input
                    type="number"
                    min={0}
                    max={500}
                    value={editingStanding[field]}
                    onChange={(e) => setEditingStanding({ ...editingStanding, [field]: Number(e.target.value) || 0 })}
                    className="w-full min-h-[40px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white font-mono-num"
                  />
                </div>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div>
                <label className="block text-slate-300 mb-1">Net Run Rate (NRR)</label>
                <input
                  type="number"
                  step="0.001"
                  value={editingStanding.netRunRate}
                  onChange={(e) => setEditingStanding({ ...editingStanding, netRunRate: Number(e.target.value) || 0 })}
                  className="w-full min-h-[40px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white font-mono-num"
                />
              </div>
              <div>
                <label className="block text-slate-300 mb-1">Correction Note (Optional)</label>
                <input
                  type="text"
                  maxLength={200}
                  value={editingStanding.manualNote || ''}
                  onChange={(e) => setEditingStanding({ ...editingStanding, manualNote: e.target.value })}
                  placeholder="e.g. Penalty/Bonus adjustment"
                  className="w-full min-h-[40px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2.5 pt-2">
              <button type="button" onClick={() => setEditingStanding(null)} className="min-h-[42px] px-4 rounded-xl bg-white/10 text-white text-sm font-semibold">
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  const row = editingStanding;
                  setEditingStanding(null);
                  await runAction(`Saved manual points table override for ${row.teamName}.`, async () => {
                    await saveManualStandingOverrideToFirestore({ ...row, manualOverride: true });
                    await onRefreshReference();
                  });
                }}
                className="min-h-[42px] px-5 rounded-xl bg-sky-500 text-slate-950 text-sm font-semibold hover:bg-sky-400 disabled:opacity-50"
              >
                Save Manual Override
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MANUAL POINTS TABLE CORRECTION MODAL (DUO) */}
      {editingDuoStanding && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-4" role="dialog" aria-modal="true" aria-label="Edit Duo Points Table Row">
          <div className="w-full max-w-lg dcpl-surface-solid rounded-2xl p-6 space-y-4 border border-sky-400/35 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-2xl font-bold text-white uppercase">
                Manual Duo Correction · {editingDuoStanding.duoTeamName}
              </h3>
              <button type="button" onClick={() => setEditingDuoStanding(null)} aria-label="Close" className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl text-slate-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2.5 text-xs">
              {(
                [
                  ['played', 'Played'],
                  ['won', 'Won'],
                  ['lost', 'Lost'],
                  ['tied', 'Tied'],
                  ['noResult', 'No Result'],
                  ['points', 'Points'],
                ] as const
              ).map(([field, label]) => (
                <div key={field}>
                  <label className="block text-slate-300 mb-1">{label}</label>
                  <input
                    type="number"
                    min={0}
                    max={500}
                    value={editingDuoStanding[field]}
                    onChange={(e) => setEditingDuoStanding({ ...editingDuoStanding, [field]: Number(e.target.value) || 0 })}
                    className="w-full min-h-[40px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white font-mono-num"
                  />
                </div>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div>
                <label className="block text-slate-300 mb-1">Net Run Rate (NRR)</label>
                <input
                  type="number"
                  step="0.001"
                  value={editingDuoStanding.netRunRate}
                  onChange={(e) => setEditingDuoStanding({ ...editingDuoStanding, netRunRate: Number(e.target.value) || 0 })}
                  className="w-full min-h-[40px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white font-mono-num"
                />
              </div>
              <div>
                <label className="block text-slate-300 mb-1">Correction Note (Optional)</label>
                <input
                  type="text"
                  maxLength={200}
                  value={editingDuoStanding.manualNote || ''}
                  onChange={(e) => setEditingDuoStanding({ ...editingDuoStanding, manualNote: e.target.value })}
                  className="w-full min-h-[40px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2.5 pt-2">
              <button type="button" onClick={() => setEditingDuoStanding(null)} className="min-h-[42px] px-4 rounded-xl bg-white/10 text-white text-sm font-semibold">
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  const row = editingDuoStanding;
                  setEditingDuoStanding(null);
                  await runAction(`Saved manual Duo table override for ${row.duoTeamName}.`, async () => {
                    await saveManualDuoStandingOverrideToFirestore({ ...row, manualOverride: true });
                    await onRefreshReference();
                  });
                }}
                className="min-h-[42px] px-5 rounded-xl bg-sky-500 text-slate-950 text-sm font-semibold hover:bg-sky-400 disabled:opacity-50"
              >
                Save Manual Override
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CONFIRM RECALCULATE AUTO POINTS TABLE */}
      {pendingRecalcTable && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-4" role="dialog" aria-modal="true" aria-label="Confirm Auto Recalculate Table">
          <div className="w-full max-w-md dcpl-surface-solid rounded-2xl p-6 space-y-4 border border-amber-400/35">
            <h3 className="font-display text-2xl font-bold text-white uppercase">
              Recalculate {pendingRecalcTable === 'duo' ? 'Duo' : 'Normal'} Points Table?
            </h3>
            <p className="text-sm text-slate-200">
              This will clear manual points table overrides for the selected season and recalculate every row automatically from completed match results.
            </p>
            <div className="flex justify-end gap-2.5">
              <button type="button" onClick={() => setPendingRecalcTable(null)} className="min-h-[42px] px-4 rounded-xl bg-white/10 text-white text-sm font-semibold">
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  const target = pendingRecalcTable;
                  setPendingRecalcTable(null);
                  await runAction(
                    `Recalculated ${target === 'duo' ? 'Duo' : 'Normal'} Points Table automatically from match results.`,
                    async () => {
                      if (target === 'duo') {
                        await recalculateDuoStandingsForceAutoInFirestore(selectedSeasonId, duoTeams, duoMatches);
                      } else {
                        await recalculateStandingsForceAutoInFirestore(selectedSeasonId, teams, matches);
                      }
                      await onRefreshReference();
                    },
                  );
                }}
                className="min-h-[42px] px-5 rounded-xl bg-amber-500 text-slate-950 text-sm font-semibold hover:bg-amber-400"
              >
                Confirm Auto Recalculation
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CONFIRM DELETE TEAM MODAL */}
      {pendingDeleteTeam && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-4" role="dialog" aria-modal="true" aria-label="Confirm Delete Team">
          <div className="w-full max-w-md dcpl-surface-solid rounded-2xl p-6 space-y-4 border border-rose-500/35">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-5 h-5 text-rose-400" />
                <h3 className="font-display text-2xl font-bold text-white uppercase">Delete Team?</h3>
              </div>
              <button type="button" onClick={() => setPendingDeleteTeam(null)} aria-label="Close" className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl text-slate-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-sm text-slate-200">
              Permanently delete <strong>{pendingDeleteTeam.name}</strong> ({pendingDeleteTeam.shortName})? Linked records: {matches.filter((m) => m.teamAId === pendingDeleteTeam.id || m.teamBId === pendingDeleteTeam.id).length} match(es), {players.filter((p) => p.teamId === pendingDeleteTeam.id).length} player profile(s). Historical matches and other teams remain preserved.
            </p>
            <div className="flex justify-end gap-2.5">
              <button type="button" onClick={() => setPendingDeleteTeam(null)} className="min-h-[42px] px-4 rounded-xl bg-white/10 text-white text-sm font-semibold">
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  const target = pendingDeleteTeam;
                  setPendingDeleteTeam(null);
                  await runAction(`Deleted team ${target.name}.`, async () => {
                    await deleteTeamFromFirestore(target.id);
                    if (editingTeamId === target.id) resetTeamForm();
                    await onRefreshReference();
                  });
                }}
                className="min-h-[42px] px-5 rounded-xl bg-rose-600 text-white text-sm font-semibold hover:bg-rose-500"
              >
                Confirm Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CONFIRM DELETE MATCH MODAL */}
      {pendingDeleteMatch && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-4" role="dialog" aria-modal="true" aria-label="Confirm Delete Match">
          <div className="w-full max-w-md dcpl-surface-solid rounded-2xl p-6 space-y-4 border border-rose-500/35">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-5 h-5 text-rose-400" />
                <h3 className="font-display text-2xl font-bold text-white uppercase">Delete Match #{pendingDeleteMatch.matchNumber}?</h3>
              </div>
              <button type="button" onClick={() => setPendingDeleteMatch(null)} aria-label="Close" className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl text-slate-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-sm text-slate-200">
              Permanently delete Match #{pendingDeleteMatch.matchNumber} and recalculate non-locked Points Table standings?
            </p>
            <div className="flex justify-end gap-2.5">
              <button type="button" onClick={() => setPendingDeleteMatch(null)} className="min-h-[42px] px-4 rounded-xl bg-white/10 text-white text-sm font-semibold">
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  const target = pendingDeleteMatch;
                  setPendingDeleteMatch(null);
                  await runAction('Match deleted & Team Scores / Points Table recalculated.', async () => {
                    await deleteMatchAndRecalculateStandings(target, teams, matches);
                  });
                }}
                className="min-h-[42px] px-5 rounded-xl bg-rose-600 text-white text-sm font-semibold hover:bg-rose-500"
              >
                Confirm Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CONFIRM DELETE ANNOUNCEMENT MODAL */}
      {pendingDeleteAnn && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-4" role="dialog" aria-modal="true" aria-label="Confirm Delete Announcement">
          <div className="w-full max-w-md dcpl-surface-solid rounded-2xl p-6 space-y-4 border border-rose-500/35">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-5 h-5 text-rose-400" />
                <h3 className="font-display text-2xl font-bold text-white uppercase">Delete Announcement?</h3>
              </div>
              <button type="button" onClick={() => setPendingDeleteAnn(null)} aria-label="Close" className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl text-slate-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-sm text-slate-200">
              Permanently delete announcement <strong>&quot;{pendingDeleteAnn.title}&quot;</strong>?
            </p>
            <div className="flex justify-end gap-2.5">
              <button type="button" onClick={() => setPendingDeleteAnn(null)} className="min-h-[42px] px-4 rounded-xl bg-white/10 text-white text-sm font-semibold">
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  const target = pendingDeleteAnn;
                  setPendingDeleteAnn(null);
                  if (editingAnnId === target.id) resetAnnForm();
                  await runAction('Deleted announcement.', () => deleteAnnouncementFromFirestore(target.id));
                }}
                className="min-h-[42px] px-5 rounded-xl bg-rose-600 text-white text-sm font-semibold hover:bg-rose-500"
              >
                Confirm Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
