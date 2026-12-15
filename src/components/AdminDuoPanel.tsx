import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Edit3,
  Plus,
  Trash2,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import type {
  DuoMatch,
  DuoPlayerSlot,
  DuoTeam,
  MatchStage,
  NotificationType,
} from '../types/cricket';
import {
  computeSimplifiedMatchOutcome,
  getDuoInningsForTeam,
  validateDuoMatch,
  validateDuoTeamRegistration,
  validateMatchResult,
} from '../utils/cricketEngine';
import {
  broadcastTournamentNotification,
  deleteDuoMatchAndRecalculateStandings,
  deleteDuoTeamFromFirestore,
  sanitizeId,
  saveDuoMatchAndRecalculateStandings,
  saveDuoTeamToFirestore,
} from '../lib/dcplService';

interface AdminDuoPanelProps {
  selectedSeasonId: string;
  duoTeams: DuoTeam[];
  duoMatches: DuoMatch[];
  isOnline: boolean;
  busy: boolean;
  onRunAction: (label: string, fn: () => Promise<void>) => Promise<void>;
  onError: (msg: string) => void;
  onRefreshReference: () => Promise<void>;
}

export const AdminDuoPanel: React.FC<AdminDuoPanelProps> = ({
  selectedSeasonId,
  duoTeams,
  duoMatches,
  isOnline,
  busy,
  onRunAction,
  onError,
  onRefreshReference,
}) => {
  const [subTab, setSubTab] = useState<'teams' | 'matches'>('teams');

  const seasonDuoTeams = useMemo(
    () => duoTeams.filter((t) => t.seasonId === selectedSeasonId),
    [duoTeams, selectedSeasonId],
  );
  const seasonDuoMatches = useMemo(
    () =>
      duoMatches
        .filter((m) => m.seasonId === selectedSeasonId)
        .sort((a, b) => a.matchNumber - b.matchNumber),
    [duoMatches, selectedSeasonId],
  );

  // Duo Team registration/edit form (1 combined team = 2 individual players)
  const [editingDuoTeamId, setEditingDuoTeamId] = useState<string | null>(null);
  const [duoName, setDuoName] = useState('');
  const [duoShort, setDuoShort] = useState('');
  const [player1Name, setPlayer1Name] = useState('');
  const [player2Name, setPlayer2Name] = useState('');
  const [duoColor, setDuoColor] = useState('#F59E0B');
  const [duoGround, setDuoGround] = useState('DCPL Central Arena');

  // Schedule new separate Duo match
  const [newTeamAId, setNewTeamAId] = useState(seasonDuoTeams[0]?.id || '');
  const [newTeamBId, setNewTeamBId] = useState(seasonDuoTeams[1]?.id || '');
  const [newTeamASlot, setNewTeamASlot] = useState<DuoPlayerSlot>(1);
  const [newTeamBSlot, setNewTeamBSlot] = useState<DuoPlayerSlot>(1);
  const [newStage, setNewStage] = useState<MatchStage>('league');
  const [newOversLimit, setNewOversLimit] = useState('10');
  const [newVenue, setNewVenue] = useState('DCPL Central Arena');
  const [newScheduledAt, setNewScheduledAt] = useState('2026-04-22T18:30');

  useEffect(() => {
    if (seasonDuoTeams.length > 0 && !seasonDuoTeams.some((t) => t.id === newTeamAId)) {
      setNewTeamAId(seasonDuoTeams[0]?.id || '');
    }
    if (seasonDuoTeams.length > 1 && !seasonDuoTeams.some((t) => t.id === newTeamBId)) {
      setNewTeamBId(seasonDuoTeams[1]?.id || '');
    }
  }, [selectedSeasonId, seasonDuoTeams.length]);

  // Simplified Score Entry for selected Duo match
  const [activeDuoMatchId, setActiveDuoMatchId] = useState<string>(seasonDuoMatches[0]?.id || '');
  const activeDuoMatch =
    seasonDuoMatches.find((m) => m.id === activeDuoMatchId) || seasonDuoMatches[0];

  const [teamARuns, setTeamARuns] = useState('0');
  const [teamAWickets, setTeamAWickets] = useState('0');
  const [teamAOvers, setTeamAOvers] = useState('10.0');

  const [teamBRuns, setTeamBRuns] = useState('0');
  const [teamBWickets, setTeamBWickets] = useState('0');
  const [teamBOvers, setTeamBOvers] = useState('10.0');

  const [matchStatus, setMatchStatus] = useState<'scheduled' | 'completed' | 'cancelled'>('completed');
  const [resultType, setResultType] = useState<'win' | 'tie' | 'no_result'>('win');
  const [winnerTeamId, setWinnerTeamId] = useState('');
  const [resultSummary, setResultSummary] = useState('');
  const [editVenue, setEditVenue] = useState('');
  const [editScheduledAt, setEditScheduledAt] = useState('');
  const [editStage, setEditStage] = useState<MatchStage>('league');
  const [editOversLimit, setEditOversLimit] = useState('10');

  const [pendingDeleteDuoTeam, setPendingDeleteDuoTeam] = useState<DuoTeam | null>(null);
  const [pendingDeleteDuoMatch, setPendingDeleteDuoMatch] = useState<DuoMatch | null>(null);

  useEffect(() => {
    if (!activeDuoMatch) return;
    const innA = getDuoInningsForTeam(activeDuoMatch, activeDuoMatch.duoTeamAId);
    const innB = getDuoInningsForTeam(activeDuoMatch, activeDuoMatch.duoTeamBId);
    setTeamARuns(String(innA?.runs ?? 0));
    setTeamAWickets(String(innA?.wickets ?? 0));
    setTeamAOvers(String(innA?.overs ?? activeDuoMatch.oversLimit ?? 10));

    setTeamBRuns(String(innB?.runs ?? 0));
    setTeamBWickets(String(innB?.wickets ?? 0));
    setTeamBOvers(String(innB?.overs ?? activeDuoMatch.oversLimit ?? 10));

    setMatchStatus(activeDuoMatch.status);
    setWinnerTeamId(activeDuoMatch.winnerTeamId || '');
    const lowerSummary = (activeDuoMatch.resultSummary || '').toLowerCase();
    setResultType(
      activeDuoMatch.winnerTeamId
        ? 'win'
        : lowerSummary.includes('no result')
          ? 'no_result'
          : lowerSummary.includes('tie')
            ? 'tie'
            : 'win',
    );
    setResultSummary(activeDuoMatch.resultSummary || '');
    setEditVenue(activeDuoMatch.venue || 'DCPL Central Arena');
    setEditStage(activeDuoMatch.stage || 'league');
    setEditOversLimit(String(activeDuoMatch.oversLimit || 10));
    try {
      const dt = new Date(activeDuoMatch.scheduledAt);
      setEditScheduledAt(Number.isFinite(dt.getTime()) ? dt.toISOString().slice(0, 16) : '');
    } catch {
      setEditScheduledAt('');
    }
  }, [activeDuoMatch?.id, activeDuoMatch?.lastUpdatedAt]);

  useEffect(() => {
    if (!activeDuoMatch || matchStatus !== 'completed') return;
    const rA = Number(teamARuns);
    const rB = Number(teamBRuns);
    if (!Number.isFinite(rA) || !Number.isFinite(rB)) return;
    if (rA > rB && winnerTeamId !== activeDuoMatch.duoTeamAId) {
      setWinnerTeamId(activeDuoMatch.duoTeamAId);
    } else if (rB > rA && winnerTeamId !== activeDuoMatch.duoTeamBId) {
      setWinnerTeamId(activeDuoMatch.duoTeamBId);
    }
  }, [teamARuns, teamBRuns, matchStatus, activeDuoMatch?.id]);

  const leagueMatchCountByDuoTeam = useMemo(() => {
    const counts = new Map<string, number>();
    for (const m of seasonDuoMatches) {
      if (m.stage !== 'league' || m.status === 'cancelled') continue;
      counts.set(m.duoTeamAId, (counts.get(m.duoTeamAId) || 0) + 1);
      counts.set(m.duoTeamBId, (counts.get(m.duoTeamBId) || 0) + 1);
    }
    return counts;
  }, [seasonDuoMatches]);

  const handleEditDuoTeam = (team: DuoTeam) => {
    setEditingDuoTeamId(team.id);
    setDuoName(team.name);
    setDuoShort(team.shortName);
    setPlayer1Name(team.player1Name);
    setPlayer2Name(team.player2Name);
    setDuoColor(team.primaryColor || '#F59E0B');
    setDuoGround(team.homeGround || 'DCPL Central Arena');
  };

  const resetDuoTeamForm = () => {
    setEditingDuoTeamId(null);
    setDuoName('');
    setDuoShort('');
    setPlayer1Name('');
    setPlayer2Name('');
    setDuoColor('#F59E0B');
    setDuoGround('DCPL Central Arena');
  };

  const selectedNewTeamA = seasonDuoTeams.find((t) => t.id === newTeamAId);
  const selectedNewTeamB = seasonDuoTeams.find((t) => t.id === newTeamBId);
  const activeDuoTeamA = activeDuoMatch
    ? duoTeams.find((t) => t.id === activeDuoMatch.duoTeamAId)
    : undefined;
  const activeDuoTeamB = activeDuoMatch
    ? duoTeams.find((t) => t.id === activeDuoMatch.duoTeamBId)
    : undefined;

  const handleSaveDuoScore = async () => {
    if (!activeDuoMatch) return;

    const rA = Number(teamARuns);
    const wA = Number(teamAWickets);
    const oA = Number(teamAOvers);
    const rB = Number(teamBRuns);
    const wB = Number(teamBWickets);
    const oB = Number(teamBOvers);

    const effectiveOversLimit = Math.max(1, Math.min(50, Number(editOversLimit) || activeDuoMatch.oversLimit || 10));
    const effectiveWinnerId =
      matchStatus === 'completed' && resultType === 'win' ? winnerTeamId : '';

    const scoreValidation = validateMatchResult({
      status: matchStatus,
      oversLimit: effectiveOversLimit,
      teamAId: activeDuoMatch.duoTeamAId,
      teamBId: activeDuoMatch.duoTeamBId,
      teamARuns: rA,
      teamAWickets: wA,
      teamAOvers: oA,
      teamBRuns: rB,
      teamBWickets: wB,
      teamBOvers: oB,
      winnerTeamId: effectiveWinnerId,
    });

    if (!scoreValidation.valid) {
      onError(scoreValidation.error || 'Invalid Duo match score values.');
      return;
    }

    const teamAName = activeDuoTeamA?.name || activeDuoMatch.duoTeamAId;
    const teamBName = activeDuoTeamB?.name || activeDuoMatch.duoTeamBId;

    const computed = computeSimplifiedMatchOutcome({
      status: matchStatus,
      matchNumber: activeDuoMatch.matchNumber,
      teamAId: activeDuoMatch.duoTeamAId,
      teamAName,
      teamARuns: rA,
      teamAWickets: wA,
      teamBId: activeDuoMatch.duoTeamBId,
      teamBName,
      teamBRuns: rB,
      teamBWickets: wB,
      selectedWinnerTeamId: effectiveWinnerId,
    });

    const autoSummaryByType =
      matchStatus === 'completed' && resultType === 'no_result'
        ? 'No Result'
        : matchStatus === 'completed' && resultType === 'tie'
          ? 'Match Tied'
          : computed.resultSummary;

    const finalSummary = resultSummary.trim() || autoSummaryByType;
    const finalWinner =
      matchStatus === 'completed' && resultType === 'win' ? computed.winnerTeamId : '';

    await onRunAction(
      `Saved Duo Match #${activeDuoMatch.matchNumber} (${matchStatus}) — Duo Points Table & Duo Statistics updated automatically.`,
      async () => {
        const updated: DuoMatch = {
          ...activeDuoMatch,
          stage: editStage,
          venue: editVenue.trim() || activeDuoMatch.venue,
          oversLimit: effectiveOversLimit,
          scheduledAt: editScheduledAt
            ? new Date(editScheduledAt).toISOString()
            : activeDuoMatch.scheduledAt,
          status: matchStatus,
          winnerTeamId: finalWinner,
          resultSummary: finalSummary,
          inningsA: {
            battingTeamId: activeDuoMatch.duoTeamAId,
            runs: rA,
            wickets: wA,
            overs: oA,
            allOut: wA >= 10,
          },
          inningsB: {
            battingTeamId: activeDuoMatch.duoTeamBId,
            runs: rB,
            wickets: wB,
            overs: oB,
            allOut: wB >= 10,
          },
        };

        await saveDuoMatchAndRecalculateStandings(updated, duoTeams, duoMatches, false);

        if (matchStatus === 'completed' || matchStatus === 'cancelled') {
          const notifType: NotificationType =
            matchStatus === 'completed' ? 'match_result' : 'cancellation';
          await broadcastTournamentNotification({
            type: notifType,
            title: `Duo Match #${activeDuoMatch.matchNumber}: ${activeDuoTeamA?.shortName || 'DA'} vs ${activeDuoTeamB?.shortName || 'DB'}`,
            body: finalSummary,
            targetPath: '/?view=duo',
            matchId: activeDuoMatch.id,
            seasonId: activeDuoMatch.seasonId,
            dedupeKey: `duo-match-${activeDuoMatch.id}-${matchStatus}-${Date.now()}`,
          });
        }
      },
    );
  };

  return (
    <div className="space-y-5">
      {/* Duo Championship Sub-Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Trophy className="w-5 h-5 text-amber-400" />
          <div>
            <h2 className="font-display text-2xl font-bold text-white">
              Duo Championship Management
            </h2>
            <p className="text-xs text-slate-400">
              1 Combined Duo Team = 2 Players · Each Duo Team plays 2 separate league matches · Separate Points Table & Statistics.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSubTab('teams')}
            className={`min-h-[40px] px-4 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors ${
              subTab === 'teams'
                ? 'bg-amber-500 text-slate-950'
                : 'bg-white/10 text-slate-200 hover:bg-white/15'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            Manage Duo Teams ({seasonDuoTeams.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('matches')}
            className={`min-h-[40px] px-4 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors ${
              subTab === 'matches'
                ? 'bg-amber-500 text-slate-950'
                : 'bg-white/10 text-slate-200 hover:bg-white/15'
            }`}
          >
            <ClipboardCheck className="w-3.5 h-3.5" />
            Duo Matches & Scores ({seasonDuoMatches.length})
          </button>
        </div>
      </div>

      {/* SUB-TAB 1: MANAGE DUO TEAMS (1 TEAM = 2 INDIVIDUAL PLAYERS) */}
      {subTab === 'teams' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="dcpl-surface rounded-2xl p-5 space-y-4">
            <div>
              <h3 className="font-display text-2xl font-bold text-white">
                {editingDuoTeamId ? 'Edit Duo Team' : 'Register Duo Team (2 Players = 1 Team)'}
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Both players are stored separately under ONE combined Duo Team ID — never registered as two separate teams.
              </p>
            </div>

            <div className="space-y-3">
              <div>
                <label htmlFor="duo-team-name" className="block text-xs text-slate-300 mb-1">
                  Duo Team Name
                </label>
                <input
                  id="duo-team-name"
                  type="text"
                  value={duoName}
                  onChange={(e) => setDuoName(e.target.value)}
                  placeholder="e.g. Team Thunder Duo"
                  className="w-full min-h-[44px] rounded-xl bg-[#070B18] border border-white/15 px-3.5 text-sm text-white"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="duo-player-1" className="block text-xs text-slate-300 mb-1">
                    Player 1 Name
                  </label>
                  <input
                    id="duo-player-1"
                    type="text"
                    value={player1Name}
                    onChange={(e) => setPlayer1Name(e.target.value)}
                    placeholder="e.g. Rahul"
                    className="w-full min-h-[44px] rounded-xl bg-[#070B18] border border-white/15 px-3.5 text-sm text-white"
                  />
                </div>
                <div>
                  <label htmlFor="duo-player-2" className="block text-xs text-slate-300 mb-1">
                    Player 2 Name
                  </label>
                  <input
                    id="duo-player-2"
                    type="text"
                    value={player2Name}
                    onChange={(e) => setPlayer2Name(e.target.value)}
                    placeholder="e.g. Charan"
                    className="w-full min-h-[44px] rounded-xl bg-[#070B18] border border-white/15 px-3.5 text-sm text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="duo-team-short" className="block text-xs text-slate-300 mb-1">
                    Short Code
                  </label>
                  <input
                    id="duo-team-short"
                    type="text"
                    value={duoShort}
                    onChange={(e) => setDuoShort(e.target.value)}
                    placeholder="e.g. THD"
                    maxLength={6}
                    className="w-full min-h-[44px] rounded-xl bg-[#070B18] border border-white/15 px-3.5 text-sm text-white uppercase"
                  />
                </div>
                <div>
                  <label htmlFor="duo-team-color" className="block text-xs text-slate-300 mb-1">
                    Team Color
                  </label>
                  <input
                    id="duo-team-color"
                    type="color"
                    value={duoColor}
                    onChange={(e) => setDuoColor(e.target.value)}
                    className="w-full h-11 rounded-xl bg-transparent border border-white/15 cursor-pointer"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="duo-team-ground" className="block text-xs text-slate-300 mb-1">
                  Home Ground
                </label>
                <input
                  id="duo-team-ground"
                  type="text"
                  value={duoGround}
                  onChange={(e) => setDuoGround(e.target.value)}
                  placeholder="DCPL Central Arena"
                  className="w-full min-h-[44px] rounded-xl bg-[#070B18] border border-white/15 px-3.5 text-sm text-white"
                />
              </div>

              <div className="flex gap-2.5">
                <button
                  type="button"
                  disabled={
                    busy ||
                    !duoName.trim() ||
                    !duoShort.trim() ||
                    !player1Name.trim() ||
                    !player2Name.trim()
                  }
                  onClick={() => {
                    const isNew = !editingDuoTeamId;
                    const existing = editingDuoTeamId
                      ? duoTeams.find((t) => t.id === editingDuoTeamId)
                      : undefined;
                    const targetSeasonId = existing?.seasonId || selectedSeasonId;

                    const check = validateDuoTeamRegistration(
                      {
                        name: duoName,
                        shortName: duoShort,
                        player1Name,
                        player2Name,
                        seasonId: targetSeasonId,
                        editingDuoTeamId,
                      },
                      duoTeams,
                    );
                    if (!check.valid) {
                      onError(check.error || 'Duo team registration validation failed.');
                      return;
                    }

                    const id =
                      editingDuoTeamId ||
                      sanitizeId(
                        `${targetSeasonId}_duo_${duoShort.trim().toLowerCase()}_${Date.now().toString(36)}`,
                      );

                    onRunAction(
                      isNew
                        ? `Registered Duo Team "${duoName.trim()}" (${player1Name.trim()} & ${player2Name.trim()}).`
                        : `Updated Duo Team "${duoName.trim()}".`,
                      async () => {
                        await saveDuoTeamToFirestore(
                          {
                            id,
                            seasonId: targetSeasonId,
                            name: duoName.trim(),
                            shortName: duoShort.trim().toUpperCase(),
                            primaryColor: duoColor,
                            player1Name: player1Name.trim(),
                            player2Name: player2Name.trim(),
                            homeGround: duoGround.trim(),
                            logoUrl: existing?.logoUrl || '',
                            isDemo: isNew ? false : existing?.isDemo,
                          },
                          isNew,
                        );
                        resetDuoTeamForm();
                        await onRefreshReference();
                      },
                    );
                  }}
                  className="flex-1 min-h-[44px] rounded-xl bg-amber-500 text-slate-950 font-semibold text-sm hover:bg-amber-400 disabled:opacity-50"
                >
                  {editingDuoTeamId ? 'Save Duo Team Changes' : 'Register Duo Team'}
                </button>
                {editingDuoTeamId && (
                  <button
                    type="button"
                    onClick={resetDuoTeamForm}
                    className="min-h-[44px] px-4 rounded-xl bg-white/10 text-white text-sm font-semibold hover:bg-white/15"
                  >
                    Cancel
                  </button>
                )}
              </div>
            </div>
          </section>

          <section className="dcpl-surface rounded-2xl p-5 space-y-4">
            <h3 className="font-display text-2xl font-bold text-white">
              Registered Duo Teams ({seasonDuoTeams.length})
            </h3>
            <div className="divide-y divide-white/10">
              {seasonDuoTeams.map((dt) => {
                const scheduledLeagueMatches = leagueMatchCountByDuoTeam.get(dt.id) || 0;
                return (
                  <div key={dt.id} className="py-3 flex items-center justify-between gap-3 text-sm">
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className="w-10 h-10 rounded-lg flex items-center justify-center font-display text-sm font-bold text-slate-950 shrink-0"
                        style={{ backgroundColor: dt.primaryColor }}
                      >
                        {dt.shortName}
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="text-white font-semibold truncate">{dt.name}</p>
                          <span
                            className={`text-[11px] font-mono-num px-2 py-0.5 rounded-md border ${
                              scheduledLeagueMatches >= 2
                                ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                                : 'bg-amber-500/15 border-amber-500/35 text-amber-300'
                            }`}
                          >
                            {scheduledLeagueMatches}/2 league matches
                          </span>
                        </div>
                        <p className="text-xs text-slate-400 truncate mt-0.5">
                          Player 1: <span className="text-slate-200">{dt.player1Name}</span> · Player 2:{' '}
                          <span className="text-slate-200">{dt.player2Name}</span>
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleEditDuoTeam(dt)}
                        aria-label={`Edit ${dt.name}`}
                        className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-amber-300 hover:bg-amber-500/15"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setPendingDeleteDuoTeam(dt)}
                        aria-label={`Delete ${dt.name}`}
                        className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-red-300 hover:bg-red-500/15"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
              {seasonDuoTeams.length === 0 && (
                <p className="text-xs text-slate-400 py-4">
                  No Duo teams registered for this season yet. Add at least two Duo teams to schedule matches.
                </p>
              )}
            </div>
          </section>
        </div>
      )}

      {/* SUB-TAB 2: DUO MATCHES & SIMPLIFIED SCORE ENTRY */}
      {subTab === 'matches' && (
        <div className="space-y-6">
          {/* Duo Match Simplified Score Entry */}
          <section className="dcpl-surface rounded-2xl p-5 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-2xl font-bold text-white">
                  Duo Match Result Entry & Editor
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Simplified scoring (runs, wickets, overs only — no extras or 4s/6s). Saving updates the Duo Points Table automatically.
                </p>
              </div>
              <select
                aria-label="Select Duo match to edit"
                value={activeDuoMatch?.id || ''}
                onChange={(e) => setActiveDuoMatchId(e.target.value)}
                className="min-h-[44px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white"
              >
                {seasonDuoMatches.map((m) => {
                  const a = duoTeams.find((t) => t.id === m.duoTeamAId)?.shortName || m.duoTeamAId;
                  const b = duoTeams.find((t) => t.id === m.duoTeamBId)?.shortName || m.duoTeamBId;
                  return (
                    <option key={m.id} value={m.id}>
                      Duo Match #{m.matchNumber}: {a} ({m.teamAPlayerName}) vs {b} ({m.teamBPlayerName}) [{m.status}]
                    </option>
                  );
                })}
              </select>
            </div>

            {activeDuoMatch ? (
              <div className="space-y-5">
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {/* Duo Team A Score Inputs */}
                  <div className="rounded-xl bg-white/[0.03] border border-white/10 p-4 space-y-3">
                    <div>
                      <p className="font-display text-xl font-bold text-white">
                        {activeDuoTeamA?.name || activeDuoMatch.duoTeamAId}
                      </p>
                      <p className="text-xs text-amber-300 mt-0.5">
                        Playing: Player {activeDuoMatch.teamAPlayerSlot} — {activeDuoMatch.teamAPlayerName}
                      </p>
                    </div>
                    <div className="grid grid-cols-3 gap-2.5">
                      <div>
                        <label htmlFor="duo-teamA-runs" className="block text-xs text-slate-400 mb-1">
                          Total Runs
                        </label>
                        <input
                          id="duo-teamA-runs"
                          type="number"
                          min={0}
                          max={999}
                          value={teamARuns}
                          onChange={(e) => setTeamARuns(e.target.value)}
                          className="w-full min-h-[42px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white font-mono-num"
                        />
                      </div>
                      <div>
                        <label htmlFor="duo-teamA-wkts" className="block text-xs text-slate-400 mb-1">
                          Wickets
                        </label>
                        <input
                          id="duo-teamA-wkts"
                          type="number"
                          min={0}
                          max={10}
                          value={teamAWickets}
                          onChange={(e) => setTeamAWickets(e.target.value)}
                          className="w-full min-h-[42px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white font-mono-num"
                        />
                      </div>
                      <div>
                        <label htmlFor="duo-teamA-overs" className="block text-xs text-slate-400 mb-1">
                          Overs
                        </label>
                        <input
                          id="duo-teamA-overs"
                          type="number"
                          step="0.1"
                          min={0}
                          max={activeDuoMatch.oversLimit || 10}
                          value={teamAOvers}
                          onChange={(e) => setTeamAOvers(e.target.value)}
                          className="w-full min-h-[42px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white font-mono-num"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Duo Team B Score Inputs */}
                  <div className="rounded-xl bg-white/[0.03] border border-white/10 p-4 space-y-3">
                    <div>
                      <p className="font-display text-xl font-bold text-white">
                        {activeDuoTeamB?.name || activeDuoMatch.duoTeamBId}
                      </p>
                      <p className="text-xs text-amber-300 mt-0.5">
                        Playing: Player {activeDuoMatch.teamBPlayerSlot} — {activeDuoMatch.teamBPlayerName}
                      </p>
                    </div>
                    <div className="grid grid-cols-3 gap-2.5">
                      <div>
                        <label htmlFor="duo-teamB-runs" className="block text-xs text-slate-400 mb-1">
                          Total Runs
                        </label>
                        <input
                          id="duo-teamB-runs"
                          type="number"
                          min={0}
                          max={999}
                          value={teamBRuns}
                          onChange={(e) => setTeamBRuns(e.target.value)}
                          className="w-full min-h-[42px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white font-mono-num"
                        />
                      </div>
                      <div>
                        <label htmlFor="duo-teamB-wkts" className="block text-xs text-slate-400 mb-1">
                          Wickets
                        </label>
                        <input
                          id="duo-teamB-wkts"
                          type="number"
                          min={0}
                          max={10}
                          value={teamBWickets}
                          onChange={(e) => setTeamBWickets(e.target.value)}
                          className="w-full min-h-[42px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white font-mono-num"
                        />
                      </div>
                      <div>
                        <label htmlFor="duo-teamB-overs" className="block text-xs text-slate-400 mb-1">
                          Overs
                        </label>
                        <input
                          id="duo-teamB-overs"
                          type="number"
                          step="0.1"
                          min={0}
                          max={activeDuoMatch.oversLimit || 10}
                          value={teamBOvers}
                          onChange={(e) => setTeamBOvers(e.target.value)}
                          className="w-full min-h-[42px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white font-mono-num"
                        />
                      </div>
                    </div>
                  </div>
                </div>

                {/* Auto-calculated Result Banner */}
                {matchStatus === 'completed' && (
                  <div className="rounded-xl bg-amber-500/10 border border-amber-500/25 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-slate-300">
                      Auto-calculated Result:{' '}
                      <strong className="text-amber-300">
                        {
                          computeSimplifiedMatchOutcome({
                            status: matchStatus,
                            matchNumber: activeDuoMatch.matchNumber,
                            teamAId: activeDuoMatch.duoTeamAId,
                            teamAName: activeDuoTeamA?.name || activeDuoMatch.duoTeamAId,
                            teamARuns: Number(teamARuns) || 0,
                            teamAWickets: Number(teamAWickets) || 0,
                            teamBId: activeDuoMatch.duoTeamBId,
                            teamBName: activeDuoTeamB?.name || activeDuoMatch.duoTeamBId,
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
                          matchNumber: activeDuoMatch.matchNumber,
                          teamAId: activeDuoMatch.duoTeamAId,
                          teamAName: activeDuoTeamA?.name || activeDuoMatch.duoTeamAId,
                          teamARuns: Number(teamARuns) || 0,
                          teamAWickets: Number(teamAWickets) || 0,
                          teamBId: activeDuoMatch.duoTeamBId,
                          teamBName: activeDuoTeamB?.name || activeDuoMatch.duoTeamBId,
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

                {/* Editable Duo Match Metadata */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div>
                    <label htmlFor="duo-edit-stage" className="block text-xs text-slate-400 mb-1">Stage</label>
                    <select id="duo-edit-stage" value={editStage} onChange={(e) => setEditStage(e.target.value as MatchStage)} className="w-full min-h-[42px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white">
                      <option value="league">League</option>
                      <option value="qualifier1">Qualifier 1</option>
                      <option value="eliminator">Eliminator</option>
                      <option value="qualifier2">Qualifier 2</option>
                      <option value="final">Duo Final</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="duo-edit-overs" className="block text-xs text-slate-400 mb-1">Overs Limit</label>
                    <input id="duo-edit-overs" type="number" min={1} max={50} value={editOversLimit} onChange={(e) => setEditOversLimit(e.target.value)} className="w-full min-h-[42px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white font-mono-num" />
                  </div>
                  <div>
                    <label htmlFor="duo-edit-venue" className="block text-xs text-slate-400 mb-1">Venue</label>
                    <input id="duo-edit-venue" type="text" value={editVenue} onChange={(e) => setEditVenue(e.target.value)} className="w-full min-h-[42px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white" />
                  </div>
                  <div>
                    <label htmlFor="duo-edit-date" className="block text-xs text-slate-400 mb-1">Date &amp; Time</label>
                    <input id="duo-edit-date" type="datetime-local" value={editScheduledAt} onChange={(e) => setEditScheduledAt(e.target.value)} className="w-full min-h-[42px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white" />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div>
                    <label htmlFor="duo-status-select" className="block text-xs text-slate-400 mb-1">
                      Match Status
                    </label>
                    <select
                      id="duo-status-select"
                      value={matchStatus}
                      onChange={(e) =>
                        setMatchStatus(e.target.value as 'scheduled' | 'completed' | 'cancelled')
                      }
                      className="w-full min-h-[44px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white"
                    >
                      <option value="completed">Completed</option>
                      <option value="scheduled">Scheduled (Upcoming)</option>
                      <option value="cancelled">Cancelled</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="duo-result-type" className="block text-xs text-slate-400 mb-1">
                      Result Type
                    </label>
                    <select
                      id="duo-result-type"
                      value={resultType}
                      disabled={matchStatus !== 'completed'}
                      onChange={(e) => {
                        const next = e.target.value as 'win' | 'tie' | 'no_result';
                        setResultType(next);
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
                    <label htmlFor="duo-winner-select" className="block text-xs text-slate-400 mb-1">
                      Winning Duo Team
                    </label>
                    <select
                      id="duo-winner-select"
                      value={winnerTeamId}
                      disabled={matchStatus !== 'completed' || resultType !== 'win'}
                      onChange={(e) => setWinnerTeamId(e.target.value)}
                      className="w-full min-h-[44px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white disabled:opacity-50"
                    >
                      <option value="">Auto-detect winner</option>
                      <option value={activeDuoMatch.duoTeamAId}>
                        {activeDuoTeamA?.name || activeDuoMatch.duoTeamAId}
                      </option>
                      <option value={activeDuoMatch.duoTeamBId}>
                        {activeDuoTeamB?.name || activeDuoMatch.duoTeamBId}
                      </option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="duo-summary-input" className="block text-xs text-slate-400 mb-1">
                      Match Result Summary
                    </label>
                    <input
                      id="duo-summary-input"
                      type="text"
                      value={resultSummary}
                      onChange={(e) => setResultSummary(e.target.value)}
                      placeholder="Auto-filled on save"
                      className="w-full min-h-[44px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white"
                    />
                  </div>
                </div>

                <div className="pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-3">
                  <button
                    type="button"
                    disabled={busy || !isOnline}
                    onClick={handleSaveDuoScore}
                    className="min-h-[44px] px-5 rounded-xl bg-amber-500 text-slate-950 font-semibold text-sm hover:bg-amber-400 disabled:opacity-50 flex items-center gap-2"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    Save Duo Match Result & Update Duo Table
                  </button>

                  <button
                    type="button"
                    disabled={busy || !isOnline}
                    onClick={() => setPendingDeleteDuoMatch(activeDuoMatch)}
                    className="min-h-[42px] px-4 rounded-xl bg-red-500/20 text-red-200 font-semibold text-xs hover:bg-red-500/30 flex items-center gap-1.5"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Delete Duo Match
                  </button>
                </div>
              </div>
            ) : (
              <p className="text-xs text-slate-400">
                No Duo matches scheduled for this season yet. Create one below.
              </p>
            )}
          </section>

          {/* Schedule New Separate Duo Match */}
          <section className="dcpl-surface rounded-2xl p-5 space-y-4">
            <div>
              <h3 className="font-display text-2xl font-bold text-white">
                Schedule Separate Duo Match
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Assign each Duo Team’s Player 1 or Player 2 to its separate fixture. League stage enforces a maximum of 2 separate matches per Duo Team.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label htmlFor="new-duo-teamA" className="block text-xs text-slate-400 mb-1">
                  Duo Team A
                </label>
                <select
                  id="new-duo-teamA"
                  value={newTeamAId}
                  onChange={(e) => setNewTeamAId(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white"
                >
                  {seasonDuoTeams.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({leagueMatchCountByDuoTeam.get(t.id) || 0}/2)
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="new-duo-slotA" className="block text-xs text-slate-400 mb-1">
                  Team A Active Player
                </label>
                <select
                  id="new-duo-slotA"
                  value={newTeamASlot}
                  onChange={(e) => setNewTeamASlot(Number(e.target.value) as DuoPlayerSlot)}
                  className="w-full min-h-[44px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white"
                >
                  <option value={1}>
                    Player 1: {selectedNewTeamA?.player1Name || 'Player 1'}
                  </option>
                  <option value={2}>
                    Player 2: {selectedNewTeamA?.player2Name || 'Player 2'}
                  </option>
                </select>
              </div>

              <div>
                <label htmlFor="new-duo-teamB" className="block text-xs text-slate-400 mb-1">
                  Duo Team B
                </label>
                <select
                  id="new-duo-teamB"
                  value={newTeamBId}
                  onChange={(e) => setNewTeamBId(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white"
                >
                  {seasonDuoTeams.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({leagueMatchCountByDuoTeam.get(t.id) || 0}/2)
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="new-duo-slotB" className="block text-xs text-slate-400 mb-1">
                  Team B Active Player
                </label>
                <select
                  id="new-duo-slotB"
                  value={newTeamBSlot}
                  onChange={(e) => setNewTeamBSlot(Number(e.target.value) as DuoPlayerSlot)}
                  className="w-full min-h-[44px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white"
                >
                  <option value={1}>
                    Player 1: {selectedNewTeamB?.player1Name || 'Player 1'}
                  </option>
                  <option value={2}>
                    Player 2: {selectedNewTeamB?.player2Name || 'Player 2'}
                  </option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label htmlFor="new-duo-stage" className="block text-xs text-slate-400 mb-1">
                  Stage
                </label>
                <select
                  id="new-duo-stage"
                  value={newStage}
                  onChange={(e) => setNewStage(e.target.value as MatchStage)}
                  className="w-full min-h-[44px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white"
                >
                  <option value="league">League (2 Matches / Duo Team)</option>
                  <option value="qualifier1">Qualifier 1</option>
                  <option value="eliminator">Eliminator</option>
                  <option value="qualifier2">Qualifier 2</option>
                  <option value="final">Duo Final</option>
                </select>
              </div>
              <div>
                <label htmlFor="new-duo-overs" className="block text-xs text-slate-400 mb-1">
                  Overs per Innings
                </label>
                <input
                  id="new-duo-overs"
                  type="number"
                  min={1}
                  max={50}
                  value={newOversLimit}
                  onChange={(e) => setNewOversLimit(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white font-mono-num"
                />
              </div>
              <div>
                <label htmlFor="new-duo-venue" className="block text-xs text-slate-400 mb-1">
                  Venue
                </label>
                <input
                  id="new-duo-venue"
                  type="text"
                  value={newVenue}
                  onChange={(e) => setNewVenue(e.target.value)}
                  placeholder="DCPL Central Arena"
                  className="w-full min-h-[44px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white"
                />
              </div>
              <div>
                <label htmlFor="new-duo-date" className="block text-xs text-slate-400 mb-1">
                  Date & Time
                </label>
                <input
                  id="new-duo-date"
                  type="datetime-local"
                  value={newScheduledAt}
                  onChange={(e) => setNewScheduledAt(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white"
                />
              </div>
            </div>

            <button
              type="button"
              disabled={busy || !isOnline || !newTeamAId || !newTeamBId || newTeamAId === newTeamBId}
              onClick={() => {
                const check = validateDuoMatch(
                  {
                    seasonId: selectedSeasonId,
                    duoTeamAId: newTeamAId,
                    duoTeamBId: newTeamBId,
                    teamAPlayerSlot: newTeamASlot,
                    teamBPlayerSlot: newTeamBSlot,
                    venue: newVenue,
                    scheduledAt: newScheduledAt,
                    stage: newStage,
                  },
                  duoTeams,
                  duoMatches,
                );
                if (!check.valid) {
                  onError(check.error || 'Invalid Duo match schedule.');
                  return;
                }
                const playerAName =
                  newTeamASlot === 1
                    ? selectedNewTeamA?.player1Name || 'Player 1'
                    : selectedNewTeamA?.player2Name || 'Player 2';
                const playerBName =
                  newTeamBSlot === 1
                    ? selectedNewTeamB?.player1Name || 'Player 1'
                    : selectedNewTeamB?.player2Name || 'Player 2';

                onRunAction('Scheduled new Duo Championship match & notified subscribers.', async () => {
                  const nextNum = (seasonDuoMatches[seasonDuoMatches.length - 1]?.matchNumber || 0) + 1;
                  const id = sanitizeId(`${selectedSeasonId}_duo_m${nextNum}_${Date.now().toString(36)}`);
                  await saveDuoMatchAndRecalculateStandings(
                    {
                      id,
                      seasonId: selectedSeasonId,
                      matchNumber: nextNum,
                      stage: newStage,
                      duoTeamAId: newTeamAId,
                      duoTeamBId: newTeamBId,
                      teamAPlayerSlot: newTeamASlot,
                      teamAPlayerName: playerAName,
                      teamBPlayerSlot: newTeamBSlot,
                      teamBPlayerName: playerBName,
                      venue: newVenue.trim(),
                      scheduledAt: new Date(newScheduledAt).toISOString(),
                      status: 'scheduled',
                      oversLimit: Math.max(1, Math.min(50, Number(newOversLimit) || 10)),
                      isDemo: false,
                    },
                    duoTeams,
                    duoMatches,
                    true,
                  );
                  setActiveDuoMatchId(id);
                  await broadcastTournamentNotification({
                    type: 'new_match',
                    title: `Duo Championship Match #${nextNum} Scheduled`,
                    body: `${selectedNewTeamA?.shortName} (${playerAName}) vs ${selectedNewTeamB?.shortName} (${playerBName}) · ${newVenue.trim()}`,
                    targetPath: '/?view=duo',
                    matchId: id,
                    seasonId: selectedSeasonId,
                    dedupeKey: `new-duo-match-${id}`,
                  });
                });
              }}
              className="min-h-[44px] px-5 rounded-xl bg-amber-500 text-slate-950 font-semibold text-sm hover:bg-amber-400 disabled:opacity-50 inline-flex items-center gap-2"
            >
              <Plus className="w-4 h-4" />
              Create Duo Match
            </button>
          </section>
        </div>
      )}

      {/* CONFIRM DELETE DUO TEAM MODAL */}
      {pendingDeleteDuoTeam && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm Delete Duo Team"
        >
          <div className="w-full max-w-md dcpl-surface-solid rounded-2xl p-6 space-y-4 border border-rose-500/35">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-5 h-5 text-rose-400" />
                <h3 className="font-display text-2xl font-bold text-white uppercase">Delete Duo Team?</h3>
              </div>
              <button type="button" onClick={() => setPendingDeleteDuoTeam(null)} aria-label="Close" className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl text-slate-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-sm text-slate-200">
              Permanently delete Duo Team <strong>{pendingDeleteDuoTeam.name}</strong> ({pendingDeleteDuoTeam.player1Name} &amp; {pendingDeleteDuoTeam.player2Name})? Linked Duo matches ({duoMatches.filter((m) => m.duoTeamAId === pendingDeleteDuoTeam.id || m.duoTeamBId === pendingDeleteDuoTeam.id).length}) will remain preserved unless deleted separately.
            </p>
            <div className="flex justify-end gap-2.5">
              <button type="button" onClick={() => setPendingDeleteDuoTeam(null)} className="min-h-[42px] px-4 rounded-xl bg-white/10 text-white text-sm font-semibold">
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  const target = pendingDeleteDuoTeam;
                  setPendingDeleteDuoTeam(null);
                  await onRunAction(`Deleted Duo Team ${target.name}.`, async () => {
                    await deleteDuoTeamFromFirestore(target.id);
                    if (editingDuoTeamId === target.id) resetDuoTeamForm();
                    await onRefreshReference();
                  });
                }}
                className="min-h-[42px] px-5 rounded-xl bg-rose-600 text-white text-sm font-semibold hover:bg-rose-500 disabled:opacity-50"
              >
                Confirm Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CONFIRM DELETE DUO MATCH MODAL */}
      {pendingDeleteDuoMatch && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm Delete Duo Match"
        >
          <div className="w-full max-w-md dcpl-surface-solid rounded-2xl p-6 space-y-4 border border-rose-500/35">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-5 h-5 text-rose-400" />
                <h3 className="font-display text-2xl font-bold text-white uppercase">Delete Duo Match?</h3>
              </div>
              <button type="button" onClick={() => setPendingDeleteDuoMatch(null)} aria-label="Close" className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl text-slate-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-sm text-slate-200">
              Permanently delete <strong>Duo Match #{pendingDeleteDuoMatch.matchNumber}</strong> ({pendingDeleteDuoMatch.teamAPlayerName} vs {pendingDeleteDuoMatch.teamBPlayerName}) and recalculate non-locked Duo standings?
            </p>
            <div className="flex justify-end gap-2.5">
              <button type="button" onClick={() => setPendingDeleteDuoMatch(null)} className="min-h-[42px] px-4 rounded-xl bg-white/10 text-white text-sm font-semibold">
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  const target = pendingDeleteDuoMatch;
                  setPendingDeleteDuoMatch(null);
                  await onRunAction('Duo match deleted & Duo Points Table recalculated.', async () => {
                    await deleteDuoMatchAndRecalculateStandings(target, duoTeams, duoMatches);
                  });
                }}
                className="min-h-[42px] px-5 rounded-xl bg-rose-600 text-white text-sm font-semibold hover:bg-rose-500 disabled:opacity-50"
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
