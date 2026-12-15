import React, { useMemo, useState } from 'react';
import { Award, BarChart3, Scale, Search, Trophy } from 'lucide-react';
import type { DuoTeamScoreRow, Match, Season, Team, TeamScoreRow } from '../types/cricket';
import { calculateTeamRecords, formatNRR } from '../utils/cricketEngine';

interface StatsAndRecordsViewProps {
  teamScores: TeamScoreRow[];
  duoTeamScores: DuoTeamScoreRow[];
  matches: Match[];
  teams: Team[];
  seasons: Season[];
  selectedSeasonId: string;
  onSelectSeason: (seasonId: string) => void;
}

type ScoresSubTab = 'scores' | 'duo_scores' | 'compare' | 'records';

export const StatsAndRecordsView: React.FC<StatsAndRecordsViewProps> = ({
  teamScores,
  duoTeamScores,
  matches,
  teams,
  seasons,
  selectedSeasonId,
  onSelectSeason,
}) => {
  const [subTab, setSubTab] = useState<ScoresSubTab>('scores');
  const [search, setSearch] = useState('');

  const activeSeason = seasons.find((s) => s.id === selectedSeasonId);
  const teamMap = useMemo(() => new Map(teams.map((t) => [t.id, t])), [teams]);
  const teamRecords = useMemo(
    () => calculateTeamRecords(matches, teams, seasons),
    [matches, teams, seasons],
  );
  const completedSeasons = useMemo(
    () => seasons.filter((s) => s.status === 'completed' || s.championTeamId),
    [seasons],
  );

  const [compareA, setCompareA] = useState<string>(() => teamScores[0]?.teamId || '');
  const [compareB, setCompareB] = useState<string>(() => teamScores[1]?.teamId || teamScores[0]?.teamId || '');

  const teamA: TeamScoreRow | undefined =
    teamScores.find((s) => s.teamId === compareA) || teamScores[0];
  const teamB: TeamScoreRow | undefined =
    teamScores.find((s) => s.teamId === compareB) || teamScores[1] || teamScores[0];

  const filteredScores = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return teamScores;
    return teamScores.filter(
      (row) =>
        row.teamName.toLowerCase().includes(q) ||
        row.shortName.toLowerCase().includes(q) ||
        row.playerName.toLowerCase().includes(q),
    );
  }, [teamScores, search]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-white">
            Team Scores & Records
          </h1>
          <p className="text-sm text-slate-300 mt-1">
            Automatically calculated from saved match results. Previous seasons remain strictly separate.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <label htmlFor="scores-season-select" className="text-xs text-slate-300 whitespace-nowrap">
            Season
          </label>
          <select
            id="scores-season-select"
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

      {/* Sub-navigation Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {[
          { id: 'scores', label: 'Normal DCPL Scores', icon: BarChart3 },
          { id: 'duo_scores', label: 'Duo Championship Stats', icon: Trophy },
          { id: 'compare', label: 'Team Comparison', icon: Scale },
          { id: 'records', label: 'Team Records & Champions', icon: Award },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id as ScoresSubTab)}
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

      {/* TAB 1: AUTOMATIC TEAM SCORES */}
      {subTab === 'scores' && (
        <section className="dcpl-surface rounded-2xl p-4 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-2xl font-bold text-white">
                {activeSeason?.name || 'Selected Season'} · Team Scores
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Auto-calculated from completed matches in this season only.
              </p>
            </div>
            <div className="relative sm:w-64">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search team or player..."
                aria-label="Search team scores"
                className="w-full min-h-[44px] pl-10 pr-4 rounded-xl bg-[#0D152C] border border-white/15 text-sm text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-400"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[680px]">
              <thead>
                <tr className="border-b border-white/10 text-xs text-slate-400 text-left">
                  <th className="py-3 pr-2 font-medium">#</th>
                  <th className="py-3 pr-4 font-medium">Team</th>
                  <th className="py-3 px-2 text-right font-medium">Matches Played</th>
                  <th className="py-3 px-2 text-right font-medium">Runs Scored</th>
                  <th className="py-3 px-2 text-right font-medium">Runs Conceded</th>
                  <th className="py-3 px-2 text-right font-medium">Wins</th>
                  <th className="py-3 px-2 text-right font-medium">Losses</th>
                  <th className="py-3 px-2 text-right font-medium">NRR</th>
                  <th className="py-3 pl-2 text-right font-medium">Points</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {filteredScores.map((row, idx) => (
                  <tr key={row.teamId} className="hover:bg-white/5 transition-colors">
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
                          <p className="font-semibold text-white whitespace-nowrap">{row.teamName}</p>
                          <p className="text-xs text-slate-400 whitespace-nowrap">{row.playerName}</p>
                        </div>
                      </div>
                    </td>
                    <td className="py-3.5 px-2 text-right font-mono-num text-slate-200">{row.matchesPlayed}</td>
                    <td className="py-3.5 px-2 text-right font-mono-num font-semibold text-amber-300">{row.runsScored}</td>
                    <td className="py-3.5 px-2 text-right font-mono-num text-slate-300">{row.runsConceded}</td>
                    <td className="py-3.5 px-2 text-right font-mono-num font-semibold text-emerald-300">{row.wins}</td>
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
                {filteredScores.length === 0 && (
                  <tr>
                    <td colSpan={9} className="py-8 text-center text-xs text-slate-400">
                      No data available. Add information from the Admin Panel.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <p className="text-xs text-slate-400 pt-2 border-t border-white/10">
            Normal DCPL team scores update automatically whenever an administrator saves or updates a match result.
          </p>
        </section>
      )}

      {/* TAB 1B: SEPARATE DUO CHAMPIONSHIP STATISTICS */}
      {subTab === 'duo_scores' && (
        <section className="dcpl-surface rounded-2xl p-4 sm:p-6 space-y-4">
          <div>
            <h2 className="font-display text-2xl font-bold text-white">
              {activeSeason?.name || 'Selected Season'} · Duo Championship Statistics
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Strictly separate from Normal DCPL. Calculated from completed Duo Championship matches only.
            </p>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[700px]">
              <thead>
                <tr className="border-b border-white/10 text-xs text-slate-400 text-left">
                  <th className="py-3 pr-2 font-medium">#</th>
                  <th className="py-3 pr-4 font-medium">Duo Team</th>
                  <th className="py-3 px-2 text-right font-medium">Matches Played</th>
                  <th className="py-3 px-2 text-right font-medium">Runs Scored</th>
                  <th className="py-3 px-2 text-right font-medium">Runs Conceded</th>
                  <th className="py-3 px-2 text-right font-medium">Wins</th>
                  <th className="py-3 px-2 text-right font-medium">Losses</th>
                  <th className="py-3 px-2 text-right font-medium">NRR</th>
                  <th className="py-3 pl-2 text-right font-medium">Points</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {duoTeamScores.map((row, idx) => (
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
                    <td className="py-3.5 px-2 text-right font-mono-num text-slate-200">{row.matchesPlayed}</td>
                    <td className="py-3.5 px-2 text-right font-mono-num font-semibold text-amber-300">{row.runsScored}</td>
                    <td className="py-3.5 px-2 text-right font-mono-num text-slate-300">{row.runsConceded}</td>
                    <td className="py-3.5 px-2 text-right font-mono-num font-semibold text-emerald-300">{row.wins}</td>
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
                {duoTeamScores.length === 0 && (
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

      {/* TAB 2: SIDE-BY-SIDE TEAM COMPARISON */}
      {subTab === 'compare' && (!teamA || !teamB || teamScores.length < 2) && (
        <section className="dcpl-surface rounded-2xl p-8 text-center space-y-2">
          <Scale className="w-8 h-8 text-amber-400/70 mx-auto" />
          <p className="font-display text-xl font-bold text-white">Not Enough Teams to Compare</p>
          <p className="text-xs text-slate-400 max-w-md mx-auto">
            At least two registered teams in the selected season are required for side-by-side comparison.
          </p>
        </section>
      )}
      {subTab === 'compare' && teamA && teamB && teamScores.length >= 2 && (
        <section className="dcpl-surface rounded-2xl p-5 sm:p-6 space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="compare-team-a" className="block text-xs text-amber-300 font-medium mb-1.5">
                Team A
              </label>
              <select
                id="compare-team-a"
                value={teamA.teamId}
                onChange={(e) => setCompareA(e.target.value)}
                className="w-full min-h-[44px] rounded-xl bg-[#0D152C] border border-white/15 px-3.5 text-sm text-white"
              >
                {teamScores.map((s) => (
                  <option key={s.teamId} value={s.teamId}>
                    {s.teamName} ({s.playerName})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="compare-team-b" className="block text-xs text-sky-300 font-medium mb-1.5">
                Team B
              </label>
              <select
                id="compare-team-b"
                value={teamB.teamId}
                onChange={(e) => setCompareB(e.target.value)}
                className="w-full min-h-[44px] rounded-xl bg-[#0D152C] border border-white/15 px-3.5 text-sm text-white"
              >
                {teamScores.map((s) => (
                  <option key={s.teamId} value={s.teamId}>
                    {s.teamName} ({s.playerName})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="divide-y divide-white/10">
            {[
              { label: 'Matches Played', a: teamA.matchesPlayed, b: teamB.matchesPlayed, higherBetter: true },
              { label: 'Total Runs Scored', a: teamA.runsScored, b: teamB.runsScored, higherBetter: true },
              { label: 'Total Runs Conceded', a: teamA.runsConceded, b: teamB.runsConceded, higherBetter: false },
              { label: 'Wins', a: teamA.wins, b: teamB.wins, higherBetter: true },
              { label: 'Losses', a: teamA.losses, b: teamB.losses, higherBetter: false },
              { label: 'Points', a: teamA.points, b: teamB.points, higherBetter: true },
            ].map((row) => {
              const maxVal = Math.max(row.a, row.b, 1);
              const aWins = row.higherBetter ? row.a > row.b : row.a < row.b;
              const bWins = row.higherBetter ? row.b > row.a : row.b < row.a;
              return (
                <div key={row.label} className="py-3.5 space-y-2">
                  <div className="flex items-center justify-between text-sm font-mono-num">
                    <span className={aWins ? 'font-bold text-amber-300' : 'text-slate-300'}>{row.a}</span>
                    <span className="font-sans text-xs font-medium text-slate-300">{row.label}</span>
                    <span className={bWins ? 'font-bold text-sky-300' : 'text-slate-300'}>{row.b}</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="h-2 rounded-full bg-white/10 overflow-hidden flex justify-end">
                      <div
                        className="h-full bg-amber-400 rounded-full"
                        style={{ width: `${Math.min(100, (row.a / maxVal) * 100)}%` }}
                      />
                    </div>
                    <div className="h-2 rounded-full bg-white/10 overflow-hidden">
                      <div
                        className="h-full bg-sky-400 rounded-full"
                        style={{ width: `${Math.min(100, (row.b / maxVal) * 100)}%` }}
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* TAB 3: ALL-TIME TEAM RECORDS & CHAMPIONS */}
      {subTab === 'records' && (
        <div className="space-y-6">
          <section className="dcpl-surface rounded-2xl p-5 sm:p-6 space-y-4">
            <h2 className="font-display text-2xl font-bold text-white">All-Time Team Records</h2>
            {teamRecords.length === 0 ? (
              <p className="text-xs text-slate-400 py-4">
                No data available. Add information from the Admin Panel.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {teamRecords.map((rec) => (
                  <div
                    key={rec.label}
                    className="rounded-xl bg-white/[0.03] border border-white/10 p-4 space-y-1.5"
                  >
                    <p className="text-xs text-slate-400">{rec.label}</p>
                    <p className="font-mono-num text-2xl font-bold text-amber-300">{rec.value}</p>
                    <p className="text-sm font-semibold text-white">{rec.holderName}</p>
                    <p className="text-xs text-slate-400">{rec.context}</p>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="dcpl-surface rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Trophy className="w-5 h-5 text-amber-400" />
              <h2 className="font-display text-2xl font-bold text-white">DCPL Season Champions</h2>
            </div>
            {completedSeasons.length === 0 ? (
              <p className="text-xs text-slate-400 py-4">
                No completed seasons archived yet. Champions will appear here once finalized.
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {completedSeasons.map((season) => {
                  const champ = season.championTeamId ? teamMap.get(season.championTeamId) : undefined;
                  const runner = season.runnerUpTeamId ? teamMap.get(season.runnerUpTeamId) : undefined;
                  return (
                    <div
                      key={season.id}
                      className="rounded-xl bg-white/[0.04] border border-amber-500/25 p-4 flex items-center justify-between gap-4"
                    >
                      <div className="space-y-1">
                        <p className="text-xs text-amber-300 font-medium">{season.name}</p>
                        <p className="font-display text-2xl font-bold text-white">
                          {champ?.name || 'Champion TBD'}
                        </p>
                        <p className="text-xs text-slate-300">
                          {champ?.captainName ? `Player: ${champ.captainName} · ` : ''}Runner-up: {runner?.name || '—'}
                        </p>
                      </div>
                      <span className="font-mono-num text-2xl font-bold text-amber-300">{season.year}</span>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
};
