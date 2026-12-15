import React, { useState } from 'react';
import { Award, Trophy } from 'lucide-react';
import type { DuoStanding, Match, Season, Standing, Team } from '../types/cricket';
import { formatNRR } from '../utils/cricketEngine';

interface PointsAndPlayoffsViewProps {
  seasons: Season[];
  selectedSeasonId: string;
  onSelectSeason: (id: string) => void;
  standings: Standing[];
  duoStandings: DuoStanding[];
  matches: Match[];
  teams: Team[];
  onOpenMatch: (matchId: string) => void;
}

export const PointsAndPlayoffsView: React.FC<PointsAndPlayoffsViewProps> = ({
  seasons,
  selectedSeasonId,
  onSelectSeason,
  standings,
  duoStandings,
  matches,
  teams,
  onOpenMatch,
}) => {
  const [competition, setCompetition] = useState<'normal' | 'duo'>('normal');
  const teamMap = new Map(teams.map((t) => [t.id, t]));
  const seasonMatches = matches.filter((m) => m.seasonId === selectedSeasonId);

  const q1 = seasonMatches.find((m) => m.stage === 'qualifier1');
  const elim = seasonMatches.find((m) => m.stage === 'eliminator');
  const q2 = seasonMatches.find((m) => m.stage === 'qualifier2');
  const finalMatch = seasonMatches.find((m) => m.stage === 'final');

  const top4 = standings.slice(0, 4);
  const completedSeasons = seasons.filter((s) => s.status === 'completed' || s.championTeamId);

  return (
    <div className="space-y-6 sm:space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-white">
            Points Table & Playoffs
          </h1>
          <p className="text-sm text-slate-300 mt-1">
            Automatically calculated standings with official cricket all-out Net Run Rate rules.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <label htmlFor="points-season-select" className="text-xs text-slate-300">
            Season
          </label>
          <select
            id="points-season-select"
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

      {/* Separate Competition Switcher */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setCompetition('normal')}
          className={`min-h-[42px] px-4 rounded-xl text-xs sm:text-sm font-semibold transition-colors ${
            competition === 'normal'
              ? 'bg-amber-500 text-slate-950'
              : 'dcpl-surface text-slate-200 hover:bg-white/10'
          }`}
        >
          Normal DCPL Points Table
        </button>
        <button
          type="button"
          onClick={() => setCompetition('duo')}
          className={`min-h-[42px] px-4 rounded-xl text-xs sm:text-sm font-semibold transition-colors ${
            competition === 'duo'
              ? 'bg-amber-500 text-slate-950'
              : 'dcpl-surface text-slate-200 hover:bg-white/10'
          }`}
        >
          Duo Championship Points Table
        </button>
      </div>

      {competition === 'duo' ? (
        <section className="dcpl-surface rounded-2xl p-4 sm:p-6 overflow-x-auto space-y-4">
          <div>
            <h2 className="font-display text-2xl font-bold text-white">
              Duo Championship Points Table
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Strictly separate from Normal DCPL. Each combined 2-player Duo Team appears once.
            </p>
          </div>
          <table className="w-full text-sm min-w-[700px]">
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
                  <td className="py-3.5 px-2 text-right font-mono-num text-slate-300">{row.played}</td>
                  <td className="py-3.5 px-2 text-right font-mono-num text-emerald-300 font-semibold">{row.won}</td>
                  <td className="py-3.5 px-2 text-right font-mono-num text-slate-300">{row.lost}</td>
                  <td className="py-3.5 px-2 text-right font-mono-num text-amber-200 font-semibold">{row.runsScored}</td>
                  <td className="py-3.5 pl-2 text-right font-mono-num text-base font-bold text-amber-300">{row.points}</td>
                </tr>
              ))}
              {duoStandings.length === 0 && (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-xs text-slate-400">
                    No data available. Add information from the Admin Panel.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </section>
      ) : (
      <>
      {/* Points Table */}
      <section className="dcpl-surface rounded-2xl p-4 sm:p-6 overflow-x-auto">
        <table className="w-full text-sm min-w-[600px]">
          <thead>
            <tr className="border-b border-white/10 text-xs text-slate-400 text-left">
              <th className="py-3 pr-2 font-medium">Pos</th>
              <th className="py-3 pr-4 font-medium">Franchise</th>
              <th className="py-3 px-2 text-right font-medium">P</th>
              <th className="py-3 px-2 text-right font-medium">W</th>
              <th className="py-3 px-2 text-right font-medium">L</th>
              <th className="py-3 px-2 text-right font-medium">T/NR</th>
              <th className="py-3 px-2 text-right font-medium">NRR</th>
              <th className="py-3 px-2 text-right font-medium">Pts</th>
              <th className="py-3 pl-3 text-right font-medium">Recent Form</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {standings.map((row, idx) => (
              <tr
                key={row.id}
                className={`hover:bg-white/5 transition-colors ${
                  idx === 3 ? 'border-b-2 border-amber-500/40' : ''
                }`}
              >
                <td className="py-3.5 pr-2 font-mono-num text-xs font-semibold text-slate-300">
                  {idx + 1}
                </td>
                <td className="py-3.5 pr-4">
                  <div className="flex items-center gap-2.5">
                    {(() => {
                      const teamObj = teamMap.get(row.teamId);
                      return (
                        <span
                          className="w-7 h-7 rounded-lg flex items-center justify-center font-display text-xs font-bold text-slate-950 shrink-0 overflow-hidden"
                          style={{ backgroundColor: row.primaryColor }}
                        >
                          {teamObj?.logoUrl ? (
                            <img
                              src={teamObj.logoUrl}
                              alt={row.teamName}
                              className="w-full h-full object-cover"
                              referrerPolicy="no-referrer"
                            />
                          ) : (
                            row.shortName
                          )}
                        </span>
                      );
                    })()}
                    <span className="font-semibold text-white whitespace-nowrap">{row.teamName}</span>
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
                <td className="py-3.5 px-2 text-right font-mono-num text-slate-300">{row.played}</td>
                <td className="py-3.5 px-2 text-right font-mono-num text-emerald-300 font-semibold">{row.won}</td>
                <td className="py-3.5 px-2 text-right font-mono-num text-slate-300">{row.lost}</td>
                <td className="py-3.5 px-2 text-right font-mono-num text-slate-400">
                  {row.tied + row.noResult}
                </td>
                <td
                  className={`py-3.5 px-2 text-right font-mono-num font-medium ${
                    row.netRunRate >= 0 ? 'text-emerald-300' : 'text-red-300'
                  }`}
                >
                  {formatNRR(row.netRunRate)}
                </td>
                <td className="py-3.5 px-2 text-right font-mono-num text-base font-bold text-amber-300">
                  {row.points}
                </td>
                <td className="py-3.5 pl-3 text-right">
                  <div className="inline-flex items-center gap-1">
                    {row.form.length === 0 ? (
                      <span className="text-xs text-slate-500">—</span>
                    ) : (
                      row.form.map((f, i) => (
                        <span
                          key={`${row.id}-f-${i}`}
                          className={`font-mono-num w-5 h-5 rounded text-[11px] font-bold inline-flex items-center justify-center ${
                            f === 'W'
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : f === 'L'
                                ? 'bg-red-500/20 text-red-300'
                                : 'bg-white/10 text-slate-300'
                          }`}
                        >
                          {f}
                        </span>
                      ))
                    )}
                  </div>
                </td>
              </tr>
            ))}
            {standings.length === 0 && (
              <tr>
                <td colSpan={9} className="py-8 text-center text-xs text-slate-400">
                  No data available. Add information from the Admin Panel.
                </td>
              </tr>
            )}
          </tbody>
        </table>
        <p className="text-xs text-slate-400 mt-4">
          Top 4 teams qualify for the Page Playoff bracket (amber divider after #4).
        </p>
      </section>

      {/* Playoff Bracket */}
      <section className="dcpl-surface rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Trophy className="w-5 h-5 text-amber-400" />
          <h2 className="font-display text-2xl font-bold text-white">Playoff Bracket</h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            {
              title: 'Qualifier 1',
              subtitle: '#1 vs #2 · Winner to Final',
              match: q1,
              fallbackA: top4[0]?.teamName || 'Seed #1',
              fallbackB: top4[1]?.teamName || 'Seed #2',
            },
            {
              title: 'Eliminator',
              subtitle: '#3 vs #4 · Knockout',
              match: elim,
              fallbackA: top4[2]?.teamName || 'Seed #3',
              fallbackB: top4[3]?.teamName || 'Seed #4',
            },
            {
              title: 'Qualifier 2',
              subtitle: 'Loser Q1 vs Winner Elim',
              match: q2,
              fallbackA: 'Loser Qualifier 1',
              fallbackB: 'Winner Eliminator',
            },
            {
              title: 'DCPL Grand Final',
              subtitle: 'Championship Match',
              match: finalMatch,
              fallbackA: 'Winner Qualifier 1',
              fallbackB: 'Winner Qualifier 2',
            },
          ].map((slot) => {
            const nameA = slot.match ? teamMap.get(slot.match.teamAId)?.name || slot.fallbackA : slot.fallbackA;
            const nameB = slot.match ? teamMap.get(slot.match.teamBId)?.name || slot.fallbackB : slot.fallbackB;
            return (
              <div
                key={slot.title}
                className="rounded-xl bg-white/[0.03] border border-white/10 p-4 flex flex-col justify-between gap-3"
              >
                <div>
                  <p className="font-display text-lg font-bold text-amber-300">{slot.title}</p>
                  <p className="text-xs text-slate-400">{slot.subtitle}</p>
                </div>
                <div className="space-y-1.5 text-sm">
                  <p className="font-semibold text-white">{nameA}</p>
                  <p className="text-xs text-slate-500">vs</p>
                  <p className="font-semibold text-white">{nameB}</p>
                </div>
                {slot.match ? (
                  <button
                    type="button"
                    onClick={() => onOpenMatch(slot.match!.id)}
                    className="text-left text-xs font-semibold text-amber-300 hover:text-amber-200 pt-2 border-t border-white/10"
                  >
                    {slot.match.resultSummary || 'View Playoff Match →'}
                  </button>
                ) : (
                  <p className="text-xs text-slate-400 pt-2 border-t border-white/10">
                    Projected from current standings
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Champions History */}
      <section className="dcpl-surface rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Award className="w-5 h-5 text-amber-400" />
          <h2 className="font-display text-2xl font-bold text-white">Champions History</h2>
        </div>

        {completedSeasons.length === 0 ? (
          <p className="text-xs text-slate-400 py-4">
            No completed seasons archived yet. Season champions will appear here once finalized.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {completedSeasons.map((season) => {
              const champ = season.championTeamId ? teamMap.get(season.championTeamId) : undefined;
              const runner = season.runnerUpTeamId ? teamMap.get(season.runnerUpTeamId) : undefined;
              return (
                <div
                  key={season.id}
                  className="rounded-xl bg-white/[0.03] border border-white/10 p-4 flex items-center justify-between gap-4"
                >
                  <div className="space-y-1">
                    <p className="text-xs text-amber-400 font-medium">{season.name}</p>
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
      </>
      )}
    </div>
  );
};
