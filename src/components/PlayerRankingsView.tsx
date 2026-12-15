import React, { useMemo, useState } from 'react';
import { ArrowRight, BarChart3, Trophy } from 'lucide-react';
import type {
  PlayerCareerProfile,
  PlayerRankingCategory,
  PlayerRankingScope,
  PlayerStatus,
  Season,
} from '../types/cricket';
import { calculatePlayerRankings } from '../utils/playerCareerEngine';

function getRankingStatusTagClass(status?: PlayerStatus): string {
  switch (status) {
    case 'Retired':
      return 'bg-amber-500/20 border-amber-400/40 text-amber-200';
    case 'Left DCPL':
      return 'bg-rose-500/20 border-rose-400/40 text-rose-200';
    case 'Suspended':
      return 'bg-red-600/25 border-red-400/40 text-red-200';
    default:
      return 'bg-slate-500/20 border-slate-400/35 text-slate-300';
  }
}

interface PlayerRankingsViewProps {
  profiles: PlayerCareerProfile[];
  seasons: Season[];
  activeSeasonId: string;
  onOpenPlayerProfile: (careerId: string) => void;
}

const CATEGORIES: Array<{ id: PlayerRankingCategory; label: string; description: string }> = [
  {
    id: 'overall',
    label: 'Overall Rankings',
    description: 'Composite DCPL player rating combining official runs, wickets, match wins, awards, and titles.',
  },
  {
    id: 'runs',
    label: 'Most Runs',
    description: 'Ranked strictly by verified individual batting runs across official DCPL scorecards.',
  },
  {
    id: 'wickets',
    label: 'Most Wickets',
    description: 'Ranked strictly by verified individual wickets taken across official DCPL scorecards.',
  },
  {
    id: 'wins',
    label: 'Most Wins',
    description: 'Ranked by total completed DCPL matches won.',
  },
  {
    id: 'winPct',
    label: 'Best Win %',
    description: 'Ranked by winning percentage across all decided matches (ties/no-results excluded).',
  },
];

export const PlayerRankingsView: React.FC<PlayerRankingsViewProps> = ({
  profiles,
  seasons,
  activeSeasonId,
  onOpenPlayerProfile,
}) => {
  const [category, setCategory] = useState<PlayerRankingCategory>('overall');
  const [scope, setScope] = useState<PlayerRankingScope>('all_time');
  const [previousSeasonId, setPreviousSeasonId] = useState<string>('all_previous');

  const previousSeasons = useMemo(
    () =>
      seasons
        .filter((s) => s.isDemo !== true && s.id !== activeSeasonId)
        .sort((a, b) => b.year - a.year),
    [seasons, activeSeasonId],
  );

  const activeSeason = useMemo(
    () => seasons.find((s) => s.id === activeSeasonId) || seasons[0],
    [seasons, activeSeasonId],
  );

  const rows = useMemo(
    () =>
      calculatePlayerRankings(profiles, {
        category,
        scope,
        activeSeasonId,
        previousSeasonId,
      }),
    [profiles, category, scope, activeSeasonId, previousSeasonId],
  );

  const activeCategoryMeta = CATEGORIES.find((c) => c.id === category) || CATEGORIES[0];
  const leader = rows[0] || null;

  return (
    <div className="space-y-6">
      {/* HEADER & FILTERS */}
      <section className="dcpl-electric-hero rounded-2xl p-6 sm:p-8 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="space-y-1.5">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-sky-400">
              DCPL Official Leaderboard
            </p>
            <h1 className="font-display text-3xl sm:text-5xl font-extrabold text-white uppercase tracking-tight">
              DCPL Player Rankings
            </h1>
            <p className="text-sm text-slate-300 max-w-2xl">{activeCategoryMeta.description}</p>
          </div>

          {/* TIMEFRAME FILTER */}
          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2 w-full lg:w-auto">
            <div
              role="group"
              aria-label="Ranking Timeframe Filter"
              className="grid grid-cols-3 sm:inline-flex w-full sm:w-auto gap-1 rounded-xl bg-[#060A16]/90 border border-white/15 p-1"
            >
              {(
                [
                  ['all_time', 'All-Time'],
                  ['current_season', 'Current Season'],
                  ['previous_season', 'Previous Seasons'],
                ] as const
              ).map(([scopeId, label]) => (
                <button
                  key={scopeId}
                  type="button"
                  onClick={() => setScope(scopeId)}
                  className={`min-h-[40px] px-2 sm:px-4 py-1.5 rounded-lg text-[11px] sm:text-xs font-semibold transition-colors text-center leading-tight flex items-center justify-center ${
                    scope === scopeId
                      ? 'bg-sky-500 text-slate-950'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {scope === 'previous_season' && previousSeasons.length > 0 && (
              <select
                aria-label="Select Previous Season"
                value={previousSeasonId}
                onChange={(e) => setPreviousSeasonId(e.target.value)}
                className="min-h-[44px] rounded-xl bg-[#060A16]/90 border border-white/15 px-3 text-xs font-semibold text-white"
              >
                <option value="all_previous">All Previous Seasons</option>
                {previousSeasons.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.year})
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>

        {/* 5 CATEGORY TABS */}
        <div className="flex flex-wrap gap-2 pt-2 border-t border-white/10" role="tablist" aria-label="Ranking Categories">
          {CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              role="tab"
              aria-selected={category === cat.id}
              onClick={() => setCategory(cat.id)}
              className={`min-h-[42px] px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-colors ${
                category === cat.id
                  ? 'bg-sky-500 text-slate-950'
                  : 'bg-white/[0.05] border border-white/10 text-slate-200 hover:bg-white/10 hover:text-white'
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>
      </section>

      {/* #1 RANKED SPOTLIGHT CARD (TEXT-ONLY) */}
      {leader && (
        <section className="dcpl-career-card rounded-2xl p-5 sm:p-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <div className="w-14 h-14 rounded-2xl bg-sky-500/20 border border-sky-400/45 flex flex-col items-center justify-center shrink-0">
                <span className="text-[10px] uppercase tracking-wider text-sky-300 font-semibold">
                  {leader.isTied ? 'Tied' : 'No.'}
                </span>
                <span className="font-display text-2xl font-extrabold text-white font-mono-num leading-none">
                  {leader.rank}
                </span>
              </div>
              <div>
                <span className="text-[11px] uppercase tracking-widest text-sky-400 font-semibold block">
                  {activeCategoryMeta.label} Leader ·{' '}
                  {scope === 'all_time'
                    ? 'All-Time'
                    : scope === 'current_season'
                      ? activeSeason?.name || 'Current Season'
                      : 'Previous Seasons'}
                </span>
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="font-display text-3xl font-extrabold text-white uppercase tracking-tight">
                    {leader.playerName}
                  </h2>
                  {leader.playerStatus && leader.playerStatus !== 'Active' && (
                    <span
                      className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded border ${getRankingStatusTagClass(
                        leader.playerStatus,
                      )}`}
                    >
                      {leader.playerStatus}
                    </span>
                  )}
                </div>
                <p className="text-xs sm:text-sm text-slate-300">
                  {leader.teamName} · {leader.matches}M · {leader.wins}W · {leader.runs} Runs · {leader.wickets} Wkts
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between sm:justify-end gap-5">
              <div className="text-left sm:text-right">
                <span className="block text-[11px] uppercase tracking-wider text-slate-400">
                  {leader.primaryMetricLabel}
                </span>
                <span className="font-display text-4xl font-extrabold text-sky-400 font-mono-num">
                  {leader.primaryMetricValue}
                </span>
              </div>
              <button
                type="button"
                onClick={() => onOpenPlayerProfile(leader.careerId)}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-sky-500 text-slate-950 font-semibold text-sm hover:bg-sky-400 inline-flex items-center gap-1.5 shrink-0"
              >
                Profile
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </section>
      )}

      {/* RANKINGS TABLE */}
      <section className="dcpl-career-card rounded-2xl overflow-hidden">
        {rows.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <BarChart3 className="w-10 h-10 text-sky-400/70 mx-auto" />
            <h2 className="font-display text-2xl font-bold text-white uppercase">
              No Qualifying Ranking Data Yet
            </h2>
            <p className="text-sm text-slate-400 max-w-md mx-auto">
              No data available. Add information from the Admin Panel.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs sm:text-sm">
              <thead>
                <tr className="bg-[#060A16]/90 border-b border-white/10 text-[11px] uppercase tracking-wider text-slate-400">
                  <th className="py-3.5 pl-5 pr-3 w-16">Pos</th>
                  <th className="py-3.5 px-3">Player</th>
                  <th className="py-3.5 px-3 hidden sm:table-cell">Team</th>
                  <th className="py-3.5 px-3 text-right">Mat</th>
                  <th className="py-3.5 px-3 text-right">Wins</th>
                  <th className="py-3.5 px-3 text-right hidden md:table-cell">Runs</th>
                  <th className="py-3.5 px-3 text-right hidden md:table-cell">Wkts</th>
                  <th className="py-3.5 px-3 text-right hidden sm:table-cell">Win %</th>
                  <th className="py-3.5 pl-3 pr-5 text-right text-sky-400">
                    {activeCategoryMeta.id === 'overall'
                      ? 'Rating'
                      : activeCategoryMeta.id === 'runs'
                        ? 'Runs'
                        : activeCategoryMeta.id === 'wickets'
                          ? 'Wickets'
                          : activeCategoryMeta.id === 'wins'
                            ? 'Wins'
                            : 'Win %'}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.07]">
                {rows.map((row) => (
                  <tr
                    key={row.careerId}
                    className="hover:bg-sky-500/[0.06] transition-colors"
                  >
                    <td className="py-3.5 pl-5 pr-3 font-mono-num font-bold">
                      <span
                        className={
                          row.rank === 1
                            ? 'text-sky-400 text-base'
                            : row.rank <= 3
                              ? 'text-white'
                              : 'text-slate-300'
                        }
                      >
                        {row.isTied ? `T-${row.rank}` : row.rank}
                      </span>
                    </td>
                    <td className="py-3.5 px-3">
                      <button
                        type="button"
                        onClick={() => onOpenPlayerProfile(row.careerId)}
                        className="text-left group"
                      >
                        <span className="font-semibold text-white group-hover:text-sky-300 transition-colors inline-flex items-center gap-1.5 flex-wrap">
                          <span>{row.playerName}</span>
                          {row.playerStatus && row.playerStatus !== 'Active' && (
                            <span
                              className={`text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded border ${getRankingStatusTagClass(
                                row.playerStatus,
                              )}`}
                            >
                              {row.playerStatus}
                            </span>
                          )}
                        </span>
                        <span className="text-[11px] text-slate-400 sm:hidden block">{row.teamName}</span>
                      </button>
                    </td>
                    <td className="py-3.5 px-3 text-slate-300 hidden sm:table-cell">{row.teamName}</td>
                    <td className="py-3.5 px-3 text-right font-mono-num text-slate-200">{row.matches}</td>
                    <td className="py-3.5 px-3 text-right font-mono-num text-emerald-300">{row.wins}</td>
                    <td className="py-3.5 px-3 text-right font-mono-num text-slate-200 hidden md:table-cell">
                      {row.runs}
                    </td>
                    <td className="py-3.5 px-3 text-right font-mono-num text-slate-200 hidden md:table-cell">
                      {row.wickets}
                    </td>
                    <td className="py-3.5 px-3 text-right font-mono-num text-slate-300 hidden sm:table-cell">
                      {row.wins + row.losses > 0 ? `${row.winPercentage.toFixed(1)}%` : '0.0%'}
                    </td>
                    <td className="py-3.5 pl-3 pr-5 text-right font-mono-num font-extrabold text-sky-400 text-sm sm:text-base">
                      {row.primaryMetricValue}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="flex items-center gap-2 text-xs text-slate-400 px-1">
        <Trophy className="w-3.5 h-3.5 text-sky-400 shrink-0" />
        <span>
          Tied players share identical rank positions (e.g. T-1, T-1, 3). Rankings update automatically whenever
          official match results or player scorecards are published.
        </span>
      </div>
    </div>
  );
};
