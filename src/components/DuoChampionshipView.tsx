import React, { useMemo, useState } from 'react';
import { BarChart3, Calendar, MapPin, Search, Trophy, Users } from 'lucide-react';
import type {
  DuoMatch,
  DuoStanding,
  DuoTeam,
  DuoTeamScoreRow,
  Season,
} from '../types/cricket';
import {
  calculateRunRate,
  formatNRR,
  formatOvers,
  getDuoInningsForTeam,
} from '../utils/cricketEngine';

interface DuoChampionshipViewProps {
  seasons: Season[];
  selectedSeasonId: string;
  onSelectSeason: (seasonId: string) => void;
  duoTeams: DuoTeam[];
  duoMatches: DuoMatch[];
  duoStandings: DuoStanding[];
  duoTeamScores: DuoTeamScoreRow[];
}

type DuoSubTab = 'points' | 'matches' | 'teams' | 'stats';
type DuoMatchFilter = 'all' | 'completed' | 'scheduled';

export const DuoChampionshipView: React.FC<DuoChampionshipViewProps> = ({
  seasons,
  selectedSeasonId,
  onSelectSeason,
  duoTeams,
  duoMatches,
  duoStandings,
  duoTeamScores,
}) => {
  const [subTab, setSubTab] = useState<DuoSubTab>('points');
  const [matchFilter, setMatchFilter] = useState<DuoMatchFilter>('all');
  const [search, setSearch] = useState('');

  const activeSeason = seasons.find((s) => s.id === selectedSeasonId);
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
  const teamMap = useMemo(() => new Map(duoTeams.map((t) => [t.id, t])), [duoTeams]);

  const completedCount = seasonDuoMatches.filter((m) => m.status === 'completed').length;
  const totalRuns = seasonDuoMatches
    .filter((m) => m.status === 'completed')
    .reduce((sum, m) => sum + (m.inningsA?.runs || 0) + (m.inningsB?.runs || 0), 0);

  const filteredMatches = useMemo(() => {
    if (matchFilter === 'all') return seasonDuoMatches;
    return seasonDuoMatches.filter((m) => m.status === matchFilter);
  }, [seasonDuoMatches, matchFilter]);

  const filteredStats = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return duoTeamScores;
    return duoTeamScores.filter(
      (row) =>
        row.duoTeamName.toLowerCase().includes(q) ||
        row.shortName.toLowerCase().includes(q) ||
        row.player1Name.toLowerCase().includes(q) ||
        row.player2Name.toLowerCase().includes(q),
    );
  }, [duoTeamScores, search]);

  return (
    <div className="space-y-6">
      {/* Header & Season Selector */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs text-amber-400 font-medium tracking-wide">
            Separate Competition · 1 Duo Team = 2 Players · 2 Separate Matches Each
          </p>
          <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-white mt-0.5">
            Duo Championship
          </h1>
          <p className="text-sm text-slate-300 mt-1">
            Combined 2-player teams with separate fixtures, points table, and auto-calculated statistics.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <label htmlFor="duo-season-select" className="text-xs text-slate-300 whitespace-nowrap">
            Season
          </label>
          <select
            id="duo-season-select"
            value={selectedSeasonId}
            disabled={seasons.length === 0}
            onChange={(e) => onSelectSeason(e.target.value)}
            className="min-h-[44px] rounded-xl bg-[#0D152C] border border-white/15 px-3.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-amber-400 disabled:opacity-60"
          >
            {seasons.length === 0 ? (
              <option value="">No seasons yet</option>
            ) : (
              seasons.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))
            )}
          </select>
        </div>
      </div>

      {/* Overview Metrics */}
      <section aria-label="Duo Championship Overview" className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="dcpl-surface rounded-2xl p-4">
          <p className="text-xs text-slate-400">Duo Teams</p>
          <p className="font-mono-num text-2xl sm:text-3xl font-bold text-white mt-1">
            {seasonDuoTeams.length}
          </p>
        </div>
        <div className="dcpl-surface rounded-2xl p-4">
          <p className="text-xs text-slate-400">Duo Matches Played</p>
          <p className="font-mono-num text-2xl sm:text-3xl font-bold text-emerald-300 mt-1">
            {completedCount}
            <span className="text-sm text-slate-400 font-normal"> / {seasonDuoMatches.length}</span>
          </p>
        </div>
        <div className="dcpl-surface rounded-2xl p-4">
          <p className="text-xs text-slate-400">Combined Duo Runs</p>
          <p className="font-mono-num text-2xl sm:text-3xl font-bold text-amber-300 mt-1">
            {totalRuns.toLocaleString()}
          </p>
        </div>
        <div className="dcpl-surface rounded-2xl p-4">
          <p className="text-xs text-slate-400">Duo Leader</p>
          <p className="font-display text-lg sm:text-2xl font-bold text-white mt-1 leading-tight line-clamp-2">
            {duoStandings[0]?.duoTeamName || 'TBD'}
          </p>
          {duoStandings[0] && (
            <p className="text-[11px] text-slate-400 truncate">
              {duoStandings[0].player1Name} &amp; {duoStandings[0].player2Name}
            </p>
          )}
        </div>
      </section>

      {/* Sub-Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {[
          { id: 'points', label: 'Duo Points Table', icon: Trophy },
          { id: 'matches', label: 'Duo Matches', icon: Calendar },
          { id: 'teams', label: 'Duo Teams', icon: Users },
          { id: 'stats', label: 'Duo Statistics', icon: BarChart3 },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id as DuoSubTab)}
              className={`min-h-[44px] px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-amber-500 text-slate-950'
                  : 'dcpl-surface text-slate-200 hover:bg-white/10'
              }`}
            >
              <Icon className="w-4 h-4" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* SUB-TAB 1: DUO CHAMPIONSHIP POINTS TABLE */}
      {subTab === 'points' && (
        <section className="dcpl-surface rounded-2xl p-4 sm:p-6 space-y-4">
          <div>
            <h2 className="font-display text-2xl font-bold text-white">
              {activeSeason?.name || 'Selected Season'} · Duo Championship Points Table
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              One combined row per Duo Team. Points and runs are never mixed with Normal DCPL.
            </p>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[720px]">
              <thead>
                <tr className="border-b border-white/10 text-xs text-slate-400 text-left">
                  <th className="py-3 pr-2 font-medium">Pos</th>
                  <th className="py-3 pr-4 font-medium">Duo Team Name</th>
                  <th className="py-3 px-2 font-medium">Player 1</th>
                  <th className="py-3 px-2 font-medium">Player 2</th>
                  <th className="py-3 px-2 text-right font-medium">Played</th>
                  <th className="py-3 px-2 text-right font-medium">Wins</th>
                  <th className="py-3 px-2 text-right font-medium">Losses</th>
                  <th className="py-3 px-2 text-right font-medium">Total Runs</th>
                  <th className="py-3 px-2 text-right font-medium">NRR</th>
                  <th className="py-3 pl-2 text-right font-medium">Points</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {duoStandings.map((row, idx) => (
                  <tr key={row.id} className="hover:bg-white/5 transition-colors">
                    <td className="py-3.5 pr-2 font-mono-num text-xs font-semibold text-slate-300">
                      {idx + 1}
                    </td>
                    <td className="py-3.5 pr-4">
                      <div className="flex items-center gap-2.5">
                        <span
                          className="w-7 h-7 rounded-lg flex items-center justify-center font-display text-xs font-bold text-slate-950 shrink-0"
                          style={{ backgroundColor: row.primaryColor }}
                        >
                          {row.shortName}
                        </span>
                        <span className="font-semibold text-white whitespace-nowrap">{row.duoTeamName}</span>
                        {row.manualOverride && (
                          <span
                            title={row.manualNote || 'Manually adjusted by administrator'}
                            className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-sky-500/20 border border-sky-400/35 text-sky-300 shrink-0"
                          >
                            Manual Adj.
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3.5 px-2 text-slate-200 whitespace-nowrap">{row.player1Name}</td>
                    <td className="py-3.5 px-2 text-slate-200 whitespace-nowrap">{row.player2Name}</td>
                    <td className="py-3.5 px-2 text-right font-mono-num text-slate-200">{row.played}</td>
                    <td className="py-3.5 px-2 text-right font-mono-num font-semibold text-emerald-300">
                      {row.won}
                    </td>
                    <td className="py-3.5 px-2 text-right font-mono-num text-red-300">{row.lost}</td>
                    <td className="py-3.5 px-2 text-right font-mono-num font-semibold text-amber-200">
                      {row.runsScored}
                    </td>
                    <td
                      className={`py-3.5 px-2 text-right font-mono-num ${
                        row.netRunRate >= 0 ? 'text-emerald-300' : 'text-red-300'
                      }`}
                    >
                      {formatNRR(row.netRunRate)}
                    </td>
                    <td className="py-3.5 pl-2 text-right font-mono-num text-base font-bold text-amber-300">
                      {row.points}
                    </td>
                  </tr>
                ))}
                {duoStandings.length === 0 && (
                  <tr>
                    <td colSpan={10} className="py-8 text-center text-xs text-slate-400">
                      No data available. Add information from the Admin Panel.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* SUB-TAB 2: DUO MATCHES (SEPARATE MATCH RECORDS WITH ASSIGNED PLAYERS) */}
      {subTab === 'matches' && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-slate-300">
              Each Duo Team plays 2 separate matches. Every match displays its own unique ID, participating player per team, and simplified score.
            </p>
            <div className="flex items-center gap-2">
              {(['all', 'completed', 'scheduled'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setMatchFilter(f)}
                  className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold capitalize transition-colors ${
                    matchFilter === f
                      ? 'bg-amber-500 text-slate-950'
                      : 'dcpl-surface text-slate-200 hover:bg-white/10'
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filteredMatches.map((m) => {
              const teamA = teamMap.get(m.duoTeamAId);
              const teamB = teamMap.get(m.duoTeamBId);
              const innA = getDuoInningsForTeam(m, m.duoTeamAId);
              const innB = getDuoInningsForTeam(m, m.duoTeamBId);

              return (
                <article key={m.id} className="dcpl-surface rounded-2xl p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                    <div className="flex items-center gap-2">
                      <span className="font-mono-num font-semibold text-amber-300">
                        Duo Match #{m.matchNumber}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-num text-[11px] text-slate-400">{m.id}</span>
                    </div>
                    <span
                      className={`font-semibold capitalize ${
                        m.status === 'completed'
                          ? 'text-emerald-300'
                          : m.status === 'cancelled'
                            ? 'text-red-300'
                            : 'text-sky-300'
                      }`}
                    >
                      {m.status}
                    </span>
                  </div>

                  {/* Team A Row */}
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className="w-9 h-9 rounded-lg flex items-center justify-center font-display text-sm font-bold text-slate-950 shrink-0"
                          style={{ backgroundColor: teamA?.primaryColor || '#F59E0B' }}
                        >
                          {teamA?.shortName || 'DA'}
                        </span>
                        <div className="min-w-0">
                          <p className="font-semibold text-white truncate">
                            {teamA?.name || m.duoTeamAId}
                          </p>
                          <p className="text-xs text-amber-300 truncate">
                            Player {m.teamAPlayerSlot}: {m.teamAPlayerName}
                          </p>
                        </div>
                      </div>
                      <div className="text-right font-mono-num shrink-0">
                        {innA && m.status === 'completed' ? (
                          <>
                            <p className="text-base font-bold text-white">
                              {innA.runs}/{innA.wickets}
                            </p>
                            <p className="text-[11px] text-slate-400">
                              {formatOvers(innA.overs)} ov · RR {calculateRunRate(innA.runs, innA.overs).toFixed(2)}
                            </p>
                          </>
                        ) : (
                          <span className="text-xs text-slate-400">—</span>
                        )}
                      </div>
                    </div>

                    {/* Team B Row */}
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className="w-9 h-9 rounded-lg flex items-center justify-center font-display text-sm font-bold text-white shrink-0"
                          style={{ backgroundColor: teamB?.primaryColor || '#3B82F6' }}
                        >
                          {teamB?.shortName || 'DB'}
                        </span>
                        <div className="min-w-0">
                          <p className="font-semibold text-white truncate">
                            {teamB?.name || m.duoTeamBId}
                          </p>
                          <p className="text-xs text-sky-300 truncate">
                            Player {m.teamBPlayerSlot}: {m.teamBPlayerName}
                          </p>
                        </div>
                      </div>
                      <div className="text-right font-mono-num shrink-0">
                        {innB && m.status === 'completed' ? (
                          <>
                            <p className="text-base font-bold text-white">
                              {innB.runs}/{innB.wickets}
                            </p>
                            <p className="text-[11px] text-slate-400">
                              {formatOvers(innB.overs)} ov · RR {calculateRunRate(innB.runs, innB.overs).toFixed(2)}
                            </p>
                          </>
                        ) : (
                          <span className="text-xs text-slate-400">—</span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <p className="font-semibold text-amber-300">
                      {m.resultSummary ||
                        `Scheduled ${new Date(m.scheduledAt).toLocaleString([], {
                          dateStyle: 'medium',
                          timeStyle: 'short',
                        })}`}
                    </p>
                    <span className="flex items-center gap-1 text-slate-400">
                      <MapPin className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                      {m.venue}
                    </span>
                  </div>
                </article>
              );
            })}
            {filteredMatches.length === 0 && (
              <div className="dcpl-surface rounded-2xl p-8 text-center text-xs text-slate-400 md:col-span-2">
                No data available. Add information from the Admin Panel.
              </div>
            )}
          </div>
        </section>
      )}

      {/* SUB-TAB 3: DUO TEAMS (COMBINED 2-PLAYER TEAMS + 2-MATCH PROGRESS) */}
      {subTab === 'teams' && (
        <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {seasonDuoTeams.map((team) => {
            const standing = duoStandings.find((s) => s.duoTeamId === team.id);
            const teamMatches = seasonDuoMatches.filter(
              (m) => m.duoTeamAId === team.id || m.duoTeamBId === team.id,
            );
            const nonCancelledCount = teamMatches.filter((m) => m.status !== 'cancelled').length;

            return (
              <article key={team.id} className="dcpl-surface rounded-2xl p-5 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className="w-11 h-11 rounded-xl flex items-center justify-center font-display text-lg font-extrabold text-slate-950 shrink-0"
                      style={{ backgroundColor: team.primaryColor }}
                    >
                      {team.shortName}
                    </span>
                    <div className="min-w-0">
                      <h3 className="font-display text-2xl font-bold text-white truncate">
                        {team.name}
                      </h3>
                      <p className="text-xs text-slate-400 truncate">
                        {team.homeGround || 'DCPL Central Arena'} · Matches Scheduled: {nonCancelledCount}/2
                      </p>
                    </div>
                  </div>
                  <div className="text-right font-mono-num shrink-0">
                    <p className="text-lg font-bold text-amber-300">{standing?.points ?? 0} pts</p>
                    <p className="text-[11px] text-slate-400">
                      {standing?.won ?? 0}W - {standing?.lost ?? 0}L
                    </p>
                  </div>
                </div>

                {/* Both Registered Players of this 1 Combined Team */}
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="rounded-xl bg-white/[0.04] border border-white/10 p-3">
                    <p className="text-[11px] text-slate-400">Player 1</p>
                    <p className="text-sm font-semibold text-white mt-0.5 truncate">
                      {team.player1Name}
                    </p>
                  </div>
                  <div className="rounded-xl bg-white/[0.04] border border-white/10 p-3">
                    <p className="text-[11px] text-slate-400">Player 2</p>
                    <p className="text-sm font-semibold text-white mt-0.5 truncate">
                      {team.player2Name}
                    </p>
                  </div>
                </div>

                {/* Team's Separate Duo Matches */}
                <div className="pt-3 border-t border-white/10 space-y-2">
                  <p className="text-xs font-medium text-slate-400">Separate Match Assignments</p>
                  {teamMatches.length === 0 ? (
                    <p className="text-xs text-slate-400">No matches scheduled yet.</p>
                  ) : (
                    teamMatches.map((m) => {
                      const isA = m.duoTeamAId === team.id;
                      const opp = teamMap.get(isA ? m.duoTeamBId : m.duoTeamAId);
                      const assignedPlayer = isA ? m.teamAPlayerName : m.teamBPlayerName;
                      const slot = isA ? m.teamAPlayerSlot : m.teamBPlayerSlot;
                      return (
                        <div
                          key={m.id}
                          className="rounded-lg bg-white/[0.03] border border-white/5 px-3 py-2 flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="text-white font-medium truncate">
                              Match #{m.matchNumber} vs {opp?.name || 'Opponent'}
                            </p>
                            <p className="text-slate-400 truncate">
                              Represented by Player {slot}: {assignedPlayer}
                            </p>
                          </div>
                          <span className="font-mono-num text-amber-300 shrink-0 capitalize">
                            {m.status === 'completed'
                              ? m.winnerTeamId === team.id
                                ? 'Won'
                                : m.winnerTeamId
                                  ? 'Lost'
                                  : 'Tied'
                              : m.status}
                          </span>
                        </div>
                      );
                    })
                  )}
                </div>
              </article>
            );
          })}
          {seasonDuoTeams.length === 0 && (
            <div className="dcpl-surface rounded-2xl p-8 text-center text-xs text-slate-400 md:col-span-2">
              No data available. Add information from the Admin Panel.
            </div>
          )}
        </section>
      )}

      {/* SUB-TAB 4: DUO CHAMPIONSHIP TEAM STATISTICS */}
      {subTab === 'stats' && (
        <section className="dcpl-surface rounded-2xl p-4 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-2xl font-bold text-white">
                {activeSeason?.name || 'Selected Season'} · Duo Team Statistics
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Auto-calculated from completed Duo Championship matches only.
              </p>
            </div>
            <div className="relative sm:w-64">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search duo team or player..."
                aria-label="Search Duo team statistics"
                className="w-full min-h-[44px] pl-10 pr-4 rounded-xl bg-[#0D152C] border border-white/15 text-sm text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-400"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[700px]">
              <thead>
                <tr className="border-b border-white/10 text-xs text-slate-400 text-left">
                  <th className="py-3 pr-2 font-medium">Rank</th>
                  <th className="py-3 pr-4 font-medium">Duo Team</th>
                  <th className="py-3 px-2 text-right font-medium">Matches</th>
                  <th className="py-3 px-2 text-right font-medium">Runs Scored</th>
                  <th className="py-3 px-2 text-right font-medium">Runs Conceded</th>
                  <th className="py-3 px-2 text-right font-medium">Wins</th>
                  <th className="py-3 px-2 text-right font-medium">Losses</th>
                  <th className="py-3 px-2 text-right font-medium">NRR</th>
                  <th className="py-3 pl-2 text-right font-medium">Points</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {filteredStats.map((row, idx) => (
                  <tr key={row.duoTeamId} className="hover:bg-white/5 transition-colors">
                    <td className="py-3.5 pr-2 font-mono-num text-xs text-slate-400">{idx + 1}</td>
                    <td className="py-3.5 pr-4">
                      <div className="flex items-center gap-2.5">
                        <span
                          className="w-7 h-7 rounded-lg flex items-center justify-center font-display text-xs font-bold text-slate-950 shrink-0"
                          style={{ backgroundColor: row.primaryColor }}
                        >
                          {row.shortName}
                        </span>
                        <div>
                          <p className="font-semibold text-white whitespace-nowrap">{row.duoTeamName}</p>
                          <p className="text-xs text-slate-400 whitespace-nowrap">
                            {row.player1Name} &amp; {row.player2Name}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="py-3.5 px-2 text-right font-mono-num text-slate-200">
                      {row.matchesPlayed}
                    </td>
                    <td className="py-3.5 px-2 text-right font-mono-num font-semibold text-amber-300">
                      {row.runsScored}
                    </td>
                    <td className="py-3.5 px-2 text-right font-mono-num text-slate-300">
                      {row.runsConceded}
                    </td>
                    <td className="py-3.5 px-2 text-right font-mono-num font-semibold text-emerald-300">
                      {row.wins}
                    </td>
                    <td className="py-3.5 px-2 text-right font-mono-num text-red-300">{row.losses}</td>
                    <td
                      className={`py-3.5 px-2 text-right font-mono-num ${
                        row.netRunRate >= 0 ? 'text-emerald-300' : 'text-red-300'
                      }`}
                    >
                      {formatNRR(row.netRunRate)}
                    </td>
                    <td className="py-3.5 pl-2 text-right font-mono-num text-base font-bold text-amber-300">
                      {row.points}
                    </td>
                  </tr>
                ))}
                {filteredStats.length === 0 && (
                  <tr>
                    <td colSpan={9} className="py-8 text-center text-xs text-slate-400">
                      No data available. Add information from the Admin Panel.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
};
