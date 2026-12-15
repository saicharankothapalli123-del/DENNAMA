import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  History,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import type {
  Announcement,
  ChampionRecord,
  DuoMatch,
  DuoTeam,
  Match,
  Player,
  PlayerPerformance,
  RecentUpdateEntityType,
  RecentUpdateRecord,
  Season,
  SeasonAward,
  Team,
} from '../types/cricket';
import {
  planRealDeletionImpact,
  validateRedoCapability,
  validateUndoCapability,
  type DeletionImpactPreview,
  type ExistingDataset,
} from '../utils/dataManagementEngine';
import {
  executeRealDatabaseDeleteInFirestore,
  fetchRecentUpdatesFromFirestore,
  redoRecentUpdateInFirestore,
  undoRecentUpdateInFirestore,
} from '../lib/dcplService';

interface AdminDataSafetyPanelProps {
  isOnline: boolean;
  seasons: Season[];
  teams: Team[];
  duoTeams: DuoTeam[];
  players: Player[];
  matches: Match[];
  duoMatches: DuoMatch[];
  performances: PlayerPerformance[];
  champions: ChampionRecord[];
  seasonAwards: SeasonAward[];
  announcements: Announcement[];
  onRefreshReference: () => Promise<void>;
}

type DeletableCategory = Exclude<RecentUpdateEntityType, 'import_batch'>;

const CATEGORY_META: Array<{ id: DeletableCategory; label: string }> = [
  { id: 'player', label: 'Players' },
  { id: 'performance', label: 'Performances' },
  { id: 'team', label: 'Normal Teams' },
  { id: 'duoTeam', label: 'Duo Teams' },
  { id: 'match', label: 'Normal Matches' },
  { id: 'duoMatch', label: 'Duo Matches' },
  { id: 'champion', label: 'Champions' },
  { id: 'seasonAward', label: 'Season Awards' },
  { id: 'announcement', label: 'Announcements' },
  { id: 'season', label: 'Seasons' },
];

export const AdminDataSafetyPanel: React.FC<AdminDataSafetyPanelProps> = ({
  isOnline,
  seasons,
  teams,
  duoTeams,
  players,
  matches,
  duoMatches,
  performances,
  champions,
  seasonAwards,
  announcements,
  onRefreshReference,
}) => {
  const [subTab, setSubTab] = useState<'recent' | 'delete'>('recent');
  const [recentUpdates, setRecentUpdates] = useState<RecentUpdateRecord[]>([]);
  const [loadingRecent, setLoadingRecent] = useState(false);
  const [recentActionFilter, setRecentActionFilter] = useState<string>('all');

  // Real Deletion Explorer state
  const [deleteCategory, setDeleteCategory] = useState<DeletableCategory>('player');
  const [deleteSearch, setDeleteSearch] = useState('');
  const [pendingDelete, setPendingDelete] = useState<DeletionImpactPreview | null>(null);
  const [pendingUndo, setPendingUndo] = useState<RecentUpdateRecord | null>(null);
  const [pendingRedo, setPendingRedo] = useState<RecentUpdateRecord | null>(null);

  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const dataset: ExistingDataset = useMemo(
    () => ({
      seasons,
      teams,
      duoTeams,
      players,
      matches,
      duoMatches,
      performances,
      champions,
      seasonAwards,
      announcements,
    }),
    [seasons, teams, duoTeams, players, matches, duoMatches, performances, champions, seasonAwards, announcements],
  );

  const loadRecentUpdates = async () => {
    setLoadingRecent(true);
    try {
      const list = await fetchRecentUpdatesFromFirestore(50);
      setRecentUpdates(list);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load recent updates.');
    } finally {
      setLoadingRecent(false);
    }
  };

  useEffect(() => {
    loadRecentUpdates();
  }, []);

  const seasonNameMap = useMemo(() => new Map(seasons.map((s) => [s.id, s.name])), [seasons]);
  const playerNameMap = useMemo(() => new Map(players.map((p) => [p.id, p.name])), [players]);
  const teamNameMap = useMemo(() => new Map(teams.map((t) => [t.id, t.name])), [teams]);

  const browsableItems = useMemo(() => {
    const q = deleteSearch.trim().toLowerCase();
    let raw: Array<{ id: string; title: string; subtitle: string }> = [];

    switch (deleteCategory) {
      case 'player':
        raw = players.map((p) => ({
          id: p.id,
          title: p.name,
          subtitle: `${p.status || 'Active'} · ${p.role} · ${teamNameMap.get(p.teamId) || p.teamId} · ${seasonNameMap.get(p.seasonId) || p.seasonId}`,
        }));
        break;
      case 'performance':
        raw = performances.map((pf) => ({
          id: pf.id,
          title: `${playerNameMap.get(pf.playerId) || pf.playerId} — ${pf.runs}r / ${pf.wickets}w`,
          subtitle: `Match ${pf.matchId} · ${seasonNameMap.get(pf.seasonId) || pf.seasonId}`,
        }));
        break;
      case 'team':
        raw = teams.map((t) => ({
          id: t.id,
          title: `${t.name} (${t.shortName})`,
          subtitle: `${t.captainName ? `Player: ${t.captainName} · ` : ''}${seasonNameMap.get(t.seasonId) || t.seasonId}`,
        }));
        break;
      case 'duoTeam':
        raw = duoTeams.map((dt) => ({
          id: dt.id,
          title: `${dt.name} (${dt.shortName})`,
          subtitle: `${dt.player1Name} & ${dt.player2Name} · ${seasonNameMap.get(dt.seasonId) || dt.seasonId}`,
        }));
        break;
      case 'match':
        raw = matches.map((m) => ({
          id: m.id,
          title: `Match #${m.matchNumber}: ${teamNameMap.get(m.teamAId) || m.teamAId} vs ${teamNameMap.get(m.teamBId) || m.teamBId}`,
          subtitle: `${m.stage} · ${m.status} · ${m.resultSummary || m.scheduledAt}`,
        }));
        break;
      case 'duoMatch':
        raw = duoMatches.map((dm) => ({
          id: dm.id,
          title: `Duo Match #${dm.matchNumber}: ${dm.teamAPlayerName} vs ${dm.teamBPlayerName}`,
          subtitle: `${dm.stage} · ${dm.status} · ${dm.resultSummary || dm.scheduledAt}`,
        }));
        break;
      case 'champion':
        raw = champions.map((c) => ({
          id: c.id,
          title: `Season ${c.seasonNumber} (${c.year}) — ${c.championTeamName}`,
          subtitle: `${c.competition === 'duo' ? 'Duo' : 'Normal DCPL'} · ${c.championPlayers.join(', ')}`,
        }));
        break;
      case 'seasonAward':
        raw = seasonAwards.map((a) => ({
          id: a.id,
          title: `Season ${a.seasonNumber} — ${a.playerName}`,
          subtitle: `${a.runs}R · ${a.wickets}W · ${a.description.slice(0, 60)}`,
        }));
        break;
      case 'announcement':
        raw = announcements.map((a) => ({
          id: a.id,
          title: a.title,
          subtitle: `${a.category} · ${a.createdAt.slice(0, 10)}`,
        }));
        break;
      case 'season':
        raw = seasons.map((s) => ({
          id: s.id,
          title: `${s.name} (${s.year})`,
          subtitle: `Status: ${s.status} · ${s.oversPerInnings} overs`,
        }));
        break;
    }

    if (!q) return raw;
    return raw.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        item.subtitle.toLowerCase().includes(q) ||
        item.id.toLowerCase().includes(q),
    );
  }, [
    deleteCategory,
    deleteSearch,
    players,
    performances,
    teams,
    duoTeams,
    matches,
    duoMatches,
    champions,
    seasonAwards,
    announcements,
    seasons,
    seasonNameMap,
    playerNameMap,
    teamNameMap,
  ]);

  const filteredRecentUpdates = useMemo(() => {
    if (recentActionFilter === 'all') return recentUpdates;
    return recentUpdates.filter((u) => u.action === recentActionFilter);
  }, [recentUpdates, recentActionFilter]);

  const handleConfirmRealDelete = async () => {
    if (!pendingDelete) return;
    if (!isOnline) {
      setErrorMsg('An active internet connection is required to delete records from Firestore.');
      return;
    }
    setBusy(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      await executeRealDatabaseDeleteInFirestore(pendingDelete.entityType, pendingDelete.entityId, dataset);
      await onRefreshReference();
      await loadRecentUpdates();
      setStatusMsg(
        `Permanently deleted ${pendingDelete.entityType} "${pendingDelete.label}" from Cloud Firestore. You can restore it from Recent Updates if needed.`,
      );
      setPendingDelete(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Database delete failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmUndo = async () => {
    if (!pendingUndo) return;
    if (!isOnline) {
      setErrorMsg('An active internet connection is required to undo Firestore changes.');
      return;
    }
    setBusy(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      const res = await undoRecentUpdateInFirestore(pendingUndo, dataset);
      await onRefreshReference();
      await loadRecentUpdates();
      setStatusMsg(res.message);
      setPendingUndo(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Undo operation failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmRedo = async () => {
    if (!pendingRedo) return;
    if (!isOnline) {
      setErrorMsg('An active internet connection is required to restore records into Firestore.');
      return;
    }
    setBusy(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      const res = await redoRecentUpdateInFirestore(pendingRedo);
      await onRefreshReference();
      await loadRecentUpdates();
      setStatusMsg(res.message);
      setPendingRedo(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Restore operation failed.');
    } finally {
      setBusy(false);
    }
  };

  const getUndoButtonLabel = (u: RecentUpdateRecord) => {
    if (u.action === 'create') return 'Delete Added';
    if (u.action === 'delete') return 'Restore';
    if (u.action === 'status_change') return 'Revert Status';
    if (u.action === 'import') return 'Revert Import';
    return 'Undo Update';
  };

  return (
    <div className="space-y-6">
      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setSubTab('recent')}
            className={`min-h-[44px] px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors ${
              subTab === 'recent'
                ? 'bg-sky-500 text-slate-950'
                : 'dcpl-surface text-slate-200 hover:bg-white/10'
            }`}
          >
            <History className="w-4 h-4" />
            Recent Updates &amp; Undo ({recentUpdates.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('delete')}
            className={`min-h-[44px] px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors ${
              subTab === 'delete'
                ? 'bg-rose-500 text-white'
                : 'dcpl-surface text-slate-200 hover:bg-white/10'
            }`}
          >
            <Database className="w-4 h-4" />
            Real Database Deletion Manager
          </button>
        </div>

        <button
          type="button"
          onClick={loadRecentUpdates}
          disabled={loadingRecent}
          className="min-h-[40px] px-3.5 rounded-xl bg-white/10 text-slate-200 text-xs font-semibold hover:bg-white/15 inline-flex items-center gap-1.5"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loadingRecent ? 'animate-spin' : ''}`} />
          Refresh History
        </button>
      </div>

      {statusMsg && (
        <div role="status" className="rounded-xl bg-emerald-500/15 border border-emerald-500/35 px-4 py-3 text-sm text-emerald-200 flex items-start gap-2">
          <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
          <span>{statusMsg}</span>
        </div>
      )}
      {errorMsg && (
        <div role="alert" className="rounded-xl bg-red-500/15 border border-red-500/35 px-4 py-3 text-sm text-red-200 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* SUB-TAB A: RECENTLY UPDATED INFORMATION — UNDO / RESTORE / REVERT */}
      {subTab === 'recent' && (
        <section className="dcpl-surface rounded-2xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-2xl font-bold text-white uppercase">
                Recently Updated Information &amp; Undo
              </h2>
              <p className="text-xs text-slate-400">
                Real Cloud Firestore change history. Restore deleted records, revert player status changes, undo recent edits, or remove a recently imported batch.
              </p>
            </div>
            <select
              aria-label="Filter recent updates by action"
              value={recentActionFilter}
              onChange={(e) => setRecentActionFilter(e.target.value)}
              className="min-h-[40px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-xs text-white"
            >
              <option value="all">All Actions</option>
              <option value="create">Added Records</option>
              <option value="update">Edited Records</option>
              <option value="delete">Deleted Records</option>
              <option value="status_change">Player Status Changes</option>
              <option value="import">Historical Imports</option>
            </select>
          </div>

          {loadingRecent ? (
            <p className="text-sm text-slate-400 py-6 text-center">Loading recent database updates...</p>
          ) : filteredRecentUpdates.length === 0 ? (
            <div className="rounded-xl bg-white/[0.02] border border-white/10 p-8 text-center space-y-2">
              <History className="w-8 h-8 text-sky-400/70 mx-auto" />
              <p className="text-sm font-semibold text-white">No Recent Updates Recorded Yet</p>
              <p className="text-xs text-slate-400 max-w-md mx-auto">
                Every new add, edit, player status change, historical import, and permanent delete is recorded here automatically with a rollback snapshot.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-white/10">
              {filteredRecentUpdates.map((u) => {
                const check = validateUndoCapability(u);
                const actionColor =
                  u.action === 'delete'
                    ? 'text-rose-300 bg-rose-500/15 border-rose-500/30'
                    : u.action === 'create' || u.action === 'import'
                      ? 'text-emerald-300 bg-emerald-500/15 border-emerald-500/30'
                      : u.action === 'status_change'
                        ? 'text-amber-300 bg-amber-500/15 border-amber-500/30'
                        : 'text-sky-300 bg-sky-500/15 border-sky-500/30';

                return (
                  <div
                    key={u.id}
                    className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`px-2 py-0.5 rounded-md border text-[10px] font-bold uppercase ${actionColor}`}>
                          {u.action.replace('_', ' ')}
                        </span>
                        <span className="text-[11px] uppercase tracking-wider text-slate-400">
                          {u.entityType}
                        </span>
                        {u.undone && (
                          <span className="px-2 py-0.5 rounded-md bg-white/10 text-slate-300 text-[10px] font-semibold uppercase">
                            Undone
                          </span>
                        )}
                      </div>
                      <p className="font-semibold text-sm text-white truncate">{u.recordName}</p>
                      <p className="text-xs text-slate-300">{u.summary}</p>
                      <p className="text-[11px] text-slate-400 font-mono-num">
                        {new Date(u.createdAt).toLocaleString()} · {u.actorName}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {check.allowed ? (
                        <button
                          type="button"
                          disabled={busy || !isOnline}
                          onClick={() => setPendingUndo(u)}
                          className="min-h-[40px] px-3.5 rounded-xl bg-amber-500/20 border border-amber-400/40 text-amber-200 hover:bg-amber-500/30 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-40"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          {getUndoButtonLabel(u)}
                        </button>
                      ) : u.undone && validateRedoCapability(u).allowed ? (
                        <button
                          type="button"
                          disabled={busy || !isOnline}
                          onClick={() => setPendingRedo(u)}
                          className="min-h-[40px] px-3.5 rounded-xl bg-emerald-500/20 border border-emerald-400/45 text-emerald-200 hover:bg-emerald-500/30 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-40"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          Restore Again
                        </button>
                      ) : (
                        <span className="text-[11px] text-slate-500">
                          {u.undone ? 'Reverted' : 'No snapshot'}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* SUB-TAB B: REAL DATABASE DELETION MANAGEMENT */}
      {subTab === 'delete' && (
        <section className="dcpl-surface rounded-2xl p-5 space-y-4 border border-rose-500/20">
          <div className="space-y-1">
            <h2 className="font-display text-2xl font-bold text-white uppercase">
              Real Database Deletion Management
            </h2>
            <p className="text-xs text-slate-300">
              Permanently delete individual records directly from Cloud Firestore (not UI hiding). Every deletion saves a recovery snapshot to Recent Updates first and automatically recalculates points tables when matches or teams are removed.
            </p>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {CATEGORY_META.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => {
                  setDeleteCategory(cat.id);
                  setDeleteSearch('');
                }}
                className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  deleteCategory === cat.id
                    ? 'bg-rose-500 text-white'
                    : 'bg-white/[0.05] text-slate-300 hover:bg-white/10'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={deleteSearch}
              onChange={(e) => setDeleteSearch(e.target.value)}
              placeholder={`Search ${CATEGORY_META.find((c) => c.id === deleteCategory)?.label || 'records'} by name or ID...`}
              aria-label="Search records to delete"
              className="w-full min-h-[42px] pl-10 pr-4 rounded-xl bg-[#070B18] border border-white/15 text-sm text-white"
            />
          </div>

          {browsableItems.length === 0 ? (
            <p className="text-sm text-slate-400 py-8 text-center">
              No records found in this category.
            </p>
          ) : (
            <div className="divide-y divide-white/10 max-h-[460px] overflow-y-auto">
              {browsableItems.map((item) => (
                <div
                  key={item.id}
                  className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-sm text-white truncate">{item.title}</p>
                    <p className="text-xs text-slate-400 truncate">{item.subtitle}</p>
                    <p className="text-[10px] font-mono-num text-slate-500 mt-0.5">ID: {item.id}</p>
                  </div>
                  <button
                    type="button"
                    disabled={busy || !isOnline}
                    onClick={() =>
                      setPendingDelete(planRealDeletionImpact(deleteCategory, item.id, dataset))
                    }
                    className="min-h-[38px] px-3.5 rounded-xl bg-rose-500/20 border border-rose-500/40 text-rose-200 hover:bg-rose-500/30 text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 self-start sm:self-center disabled:opacity-40"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Delete Permanently
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* CONFIRMATION MODAL: REAL DATABASE DELETE */}
      {pendingDelete && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm Permanent Database Deletion"
        >
          <div className="w-full max-w-lg dcpl-surface-solid rounded-2xl p-6 space-y-4 border border-rose-500/40">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldAlert className="w-5 h-5 text-rose-400" />
                <h3 className="font-display text-2xl font-bold text-white uppercase">
                  Confirm Permanent Delete
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPendingDelete(null)}
                aria-label="Close delete confirmation"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 text-xs sm:text-sm text-slate-200">
              <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-3.5">
                <p className="text-[11px] uppercase tracking-wider text-rose-300 font-semibold">
                  Target {pendingDelete.entityType}
                </p>
                <p className="font-bold text-white mt-0.5">{pendingDelete.label}</p>
                <p className="text-[11px] font-mono-num text-slate-400 mt-0.5">
                  Firestore ID: {pendingDelete.entityId}
                </p>
              </div>

              <p className="text-slate-300">{pendingDelete.warning}</p>

              {pendingDelete.relatedCounts.length > 0 && (
                <div className="rounded-xl bg-white/[0.04] border border-white/10 p-3 space-y-1 text-xs">
                  <p className="font-semibold text-amber-300">Related Records Check:</p>
                  {pendingDelete.relatedCounts.map((rc) => (
                    <p key={rc.label} className="text-slate-300">
                      • {rc.label}: <strong className="text-white">{rc.count}</strong>
                    </p>
                  ))}
                </div>
              )}

              {pendingDelete.recalculatesStandings && (
                <p className="text-xs text-sky-300">
                  Points Table &amp; NRR will recalculate automatically after this deletion.
                </p>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setPendingDelete(null)}
                  className="min-h-[44px] px-4 rounded-xl bg-white/10 text-white text-sm font-semibold hover:bg-white/15"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleConfirmRealDelete}
                  className="min-h-[44px] px-5 rounded-xl bg-rose-600 text-white text-sm font-semibold hover:bg-rose-500 disabled:opacity-40 inline-flex items-center gap-2"
                >
                  <Trash2 className="w-4 h-4" />
                  {busy ? 'Deleting...' : 'Delete from Firestore'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* CONFIRMATION MODAL: REAL FIRESTORE UNDO / RESTORE */}
      {pendingUndo && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm Database Undo"
        >
          <div className="w-full max-w-lg dcpl-surface-solid rounded-2xl p-6 space-y-4 border border-amber-400/40">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <RotateCcw className="w-5 h-5 text-amber-400" />
                <h3 className="font-display text-2xl font-bold text-white uppercase">
                  Confirm {getUndoButtonLabel(pendingUndo)}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPendingUndo(null)}
                aria-label="Close undo confirmation"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 text-xs sm:text-sm text-slate-200">
              <div className="rounded-xl bg-amber-500/10 border border-amber-400/30 p-3.5">
                <p className="font-bold text-white">{pendingUndo.recordName}</p>
                <p className="text-xs text-slate-300 mt-1">{pendingUndo.summary}</p>
              </div>
              <p className="text-slate-300">{validateUndoCapability(pendingUndo).reason}</p>

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setPendingUndo(null)}
                  className="min-h-[44px] px-4 rounded-xl bg-white/10 text-white text-sm font-semibold hover:bg-white/15"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleConfirmUndo}
                  className="min-h-[44px] px-5 rounded-xl bg-amber-500 text-slate-950 text-sm font-semibold hover:bg-amber-400 disabled:opacity-40 inline-flex items-center gap-2"
                >
                  <RotateCcw className="w-4 h-4" />
                  {busy ? 'Applying Rollback...' : `Confirm ${getUndoButtonLabel(pendingUndo)}`}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* CONFIRMATION MODAL: RESTORE REVERTED RECORD (RE-APPLY SNAPSHOT) */}
      {pendingRedo && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm Restore Record"
        >
          <div className="w-full max-w-lg dcpl-surface-solid rounded-2xl p-6 space-y-4 border border-emerald-400/40">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <RotateCcw className="w-5 h-5 text-emerald-400" />
                <h3 className="font-display text-2xl font-bold text-white uppercase">
                  Restore Record Again
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPendingRedo(null)}
                aria-label="Close restore confirmation"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 text-xs sm:text-sm text-slate-200">
              <div className="rounded-xl bg-emerald-500/10 border border-emerald-400/30 p-3.5">
                <p className="font-bold text-white">{pendingRedo.recordName}</p>
                <p className="text-xs text-slate-300 mt-1">{pendingRedo.summary}</p>
              </div>
              <p className="text-slate-300">{validateRedoCapability(pendingRedo).reason}</p>

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setPendingRedo(null)}
                  className="min-h-[44px] px-4 rounded-xl bg-white/10 text-white text-sm font-semibold hover:bg-white/15"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleConfirmRedo}
                  className="min-h-[44px] px-5 rounded-xl bg-emerald-500 text-slate-950 text-sm font-semibold hover:bg-emerald-400 disabled:opacity-40 inline-flex items-center gap-2"
                >
                  <RotateCcw className="w-4 h-4" />
                  {busy ? 'Restoring...' : 'Confirm Restore'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
