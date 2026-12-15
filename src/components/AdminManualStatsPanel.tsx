import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Edit3,
  Plus,
  RefreshCw,
  Save,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { ManualPlayerStat, PlayerCareerProfile, Season } from '../types/cricket';
import {
  deleteManualPlayerStatFromFirestore,
  sanitizeId,
  saveManualPlayerStatToFirestore,
} from '../lib/dcplService';
import { validateManualPlayerStatInput } from '../utils/manualStatsEngine';
import { normalizePlayerKey } from '../utils/playerCareerEngine';

interface AdminManualStatsPanelProps {
  isOnline: boolean;
  seasons: Season[];
  careerProfiles: PlayerCareerProfile[];
  manualPlayerStats: ManualPlayerStat[];
  selectedSeasonId: string;
  onRefreshReference: () => Promise<void>;
}

function parseOptionalNonNegNumber(raw: string): number | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const num = Number(trimmed);
  return Number.isFinite(num) ? num : NaN;
}

export const AdminManualStatsPanel: React.FC<AdminManualStatsPanelProps> = ({
  isOnline,
  seasons,
  careerProfiles,
  manualPlayerStats,
  selectedSeasonId,
  onRefreshReference,
}) => {
  const realSeasons = useMemo(() => seasons.filter((s) => s.isDemo !== true), [seasons]);
  const realManualStats = useMemo(
    () => manualPlayerStats.filter((ms) => ms.isDemo !== true),
    [manualPlayerStats],
  );

  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // Form State
  const [editingId, setEditingId] = useState<string | null>(null);
  const [playerSearch, setPlayerSearch] = useState('');
  const [careerId, setCareerId] = useState<string>(careerProfiles[0]?.careerId || '');
  const [seasonId, setSeasonId] = useState<string>(selectedSeasonId || realSeasons[0]?.id || 'career_total');
  const [teamName, setTeamName] = useState('');

  const [matchesPlayed, setMatchesPlayed] = useState('0');
  const [matchesWon, setMatchesWon] = useState('0');
  const [matchesLost, setMatchesLost] = useState('0');
  const [runs, setRuns] = useState('0');
  const [wickets, setWickets] = useState('0');
  const [battingAverage, setBattingAverage] = useState('');
  const [strikeRate, setStrikeRate] = useState('');
  const [bowlingAverage, setBowlingAverage] = useState('');
  const [economyRate, setEconomyRate] = useState('');
  const [highestScore, setHighestScore] = useState('0');
  const [highestScoreNotOut, setHighestScoreNotOut] = useState(false);
  const [bestBowlingWickets, setBestBowlingWickets] = useState('0');
  const [bestBowlingRuns, setBestBowlingRuns] = useState('0');
  const [potmAwards, setPotmAwards] = useState('0');
  const [hatTricks, setHatTricks] = useState('0');
  const [fifties, setFifties] = useState('0');
  const [hundreds, setHundreds] = useState('0');
  const [catches, setCatches] = useState('0');
  const [notes, setNotes] = useState('');
  const [overrideAutoCalc, setOverrideAutoCalc] = useState(true);
  const [manualRankOverride, setManualRankOverride] = useState('');
  const [manualRatingOverride, setManualRatingOverride] = useState('');

  // Saved List Filter & Confirmation Modals
  const [listSearch, setListSearch] = useState('');
  const [listSeasonFilter, setListSeasonFilter] = useState<string>('all');
  const [pendingDeleteStat, setPendingDeleteStat] = useState<ManualPlayerStat | null>(null);
  const [pendingRecalcStat, setPendingRecalcStat] = useState<ManualPlayerStat | null>(null);

  const filteredPlayers = useMemo(() => {
    const q = playerSearch.trim().toLowerCase();
    if (!q) return careerProfiles;
    return careerProfiles.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.currentTeamName.toLowerCase().includes(q) ||
        p.careerId.toLowerCase().includes(q),
    );
  }, [careerProfiles, playerSearch]);

  useEffect(() => {
    if (careerProfiles.length > 0 && !careerProfiles.some((p) => p.careerId === careerId)) {
      setCareerId(careerProfiles[0].careerId);
    }
  }, [careerProfiles, careerId]);

  const selectedProfile = useMemo(
    () => careerProfiles.find((p) => p.careerId === careerId),
    [careerProfiles, careerId],
  );

  // Sync default teamName when selecting a new player (not while editing an existing entry)
  useEffect(() => {
    if (!editingId && selectedProfile) {
      setTeamName(selectedProfile.currentTeamName || '');
    }
  }, [selectedProfile?.careerId, editingId]);

  const existingDuplicate = useMemo(() => {
    if (editingId || !selectedProfile) return null;
    const key = normalizePlayerKey(selectedProfile.careerId || selectedProfile.name);
    return (
      realManualStats.find(
        (ms) =>
          normalizePlayerKey(ms.careerId || ms.playerName) === key &&
          ms.seasonId === seasonId,
      ) || null
    );
  }, [realManualStats, selectedProfile, seasonId, editingId]);

  const filteredSavedStats = useMemo(() => {
    const q = listSearch.trim().toLowerCase();
    return realManualStats
      .filter((ms) => {
        if (listSeasonFilter !== 'all' && ms.seasonId !== listSeasonFilter) return false;
        if (!q) return true;
        return (
          ms.playerName.toLowerCase().includes(q) ||
          ms.seasonName.toLowerCase().includes(q) ||
          (ms.teamName || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => a.playerName.localeCompare(b.playerName));
  }, [realManualStats, listSearch, listSeasonFilter]);

  const resetForm = () => {
    setEditingId(null);
    setMatchesPlayed('0');
    setMatchesWon('0');
    setMatchesLost('0');
    setRuns('0');
    setWickets('0');
    setBattingAverage('');
    setStrikeRate('');
    setBowlingAverage('');
    setEconomyRate('');
    setHighestScore('0');
    setHighestScoreNotOut(false);
    setBestBowlingWickets('0');
    setBestBowlingRuns('0');
    setPotmAwards('0');
    setHatTricks('0');
    setFifties('0');
    setHundreds('0');
    setCatches('0');
    setNotes('');
    setOverrideAutoCalc(true);
    setManualRankOverride('');
    setManualRatingOverride('');
  };

  const loadStatIntoForm = (ms: ManualPlayerStat) => {
    setEditingId(ms.id);
    setCareerId(ms.careerId);
    setSeasonId(ms.seasonId);
    setTeamName(ms.teamName || '');
    setMatchesPlayed(String(ms.matchesPlayed));
    setMatchesWon(String(ms.matchesWon));
    setMatchesLost(String(ms.matchesLost));
    setRuns(String(ms.runs));
    setWickets(String(ms.wickets));
    setBattingAverage(ms.battingAverage !== undefined ? String(ms.battingAverage) : '');
    setStrikeRate(ms.strikeRate !== undefined ? String(ms.strikeRate) : '');
    setBowlingAverage(ms.bowlingAverage !== undefined ? String(ms.bowlingAverage) : '');
    setEconomyRate(ms.economyRate !== undefined ? String(ms.economyRate) : '');
    setHighestScore(String(ms.highestScore));
    setHighestScoreNotOut(Boolean(ms.highestScoreNotOut));
    setBestBowlingWickets(String(ms.bestBowlingWickets));
    setBestBowlingRuns(String(ms.bestBowlingRuns));
    setPotmAwards(String(ms.playerOfTheMatchAwards));
    setHatTricks(String(ms.hatTricks));
    setFifties(String(ms.fifties));
    setHundreds(String(ms.hundreds));
    setCatches(String(ms.catches));
    setNotes(ms.notes || '');
    setOverrideAutoCalc(ms.overrideAutoCalc !== false);
    setManualRankOverride(ms.manualRankOverride !== undefined ? String(ms.manualRankOverride) : '');
    setManualRatingOverride(ms.manualRatingOverride !== undefined ? String(ms.manualRatingOverride) : '');
    setStatusMsg('');
    setErrorMsg('');
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMsg('');
    setErrorMsg('');
    if (!isOnline) {
      setErrorMsg('Connect to the internet to save manual player statistics.');
      return;
    }
    if (!selectedProfile) {
      setErrorMsg('Please select a registered DCPL player first.');
      return;
    }

    const seasonLabel =
      seasonId === 'career_total'
        ? 'All-Time Career Override'
        : realSeasons.find((s) => s.id === seasonId)?.name || seasonId;

    const parsedInput = {
      careerId: selectedProfile.careerId,
      playerName: selectedProfile.name,
      seasonId,
      matchesPlayed: Number(matchesPlayed),
      matchesWon: Number(matchesWon),
      matchesLost: Number(matchesLost),
      runs: Number(runs),
      wickets: Number(wickets),
      battingAverage: parseOptionalNonNegNumber(battingAverage),
      strikeRate: parseOptionalNonNegNumber(strikeRate),
      bowlingAverage: parseOptionalNonNegNumber(bowlingAverage),
      economyRate: parseOptionalNonNegNumber(economyRate),
      highestScore: Number(highestScore),
      bestBowlingWickets: Number(bestBowlingWickets),
      bestBowlingRuns: Number(bestBowlingRuns),
      playerOfTheMatchAwards: Number(potmAwards),
      hatTricks: Number(hatTricks),
      fifties: Number(fifties),
      hundreds: Number(hundreds),
      catches: Number(catches),
      manualRankOverride: parseOptionalNonNegNumber(manualRankOverride),
      manualRatingOverride: parseOptionalNonNegNumber(manualRatingOverride),
    };

    const validation = validateManualPlayerStatInput(
      parsedInput,
      realManualStats,
      editingId || undefined,
    );
    if (!validation.valid) {
      setErrorMsg(validation.error || 'Please fix invalid statistics values.');
      return;
    }

    setBusy(true);
    try {
      const docId =
        editingId || sanitizeId(`mstat_${selectedProfile.careerId}_${seasonId}`);
      const isNew = !editingId && !realManualStats.some((s) => s.id === docId);

      const statDoc: ManualPlayerStat = {
        id: docId,
        careerId: selectedProfile.careerId,
        playerId: selectedProfile.primaryPlayerDocId || selectedProfile.careerId,
        playerName: selectedProfile.name,
        seasonId,
        seasonName: seasonLabel,
        teamName: teamName.trim() || selectedProfile.currentTeamName || '',
        matchesPlayed: Math.round(parsedInput.matchesPlayed),
        matchesWon: Math.round(parsedInput.matchesWon),
        matchesLost: Math.round(parsedInput.matchesLost),
        runs: Math.round(parsedInput.runs),
        wickets: Math.round(parsedInput.wickets),
        ...(parsedInput.battingAverage !== undefined ? { battingAverage: parsedInput.battingAverage } : {}),
        ...(parsedInput.strikeRate !== undefined ? { strikeRate: parsedInput.strikeRate } : {}),
        ...(parsedInput.bowlingAverage !== undefined ? { bowlingAverage: parsedInput.bowlingAverage } : {}),
        ...(parsedInput.economyRate !== undefined ? { economyRate: parsedInput.economyRate } : {}),
        highestScore: Math.round(parsedInput.highestScore),
        highestScoreNotOut,
        bestBowlingWickets: Math.round(parsedInput.bestBowlingWickets),
        bestBowlingRuns: Math.round(parsedInput.bestBowlingRuns),
        playerOfTheMatchAwards: Math.round(parsedInput.playerOfTheMatchAwards),
        hatTricks: Math.round(parsedInput.hatTricks),
        fifties: Math.round(parsedInput.fifties),
        hundreds: Math.round(parsedInput.hundreds),
        catches: Math.round(parsedInput.catches),
        notes: notes.trim(),
        overrideAutoCalc,
        ...(parsedInput.manualRankOverride !== undefined
          ? { manualRankOverride: Math.round(parsedInput.manualRankOverride) }
          : {}),
        ...(parsedInput.manualRatingOverride !== undefined
          ? { manualRatingOverride: parsedInput.manualRatingOverride }
          : {}),
        isDemo: false,
      };

      await saveManualPlayerStatToFirestore(statDoc, isNew);
      await onRefreshReference();
      setStatusMsg(
        `${isNew ? 'Saved' : 'Updated'} manual statistics for ${selectedProfile.name} (${seasonLabel}). Public profiles and rankings updated.`,
      );
      resetForm();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save manual statistics.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!pendingDeleteStat) return;
    setBusy(true);
    setStatusMsg('');
    setErrorMsg('');
    try {
      await deleteManualPlayerStatFromFirestore(pendingDeleteStat.id);
      if (editingId === pendingDeleteStat.id) resetForm();
      await onRefreshReference();
      setStatusMsg(
        `Deleted manual statistics for ${pendingDeleteStat.playerName} (${pendingDeleteStat.seasonName}).`,
      );
      setPendingDeleteStat(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete manual statistics.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmRecalculateFromScorecards = async () => {
    if (!pendingRecalcStat) return;
    setBusy(true);
    setStatusMsg('');
    setErrorMsg('');
    try {
      await deleteManualPlayerStatFromFirestore(pendingRecalcStat.id);
      if (editingId === pendingRecalcStat.id) resetForm();
      await onRefreshReference();
      setStatusMsg(
        `Removed manual override for ${pendingRecalcStat.playerName} (${pendingRecalcStat.seasonName}) — statistics now auto-calculate from match scorecards.`,
      );
      setPendingRecalcStat(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Recalculation reset failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {statusMsg && (
        <div
          role="status"
          className="rounded-xl bg-emerald-500/15 border border-emerald-400/35 px-4 py-3 text-sm text-emerald-200 flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{statusMsg}</span>
        </div>
      )}
      {errorMsg && (
        <div
          role="alert"
          className="rounded-xl bg-rose-500/15 border border-rose-400/35 px-4 py-3 text-sm text-rose-200"
        >
          {errorMsg}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* LEFT: MANUAL PLAYER STATISTICS & RANKING CORRECTION FORM */}
        <form onSubmit={handleSave} className="lg:col-span-7 dcpl-surface rounded-2xl p-5 space-y-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="font-display text-2xl font-bold text-white uppercase flex items-center gap-2">
                <BarChart3 className="w-5 h-5 text-sky-400" />
                {editingId ? 'Edit Manual Player Statistics' : 'Manual Player Statistics Entry'}
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Enter verified season or all-time career statistics and optional ranking corrections. Locked manual totals are never auto-overwritten by match updates.
              </p>
            </div>
            {editingId && (
              <button
                type="button"
                onClick={resetForm}
                className="text-xs text-slate-300 hover:text-white underline shrink-0"
              >
                Cancel Edit
              </button>
            )}
          </div>

          {careerProfiles.length === 0 ? (
            <div className="rounded-xl bg-amber-500/10 border border-amber-400/30 p-4 text-xs text-amber-200">
              No players registered yet. Add a player in <strong>Players, Awards &amp; Champions</strong> first.
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="ms-player-search" className="block text-xs text-slate-300 mb-1">
                    Filter Player List
                  </label>
                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      id="ms-player-search"
                      type="text"
                      value={playerSearch}
                      onChange={(e) => setPlayerSearch(e.target.value)}
                      placeholder="Search player name..."
                      className="w-full min-h-[42px] rounded-xl bg-[#070B18] border border-white/15 pl-9 pr-3 text-sm text-white"
                    />
                  </div>
                </div>
                <div>
                  <label htmlFor="ms-player-select" className="block text-xs text-slate-300 mb-1">
                    Player
                  </label>
                  <select
                    id="ms-player-select"
                    value={careerId}
                    disabled={Boolean(editingId)}
                    onChange={(e) => setCareerId(e.target.value)}
                    className="w-full min-h-[42px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white disabled:opacity-60"
                  >
                    {filteredPlayers.map((p) => (
                      <option key={p.careerId} value={p.careerId}>
                        {p.name} ({p.currentTeamName}) [{p.status}]
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="ms-season-select" className="block text-xs text-slate-300 mb-1">
                    Season / Scope
                  </label>
                  <select
                    id="ms-season-select"
                    value={seasonId}
                    disabled={Boolean(editingId)}
                    onChange={(e) => setSeasonId(e.target.value)}
                    className="w-full min-h-[42px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white disabled:opacity-60"
                  >
                    <option value="career_total">All-Time Career Override (Career Total)</option>
                    {realSeasons.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.year})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="ms-team-name" className="block text-xs text-slate-300 mb-1">
                    Team Name (Optional)
                  </label>
                  <input
                    id="ms-team-name"
                    type="text"
                    maxLength={80}
                    value={teamName}
                    onChange={(e) => setTeamName(e.target.value)}
                    placeholder="e.g. CHARANZ"
                    className="w-full min-h-[42px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white"
                  />
                </div>
              </div>

              {existingDuplicate && (
                <div className="rounded-xl bg-amber-500/15 border border-amber-400/35 px-3.5 py-2.5 text-xs text-amber-200 flex items-center justify-between gap-2">
                  <span>
                    An entry already exists for <strong>{existingDuplicate.playerName}</strong> in{' '}
                    <strong>{existingDuplicate.seasonName}</strong>.
                  </span>
                  <button
                    type="button"
                    onClick={() => loadStatIntoForm(existingDuplicate)}
                    className="px-2.5 py-1 rounded-lg bg-amber-500 text-slate-950 font-semibold shrink-0"
                  >
                    Edit Existing
                  </button>
                </div>
              )}

              {/* Core Matches / Runs / Wickets */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                <div>
                  <label htmlFor="ms-played" className="block text-[11px] text-slate-300 mb-1">Matches</label>
                  <input id="ms-played" type="number" min={0} max={2000} value={matchesPlayed} onChange={(e) => setMatchesPlayed(e.target.value)} className="w-full min-h-[40px] rounded-xl bg-[#070B18] border border-white/15 px-2.5 text-sm text-white font-mono-num" />
                </div>
                <div>
                  <label htmlFor="ms-won" className="block text-[11px] text-slate-300 mb-1">Won</label>
                  <input id="ms-won" type="number" min={0} max={2000} value={matchesWon} onChange={(e) => setMatchesWon(e.target.value)} className="w-full min-h-[40px] rounded-xl bg-[#070B18] border border-white/15 px-2.5 text-sm text-white font-mono-num" />
                </div>
                <div>
                  <label htmlFor="ms-lost" className="block text-[11px] text-slate-300 mb-1">Lost</label>
                  <input id="ms-lost" type="number" min={0} max={2000} value={matchesLost} onChange={(e) => setMatchesLost(e.target.value)} className="w-full min-h-[40px] rounded-xl bg-[#070B18] border border-white/15 px-2.5 text-sm text-white font-mono-num" />
                </div>
                <div>
                  <label htmlFor="ms-runs" className="block text-[11px] text-slate-300 mb-1">Total Runs</label>
                  <input id="ms-runs" type="number" min={0} max={100000} value={runs} onChange={(e) => setRuns(e.target.value)} className="w-full min-h-[40px] rounded-xl bg-[#070B18] border border-white/15 px-2.5 text-sm text-white font-mono-num" />
                </div>
                <div>
                  <label htmlFor="ms-wkts" className="block text-[11px] text-slate-300 mb-1">Wickets</label>
                  <input id="ms-wkts" type="number" min={0} max={5000} value={wickets} onChange={(e) => setWickets(e.target.value)} className="w-full min-h-[40px] rounded-xl bg-[#070B18] border border-white/15 px-2.5 text-sm text-white font-mono-num" />
                </div>
              </div>

              {/* Batting & Bowling Rates */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div>
                  <label htmlFor="ms-bat-avg" className="block text-[11px] text-slate-300 mb-1">Batting Avg (opt)</label>
                  <input id="ms-bat-avg" type="number" step="0.01" min={0} max={1000} value={battingAverage} onChange={(e) => setBattingAverage(e.target.value)} placeholder="Auto" className="w-full min-h-[40px] rounded-xl bg-[#070B18] border border-white/15 px-2.5 text-sm text-white font-mono-num" />
                </div>
                <div>
                  <label htmlFor="ms-sr" className="block text-[11px] text-slate-300 mb-1">Strike Rate (opt)</label>
                  <input id="ms-sr" type="number" step="0.01" min={0} max={1000} value={strikeRate} onChange={(e) => setStrikeRate(e.target.value)} placeholder="Auto" className="w-full min-h-[40px] rounded-xl bg-[#070B18] border border-white/15 px-2.5 text-sm text-white font-mono-num" />
                </div>
                <div>
                  <label htmlFor="ms-bowl-avg" className="block text-[11px] text-slate-300 mb-1">Bowling Avg (opt)</label>
                  <input id="ms-bowl-avg" type="number" step="0.01" min={0} max={1000} value={bowlingAverage} onChange={(e) => setBowlingAverage(e.target.value)} placeholder="Auto" className="w-full min-h-[40px] rounded-xl bg-[#070B18] border border-white/15 px-2.5 text-sm text-white font-mono-num" />
                </div>
                <div>
                  <label htmlFor="ms-econ" className="block text-[11px] text-slate-300 mb-1">Economy (opt)</label>
                  <input id="ms-econ" type="number" step="0.01" min={0} max={100} value={economyRate} onChange={(e) => setEconomyRate(e.target.value)} placeholder="Auto" className="w-full min-h-[40px] rounded-xl bg-[#070B18] border border-white/15 px-2.5 text-sm text-white font-mono-num" />
                </div>
              </div>

              {/* High Score & Best Bowling */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 items-end">
                <div>
                  <label htmlFor="ms-hs" className="block text-[11px] text-slate-300 mb-1">Highest Score</label>
                  <input id="ms-hs" type="number" min={0} max={500} value={highestScore} onChange={(e) => setHighestScore(e.target.value)} className="w-full min-h-[40px] rounded-xl bg-[#070B18] border border-white/15 px-2.5 text-sm text-white font-mono-num" />
                </div>
                <label className="min-h-[40px] flex items-center gap-2 text-xs text-slate-200 cursor-pointer px-2 rounded-xl bg-[#070B18] border border-white/10">
                  <input type="checkbox" checked={highestScoreNotOut} onChange={(e) => setHighestScoreNotOut(e.target.checked)} className="w-4 h-4 accent-sky-500" />
                  <span>Not Out (*)</span>
                </label>
                <div>
                  <label htmlFor="ms-bb-w" className="block text-[11px] text-slate-300 mb-1">Best Bowl Wkts</label>
                  <input id="ms-bb-w" type="number" min={0} max={10} value={bestBowlingWickets} onChange={(e) => setBestBowlingWickets(e.target.value)} className="w-full min-h-[40px] rounded-xl bg-[#070B18] border border-white/15 px-2.5 text-sm text-white font-mono-num" />
                </div>
                <div>
                  <label htmlFor="ms-bb-r" className="block text-[11px] text-slate-300 mb-1">Best Bowl Runs</label>
                  <input id="ms-bb-r" type="number" min={0} max={300} value={bestBowlingRuns} onChange={(e) => setBestBowlingRuns(e.target.value)} className="w-full min-h-[40px] rounded-xl bg-[#070B18] border border-white/15 px-2.5 text-sm text-white font-mono-num" />
                </div>
              </div>

              {/* Milestones & Awards */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                <div>
                  <label htmlFor="ms-potm" className="block text-[11px] text-slate-300 mb-1">POTM Awards</label>
                  <input id="ms-potm" type="number" min={0} max={500} value={potmAwards} onChange={(e) => setPotmAwards(e.target.value)} className="w-full min-h-[40px] rounded-xl bg-[#070B18] border border-white/15 px-2.5 text-sm text-white font-mono-num" />
                </div>
                <div>
                  <label htmlFor="ms-hat" className="block text-[11px] text-slate-300 mb-1">Hat-Tricks</label>
                  <input id="ms-hat" type="number" min={0} max={100} value={hatTricks} onChange={(e) => setHatTricks(e.target.value)} className="w-full min-h-[40px] rounded-xl bg-[#070B18] border border-white/15 px-2.5 text-sm text-white font-mono-num" />
                </div>
                <div>
                  <label htmlFor="ms-50s" className="block text-[11px] text-slate-300 mb-1">50s</label>
                  <input id="ms-50s" type="number" min={0} max={500} value={fifties} onChange={(e) => setFifties(e.target.value)} className="w-full min-h-[40px] rounded-xl bg-[#070B18] border border-white/15 px-2.5 text-sm text-white font-mono-num" />
                </div>
                <div>
                  <label htmlFor="ms-100s" className="block text-[11px] text-slate-300 mb-1">100s</label>
                  <input id="ms-100s" type="number" min={0} max={500} value={hundreds} onChange={(e) => setHundreds(e.target.value)} className="w-full min-h-[40px] rounded-xl bg-[#070B18] border border-white/15 px-2.5 text-sm text-white font-mono-num" />
                </div>
                <div>
                  <label htmlFor="ms-catches" className="block text-[11px] text-slate-300 mb-1">Catches</label>
                  <input id="ms-catches" type="number" min={0} max={1000} value={catches} onChange={(e) => setCatches(e.target.value)} className="w-full min-h-[40px] rounded-xl bg-[#070B18] border border-white/15 px-2.5 text-sm text-white font-mono-num" />
                </div>
              </div>

              {/* Manual Ranking Correction */}
              <div className="rounded-xl bg-sky-500/10 border border-sky-400/25 p-3.5 space-y-3">
                <p className="text-xs font-semibold uppercase tracking-wider text-sky-300">
                  Manual Ranking &amp; Rating Correction (Optional)
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="ms-rank-override" className="block text-[11px] text-slate-300 mb-1">
                      Manual Rank Override (1–500)
                    </label>
                    <input
                      id="ms-rank-override"
                      type="number"
                      min={1}
                      max={500}
                      value={manualRankOverride}
                      onChange={(e) => setManualRankOverride(e.target.value)}
                      placeholder="Leave blank for auto rank"
                      className="w-full min-h-[40px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white font-mono-num"
                    />
                  </div>
                  <div>
                    <label htmlFor="ms-rating-override" className="block text-[11px] text-slate-300 mb-1">
                      Manual Rating Points Override
                    </label>
                    <input
                      id="ms-rating-override"
                      type="number"
                      step="0.1"
                      min={0}
                      max={100000}
                      value={manualRatingOverride}
                      onChange={(e) => setManualRatingOverride(e.target.value)}
                      placeholder="Leave blank for auto rating"
                      className="w-full min-h-[40px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white font-mono-num"
                    />
                  </div>
                </div>
                <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={overrideAutoCalc}
                    onChange={(e) => setOverrideAutoCalc(e.target.checked)}
                    className="w-4 h-4 accent-sky-500"
                  />
                  <span>Lock manual totals so auto-calculations never overwrite them</span>
                </label>
              </div>

              <div>
                <label htmlFor="ms-notes" className="block text-xs text-slate-300 mb-1">
                  Admin Notes / Source Reference (Optional)
                </label>
                <input
                  id="ms-notes"
                  type="text"
                  maxLength={400}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="e.g. Verified from DCPL Season 1 official scorebook"
                  className="w-full min-h-[42px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-sm text-white"
                />
              </div>

              <button
                type="submit"
                disabled={busy || !isOnline || !selectedProfile}
                className="w-full min-h-[44px] rounded-xl bg-sky-500 text-slate-950 font-semibold text-sm hover:bg-sky-400 disabled:opacity-50 inline-flex items-center justify-center gap-2"
              >
                {editingId ? <Save className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                {busy ? 'Saving...' : editingId ? 'Update Manual Statistics' : 'Save Manual Statistics'}
              </button>
            </>
          )}
        </form>

        {/* RIGHT: SAVED MANUAL STATISTICS ENTRIES */}
        <div className="lg:col-span-5 dcpl-surface rounded-2xl p-5 space-y-4">
          <div>
            <h3 className="font-display text-2xl font-bold text-white uppercase">
              Saved Manual Entries ({realManualStats.length})
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Edit, remove, or reset any entry back to automatic scorecard calculation.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input
              type="text"
              aria-label="Filter saved manual stats"
              value={listSearch}
              onChange={(e) => setListSearch(e.target.value)}
              placeholder="Search saved entries..."
              className="w-full min-h-[38px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-xs text-white"
            />
            <select
              aria-label="Filter saved manual stats by season"
              value={listSeasonFilter}
              onChange={(e) => setListSeasonFilter(e.target.value)}
              className="w-full min-h-[38px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-xs text-white"
            >
              <option value="all">All Scopes</option>
              <option value="career_total">All-Time Career Overrides</option>
              {realSeasons.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
          </div>

          {filteredSavedStats.length === 0 ? (
            <p className="text-sm text-slate-400 py-8 text-center">
              No manual player statistics saved yet. Use the form to add verified player numbers.
            </p>
          ) : (
            <div className="divide-y divide-white/10 max-h-[600px] overflow-y-auto pr-1">
              {filteredSavedStats.map((ms) => (
                <div key={ms.id} className="py-3.5 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <p className="font-semibold text-white text-sm truncate">{ms.playerName}</p>
                        <span className="text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded bg-sky-500/20 border border-sky-400/35 text-sky-200">
                          {ms.seasonId === 'career_total' ? 'All-Time' : ms.seasonName}
                        </span>
                        {ms.manualRankOverride && (
                          <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-400/35 text-amber-200 font-mono-num">
                            Rank #{ms.manualRankOverride}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-300 font-mono-num mt-1">
                        {ms.matchesPlayed}M ({ms.matchesWon}W-{ms.matchesLost}L) · {ms.runs}R (HS {ms.highestScore}{ms.highestScoreNotOut ? '*' : ''}) · {ms.wickets}W
                        {ms.bestBowlingWickets > 0 ? ` (${ms.bestBowlingWickets}/${ms.bestBowlingRuns})` : ''}
                      </p>
                      {(ms.battingAverage !== undefined || ms.strikeRate !== undefined || ms.economyRate !== undefined) && (
                        <p className="text-[11px] text-slate-400 font-mono-num mt-0.5">
                          {ms.battingAverage !== undefined ? `Avg ${ms.battingAverage} ` : ''}
                          {ms.strikeRate !== undefined ? `SR ${ms.strikeRate} ` : ''}
                          {ms.bowlingAverage !== undefined ? `BAvg ${ms.bowlingAverage} ` : ''}
                          {ms.economyRate !== undefined ? `Econ ${ms.economyRate}` : ''}
                        </p>
                      )}
                      {ms.notes && <p className="text-[11px] text-slate-400 mt-0.5 italic">{ms.notes}</p>}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => loadStatIntoForm(ms)}
                      className="min-h-[32px] px-2.5 rounded-lg bg-white/10 text-slate-200 hover:bg-white/20 text-xs font-semibold inline-flex items-center gap-1"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      Edit
                    </button>
                    <button
                      type="button"
                      disabled={busy || !isOnline}
                      onClick={() => setPendingRecalcStat(ms)}
                      className="min-h-[32px] px-2.5 rounded-lg bg-amber-500/15 border border-amber-400/30 text-amber-200 hover:bg-amber-500/25 text-xs font-semibold inline-flex items-center gap-1"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Recalc Auto
                    </button>
                    <button
                      type="button"
                      disabled={busy || !isOnline}
                      onClick={() => setPendingDeleteStat(ms)}
                      aria-label={`Delete manual stats for ${ms.playerName}`}
                      className="min-h-[32px] px-2.5 rounded-lg bg-rose-500/15 text-rose-200 hover:bg-rose-500/25 text-xs inline-flex items-center gap-1"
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

      {/* CONFIRM DELETE MODAL */}
      {pendingDeleteStat && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm Delete Manual Statistics"
        >
          <div className="w-full max-w-md dcpl-surface-solid rounded-2xl p-6 space-y-4 border border-rose-500/35">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-5 h-5 text-rose-400" />
                <h3 className="font-display text-2xl font-bold text-white uppercase">Delete Manual Entry?</h3>
              </div>
              <button type="button" onClick={() => setPendingDeleteStat(null)} aria-label="Close" className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl text-slate-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-sm text-slate-200">
              Permanently delete manual statistics for <strong>{pendingDeleteStat.playerName}</strong> ({pendingDeleteStat.seasonName})? Match scorecards and other players will not be affected.
            </p>
            <div className="flex justify-end gap-2.5">
              <button type="button" onClick={() => setPendingDeleteStat(null)} className="min-h-[42px] px-4 rounded-xl bg-white/10 text-white text-sm font-semibold">
                Cancel
              </button>
              <button type="button" disabled={busy} onClick={handleConfirmDelete} className="min-h-[42px] px-5 rounded-xl bg-rose-600 text-white text-sm font-semibold hover:bg-rose-500 disabled:opacity-50">
                {busy ? 'Deleting...' : 'Confirm Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CONFIRM RECALCULATE FROM MATCH SCORECARDS MODAL */}
      {pendingRecalcStat && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm Recalculate From Scorecards"
        >
          <div className="w-full max-w-md dcpl-surface-solid rounded-2xl p-6 space-y-4 border border-amber-400/35">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <RefreshCw className="w-5 h-5 text-amber-400" />
                <h3 className="font-display text-2xl font-bold text-white uppercase">Recalculate Automatically?</h3>
              </div>
              <button type="button" onClick={() => setPendingRecalcStat(null)} aria-label="Close" className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl text-slate-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-sm text-slate-200">
              Remove the locked manual override for <strong>{pendingRecalcStat.playerName}</strong> ({pendingRecalcStat.seasonName}) so DCPL recalculates their totals automatically from logged match scorecards?
            </p>
            <div className="flex justify-end gap-2.5">
              <button type="button" onClick={() => setPendingRecalcStat(null)} className="min-h-[42px] px-4 rounded-xl bg-white/10 text-white text-sm font-semibold">
                Keep Manual Totals
              </button>
              <button type="button" disabled={busy} onClick={handleConfirmRecalculateFromScorecards} className="min-h-[42px] px-5 rounded-xl bg-amber-500 text-slate-950 text-sm font-semibold hover:bg-amber-400 disabled:opacity-50">
                {busy ? 'Resetting...' : 'Reset & Auto-Calculate'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
