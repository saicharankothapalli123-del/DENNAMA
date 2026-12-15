import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  ClipboardCheck,
  Crown,
  Edit3,
  Eye,
  History,
  PauseCircle,
  Plus,
  Save,
  ShieldAlert,
  Sparkles,
  Trash2,
  UserCheck,
  UserMinus,
  Users,
  UserX,
  X,
} from 'lucide-react';
import type {
  ChampionRecord,
  DuoMatch,
  DuoTeam,
  ManualPlayerStat,
  Match,
  Player,
  PlayerCareerProfile,
  PlayerPerformance,
  PlayerRole,
  PlayerStatus,
  Season,
  SeasonAward,
  SeasonAwardType,
  Team,
} from '../types/cricket';
import {
  deleteChampionRecordFromFirestore,
  deletePerformanceFromFirestore,
  deletePlayerWithModeInFirestore,
  deleteSeasonAwardFromFirestore,
  removePlayerPerformancesOnlyInFirestore,
  sanitizeId,
  saveChampionRecordToFirestore,
  savePerformanceToFirestore,
  savePlayerToFirestore,
  saveSeasonAwardToFirestore,
  updatePlayerStatusAcrossCareerInFirestore,
} from '../lib/dcplService';
import {
  extractSeasonNumber,
  normalizePlayerKey,
  validatePlayerRegistration,
  validateSeasonAwardInput,
} from '../utils/playerCareerEngine';
import {
  PLAYER_STATUS_OPTIONS,
  detectSeasonChampion,
  isPlayerSelectableForNewMatches,
  normalizePlayerStatus,
  planSelectivePlayerPerformanceRemoval,
  type AutoChampionDetectionResult,
} from '../utils/dataManagementEngine';
import {
  isDemoPlayerRecord,
  planPlayerDeletionScope,
} from '../utils/demoAuditEngine';

function getStatusBadgeClasses(status: PlayerStatus): string {
  switch (status) {
    case 'Retired':
      return 'bg-amber-500/20 border-amber-400/40 text-amber-200';
    case 'Left DCPL':
      return 'bg-rose-500/20 border-rose-400/40 text-rose-200';
    case 'Inactive':
      return 'bg-slate-500/20 border-slate-400/40 text-slate-200';
    case 'Suspended':
      return 'bg-red-600/25 border-red-400/45 text-red-200';
    default:
      return 'bg-emerald-500/20 border-emerald-400/35 text-emerald-200';
  }
}

const AWARD_TYPE_OPTIONS: SeasonAwardType[] = [
  'Player of the Season',
  'Orange Cap',
  'Purple Cap',
  'Best Batsman',
  'Best Bowler',
  'Emerging Player',
  'Custom Award',
];

interface AdminCareersAndHonoursPanelProps {
  isOnline: boolean;
  seasons: Season[];
  teams: Team[];
  duoTeams: DuoTeam[];
  players: Player[];
  matches: Match[];
  duoMatches: DuoMatch[];
  performances: PlayerPerformance[];
  manualPlayerStats: ManualPlayerStat[];
  seasonAwards: SeasonAward[];
  champions: ChampionRecord[];
  careerProfiles: PlayerCareerProfile[];
  selectedSeasonId: string;
  demoCount?: number;
  onOpenClearDemo?: () => void;
  onOpenFullReset?: () => void;
  onRefreshReference: () => Promise<void>;
}

type SubTab = 'players' | 'scorecards' | 'awards' | 'champions';

export const AdminCareersAndHonoursPanel: React.FC<AdminCareersAndHonoursPanelProps> = ({
  isOnline,
  seasons,
  teams,
  duoTeams,
  players,
  matches,
  duoMatches,
  performances,
  manualPlayerStats,
  seasonAwards,
  champions,
  careerProfiles,
  selectedSeasonId,
  demoCount = 0,
  onOpenClearDemo,
  onOpenFullReset,
  onRefreshReference,
}) => {
  const [subTab, setSubTab] = useState<SubTab>('players');
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const realSeasons = useMemo(() => seasons.filter((s) => s.isDemo !== true), [seasons]);
  const realTeams = useMemo(() => teams.filter((t) => t.isDemo !== true), [teams]);
  const realDuoTeams = useMemo(() => duoTeams.filter((t) => t.isDemo !== true), [duoTeams]);
  const realPlayers = useMemo(() => players.filter((p) => p.isDemo !== true), [players]);
  const realMatches = useMemo(() => matches.filter((m) => m.isDemo !== true), [matches]);
  const realDuoMatches = useMemo(() => duoMatches.filter((m) => m.isDemo !== true), [duoMatches]);
  const realPerformances = useMemo(() => performances.filter((pf) => pf.isDemo !== true), [performances]);
  const realManualStats = useMemo(() => manualPlayerStats.filter((ms) => ms.isDemo !== true), [manualPlayerStats]);
  const realAwards = useMemo(() => seasonAwards.filter((a) => a.isDemo !== true), [seasonAwards]);
  const realChampions = useMemo(() => champions.filter((c) => c.isDemo !== true), [champions]);

  const chronoSeasons = useMemo(
    () =>
      [...realSeasons].sort((a, b) => {
        if (a.year !== b.year) return a.year - b.year;
        return (a.startDate || a.id).localeCompare(b.startDate || b.id);
      }),
    [realSeasons],
  );

  const getSeasonNum = (sid: string): number => {
    const idx = chronoSeasons.findIndex((s) => s.id === sid);
    if (idx === -1) return 1;
    return extractSeasonNumber(chronoSeasons[idx], idx);
  };

  // ==================== 1. PLAYER REGISTRATION / EDIT & LIFECYCLE STATUS ====================
  const [editingPlayerId, setEditingPlayerId] = useState<string | null>(null);
  const [pSeasonId, setPSeasonId] = useState<string>(selectedSeasonId || realSeasons[0]?.id || '');
  const [pTeamId, setPTeamId] = useState<string>('');
  const [pName, setPName] = useState('');
  const [pRole, setPRole] = useState<PlayerRole>('all-rounder');
  const [pBattingStyle, setPBattingStyle] = useState('');
  const [pBowlingStyle, setPBowlingStyle] = useState('');
  const [pJersey, setPJersey] = useState('0');
  const [pBio, setPBio] = useState('');
  const [pHatTricks, setPHatTricks] = useState('0');
  const [pStatus, setPStatus] = useState<PlayerStatus>('Active');
  const [pStatusReason, setPStatusReason] = useState('');

  // Lifecycle / Retirement / Left DCPL / Two-Option Permanent Deletion / Career Preview modals
  const [statusModalProfile, setStatusModalProfile] = useState<PlayerCareerProfile | null>(null);
  const [statusModalTarget, setStatusModalTarget] = useState<PlayerStatus>('Retired');
  const [statusModalMode, setStatusModalMode] = useState<'retire' | 'left' | 'inactive' | 'reactivate' | 'manage'>('manage');
  const [statusModalReason, setStatusModalReason] = useState('');
  const [perfRemovalProfile, setPerfRemovalProfile] = useState<PlayerCareerProfile | null>(null);
  const [perfRemovalConfirm, setPerfRemovalConfirm] = useState(false);
  const [expandedCareerId, setExpandedCareerId] = useState<string | null>(null);

  // Two-option Permanent Player Deletion Modal state
  const [deleteModalProfile, setDeleteModalProfile] = useState<Pick<PlayerCareerProfile, 'careerId' | 'name'> | null>(null);
  const [deleteModalMode, setDeleteModalMode] = useState<'profile_only' | 'profile_and_history'>('profile_and_history');
  const [deleteUnlinkTeams, setDeleteUnlinkTeams] = useState(true);
  const [deleteModalConfirm, setDeleteModalConfirm] = useState(false);

  // Confirmation modal for Scorecard / Award / Champion deletion
  const [pendingDeleteItem, setPendingDeleteItem] = useState<{
    kind: 'scorecard' | 'award' | 'champion';
    id: string;
    label: string;
  } | null>(null);

  const pSeasonTeams = useMemo(
    () => realTeams.filter((t) => t.seasonId === pSeasonId),
    [realTeams, pSeasonId],
  );

  useEffect(() => {
    if (selectedSeasonId && !pSeasonId) setPSeasonId(selectedSeasonId);
  }, [selectedSeasonId, pSeasonId]);

  useEffect(() => {
    if (pSeasonTeams.length > 0 && !pSeasonTeams.some((t) => t.id === pTeamId)) {
      setPTeamId(pSeasonTeams[0].id);
    }
  }, [pSeasonTeams, pTeamId]);

  const resetPlayerForm = () => {
    setEditingPlayerId(null);
    setPName('');
    setPRole('all-rounder');
    setPBattingStyle('');
    setPBowlingStyle('');
    setPJersey('0');
    setPBio('');
    setPHatTricks('0');
    setPStatus('Active');
    setPStatusReason('');
  };

  const openLifecycleModal = (
    profile: PlayerCareerProfile,
    mode: 'retire' | 'left' | 'inactive' | 'reactivate' | 'manage',
  ) => {
    setStatusMsg('');
    setErrorMsg('');
    setStatusModalProfile(profile);
    setStatusModalMode(mode);
    setStatusModalTarget(
      mode === 'retire'
        ? 'Retired'
        : mode === 'left'
          ? 'Left DCPL'
          : mode === 'inactive'
            ? 'Inactive'
            : mode === 'reactivate'
              ? 'Active'
              : profile.status,
    );
    setStatusModalReason(mode === 'manage' ? profile.statusReason || '' : '');
  };

  const handleConfirmLifecycleStatus = async () => {
    if (!statusModalProfile) return;
    setStatusMsg('');
    setErrorMsg('');
    if (!isOnline) {
      setErrorMsg('Connect to the internet to update player status.');
      return;
    }
    setBusy(true);
    try {
      const latestSeasonId =
        statusModalProfile.seasonHistory[0]?.seasonId ||
        selectedSeasonId ||
        realSeasons[0]?.id ||
        '';
      const fallbackTeam =
        realTeams.find(
          (t) =>
            t.id === statusModalProfile.currentTeamId ||
            (t.captainName &&
              normalizePlayerKey(t.captainName) === statusModalProfile.careerId),
        ) || realTeams.find((t) => t.seasonId === latestSeasonId);

      await updatePlayerStatusAcrossCareerInFirestore({
        careerId: statusModalProfile.careerId,
        playerName: statusModalProfile.name,
        allPlayers: realPlayers,
        nextStatus: statusModalTarget,
        reason: statusModalReason.trim(),
        fallbackSeasonId: latestSeasonId,
        fallbackTeamId: statusModalProfile.currentTeamId || fallbackTeam?.id || '',
      });
      await onRefreshReference();
      setStatusMsg(
        `Updated ${statusModalProfile.name} status to "${statusModalTarget}". All historical career statistics, match results, awards, and points tables are preserved.`,
      );
      setStatusModalProfile(null);
      setStatusModalReason('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update player status.');
    } finally {
      setBusy(false);
    }
  };

  const perfRemovalPlan = useMemo(() => {
    if (!perfRemovalProfile) return null;
    return planSelectivePlayerPerformanceRemoval(
      perfRemovalProfile.careerId,
      realPlayers,
      realPerformances,
      realMatches,
    );
  }, [perfRemovalProfile, realPlayers, realPerformances, realMatches]);

  const handleConfirmRemovePerformancesOnly = async () => {
    if (!perfRemovalProfile || !perfRemovalPlan || !perfRemovalConfirm) return;
    setStatusMsg('');
    setErrorMsg('');
    if (!isOnline) {
      setErrorMsg('Connect to the internet to remove performance scorecards.');
      return;
    }
    setBusy(true);
    try {
      const res = await removePlayerPerformancesOnlyInFirestore({
        careerId: perfRemovalProfile.careerId,
        playerName: perfRemovalProfile.name,
        performancesToDelete: perfRemovalPlan.performancesToDelete,
      });
      await onRefreshReference();
      setStatusMsg(
        `Removed ${res.deletedCount} individual performance scorecard(s) for ${perfRemovalProfile.name}. All match results, team points tables, and other players' stats remain untouched.`,
      );
      setPerfRemovalProfile(null);
      setPerfRemovalConfirm(false);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to remove player performances.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleSavePlayer = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMsg('');
    setErrorMsg('');
    if (!isOnline) {
      setErrorMsg('Connect to the internet to save player profiles.');
      return;
    }

    const check = validatePlayerRegistration({
      name: pName,
      seasonId: pSeasonId,
      teamId: pTeamId,
      existingPlayers: realPlayers,
      editingPlayerId: editingPlayerId || undefined,
    });
    if (!check.valid) {
      setErrorMsg(check.error || 'Invalid player profile.');
      return;
    }

    setBusy(true);
    try {
      const cleanName = pName.trim();
      const careerId = normalizePlayerKey(cleanName);
      const id = editingPlayerId || sanitizeId(`p_${pSeasonId}_${careerId}`);
      const existingDoc = editingPlayerId
        ? realPlayers.find((p) => p.id === editingPlayerId)
        : undefined;
      const prevStatus = normalizePlayerStatus(existingDoc?.status);
      const nowIso = new Date().toISOString();
      const nextHistory = existingDoc?.statusHistory ? [...existingDoc.statusHistory] : [];
      if (!existingDoc || prevStatus !== pStatus) {
        nextHistory.push({
          status: pStatus,
          changedAt: nowIso,
          reason: pStatusReason.trim().slice(0, 240),
          changedBy: 'DCPL Administrator',
        });
      }
      await savePlayerToFirestore(
        {
          id,
          careerId,
          seasonId: pSeasonId,
          teamId: pTeamId,
          name: cleanName,
          role: pRole,
          battingStyle: pBattingStyle.trim(),
          bowlingStyle: pBowlingStyle.trim(),
          jerseyNumber: Math.max(0, Number(pJersey) || 0),
          bio: pBio.trim(),
          hatTricks: Math.max(0, Number(pHatTricks) || 0),
          status: pStatus,
          statusUpdatedAt: !existingDoc || prevStatus !== pStatus ? nowIso : existingDoc.statusUpdatedAt,
          statusReason: pStatusReason.trim(),
          statusHistory: nextHistory.slice(-25),
          isDemo: false,
        },
        !editingPlayerId,
      );
      await onRefreshReference();
      setStatusMsg(
        editingPlayerId
          ? `Updated player "${cleanName}" (${pStatus}).`
          : `Registered DCPL player "${cleanName}" (${pStatus}).`,
      );
      resetPlayerForm();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save player.');
    } finally {
      setBusy(false);
    }
  };

  // Identify which careerProfiles come from demo/template records so admin sees a clear DEMO badge
  const demoCareerKeySet = useMemo(() => {
    const keys = new Set<string>();
    for (const prof of careerProfiles) {
      const scope = planPlayerDeletionScope({
        careerId: prof.careerId,
        playerName: prof.name,
        players,
        teams,
        duoTeams,
        matches,
        duoMatches,
        performances,
        manualPlayerStats,
        seasonAwards,
      });
      if (scope.isDemoPlayer) {
        keys.add(prof.careerId);
      }
    }
    return keys;
  }, [careerProfiles, players, teams, duoTeams, matches, duoMatches, performances, manualPlayerStats, seasonAwards]);

  // Compute exact linked records (including demo docs, teams & duo teams) for Permanent Player Deletion
  const deletePlayerImpact = useMemo(() => {
    if (!deleteModalProfile) return null;
    return planPlayerDeletionScope({
      careerId: deleteModalProfile.careerId,
      playerName: deleteModalProfile.name,
      players,
      teams,
      duoTeams,
      matches,
      duoMatches,
      performances,
      manualPlayerStats,
      seasonAwards,
    });
  }, [deleteModalProfile, players, teams, duoTeams, matches, duoMatches, performances, manualPlayerStats, seasonAwards]);

  const openDeletePlayerModal = (profile: Pick<PlayerCareerProfile, 'careerId' | 'name'>) => {
    setStatusMsg('');
    setErrorMsg('');
    const previewScope = planPlayerDeletionScope({
      careerId: profile.careerId,
      playerName: profile.name,
      players,
      teams,
      duoTeams,
      matches,
      duoMatches,
      performances,
      manualPlayerStats,
      seasonAwards,
    });
    setDeleteModalProfile(profile);
    setDeleteModalMode(previewScope.isDemoPlayer ? 'profile_and_history' : 'profile_only');
    setDeleteUnlinkTeams(true);
    setDeleteModalConfirm(false);
  };

  const handleConfirmPermanentPlayerDelete = async () => {
    if (!deleteModalProfile || !deletePlayerImpact || !deleteModalConfirm) return;
    if (!isOnline) {
      setErrorMsg('Connect to the internet to delete players.');
      return;
    }
    setBusy(true);
    setStatusMsg('');
    setErrorMsg('');
    try {
      const res = await deletePlayerWithModeInFirestore({
        mode: deleteModalMode,
        careerId: deleteModalProfile.careerId,
        playerName: deleteModalProfile.name,
        playerDocs: deletePlayerImpact.playerDocs,
        linkedPerformances: deletePlayerImpact.linkedPerformances,
        linkedManualStats: deletePlayerImpact.linkedManualStats,
        linkedAwards: deletePlayerImpact.linkedAwards,
        linkedDemoTeamsToDelete: deleteUnlinkTeams ? deletePlayerImpact.linkedDemoTeams : [],
        linkedRealTeamsToClearCaptain: deleteUnlinkTeams ? deletePlayerImpact.linkedRealTeams : [],
        linkedDemoDuoTeamsToDelete: deleteUnlinkTeams ? deletePlayerImpact.linkedDemoDuoTeams : [],
        linkedDemoMatchesToDelete: deleteUnlinkTeams ? deletePlayerImpact.linkedDemoMatches : [],
        linkedDemoDuoMatchesToDelete: deleteUnlinkTeams ? deletePlayerImpact.linkedDemoDuoMatches : [],
      });
      await onRefreshReference();
      const parts: string[] = [];
      if (res.deletedProfiles > 0) parts.push(`${res.deletedProfiles} profile doc(s)`);
      if (res.deletedLinkedRecords > 0) parts.push(`${res.deletedLinkedRecords} linked stat/award doc(s)`);
      if (res.deletedDemoTeamRecords > 0) parts.push(`${res.deletedDemoTeamRecords} linked demo team/duo/match doc(s)`);
      if (res.clearedCaptainTeams > 0) parts.push(`cleared captain link on ${res.clearedCaptainTeams} real team(s)`);
      setStatusMsg(
        parts.length > 0
          ? `Deleted "${deleteModalProfile.name}" (${parts.join(', ')}). All unrelated players, real teams, matches, points tables, and champions remain untouched.`
          : `No removable Firestore documents remained for "${deleteModalProfile.name}".`,
      );
      setDeleteModalProfile(null);
      setDeleteModalConfirm(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete player.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmItemDelete = async () => {
    if (!pendingDeleteItem) return;
    if (!isOnline) {
      setErrorMsg('Connect to the internet to delete records.');
      return;
    }
    setBusy(true);
    setStatusMsg('');
    setErrorMsg('');
    try {
      if (pendingDeleteItem.kind === 'scorecard') {
        await deletePerformanceFromFirestore(pendingDeleteItem.id);
      } else if (pendingDeleteItem.kind === 'award') {
        await deleteSeasonAwardFromFirestore(pendingDeleteItem.id);
      } else if (pendingDeleteItem.kind === 'champion') {
        await deleteChampionRecordFromFirestore(pendingDeleteItem.id);
      }
      await onRefreshReference();
      setStatusMsg(`Deleted ${pendingDeleteItem.label}.`);
      setPendingDeleteItem(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Delete failed.');
    } finally {
      setBusy(false);
    }
  };

  // ==================== 2. INDIVIDUAL MATCH SCORECARD ENTRY ====================
  const allCompletedMatches = useMemo(() => {
    const normals = realMatches
      .filter((m) => m.status === 'completed')
      .map((m) => {
        const tA = realTeams.find((t) => t.id === m.teamAId);
        const tB = realTeams.find((t) => t.id === m.teamBId);
        const s = realSeasons.find((x) => x.id === m.seasonId);
        return {
          id: m.id,
          seasonId: m.seasonId,
          label: `[Normal] ${s?.name || m.seasonId} · M#${m.matchNumber}: ${tA?.shortName || m.teamAId} vs ${tB?.shortName || m.teamBId}`,
          teamAId: m.teamAId,
          teamBId: m.teamBId,
        };
      });
    const duos = realDuoMatches
      .filter((m) => m.status === 'completed')
      .map((m) => {
        const tA = realDuoTeams.find((t) => t.id === m.duoTeamAId);
        const tB = realDuoTeams.find((t) => t.id === m.duoTeamBId);
        const s = realSeasons.find((x) => x.id === m.seasonId);
        return {
          id: m.id,
          seasonId: m.seasonId,
          label: `[Duo] ${s?.name || m.seasonId} · M#${m.matchNumber}: ${tA?.shortName || m.duoTeamAId} (${m.teamAPlayerName}) vs ${tB?.shortName || m.duoTeamBId} (${m.teamBPlayerName})`,
          teamAId: m.duoTeamAId,
          teamBId: m.duoTeamBId,
        };
      });
    return [...normals, ...duos];
  }, [realMatches, realDuoMatches, realTeams, realDuoTeams, realSeasons]);

  const [scMatchId, setScMatchId] = useState<string>(allCompletedMatches[0]?.id || '');
  const [scIncludeInactive, setScIncludeInactive] = useState(false);
  const selectableScorecardPlayers = useMemo(
    () =>
      scIncludeInactive
        ? careerProfiles
        : careerProfiles.filter((p) => isPlayerSelectableForNewMatches(p)),
    [careerProfiles, scIncludeInactive],
  );
  const [scCareerId, setScCareerId] = useState<string>(selectableScorecardPlayers[0]?.careerId || '');
  const [scRuns, setScRuns] = useState('0');
  const [scBalls, setScBalls] = useState('0');
  const [scDismissal, setScDismissal] = useState('not out');
  const [scOvers, setScOvers] = useState('0');
  const [scRunsConceded, setScRunsConceded] = useState('0');
  const [scWickets, setScWickets] = useState('0');
  const [scHatTricks, setScHatTricks] = useState('0');
  const [scPotm, setScPotm] = useState(false);

  useEffect(() => {
    if (allCompletedMatches.length > 0 && !allCompletedMatches.some((m) => m.id === scMatchId)) {
      setScMatchId(allCompletedMatches[0].id);
    }
  }, [allCompletedMatches, scMatchId]);

  useEffect(() => {
    if (
      selectableScorecardPlayers.length > 0 &&
      !selectableScorecardPlayers.some((p) => p.careerId === scCareerId)
    ) {
      setScCareerId(selectableScorecardPlayers[0].careerId);
    } else if (selectableScorecardPlayers.length === 0) {
      setScCareerId('');
    }
  }, [selectableScorecardPlayers, scCareerId]);

  const handleSaveScorecard = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMsg('');
    setErrorMsg('');
    if (!isOnline) {
      setErrorMsg('Connect to the internet to save player scorecards.');
      return;
    }
    const matchInfo = allCompletedMatches.find((m) => m.id === scMatchId);
    const profile = careerProfiles.find((p) => p.careerId === scCareerId);
    if (!matchInfo || !profile) {
      setErrorMsg('Select both a completed match and a registered player.');
      return;
    }
    const playerIdToStore = profile.primaryPlayerDocId || profile.careerId;
    const teamIdToStore = profile.currentTeamId || matchInfo.teamAId;

    setBusy(true);
    try {
      await savePerformanceToFirestore({
        id: sanitizeId(`${matchInfo.id}_${playerIdToStore}`),
        matchId: matchInfo.id,
        seasonId: matchInfo.seasonId,
        teamId: teamIdToStore,
        playerId: playerIdToStore,
        runs: Math.max(0, Number(scRuns) || 0),
        ballsFaced: Math.max(0, Number(scBalls) || 0),
        dismissal: scDismissal.trim() || 'not out',
        oversBowled: Math.max(0, Number(scOvers) || 0),
        runsConceded: Math.max(0, Number(scRunsConceded) || 0),
        wickets: Math.max(0, Number(scWickets) || 0),
        maidens: 0,
        catches: 0,
        stumpings: 0,
        runOuts: 0,
        hatTricks: Math.max(0, Number(scHatTricks) || 0),
        playerOfTheMatch: scPotm,
        isDemo: false,
      });
      await onRefreshReference();
      setStatusMsg(`Saved individual scorecard for ${profile.name} and updated career rankings.`);
      setScRuns('0');
      setScBalls('0');
      setScOvers('0');
      setScRunsConceded('0');
      setScWickets('0');
      setScHatTricks('0');
      setScPotm(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save scorecard.');
    } finally {
      setBusy(false);
    }
  };

  // ==================== 3. TOURNAMENT & SEASON AWARDS MANAGER ====================
  const [editingAwardId, setEditingAwardId] = useState<string | null>(null);
  const [awSeasonId, setAwSeasonId] = useState<string>(selectedSeasonId || realSeasons[0]?.id || '');
  const [awType, setAwType] = useState<SeasonAwardType>('Player of the Season');
  const [awCustomType, setAwCustomType] = useState('');
  const [awManualOverride, setAwManualOverride] = useState(false);
  const [awCareerId, setAwCareerId] = useState<string>('');
  const [awManualMatches, setAwManualMatches] = useState('0');
  const [awManualRuns, setAwManualRuns] = useState('0');
  const [awManualWickets, setAwManualWickets] = useState('0');
  const [awManualWinPct, setAwManualWinPct] = useState('0');
  const [awDescription, setAwDescription] = useState('');
  const [awPublished, setAwPublished] = useState(true);

  const awardEligiblePlayers = useMemo(() => {
    if (awManualOverride) {
      return careerProfiles.map((p) => {
        const sRow = p.seasonHistory.find((r) => r.seasonId === awSeasonId);
        return {
          profile: p,
          row: sRow || {
            seasonId: awSeasonId,
            seasonName: realSeasons.find((s) => s.id === awSeasonId)?.name || awSeasonId,
            seasonNumber: getSeasonNum(awSeasonId),
            year: realSeasons.find((s) => s.id === awSeasonId)?.year || new Date().getFullYear(),
            status: 'completed' as const,
            teamName: p.currentTeamName,
            matches: p.matchesPlayed,
            wins: p.wins,
            losses: p.losses,
            winPercentage: p.winPercentage,
            runs: p.runsScored,
            wickets: p.wicketsTaken,
            highestScore: p.highestScore,
            highestScoreNotOut: p.highestScoreNotOut,
            bestBowlingWickets: p.bestBowlingWickets,
            bestBowlingRuns: p.bestBowlingRuns,
            bestBowlingLabel: p.bestBowlingLabel,
            averageRunsPerMatch: p.averageRunsPerMatch,
            averageWicketsPerMatch: p.averageWicketsPerMatch,
            playerOfMatchAwards: p.records.playerOfTheMatchAwards,
            hatTricks: p.records.hatTricks,
            championshipWon: p.championshipsWon > 0,
            seasonRanking: null,
            ratingPoints: p.overallRatingPoints,
            performanceRecordsCount: p.performanceRecordsCount,
            missingPerformanceMatches: 0,
          },
        };
      });
    }
    return careerProfiles
      .map((p) => {
        const sRow = p.seasonHistory.find((r) => r.seasonId === awSeasonId);
        return sRow ? { profile: p, row: sRow } : null;
      })
      .filter((x): x is { profile: PlayerCareerProfile; row: PlayerCareerProfile['seasonHistory'][number] } =>
        Boolean(x && x.row.matches >= 1 && (x.row.runs > 0 || x.row.wickets > 0 || x.row.wins > 0)),
      )
      .sort((a, b) => b.row.ratingPoints - a.row.ratingPoints);
  }, [careerProfiles, awSeasonId, awManualOverride, realSeasons]);

  useEffect(() => {
    if (awardEligiblePlayers.length > 0 && !awardEligiblePlayers.some((x) => x.profile.careerId === awCareerId)) {
      setAwCareerId(awardEligiblePlayers[0].profile.careerId);
    } else if (awardEligiblePlayers.length === 0) {
      setAwCareerId('');
    }
  }, [awardEligiblePlayers, awCareerId]);

  const selectedAwardCandidate = awardEligiblePlayers.find((x) => x.profile.careerId === awCareerId);

  const handleSaveAward = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMsg('');
    setErrorMsg('');
    if (!isOnline) {
      setErrorMsg('Connect to the internet to publish tournament awards.');
      return;
    }
    const seasonObj = realSeasons.find((s) => s.id === awSeasonId);
    if (!seasonObj || !selectedAwardCandidate) {
      setErrorMsg('Select a season and an eligible player (or enable Manual Entry Override for historical awards).');
      return;
    }

    const resolvedAwardType =
      awType === 'Custom Award'
        ? awCustomType.trim() || 'Custom Award'
        : awType;

    const { profile, row } = selectedAwardCandidate;
    const finalMatches = awManualOverride ? Math.max(0, Number(awManualMatches) || 0) : row.matches;
    const finalRuns = awManualOverride ? Math.max(0, Number(awManualRuns) || 0) : row.runs;
    const finalWickets = awManualOverride ? Math.max(0, Number(awManualWickets) || 0) : row.wickets;
    const finalWinPct = awManualOverride
      ? Math.max(0, Math.min(100, Number(awManualWinPct) || 0))
      : row.winPercentage;

    const validation = validateSeasonAwardInput({
      seasonId: seasonObj.id,
      playerName: profile.name,
      awardType: resolvedAwardType,
      matchesPlayed: finalMatches,
      runs: finalRuns,
      wickets: finalWickets,
      wins: row.wins,
      description: awDescription,
      allowManualOverride: awManualOverride,
    });
    if (!validation.valid) {
      setErrorMsg(validation.error || 'Invalid award details.');
      return;
    }

    setBusy(true);
    try {
      const slug = sanitizeId(resolvedAwardType.toLowerCase().replace(/\s+/g, '_'));
      const id =
        editingAwardId ||
        sanitizeId(
          resolvedAwardType === 'Player of the Season'
            ? `award_${seasonObj.id}`
            : `award_${seasonObj.id}_${slug}`,
        );
      await saveSeasonAwardToFirestore(
        {
          id,
          seasonId: seasonObj.id,
          seasonName: seasonObj.name,
          seasonNumber: getSeasonNum(seasonObj.id),
          year: seasonObj.year,
          awardType: resolvedAwardType,
          playerId: profile.primaryPlayerDocId || profile.careerId,
          careerId: profile.careerId,
          playerName: profile.name,
          teamName: row.teamName || profile.currentTeamName,
          runs: finalRuns,
          wickets: finalWickets,
          matchesPlayed: finalMatches,
          winPercentage: finalWinPct,
          description: awDescription.trim(),
          published: awPublished,
          isDemo: false,
        },
        !editingAwardId && !realAwards.some((a) => a.id === id),
      );
      await onRefreshReference();
      setStatusMsg(`Published ${resolvedAwardType} (${seasonObj.name}): ${profile.name}.`);
      setEditingAwardId(null);
      setAwDescription('');
      setAwCustomType('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save tournament award.');
    } finally {
      setBusy(false);
    }
  };

  // ==================== 4. DCPL CHAMPIONS HISTORY MANAGER (MANUAL + AUTO DETECTION) ====================
  const [editingChampId, setEditingChampId] = useState<string | null>(null);
  const [chSeasonId, setChSeasonId] = useState<string>(selectedSeasonId || realSeasons[0]?.id || '');
  const [chCompetition, setChCompetition] = useState<'normal' | 'duo'>('normal');
  const [chYear, setChYear] = useState<string>(
    String(realSeasons.find((s) => s.id === (selectedSeasonId || realSeasons[0]?.id))?.year || new Date().getFullYear()),
  );
  const [chTeamId, setChTeamId] = useState<string>('');
  const [chPlayersText, setChPlayersText] = useState('');
  const [chRunnerUp, setChRunnerUp] = useState('');
  const [chNotes, setChNotes] = useState('');
  const [chConfirmed, setChConfirmed] = useState(true);
  const [chPublished, setChPublished] = useState(true);
  const [pendingAutoChampion, setPendingAutoChampion] = useState<AutoChampionDetectionResult | null>(null);

  const autoChampionDetections = useMemo(() => {
    const results: AutoChampionDetectionResult[] = [];
    for (const season of chronoSeasons) {
      results.push(
        detectSeasonChampion(
          season,
          'normal',
          realTeams,
          realDuoTeams,
          realMatches,
          realDuoMatches,
          realChampions,
        ),
      );
      const hasDuoInSeason =
        realDuoTeams.some((t) => t.seasonId === season.id) ||
        realDuoMatches.some((m) => m.seasonId === season.id);
      if (hasDuoInSeason) {
        results.push(
          detectSeasonChampion(
            season,
            'duo',
            realTeams,
            realDuoTeams,
            realMatches,
            realDuoMatches,
            realChampions,
          ),
        );
      }
    }
    return results;
  }, [chronoSeasons, realTeams, realDuoTeams, realMatches, realDuoMatches, realChampions]);

  const duplicateManualChampion = useMemo(() => {
    if (editingChampId) return null;
    return (
      realChampions.find(
        (c) => c.seasonId === chSeasonId && c.competition === chCompetition,
      ) || null
    );
  }, [realChampions, chSeasonId, chCompetition, editingChampId]);

  const chTeamOptions = useMemo(() => {
    if (chCompetition === 'duo') {
      return realDuoTeams
        .filter((t) => t.seasonId === chSeasonId)
        .map((t) => ({
          id: t.id,
          name: t.name,
          players: [t.player1Name, t.player2Name].filter(Boolean),
        }));
    }
    return realTeams
      .filter((t) => t.seasonId === chSeasonId)
      .map((t) => {
        const squadPlayers = realPlayers
          .filter((p) => p.seasonId === chSeasonId && p.teamId === t.id)
          .map((p) => p.name);
        const list = squadPlayers.length > 0 ? squadPlayers : t.captainName ? [t.captainName] : [];
        return { id: t.id, name: t.name, players: [...new Set(list)] };
      });
  }, [chCompetition, chSeasonId, realTeams, realDuoTeams, realPlayers]);

  useEffect(() => {
    const s = realSeasons.find((x) => x.id === chSeasonId);
    if (s && !editingChampId) {
      setChYear(String(s.year));
    }
  }, [chSeasonId, realSeasons, editingChampId]);

  useEffect(() => {
    if (chTeamOptions.length > 0 && !chTeamOptions.some((t) => t.id === chTeamId)) {
      const first = chTeamOptions[0];
      setChTeamId(first.id);
      if (!editingChampId) setChPlayersText(first.players.join(', '));
    }
  }, [chTeamOptions, chTeamId, editingChampId]);

  const handleConfirmAutoChampion = async () => {
    if (!pendingAutoChampion || !pendingAutoChampion.candidate) return;
    setStatusMsg('');
    setErrorMsg('');
    if (!isOnline) {
      setErrorMsg('Connect to the internet to confirm detected champions.');
      return;
    }
    setBusy(true);
    try {
      const det = pendingAutoChampion;
      const candidate = det.candidate;
      if (!candidate) return;
      const id = det.existingChampionId || sanitizeId(`champ_${det.seasonId}_${det.competition}`);
      await saveChampionRecordToFirestore(
        {
          id,
          seasonId: det.seasonId,
          seasonName: det.seasonName,
          seasonNumber: getSeasonNum(det.seasonId),
          year: det.year,
          competition: det.competition,
          championTeamId: candidate.championTeamId,
          championTeamName: candidate.championTeamName,
          championPlayers: candidate.championPlayers,
          runnerUpTeamName: candidate.runnerUpTeamName,
          notes: candidate.notes,
          confirmed: true,
          published: true,
          isDemo: false,
        },
        !det.alreadyExists,
      );
      await onRefreshReference();
      setStatusMsg(
        `Confirmed auto-detected ${det.competition === 'duo' ? 'Duo ' : ''}Champion for ${det.seasonName}: ${candidate.championTeamName}.`,
      );
      setPendingAutoChampion(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save detected champion.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveChampion = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMsg('');
    setErrorMsg('');
    if (!isOnline) {
      setErrorMsg('Connect to the internet to save DCPL Champions.');
      return;
    }
    const seasonObj = realSeasons.find((s) => s.id === chSeasonId);
    const chosenTeam = chTeamOptions.find((t) => t.id === chTeamId);
    if (!seasonObj || !chosenTeam) {
      setErrorMsg('Select a valid season and winning team.');
      return;
    }

    const parsedYear = Number(chYear);
    if (!Number.isFinite(parsedYear) || parsedYear < 2000 || parsedYear > 2100) {
      setErrorMsg('Enter a valid championship year between 2000 and 2100.');
      return;
    }

    const championPlayers = chPlayersText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    setBusy(true);
    try {
      const id = editingChampId || sanitizeId(`champ_${seasonObj.id}_${chCompetition}`);
      await saveChampionRecordToFirestore(
        {
          id,
          seasonId: seasonObj.id,
          seasonName: seasonObj.name,
          seasonNumber: getSeasonNum(seasonObj.id),
          year: parsedYear,
          competition: chCompetition,
          championTeamId: chosenTeam.id,
          championTeamName: chosenTeam.name,
          championPlayers,
          runnerUpTeamName: chRunnerUp.trim(),
          notes: chNotes.trim(),
          confirmed: chConfirmed,
          published: chPublished,
          isDemo: false,
        },
        !editingChampId && !realChampions.some((c) => c.id === id),
      );
      await onRefreshReference();
      setStatusMsg(`Saved permanent DCPL Champion record: Season ${getSeasonNum(seasonObj.id)} – ${chosenTeam.name}.`);
      setEditingChampId(null);
      setChRunnerUp('');
      setChNotes('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save champion record.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* SUB-NAVIGATION */}
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Player Careers and Honours Management">
        {(
          [
            ['players', 'Manage Players', Users],
            ['scorecards', 'Player Match Stats', ClipboardCheck],
            ['awards', 'Player of the Season', Award],
            ['champions', 'DCPL Champions', Crown],
          ] as const
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={subTab === id}
            onClick={() => {
              setSubTab(id);
              setStatusMsg('');
              setErrorMsg('');
            }}
            className={`min-h-[42px] px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors ${
              subTab === id
                ? 'bg-sky-500 text-slate-950'
                : 'bg-white/[0.06] border border-white/10 text-slate-200 hover:bg-white/10'
            }`}
          >
            <Icon className="w-4 h-4" />
            {label}
          </button>
        ))}
      </div>

      {statusMsg && (
        <div role="status" className="rounded-xl bg-emerald-500/15 border border-emerald-400/35 px-4 py-3 text-sm text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{statusMsg}</span>
        </div>
      )}
      {errorMsg && (
        <div role="alert" className="rounded-xl bg-rose-500/15 border border-rose-400/35 px-4 py-3 text-sm text-rose-200">
          {errorMsg}
        </div>
      )}

      {/* ==================== TAB 1: PLAYERS REGISTRATION & EDIT ==================== */}
      {subTab === 'players' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form onSubmit={handleSavePlayer} className="lg:col-span-5 dcpl-surface rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-2xl font-bold text-white uppercase">
                {editingPlayerId ? 'Edit Player Profile' : 'Register DCPL Player'}
              </h3>
              {editingPlayerId && (
                <button
                  type="button"
                  onClick={resetPlayerForm}
                  className="text-xs text-slate-300 hover:text-white underline"
                >
                  Cancel Edit
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="admin-p-season" className="block text-xs text-slate-300 mb-1">Season</label>
                <select
                  id="admin-p-season"
                  value={pSeasonId}
                  onChange={(e) => setPSeasonId(e.target.value)}
                  className="w-full min-h-[42px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white"
                >
                  {realSeasons.map((s) => (
                    <option key={s.id} value={s.id}>{s.name} ({s.year})</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="admin-p-team" className="block text-xs text-slate-300 mb-1">Team</label>
                <select
                  id="admin-p-team"
                  value={pTeamId}
                  onChange={(e) => setPTeamId(e.target.value)}
                  className="w-full min-h-[42px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white"
                >
                  {pSeasonTeams.map((t) => (
                    <option key={t.id} value={t.id}>{t.name}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="admin-p-name" className="block text-xs text-slate-300 mb-1">Player Name</label>
                <input
                  id="admin-p-name"
                  type="text"
                  required
                  value={pName}
                  onChange={(e) => setPName(e.target.value)}
                  placeholder="e.g. Krypton"
                  className="w-full min-h-[42px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white"
                />
              </div>
              <div>
                <label htmlFor="admin-p-role" className="block text-xs text-slate-300 mb-1">Role</label>
                <select
                  id="admin-p-role"
                  value={pRole}
                  onChange={(e) => setPRole(e.target.value as PlayerRole)}
                  className="w-full min-h-[42px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white"
                >
                  <option value="all-rounder">All-Rounder</option>
                  <option value="batsman">Batsman</option>
                  <option value="bowler">Bowler</option>
                  <option value="wicket-keeper">Wicket-Keeper</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="admin-p-jersey" className="block text-xs text-slate-300 mb-1">Jersey #</label>
                <input
                  id="admin-p-jersey"
                  type="number"
                  min={0}
                  max={999}
                  value={pJersey}
                  onChange={(e) => setPJersey(e.target.value)}
                  className="w-full min-h-[42px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white font-mono-num"
                />
              </div>
              <div>
                <label htmlFor="admin-p-hattricks" className="block text-xs text-slate-300 mb-1">Hat-Tricks</label>
                <input
                  id="admin-p-hattricks"
                  type="number"
                  min={0}
                  max={50}
                  value={pHatTricks}
                  onChange={(e) => setPHatTricks(e.target.value)}
                  className="w-full min-h-[42px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white font-mono-num"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="admin-p-status" className="block text-xs text-slate-300 mb-1">Player Status</label>
                <select
                  id="admin-p-status"
                  value={pStatus}
                  onChange={(e) => setPStatus(e.target.value as PlayerStatus)}
                  className="w-full min-h-[42px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white"
                >
                  {PLAYER_STATUS_OPTIONS.map((st) => (
                    <option key={st} value={st}>{st}</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="admin-p-status-reason" className="block text-xs text-slate-300 mb-1">Status Note (Optional)</label>
                <input
                  id="admin-p-status-reason"
                  type="text"
                  maxLength={240}
                  value={pStatusReason}
                  onChange={(e) => setPStatusReason(e.target.value)}
                  placeholder="e.g. Retired after Season 2"
                  className="w-full min-h-[42px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white"
                />
              </div>
            </div>

            <div>
              <label htmlFor="admin-p-bio" className="block text-xs text-slate-300 mb-1">Short Bio (Optional)</label>
              <textarea
                id="admin-p-bio"
                rows={2}
                maxLength={300}
                value={pBio}
                onChange={(e) => setPBio(e.target.value)}
                placeholder="Career summary or playing style notes..."
                className="w-full rounded-xl bg-[#070B18] border border-white/15 p-3 text-sm text-white"
              />
            </div>

            <button
              type="submit"
              disabled={busy || !isOnline}
              className="w-full min-h-[44px] rounded-xl bg-sky-500 text-slate-950 font-semibold text-sm hover:bg-sky-400 disabled:opacity-50 inline-flex items-center justify-center gap-2"
            >
              {editingPlayerId ? <Save className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
              {busy ? 'Saving...' : editingPlayerId ? 'Update Player Profile' : 'Save Player to Firebase'}
            </button>
          </form>

          <div className="lg:col-span-7 space-y-5">
            {/* QUICK DEMO CLEANUP & FRESH START CONTROLS */}
            {(demoCount > 0 || onOpenFullReset) && (
              <div
                className={`rounded-2xl p-4 border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                  demoCount > 0
                    ? 'bg-red-500/10 border-red-400/35'
                    : 'bg-white/[0.03] border-white/10'
                }`}
              >
                <div className="space-y-0.5">
                  <p className={`text-sm font-semibold ${demoCount > 0 ? 'text-red-200' : 'text-white'}`}>
                    {demoCount > 0
                      ? `${demoCount} Demo Player / Sample Record(s) Detected`
                      : 'Want to Start Fresh From Beginning?'}
                  </p>
                  <p className="text-xs text-slate-300">
                    {demoCount > 0
                      ? 'Clear all demo players, demo teams, and sample matches in one click, delete individual demo players below, or wipe all tournament data to start from scratch.'
                      : 'You can reset all tournament data (seasons, teams, players, matches, stats) while keeping your admin account, logo, backgrounds, and rules.'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {demoCount > 0 && onOpenClearDemo && (
                    <button
                      type="button"
                      disabled={busy || !isOnline}
                      onClick={onOpenClearDemo}
                      className="min-h-[38px] px-3.5 rounded-xl bg-red-600 text-white text-xs font-semibold hover:bg-red-500 disabled:opacity-50 inline-flex items-center gap-1.5"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Clear All Demo Data ({demoCount})
                    </button>
                  )}
                  {onOpenFullReset && (
                    <button
                      type="button"
                      disabled={busy || !isOnline}
                      onClick={onOpenFullReset}
                      className="min-h-[38px] px-3.5 rounded-xl bg-white/10 border border-rose-400/35 text-rose-200 text-xs font-semibold hover:bg-rose-500/20 disabled:opacity-50 inline-flex items-center gap-1.5"
                    >
                      <AlertTriangle className="w-3.5 h-3.5" />
                      Reset Entire Project
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* PLAYER LIFECYCLE, RETIREMENT & LEFT DCPL MANAGER */}
            <div className="dcpl-surface rounded-2xl p-5 space-y-3">
              <div>
                <h3 className="font-display text-2xl font-bold text-white uppercase">
                  Player Status, Retirement &amp; Data Protection ({careerProfiles.length})
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Retiring or marking a player as Left DCPL preserves 100% of their career stats, matches, points tables, and other players&apos; records while removing them from future match selection.
                </p>
              </div>
              {careerProfiles.length === 0 ? (
                <p className="text-sm text-slate-400 py-4">No DCPL players found yet.</p>
              ) : (
                <div className="divide-y divide-white/10 max-h-[460px] overflow-y-auto pr-1">
                  {careerProfiles.map((prof) => {
                    const isExpanded = expandedCareerId === prof.careerId;
                    const isDemoProf = demoCareerKeySet.has(prof.careerId);
                    return (
                      <div key={prof.careerId} className="py-3 space-y-2.5">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <p className="font-semibold text-white truncate">{prof.name}</p>
                              {isDemoProf && (
                                <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-red-500/25 border border-red-400/50 text-red-200">
                                  Demo
                                </span>
                              )}
                              <span
                                className={`text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-md border ${getStatusBadgeClasses(
                                  prof.status,
                                )}`}
                              >
                                {prof.status}
                              </span>
                              {prof.hasManualStats && (
                                <span className="text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded bg-sky-500/20 border border-sky-400/35 text-sky-200">
                                  Manual Stats
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-slate-400 truncate mt-0.5">
                              {prof.currentTeamName} · {prof.matchesPlayed}M · {prof.runsScored}R · {prof.wicketsTaken}W · {prof.seasonsPlayed} season{prof.seasonsPlayed === 1 ? '' : 's'}
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => setExpandedCareerId(isExpanded ? null : prof.careerId)}
                              className="min-h-[34px] px-2.5 rounded-lg bg-sky-500/15 border border-sky-400/30 text-sky-200 hover:bg-sky-500/25 text-xs font-semibold inline-flex items-center gap-1"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              {isExpanded ? 'Hide Stats' : 'Career'}
                            </button>
                            {prof.status !== 'Active' && (
                              <button
                                type="button"
                                disabled={busy || !isOnline}
                                onClick={() => openLifecycleModal(prof, 'reactivate')}
                                className="min-h-[34px] px-2.5 rounded-lg bg-emerald-500/15 border border-emerald-400/35 text-emerald-200 hover:bg-emerald-500/25 text-xs font-semibold inline-flex items-center gap-1"
                              >
                                <UserCheck className="w-3.5 h-3.5" />
                                Reactivate
                              </button>
                            )}
                            {prof.status !== 'Retired' && (
                              <button
                                type="button"
                                disabled={busy || !isOnline}
                                onClick={() => openLifecycleModal(prof, 'retire')}
                                className="min-h-[34px] px-2.5 rounded-lg bg-amber-500/15 border border-amber-400/35 text-amber-200 hover:bg-amber-500/25 text-xs font-semibold inline-flex items-center gap-1"
                              >
                                <UserMinus className="w-3.5 h-3.5" />
                                Retire
                              </button>
                            )}
                            {prof.status !== 'Inactive' && (
                              <button
                                type="button"
                                disabled={busy || !isOnline}
                                onClick={() => openLifecycleModal(prof, 'inactive')}
                                className="min-h-[34px] px-2.5 rounded-lg bg-slate-500/20 border border-slate-400/35 text-slate-200 hover:bg-slate-500/30 text-xs font-semibold inline-flex items-center gap-1"
                              >
                                <PauseCircle className="w-3.5 h-3.5" />
                                Inactive
                              </button>
                            )}
                            {prof.status !== 'Left DCPL' && (
                              <button
                                type="button"
                                disabled={busy || !isOnline}
                                onClick={() => openLifecycleModal(prof, 'left')}
                                className="min-h-[34px] px-2.5 rounded-lg bg-rose-500/15 border border-rose-400/35 text-rose-200 hover:bg-rose-500/25 text-xs font-semibold inline-flex items-center gap-1"
                              >
                                <UserX className="w-3.5 h-3.5" />
                                Left DCPL
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={busy || !isOnline}
                              onClick={() => openLifecycleModal(prof, 'manage')}
                              className="min-h-[34px] px-2.5 rounded-lg bg-white/10 text-slate-200 hover:bg-white/20 text-xs font-semibold inline-flex items-center gap-1"
                            >
                              <History className="w-3.5 h-3.5" />
                              Status
                            </button>
                            <button
                              type="button"
                              disabled={busy || !isOnline}
                              onClick={() => openDeletePlayerModal(prof)}
                              aria-label={`Delete player ${prof.name}`}
                              className="min-h-[34px] px-2.5 rounded-lg bg-red-600/20 border border-red-400/35 text-red-200 hover:bg-red-600/35 text-xs font-semibold inline-flex items-center gap-1"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              Delete
                            </button>
                          </div>
                        </div>

                        {isExpanded && (
                          <div className="rounded-xl bg-[#070B18] border border-white/10 p-3.5 text-xs space-y-2">
                            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 text-center">
                              <div>
                                <span className="block text-[10px] text-slate-400">Matches</span>
                                <span className="font-mono-num font-bold text-white">{prof.matchesPlayed}</span>
                              </div>
                              <div>
                                <span className="block text-[10px] text-slate-400">W-L</span>
                                <span className="font-mono-num font-bold text-emerald-300">{prof.wins}-{prof.losses}</span>
                              </div>
                              <div>
                                <span className="block text-[10px] text-slate-400">Runs</span>
                                <span className="font-mono-num font-bold text-white">{prof.runsScored}</span>
                              </div>
                              <div>
                                <span className="block text-[10px] text-slate-400">Wickets</span>
                                <span className="font-mono-num font-bold text-sky-300">{prof.wicketsTaken}</span>
                              </div>
                              <div>
                                <span className="block text-[10px] text-slate-400">HS / BB</span>
                                <span className="font-mono-num font-bold text-amber-300">{prof.highestScoreLabel} / {prof.bestBowlingLabel}</span>
                              </div>
                              <div>
                                <span className="block text-[10px] text-slate-400">Titles</span>
                                <span className="font-mono-num font-bold text-amber-300">{prof.championshipsWon}</span>
                              </div>
                            </div>
                            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-white/10 text-[11px] text-slate-400">
                              <span>
                                Rank: {prof.overallRanking ? `#${prof.overallRanking}` : 'Unranked'} · Rating: {prof.overallRatingPoints} · POTM: {prof.records.playerOfTheMatchAwards} · Hat-Tricks: {prof.records.hatTricks}
                              </span>
                              <button
                                type="button"
                                disabled={busy || !isOnline}
                                onClick={() => {
                                  setPerfRemovalConfirm(false);
                                  setPerfRemovalProfile(prof);
                                }}
                                className="text-rose-300 hover:text-rose-200 underline inline-flex items-center gap-1"
                              >
                                <ShieldAlert className="w-3 h-3" />
                                Remove Individual Scorecards Only
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* REGISTERED PLAYER SEASON DOCUMENTS */}
            <div className="dcpl-surface rounded-2xl p-5 space-y-3">
              <h3 className="font-display text-2xl font-bold text-white uppercase">
                Registered Player Records ({players.length})
              </h3>
              {players.length === 0 ? (
                <p className="text-sm text-slate-400 py-4">
                  No explicit player documents registered yet. (Normal Team captains and Duo Team players also automatically appear in the Player Directory.)
                </p>
              ) : (
                <div className="divide-y divide-white/10 max-h-[320px] overflow-y-auto pr-1">
                  {players.map((pl) => {
                    const tm = teams.find((t) => t.id === pl.teamId);
                    const sn = seasons.find((s) => s.id === pl.seasonId);
                    const st = normalizePlayerStatus(pl.status);
                    const isDemoDoc = isDemoPlayerRecord(pl);
                    return (
                      <div key={pl.id} className="py-3 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <p className="font-semibold text-white truncate">{pl.name}</p>
                            {isDemoDoc && (
                              <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-red-500/25 border border-red-400/50 text-red-200">
                                Demo
                              </span>
                            )}
                            <span
                              className={`text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded border ${getStatusBadgeClasses(
                                st,
                              )}`}
                            >
                              {st}
                            </span>
                          </div>
                          <p className="text-xs text-slate-400 truncate">
                            {tm?.name || pl.teamId} · {sn?.name || pl.seasonId} · {pl.role}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingPlayerId(pl.id);
                              setPSeasonId(pl.seasonId);
                              setPTeamId(pl.teamId);
                              setPName(pl.name);
                              setPRole(pl.role);
                              setPBattingStyle(pl.battingStyle || '');
                              setPBowlingStyle(pl.bowlingStyle || '');
                              setPJersey(String(pl.jerseyNumber || 0));
                              setPBio(pl.bio || '');
                              setPHatTricks(String(pl.hatTricks || 0));
                              setPStatus(st);
                              setPStatusReason(pl.statusReason || '');
                            }}
                            aria-label={`Edit ${pl.name}`}
                            className="min-h-[36px] px-2.5 rounded-lg bg-white/10 text-slate-200 hover:bg-white/20 text-xs inline-flex items-center gap-1"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const plKey = normalizePlayerKey(pl.careerId || pl.name);
                              openDeletePlayerModal({ careerId: plKey, name: pl.name });
                            }}
                            aria-label={`Delete ${pl.name}`}
                            className="min-h-[36px] px-2.5 rounded-lg bg-rose-500/15 text-rose-200 hover:bg-rose-500/25 text-xs inline-flex items-center gap-1"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ==================== TAB 2: INDIVIDUAL MATCH SCORECARD ENTRY ==================== */}
      {subTab === 'scorecards' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form onSubmit={handleSaveScorecard} className="lg:col-span-6 dcpl-surface rounded-2xl p-5 space-y-4">
            <div>
              <h3 className="font-display text-2xl font-bold text-white uppercase">
                Log Individual Player Match Stats
              </h3>
              <p className="text-xs text-slate-400">
                Verified runs, wickets, dismissal, hat-tricks, and Player of the Match immediately update Career Statistics and Rankings.
              </p>
            </div>

            <div>
              <label htmlFor="sc-match" className="block text-xs text-slate-300 mb-1">Completed Match</label>
              <select
                id="sc-match"
                value={scMatchId}
                onChange={(e) => setScMatchId(e.target.value)}
                className="w-full min-h-[42px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white"
              >
                {allCompletedMatches.map((m) => (
                  <option key={m.id} value={m.id}>{m.label}</option>
                ))}
              </select>
            </div>

            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label htmlFor="sc-player" className="block text-xs text-slate-300">
                  Player ({scIncludeInactive ? 'All Statuses' : 'Active Players Only'})
                </label>
                <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={scIncludeInactive}
                    onChange={(e) => setScIncludeInactive(e.target.checked)}
                    className="w-3.5 h-3.5 accent-amber-500"
                  />
                  <span>Include Retired / Left DCPL / Inactive (Admin Override)</span>
                </label>
              </div>
              <select
                id="sc-player"
                value={scCareerId}
                onChange={(e) => setScCareerId(e.target.value)}
                className="w-full min-h-[42px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white"
              >
                {selectableScorecardPlayers.length === 0 ? (
                  <option value="">No Active players available</option>
                ) : (
                  selectableScorecardPlayers.map((p) => (
                    <option key={p.careerId} value={p.careerId}>
                      {p.name} ({p.currentTeamName}){p.status !== 'Active' ? ` [${p.status}]` : ''}
                    </option>
                  ))
                )}
              </select>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label htmlFor="sc-runs" className="block text-xs text-slate-300 mb-1">Runs Scored</label>
                <input id="sc-runs" type="number" min={0} max={500} value={scRuns} onChange={(e) => setScRuns(e.target.value)} className="w-full min-h-[42px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white font-mono-num" />
              </div>
              <div>
                <label htmlFor="sc-balls" className="block text-xs text-slate-300 mb-1">Balls Faced</label>
                <input id="sc-balls" type="number" min={0} max={400} value={scBalls} onChange={(e) => setScBalls(e.target.value)} className="w-full min-h-[42px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white font-mono-num" />
              </div>
              <div>
                <label htmlFor="sc-dismissal" className="block text-xs text-slate-300 mb-1">Dismissal</label>
                <input id="sc-dismissal" type="text" value={scDismissal} onChange={(e) => setScDismissal(e.target.value)} placeholder="not out" className="w-full min-h-[42px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white" />
              </div>
            </div>

            <div className="grid grid-cols-4 gap-3">
              <div>
                <label htmlFor="sc-overs" className="block text-xs text-slate-300 mb-1">Overs</label>
                <input id="sc-overs" type="number" step="0.1" min={0} max={50} value={scOvers} onChange={(e) => setScOvers(e.target.value)} className="w-full min-h-[42px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white font-mono-num" />
              </div>
              <div>
                <label htmlFor="sc-conceded" className="block text-xs text-slate-300 mb-1">Runs Conc.</label>
                <input id="sc-conceded" type="number" min={0} max={300} value={scRunsConceded} onChange={(e) => setScRunsConceded(e.target.value)} className="w-full min-h-[42px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white font-mono-num" />
              </div>
              <div>
                <label htmlFor="sc-wickets" className="block text-xs text-slate-300 mb-1">Wickets</label>
                <input id="sc-wickets" type="number" min={0} max={10} value={scWickets} onChange={(e) => setScWickets(e.target.value)} className="w-full min-h-[42px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white font-mono-num" />
              </div>
              <div>
                <label htmlFor="sc-hat" className="block text-xs text-slate-300 mb-1">Hat-Tricks</label>
                <input id="sc-hat" type="number" min={0} max={5} value={scHatTricks} onChange={(e) => setScHatTricks(e.target.value)} className="w-full min-h-[42px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white font-mono-num" />
              </div>
            </div>

            <label className="flex items-center gap-2.5 text-sm text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={scPotm}
                onChange={(e) => setScPotm(e.target.checked)}
                className="w-4 h-4 accent-sky-500"
              />
              <span>Award Player of the Match for this game</span>
            </label>

            <button
              type="submit"
              disabled={busy || !isOnline || allCompletedMatches.length === 0 || careerProfiles.length === 0}
              className="w-full min-h-[44px] rounded-xl bg-sky-500 text-slate-950 font-semibold text-sm hover:bg-sky-400 disabled:opacity-50 inline-flex items-center justify-center gap-2"
            >
              <Save className="w-4 h-4" />
              {busy ? 'Saving...' : 'Save Player Scorecard'}
            </button>
          </form>

          <div className="lg:col-span-6 dcpl-surface rounded-2xl p-5 space-y-3">
            <h3 className="font-display text-2xl font-bold text-white uppercase">
              Logged Player Scorecards ({realPerformances.length})
            </h3>
            {realPerformances.length === 0 ? (
              <p className="text-sm text-slate-400 py-6">No individual player scorecards logged yet.</p>
            ) : (
              <div className="divide-y divide-white/10 max-h-[480px] overflow-y-auto pr-1">
                {realPerformances.map((pf) => (
                  <div key={pf.id} className="py-3 flex items-center justify-between gap-3 text-xs sm:text-sm">
                    <div className="min-w-0">
                      <p className="font-semibold text-white truncate">
                        {pf.playerId} · Match {pf.matchId}
                      </p>
                      <p className="text-xs text-slate-400 font-mono-num">
                        {pf.runs} ({pf.ballsFaced}) · {pf.wickets}/{pf.runsConceded} ({pf.oversBowled} ov)
                        {pf.playerOfTheMatch ? ' · POTM' : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setPendingDeleteItem({
                          kind: 'scorecard',
                          id: pf.id,
                          label: `scorecard ${pf.id}`,
                        })
                      }
                      aria-label={`Delete scorecard ${pf.id}`}
                      className="min-h-[34px] px-2.5 rounded-lg bg-rose-500/15 text-rose-200 hover:bg-rose-500/25 shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== TAB 3: TOURNAMENT & SEASON AWARDS MANAGER ==================== */}
      {subTab === 'awards' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form onSubmit={handleSaveAward} className="lg:col-span-6 dcpl-surface rounded-2xl p-5 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="font-display text-2xl font-bold text-white uppercase">
                  {editingAwardId ? 'Edit Tournament Award' : 'Publish Season Award'}
                </h3>
                <p className="text-xs text-slate-400">
                  Publish Player of the Season, Orange Cap, Purple Cap, Best Batsman, Best Bowler, Emerging Player, or Custom Awards.
                </p>
              </div>
              {editingAwardId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingAwardId(null);
                    setAwDescription('');
                    setAwCustomType('');
                  }}
                  className="text-xs text-slate-300 hover:text-white underline shrink-0"
                >
                  Cancel Edit
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="aw-type" className="block text-xs text-slate-300 mb-1">Award Category</label>
                <select
                  id="aw-type"
                  value={awType}
                  onChange={(e) => setAwType(e.target.value as SeasonAwardType)}
                  className="w-full min-h-[42px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white"
                >
                  {AWARD_TYPE_OPTIONS.map((t) => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="aw-season" className="block text-xs text-slate-300 mb-1">Season</label>
                <select
                  id="aw-season"
                  value={awSeasonId}
                  onChange={(e) => setAwSeasonId(e.target.value)}
                  className="w-full min-h-[42px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white"
                >
                  {realSeasons.map((s) => (
                    <option key={s.id} value={s.id}>{s.name} ({s.year})</option>
                  ))}
                </select>
              </div>
            </div>

            {awType === 'Custom Award' && (
              <div>
                <label htmlFor="aw-custom-type" className="block text-xs text-slate-300 mb-1">Custom Award Title</label>
                <input
                  id="aw-custom-type"
                  type="text"
                  maxLength={60}
                  required
                  value={awCustomType}
                  onChange={(e) => setAwCustomType(e.target.value)}
                  placeholder="e.g. Super Striker of the Season"
                  className="w-full min-h-[42px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white"
                />
              </div>
            )}

            <label className="flex items-center gap-2 text-xs text-amber-200 cursor-pointer">
              <input
                type="checkbox"
                checked={awManualOverride}
                onChange={(e) => setAwManualOverride(e.target.checked)}
                className="w-4 h-4 accent-amber-500"
              />
              <span>Manual Historical Award Entry (allow selecting any player &amp; entering verified stats manually)</span>
            </label>

            <div>
              <label htmlFor="aw-player" className="block text-xs text-slate-300 mb-1">
                {awManualOverride ? 'Select Any Registered Player' : 'Eligible Player (Verified Season Activity)'}
              </label>
              <select
                id="aw-player"
                value={awCareerId}
                onChange={(e) => setAwCareerId(e.target.value)}
                className="w-full min-h-[42px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white"
              >
                {awardEligiblePlayers.length === 0 ? (
                  <option value="">No players with verified stats in this season (enable Manual Entry above)</option>
                ) : (
                  awardEligiblePlayers.map(({ profile, row }) => (
                    <option key={profile.careerId} value={profile.careerId}>
                      {profile.name} ({row.matches}M · {row.wins}W · {row.runs}R · {row.wickets}Wkt)
                    </option>
                  ))
                )}
              </select>
            </div>

            {awManualOverride ? (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div>
                  <label htmlFor="aw-m-matches" className="block text-[11px] text-slate-300 mb-1">Matches</label>
                  <input id="aw-m-matches" type="number" min={0} max={500} value={awManualMatches} onChange={(e) => setAwManualMatches(e.target.value)} className="w-full min-h-[40px] rounded-xl bg-[#070B18] border border-white/15 px-2.5 text-sm text-white font-mono-num" />
                </div>
                <div>
                  <label htmlFor="aw-m-runs" className="block text-[11px] text-slate-300 mb-1">Runs</label>
                  <input id="aw-m-runs" type="number" min={0} max={20000} value={awManualRuns} onChange={(e) => setAwManualRuns(e.target.value)} className="w-full min-h-[40px] rounded-xl bg-[#070B18] border border-white/15 px-2.5 text-sm text-white font-mono-num" />
                </div>
                <div>
                  <label htmlFor="aw-m-wkts" className="block text-[11px] text-slate-300 mb-1">Wickets</label>
                  <input id="aw-m-wkts" type="number" min={0} max={1000} value={awManualWickets} onChange={(e) => setAwManualWickets(e.target.value)} className="w-full min-h-[40px] rounded-xl bg-[#070B18] border border-white/15 px-2.5 text-sm text-white font-mono-num" />
                </div>
                <div>
                  <label htmlFor="aw-m-winpct" className="block text-[11px] text-slate-300 mb-1">Win %</label>
                  <input id="aw-m-winpct" type="number" step="0.1" min={0} max={100} value={awManualWinPct} onChange={(e) => setAwManualWinPct(e.target.value)} className="w-full min-h-[40px] rounded-xl bg-[#070B18] border border-white/15 px-2.5 text-sm text-white font-mono-num" />
                </div>
              </div>
            ) : (
              selectedAwardCandidate && (
                <div className="grid grid-cols-4 gap-2 rounded-xl bg-[#070B18] border border-sky-400/25 p-3 text-center text-xs">
                  <div>
                    <span className="block text-slate-400">Matches</span>
                    <span className="font-mono-num font-bold text-white">{selectedAwardCandidate.row.matches}</span>
                  </div>
                  <div>
                    <span className="block text-slate-400">Runs</span>
                    <span className="font-mono-num font-bold text-white">{selectedAwardCandidate.row.runs}</span>
                  </div>
                  <div>
                    <span className="block text-slate-400">Wickets</span>
                    <span className="font-mono-num font-bold text-sky-300">{selectedAwardCandidate.row.wickets}</span>
                  </div>
                  <div>
                    <span className="block text-slate-400">Win %</span>
                    <span className="font-mono-num font-bold text-emerald-300">
                      {selectedAwardCandidate.row.winPercentage.toFixed(1)}%
                    </span>
                  </div>
                </div>
              )
            )}

            <div>
              <label htmlFor="aw-desc" className="block text-xs text-slate-300 mb-1">Award Citation / Description</label>
              <textarea
                id="aw-desc"
                rows={3}
                required
                maxLength={500}
                value={awDescription}
                onChange={(e) => setAwDescription(e.target.value)}
                placeholder="Summarize why this player earned this DCPL award..."
                className="w-full rounded-xl bg-[#070B18] border border-white/15 p-3 text-sm text-white"
              />
            </div>

            <label className="flex items-center gap-2.5 text-sm text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={awPublished}
                onChange={(e) => setAwPublished(e.target.checked)}
                className="w-4 h-4 accent-sky-500"
              />
              <span>Publish publicly to Champions &amp; Awards page</span>
            </label>

            <button
              type="submit"
              disabled={busy || !isOnline || !selectedAwardCandidate}
              className="w-full min-h-[44px] rounded-xl bg-sky-500 text-slate-950 font-semibold text-sm hover:bg-sky-400 disabled:opacity-50 inline-flex items-center justify-center gap-2"
            >
              <Award className="w-4 h-4" />
              {busy ? 'Publishing...' : editingAwardId ? 'Update Season Award' : 'Save Season Award'}
            </button>
          </form>

          <div className="lg:col-span-6 dcpl-surface rounded-2xl p-5 space-y-3">
            <h3 className="font-display text-2xl font-bold text-white uppercase">
              Saved Season Awards ({realAwards.length})
            </h3>
            {realAwards.length === 0 ? (
              <p className="text-sm text-slate-400 py-6">No season awards saved yet.</p>
            ) : (
              <div className="divide-y divide-white/10">
                {realAwards.map((aw) => {
                  const typeLabel = aw.awardType || 'Player of the Season';
                  return (
                    <div key={aw.id} className="py-3 flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded bg-sky-500/20 border border-sky-400/35 text-sky-200">
                            {typeLabel}
                          </span>
                          <p className="font-semibold text-white">
                            Season {aw.seasonNumber} · {aw.playerName}
                          </p>
                        </div>
                        <p className="text-xs text-slate-400 mt-0.5">
                          {aw.seasonName} · {aw.runs}R · {aw.wickets}W · {aw.winPercentage.toFixed(1)}% Win · {aw.published ? 'Published' : 'Draft'}
                        </p>
                        <p className="text-xs text-slate-300 mt-1 line-clamp-2">{aw.description}</p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingAwardId(aw.id);
                            setAwSeasonId(aw.seasonId);
                            const knownOption = AWARD_TYPE_OPTIONS.find((opt) => opt === typeLabel && opt !== 'Custom Award');
                            if (knownOption) {
                              setAwType(knownOption);
                              setAwCustomType('');
                            } else {
                              setAwType('Custom Award');
                              setAwCustomType(typeLabel);
                            }
                            setAwManualOverride(true);
                            setAwCareerId(aw.careerId);
                            setAwManualMatches(String(aw.matchesPlayed));
                            setAwManualRuns(String(aw.runs));
                            setAwManualWickets(String(aw.wickets));
                            setAwManualWinPct(String(aw.winPercentage));
                            setAwDescription(aw.description);
                            setAwPublished(aw.published);
                          }}
                          className="min-h-[34px] px-2.5 rounded-lg bg-white/10 text-slate-200 hover:bg-white/20 text-xs"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setPendingDeleteItem({
                              kind: 'award',
                              id: aw.id,
                              label: `${typeLabel} (${aw.seasonName} — ${aw.playerName})`,
                            })
                          }
                          aria-label={`Delete award ${aw.seasonName}`}
                          className="min-h-[34px] px-2.5 rounded-lg bg-rose-500/15 text-rose-200 hover:bg-rose-500/25"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== TAB 4: DCPL CHAMPIONS HISTORY MANAGER (MANUAL + AUTO) ==================== */}
      {subTab === 'champions' && (
        <div className="space-y-6">
          {/* METHOD B: AUTOMATIC CHAMPIONS DETECTION */}
          <section className="dcpl-surface rounded-2xl p-5 space-y-4 border border-sky-400/20">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-start gap-2.5">
                <Sparkles className="w-5 h-5 text-sky-400 shrink-0 mt-0.5" />
                <div>
                  <h3 className="font-display text-2xl font-bold text-white uppercase">
                    Method B: Automatic Champions Detection
                  </h3>
                  <p className="text-xs text-slate-400">
                    Scans completed Final matches and completed season Points Tables. Incomplete or tied seasons are never auto-assigned, and admin confirmation is always required before saving.
                  </p>
                </div>
              </div>
              <span className="text-xs text-sky-300 font-semibold shrink-0">
                {autoChampionDetections.filter((d) => d.status === 'detected').length} detected
              </span>
            </div>

            {autoChampionDetections.length === 0 ? (
              <p className="text-sm text-slate-400">No seasons available to scan yet.</p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {autoChampionDetections.map((det) => (
                  <div
                    key={`${det.seasonId}_${det.competition}`}
                    className={`rounded-xl p-4 border space-y-2.5 ${
                      det.status === 'detected'
                        ? 'bg-[#070B18]/85 border-sky-400/30'
                        : 'bg-white/[0.02] border-white/10'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-wider text-sky-300">
                          {det.seasonName} ({det.year}) · {det.competition === 'duo' ? 'Duo Championship' : 'Normal DCPL'}
                        </p>
                        {det.status === 'detected' && det.candidate ? (
                          <p className="font-display text-xl font-bold text-white mt-0.5">
                            {det.candidate.championTeamName}
                          </p>
                        ) : (
                          <p className="text-sm font-semibold text-slate-300 mt-0.5">
                            Not Ready for Auto-Detection
                          </p>
                        )}
                      </div>
                      <span
                        className={`text-[10px] font-semibold uppercase px-2 py-0.5 rounded-md border shrink-0 ${
                          det.alreadyExists
                            ? 'bg-emerald-500/20 border-emerald-400/35 text-emerald-200'
                            : det.status === 'detected'
                              ? 'bg-amber-500/20 border-amber-400/35 text-amber-200'
                              : 'bg-slate-500/20 border-slate-400/30 text-slate-300'
                        }`}
                      >
                        {det.alreadyExists
                          ? 'Already Saved'
                          : det.status === 'detected'
                            ? det.confidence === 'final_match'
                              ? 'Final Match'
                              : 'Standings #1'
                            : 'Incomplete'}
                      </span>
                    </div>

                    <p className="text-xs text-slate-300 leading-relaxed">{det.reason}</p>

                    {det.status === 'detected' && det.candidate && (
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <button
                          type="button"
                          disabled={busy || !isOnline}
                          onClick={() => setPendingAutoChampion(det)}
                          className="min-h-[36px] px-3.5 rounded-lg bg-amber-500 text-slate-950 font-semibold text-xs hover:bg-amber-400 disabled:opacity-50 inline-flex items-center gap-1.5"
                        >
                          <Crown className="w-3.5 h-3.5" />
                          {det.alreadyExists ? 'Review & Update Champion' : 'Review & Confirm Champion'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingChampId(det.existingChampionId || null);
                            setChSeasonId(det.seasonId);
                            setChCompetition(det.competition);
                            setChYear(String(det.year));
                            setChTeamId(det.candidate!.championTeamId);
                            setChPlayersText(det.candidate!.championPlayers.join(', '));
                            setChRunnerUp(det.candidate!.runnerUpTeamName);
                            setChNotes(det.candidate!.notes);
                            setChConfirmed(true);
                            setChPublished(true);
                          }}
                          className="min-h-[36px] px-3 rounded-lg bg-white/10 text-slate-200 hover:bg-white/20 text-xs font-semibold"
                        >
                          Load into Manual Form
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* METHOD A: MANUAL CHAMPIONS ENTRY */}
            <form onSubmit={handleSaveChampion} className="lg:col-span-6 dcpl-surface rounded-2xl p-5 space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="font-display text-2xl font-bold text-white uppercase">
                    {editingChampId ? 'Edit Season Champion' : 'Method A: Manual Champions Entry'}
                  </h3>
                  <p className="text-xs text-slate-400">
                    Permanent historical record. Automatically increments Championships Won on each champion player&apos;s career profile.
                  </p>
                </div>
                {editingChampId && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingChampId(null);
                      setChRunnerUp('');
                      setChNotes('');
                    }}
                    className="text-xs text-slate-300 hover:text-white underline shrink-0"
                  >
                    Cancel Edit
                  </button>
                )}
              </div>

              {duplicateManualChampion && (
                <div className="rounded-xl bg-amber-500/15 border border-amber-400/35 px-3.5 py-2.5 text-xs text-amber-200 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    A champion record already exists for this season &amp; competition (
                    <strong>{duplicateManualChampion.championTeamName}</strong>). Saving will update that existing champion record instead of creating a duplicate.
                  </span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label htmlFor="ch-season" className="block text-xs text-slate-300 mb-1">Season</label>
                  <select
                    id="ch-season"
                    value={chSeasonId}
                    onChange={(e) => setChSeasonId(e.target.value)}
                    className="w-full min-h-[42px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white"
                  >
                    {realSeasons.map((s) => (
                      <option key={s.id} value={s.id}>{s.name} ({s.year})</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="ch-comp" className="block text-xs text-slate-300 mb-1">Competition</label>
                  <select
                    id="ch-comp"
                    value={chCompetition}
                    onChange={(e) => setChCompetition(e.target.value as 'normal' | 'duo')}
                    className="w-full min-h-[42px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white"
                  >
                    <option value="normal">Normal DCPL</option>
                    <option value="duo">Duo Championship</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="ch-year" className="block text-xs text-slate-300 mb-1">Championship Year</label>
                  <input
                    id="ch-year"
                    type="number"
                    min={2000}
                    max={2100}
                    required
                    value={chYear}
                    onChange={(e) => setChYear(e.target.value)}
                    className="w-full min-h-[42px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white font-mono-num"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="ch-team" className="block text-xs text-slate-300 mb-1">Champion Team</label>
                <select
                  id="ch-team"
                  value={chTeamId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setChTeamId(nextId);
                    const found = chTeamOptions.find((t) => t.id === nextId);
                    if (found) setChPlayersText(found.players.join(', '));
                  }}
                  className="w-full min-h-[42px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white"
                >
                  {chTeamOptions.length === 0 ? (
                    <option value="">No teams found in this season</option>
                  ) : (
                    chTeamOptions.map((t) => (
                      <option key={t.id} value={t.id}>{t.name}</option>
                    ))
                  )}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="ch-players" className="block text-xs text-slate-300 mb-1">Champion Player(s) (comma-separated)</label>
                  <input
                    id="ch-players"
                    type="text"
                    value={chPlayersText}
                    onChange={(e) => setChPlayersText(e.target.value)}
                    placeholder="e.g. Krypton"
                    className="w-full min-h-[42px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white"
                  />
                </div>
                <div>
                  <label htmlFor="ch-runner" className="block text-xs text-slate-300 mb-1">Runner-Up Team (Optional)</label>
                  <input
                    id="ch-runner"
                    type="text"
                    value={chRunnerUp}
                    onChange={(e) => setChRunnerUp(e.target.value)}
                    placeholder="e.g. ZOTSAI Strikers"
                    className="w-full min-h-[42px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="ch-notes" className="block text-xs text-slate-300 mb-1">Championship Notes (Optional)</label>
                <textarea
                  id="ch-notes"
                  rows={2}
                  maxLength={400}
                  value={chNotes}
                  onChange={(e) => setChNotes(e.target.value)}
                  placeholder="Final match highlights or title notes..."
                  className="w-full rounded-xl bg-[#070B18] border border-white/15 p-3 text-sm text-white"
                />
              </div>

              <div className="flex flex-wrap gap-4 text-sm text-slate-200">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={chConfirmed} onChange={(e) => setChConfirmed(e.target.checked)} className="w-4 h-4 accent-sky-500" />
                  <span>Confirmed Official Result</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={chPublished} onChange={(e) => setChPublished(e.target.checked)} className="w-4 h-4 accent-sky-500" />
                  <span>Published Publicly</span>
                </label>
              </div>

              <button
                type="submit"
                disabled={busy || !isOnline || chTeamOptions.length === 0}
                className="w-full min-h-[44px] rounded-xl bg-amber-500 text-slate-950 font-semibold text-sm hover:bg-amber-400 disabled:opacity-50 inline-flex items-center justify-center gap-2"
              >
                <Crown className="w-4 h-4" />
                {busy ? 'Saving...' : editingChampId || duplicateManualChampion ? 'Update DCPL Champion Record' : 'Save DCPL Champion Record'}
              </button>
            </form>

            <div className="lg:col-span-6 dcpl-surface rounded-2xl p-5 space-y-3">
              <h3 className="font-display text-2xl font-bold text-white uppercase">
                Archived Champions ({realChampions.length})
              </h3>
              {realChampions.length === 0 ? (
                <p className="text-sm text-slate-400 py-6">No champion records saved in Firestore yet.</p>
              ) : (
                <div className="divide-y divide-white/10">
                  {realChampions.map((ch) => (
                    <div key={ch.id} className="py-3 flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-semibold text-white">
                          Season {ch.seasonNumber} – {ch.championTeamName}
                        </p>
                        <p className="text-xs text-slate-400">
                          {ch.seasonName} ({ch.year}) · {ch.competition === 'duo' ? 'Duo' : 'Normal DCPL'} ·{' '}
                          {ch.published ? 'Published' : 'Draft'}
                        </p>
                        {ch.championPlayers.length > 0 && (
                          <p className="text-xs text-sky-300 mt-0.5">{ch.championPlayers.join(', ')}</p>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingChampId(ch.id);
                            setChSeasonId(ch.seasonId);
                            setChCompetition(ch.competition);
                            setChYear(String(ch.year));
                            setChTeamId(ch.championTeamId);
                            setChPlayersText(ch.championPlayers.join(', '));
                            setChRunnerUp(ch.runnerUpTeamName || '');
                            setChNotes(ch.notes || '');
                            setChConfirmed(ch.confirmed);
                            setChPublished(ch.published);
                          }}
                          className="min-h-[34px] px-2.5 rounded-lg bg-white/10 text-slate-200 hover:bg-white/20 text-xs"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setPendingDeleteItem({
                              kind: 'champion',
                              id: ch.id,
                              label: `Champion record Season ${ch.seasonNumber} — ${ch.championTeamName}`,
                            })
                          }
                          aria-label={`Delete champion ${ch.championTeamName}`}
                          className="min-h-[34px] px-2.5 rounded-lg bg-rose-500/15 text-rose-200 hover:bg-rose-500/25"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL 1: PLAYER STATUS / RETIREMENT / LEFT DCPL */}
      {statusModalProfile && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Update Player Status"
        >
          <div className="w-full max-w-lg dcpl-surface-solid rounded-2xl p-6 space-y-4 border border-sky-400/35 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-2xl font-bold text-white uppercase">
                {statusModalMode === 'retire'
                  ? `Retire ${statusModalProfile.name}`
                  : statusModalMode === 'left'
                    ? `Mark ${statusModalProfile.name} as Left DCPL`
                    : statusModalMode === 'inactive'
                      ? `Mark ${statusModalProfile.name} Inactive`
                      : statusModalMode === 'reactivate'
                        ? `Reactivate ${statusModalProfile.name}`
                        : `Player Status & History · ${statusModalProfile.name}`}
              </h3>
              <button
                type="button"
                onClick={() => setStatusModalProfile(null)}
                aria-label="Close status modal"
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="rounded-xl bg-emerald-500/10 border border-emerald-400/30 p-3.5 text-xs text-emerald-100 space-y-1">
              <p className="font-semibold text-emerald-200">Historical Data Protection Guarantee:</p>
              <p>• 100% of career runs, wickets, matches, rankings, awards, and championships remain intact.</p>
              <p>• Historical match scorecards, team points tables, and other players&apos; statistics are never altered.</p>
              <p>• Non-Active players are automatically excluded from new match &amp; scorecard selection by default.</p>
            </div>

            <div>
              <label htmlFor="modal-player-status" className="block text-xs text-slate-300 mb-1">
                New Player Status
              </label>
              <select
                id="modal-player-status"
                value={statusModalTarget}
                onChange={(e) => setStatusModalTarget(e.target.value as PlayerStatus)}
                className="w-full min-h-[42px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white"
              >
                {PLAYER_STATUS_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>{opt}</option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="modal-status-reason" className="block text-xs text-slate-300 mb-1">
                Reason / Note (Optional)
              </label>
              <input
                id="modal-status-reason"
                type="text"
                maxLength={240}
                value={statusModalReason}
                onChange={(e) => setStatusModalReason(e.target.value)}
                placeholder={
                  statusModalTarget === 'Retired'
                    ? 'e.g. Retired after an iconic DCPL career'
                    : statusModalTarget === 'Left DCPL'
                      ? 'e.g. Left league after Season 2'
                      : 'Optional note recorded in status history'
                }
                className="w-full min-h-[42px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white"
              />
            </div>

            {statusModalProfile.statusHistory.length > 0 && (
              <div className="space-y-1.5 pt-1">
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Recorded Status History
                </p>
                <div className="divide-y divide-white/10 rounded-xl bg-[#070B18] border border-white/10 px-3 max-h-36 overflow-y-auto">
                  {statusModalProfile.statusHistory.map((h, i) => (
                    <div key={`${h.changedAt}_${i}`} className="py-2 text-xs flex items-center justify-between gap-2">
                      <div>
                        <span className="font-semibold text-white">{h.status}</span>
                        {h.reason && <span className="text-slate-400"> — {h.reason}</span>}
                      </div>
                      <span className="font-mono-num text-[11px] text-slate-400 shrink-0">
                        {h.changedAt.slice(0, 10)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setStatusModalProfile(null)}
                className="min-h-[42px] px-4 rounded-xl bg-white/10 text-white text-sm font-semibold hover:bg-white/15"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleConfirmLifecycleStatus}
                className="min-h-[42px] px-5 rounded-xl bg-sky-500 text-slate-950 text-sm font-semibold hover:bg-sky-400 disabled:opacity-50"
              >
                {busy ? 'Saving...' : `Confirm Status: ${statusModalTarget}`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 2: ADVANCED — REMOVE PLAYER PERFORMANCES ONLY */}
      {perfRemovalProfile && perfRemovalPlan && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Remove Player Performances Only"
        >
          <div className="w-full max-w-lg dcpl-surface-solid rounded-2xl p-6 space-y-4 border border-rose-500/35 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldAlert className="w-5 h-5 text-rose-400" />
                <h3 className="font-display text-2xl font-bold text-white uppercase">
                  Remove Performances Only · {perfRemovalProfile.name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPerfRemovalProfile(null)}
                aria-label="Close performance removal modal"
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="rounded-xl bg-emerald-500/10 border border-emerald-400/30 p-3.5 text-xs text-emerald-100 space-y-1">
              <p className="font-semibold text-emerald-200">Strictly Isolated Deletion:</p>
              <p>• Match results &amp; innings totals are NOT altered.</p>
              <p>• Team Points Tables &amp; Net Run Rate are NOT altered.</p>
              <p>• Other players&apos; statistics are NOT altered.</p>
            </div>

            {perfRemovalPlan.performancesToDelete.length === 0 ? (
              <p className="text-sm text-slate-300 py-2">
                No individual performance scorecards are stored for {perfRemovalProfile.name} in Firestore.
              </p>
            ) : (
              <>
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold text-rose-200">
                    {perfRemovalPlan.performancesToDelete.length} scorecard(s) across{' '}
                    {perfRemovalPlan.affectedMatches.length} match(es) will be permanently deleted:
                  </p>
                  <div className="divide-y divide-white/10 rounded-xl bg-[#070B18] border border-white/10 px-3 max-h-44 overflow-y-auto">
                    {perfRemovalPlan.affectedMatches.map((am) => (
                      <div key={`${am.matchId}_${am.runs}_${am.wickets}`} className="py-2 text-xs">
                        <p className="text-white font-semibold">
                          Match {am.matchNumber ? `#${am.matchNumber}` : am.matchId} · {am.runs} runs · {am.wickets} wkts
                        </p>
                        <p className="text-slate-400">{am.resultSummary}</p>
                      </div>
                    ))}
                  </div>
                </div>

                <label className="flex items-start gap-2 text-xs text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={perfRemovalConfirm}
                    onChange={(e) => setPerfRemovalConfirm(e.target.checked)}
                    className="w-4 h-4 mt-0.5 accent-rose-500"
                  />
                  <span>
                    I confirm permanently deleting ONLY {perfRemovalProfile.name}&apos;s{' '}
                    {perfRemovalPlan.performancesToDelete.length} performance scorecard(s) from Firestore.
                  </span>
                </label>
              </>
            )}

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setPerfRemovalProfile(null)}
                className="min-h-[42px] px-4 rounded-xl bg-white/10 text-white text-sm font-semibold hover:bg-white/15"
              >
                Cancel
              </button>
              {perfRemovalPlan.performancesToDelete.length > 0 && (
                <button
                  type="button"
                  disabled={busy || !perfRemovalConfirm}
                  onClick={handleConfirmRemovePerformancesOnly}
                  className="min-h-[42px] px-5 rounded-xl bg-rose-600 text-white text-sm font-semibold hover:bg-rose-500 disabled:opacity-40"
                >
                  {busy ? 'Deleting...' : 'Delete Player Performances Only'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL 3: CONFIRM AUTO-DETECTED CHAMPION */}
      {pendingAutoChampion && pendingAutoChampion.candidate && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm Auto-Detected Champion"
        >
          <div className="w-full max-w-md dcpl-surface-solid rounded-2xl p-6 space-y-4 border border-amber-400/40">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Crown className="w-5 h-5 text-amber-400" />
                <h3 className="font-display text-2xl font-bold text-white uppercase">
                  Confirm Season Champion
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPendingAutoChampion(null)}
                aria-label="Close champion confirmation"
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="rounded-xl bg-[#070B18] border border-white/10 p-4 space-y-1.5 text-sm">
              <p className="text-xs uppercase tracking-wider text-sky-400 font-semibold">
                {pendingAutoChampion.seasonName} ({pendingAutoChampion.year}) ·{' '}
                {pendingAutoChampion.competition === 'duo' ? 'Duo Championship' : 'Normal DCPL'}
              </p>
              <p className="font-display text-2xl font-extrabold text-amber-300">
                {pendingAutoChampion.candidate.championTeamName}
              </p>
              <p className="text-xs text-slate-300">
                Players: {pendingAutoChampion.candidate.championPlayers.join(', ') || '—'}
              </p>
              {pendingAutoChampion.candidate.runnerUpTeamName && (
                <p className="text-xs text-slate-400">
                  Runner-Up: {pendingAutoChampion.candidate.runnerUpTeamName}
                </p>
              )}
              <p className="text-xs text-slate-400 pt-1">{pendingAutoChampion.reason}</p>
            </div>

            {pendingAutoChampion.alreadyExists && (
              <p className="text-xs text-amber-200">
                A champion record already exists for this season and competition. Confirming will update it cleanly without creating a duplicate.
              </p>
            )}

            <div className="flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setPendingAutoChampion(null)}
                className="min-h-[42px] px-4 rounded-xl bg-white/10 text-white text-sm font-semibold hover:bg-white/15"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleConfirmAutoChampion}
                className="min-h-[42px] px-5 rounded-xl bg-amber-500 text-slate-950 text-sm font-semibold hover:bg-amber-400 disabled:opacity-50"
              >
                {busy ? 'Saving...' : 'Confirm & Save Champion'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 4: TWO-OPTION PERMANENT PLAYER DELETION */}
      {deleteModalProfile && deletePlayerImpact && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Permanent Player Deletion"
        >
          <div className="w-full max-w-lg dcpl-surface-solid rounded-2xl p-6 space-y-4 border border-rose-500/45 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0" />
                <h3 className="font-display text-2xl font-bold text-white uppercase">
                  Delete Player · {deleteModalProfile.name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setDeleteModalProfile(null)}
                aria-label="Close delete player modal"
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="rounded-xl bg-amber-500/10 border border-amber-400/35 p-3.5 text-xs text-amber-100 space-y-1">
              <p className="font-semibold text-amber-200">Warning — Permanent Action:</p>
              <p>
                Choose carefully how to remove <strong>{deleteModalProfile.name}</strong>. Unrelated players, team records, matches, points tables, and champions are strictly preserved under both options.
              </p>
            </div>

            <div className="space-y-2.5">
              <label
                className={`block rounded-xl p-3.5 border cursor-pointer transition-colors ${
                  deleteModalMode === 'profile_only'
                    ? 'bg-sky-500/15 border-sky-400/50'
                    : 'bg-[#070B18] border-white/10 hover:border-white/25'
                }`}
              >
                <div className="flex items-start gap-2.5">
                  <input
                    type="radio"
                    name="player-delete-mode"
                    checked={deleteModalMode === 'profile_only'}
                    onChange={() => setDeleteModalMode('profile_only')}
                    className="mt-1 accent-sky-500"
                  />
                  <div className="text-xs space-y-0.5">
                    <p className="font-semibold text-white text-sm">
                      Option 1: Remove player profile only
                    </p>
                    <p className="text-slate-300">
                      Deletes {deletePlayerImpact.playerDocs.length} player profile document(s). Preserves all scorecards ({deletePlayerImpact.linkedPerformances.length}), manual stats ({deletePlayerImpact.linkedManualStats.length}), and awards ({deletePlayerImpact.linkedAwards.length}).
                    </p>
                  </div>
                </div>
              </label>

              <label
                className={`block rounded-xl p-3.5 border cursor-pointer transition-colors ${
                  deleteModalMode === 'profile_and_history'
                    ? 'bg-rose-500/15 border-rose-400/55'
                    : 'bg-[#070B18] border-white/10 hover:border-white/25'
                }`}
              >
                <div className="flex items-start gap-2.5">
                  <input
                    type="radio"
                    name="player-delete-mode"
                    checked={deleteModalMode === 'profile_and_history'}
                    onChange={() => setDeleteModalMode('profile_and_history')}
                    className="mt-1 accent-rose-500"
                  />
                  <div className="text-xs space-y-0.5">
                    <p className="font-semibold text-rose-200 text-sm">
                      Option 2: Permanently delete player &amp; their linked statistics/history
                    </p>
                    <p className="text-slate-300">
                      Permanently removes {deletePlayerImpact.playerDocs.length} profile doc(s), {deletePlayerImpact.linkedPerformances.length} scorecard(s), {deletePlayerImpact.linkedManualStats.length} manual stat entry(ies), and {deletePlayerImpact.linkedAwards.length} season award(s) belonging ONLY to {deleteModalProfile.name}.
                    </p>
                  </div>
                </div>
              </label>
            </div>

            {(deletePlayerImpact.linkedDemoTeams.length > 0 ||
              deletePlayerImpact.linkedDemoDuoTeams.length > 0 ||
              deletePlayerImpact.linkedRealTeams.length > 0) && (
              <label className="flex items-start gap-2.5 rounded-xl bg-amber-500/10 border border-amber-400/35 p-3 text-xs text-amber-100 cursor-pointer">
                <input
                  type="checkbox"
                  checked={deleteUnlinkTeams}
                  onChange={(e) => setDeleteUnlinkTeams(e.target.checked)}
                  className="w-4 h-4 mt-0.5 accent-amber-500 shrink-0"
                />
                <div className="space-y-1">
                  <p className="font-semibold text-amber-200">
                    Also remove/unlink team references so {deleteModalProfile.name} completely disappears
                  </p>
                  {deletePlayerImpact.linkedDemoTeams.length > 0 && (
                    <p>
                      • Delete {deletePlayerImpact.linkedDemoTeams.length} linked demo team(s) (
                      {deletePlayerImpact.linkedDemoTeams.map((t) => t.name).join(', ')})
                      {deletePlayerImpact.linkedDemoMatches.length > 0
                        ? ` & ${deletePlayerImpact.linkedDemoMatches.length} demo match(es)`
                        : ''}
                    </p>
                  )}
                  {deletePlayerImpact.linkedDemoDuoTeams.length > 0 && (
                    <p>
                      • Delete {deletePlayerImpact.linkedDemoDuoTeams.length} linked demo Duo team(s) (
                      {deletePlayerImpact.linkedDemoDuoTeams.map((dt) => dt.name).join(', ')})
                      {deletePlayerImpact.linkedDemoDuoMatches.length > 0
                        ? ` & ${deletePlayerImpact.linkedDemoDuoMatches.length} demo Duo match(es)`
                        : ''}
                    </p>
                  )}
                  {deletePlayerImpact.linkedRealTeams.length > 0 && (
                    <p>
                      • Clear captain name on {deletePlayerImpact.linkedRealTeams.length} real team(s) (
                      {deletePlayerImpact.linkedRealTeams.map((t) => t.name).join(', ')}) — real teams, matches &amp; points tables stay preserved
                    </p>
                  )}
                </div>
              </label>
            )}

            {deletePlayerImpact.linkedRealDuoTeams.length > 0 && (
              <p className="text-xs text-sky-200 bg-sky-500/10 border border-sky-400/25 rounded-xl p-3">
                Note: {deleteModalProfile.name} is also listed on {deletePlayerImpact.linkedRealDuoTeams.length} real Duo Team(s) (
                {deletePlayerImpact.linkedRealDuoTeams.map((dt) => dt.name).join(', ')}). Real Duo Teams are preserved automatically; edit or delete them in the Duo Championship tab if desired.
              </p>
            )}

            <label className="flex items-start gap-2 text-xs text-slate-200 cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={deleteModalConfirm}
                onChange={(e) => setDeleteModalConfirm(e.target.checked)}
                className="w-4 h-4 mt-0.5 accent-rose-500"
              />
              <span>
                I understand this action is permanent and confirm executing{' '}
                <strong>
                  {deleteModalMode === 'profile_only'
                    ? 'Option 1 (Remove player profile only)'
                    : 'Option 2 (Permanently delete player & linked statistics/history)'}
                </strong>{' '}
                for {deleteModalProfile.name}.
              </span>
            </label>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setDeleteModalProfile(null)}
                className="min-h-[42px] px-4 rounded-xl bg-white/10 text-white text-sm font-semibold hover:bg-white/15"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy || !deleteModalConfirm}
                onClick={handleConfirmPermanentPlayerDelete}
                className="min-h-[42px] px-5 rounded-xl bg-rose-600 text-white text-sm font-semibold hover:bg-rose-500 disabled:opacity-40"
              >
                {busy ? 'Deleting...' : 'Confirm Permanent Deletion'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 5: CONFIRM DELETE SCORECARD / AWARD / CHAMPION */}
      {pendingDeleteItem && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm Permanent Deletion"
        >
          <div className="w-full max-w-md dcpl-surface-solid rounded-2xl p-6 space-y-4 border border-rose-500/35">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-5 h-5 text-rose-400" />
                <h3 className="font-display text-2xl font-bold text-white uppercase">Confirm Deletion</h3>
              </div>
              <button
                type="button"
                onClick={() => setPendingDeleteItem(null)}
                aria-label="Close confirmation"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-sm text-slate-200">
              Are you sure you want to permanently delete <strong>{pendingDeleteItem.label}</strong>? You can restore most recent changes from <em>Delete &amp; Recent Updates</em>.
            </p>
            <div className="flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setPendingDeleteItem(null)}
                className="min-h-[42px] px-4 rounded-xl bg-white/10 text-white text-sm font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleConfirmItemDelete}
                className="min-h-[42px] px-5 rounded-xl bg-rose-600 text-white text-sm font-semibold hover:bg-rose-500 disabled:opacity-50"
              >
                {busy ? 'Deleting...' : 'Delete Permanently'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
