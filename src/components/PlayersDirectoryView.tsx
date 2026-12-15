import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Award,
  BarChart3,
  Clock,
  Info,
  Search,
  Trophy,
  Users,
} from 'lucide-react';
import type { PlayerCareerProfile, PlayerStatus, Season } from '../types/cricket';

interface PlayersDirectoryViewProps {
  profiles: PlayerCareerProfile[];
  seasons: Season[];
  activeSeasonId: string;
  selectedCareerId: string | null;
  onSelectPlayer: (careerId: string | null) => void;
  onOpenRankings: () => void;
}

type HistoryTab = 'all_time' | 'current_season' | 'previous_seasons' | 'match_history';
type StatusFilter = 'all' | 'Active' | 'Retired' | 'Left DCPL' | 'other';

function getPlayerStatusBadgeClass(status: PlayerStatus): string {
  switch (status) {
    case 'Retired':
      return 'bg-amber-500/20 border-amber-400/45 text-amber-200';
    case 'Left DCPL':
      return 'bg-rose-500/20 border-rose-400/45 text-rose-200';
    case 'Inactive':
      return 'bg-slate-500/20 border-slate-400/40 text-slate-200';
    case 'Suspended':
      return 'bg-red-600/25 border-red-400/45 text-red-200';
    default:
      return 'bg-emerald-500/15 border-emerald-400/35 text-emerald-300';
  }
}

function formatRoleLabel(role: PlayerCareerProfile['role']): string {
  switch (role) {
    case 'batsman':
      return 'Batsman';
    case 'bowler':
      return 'Bowler';
    case 'wicket-keeper':
      return 'Wicket-Keeper';
    default:
      return 'All-Rounder';
  }
}

export const PlayersDirectoryView: React.FC<PlayersDirectoryViewProps> = ({
  profiles,
  seasons,
  activeSeasonId,
  selectedCareerId,
  onSelectPlayer,
  onOpenRankings,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [seasonFilter, setSeasonFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [historyTab, setHistoryTab] = useState<HistoryTab>('all_time');

  const selectedProfile = useMemo(
    () => (selectedCareerId ? profiles.find((p) => p.careerId === selectedCareerId) || null : null),
    [profiles, selectedCareerId],
  );

  const filteredProfiles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return profiles.filter((p) => {
      if (statusFilter === 'Active' && p.status !== 'Active') return false;
      if (statusFilter === 'Retired' && p.status !== 'Retired') return false;
      if (statusFilter === 'Left DCPL' && p.status !== 'Left DCPL') return false;
      if (statusFilter === 'other' && p.status !== 'Inactive' && p.status !== 'Suspended') return false;
      if (seasonFilter !== 'all') {
        const playedInSeason = p.seasonHistory.some((s) => s.seasonId === seasonFilter);
        if (!playedInSeason) return false;
      }
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.currentTeamName.toLowerCase().includes(q) ||
        p.displayPlayerId.toLowerCase().includes(q) ||
        p.status.toLowerCase().includes(q) ||
        p.seasonHistory.some((s) => s.teamName.toLowerCase().includes(q))
      );
    });
  }, [profiles, searchQuery, seasonFilter, statusFilter]);

  // ==================== INDIVIDUAL PLAYER PROFILE DASHBOARD ====================
  if (selectedProfile) {
    const currentSeasonRow =
      selectedProfile.seasonHistory.find((s) => s.seasonId === activeSeasonId) ||
      selectedProfile.seasonHistory[0] ||
      null;
    const previousSeasonRows = selectedProfile.seasonHistory.filter(
      (s) => s.seasonId !== (currentSeasonRow?.seasonId || activeSeasonId),
    );

    const careerStatsGrid: Array<{ label: string; value: string; accent?: boolean }> = [
      { label: 'Total Matches Played', value: String(selectedProfile.matchesPlayed), accent: true },
      { label: 'Total Runs Scored', value: String(selectedProfile.runsScored), accent: true },
      { label: 'Total Wickets Taken', value: String(selectedProfile.wicketsTaken), accent: true },
      { label: 'Total Wins', value: String(selectedProfile.wins) },
      { label: 'Total Losses', value: String(selectedProfile.losses) },
      {
        label: 'Winning Percentage',
        value:
          selectedProfile.wins + selectedProfile.losses > 0
            ? `${selectedProfile.winPercentage.toFixed(1)}%`
            : '0.0%',
        accent: true,
      },
      { label: 'Avg Runs / Match', value: selectedProfile.averageRunsPerMatch.toFixed(2) },
      { label: 'Avg Wickets / Match', value: selectedProfile.averageWicketsPerMatch.toFixed(2) },
      { label: 'Highest Individual Score', value: selectedProfile.highestScoreLabel },
      { label: 'Best Bowling Figures', value: selectedProfile.bestBowlingLabel },
      { label: 'Total Seasons Played', value: String(selectedProfile.seasonsPlayed) },
      { label: 'Total Championships Won', value: String(selectedProfile.championshipsWon), accent: selectedProfile.championshipsWon > 0 },
    ];

    const careerRecordsList: Array<{ label: string; value: string; sub: string }> = [
      {
        label: 'Most Runs in a Single Season',
        value: selectedProfile.records.mostRunsInSeason
          ? String(selectedProfile.records.mostRunsInSeason.value)
          : '—',
        sub: selectedProfile.records.mostRunsInSeason?.seasonName || 'No batting scorecards yet',
      },
      {
        label: 'Most Wickets in a Single Season',
        value: selectedProfile.records.mostWicketsInSeason
          ? String(selectedProfile.records.mostWicketsInSeason.value)
          : '—',
        sub: selectedProfile.records.mostWicketsInSeason?.seasonName || 'No bowling wickets yet',
      },
      {
        label: 'Most Wins in a Single Season',
        value: selectedProfile.records.mostWinsInSeason
          ? String(selectedProfile.records.mostWinsInSeason.value)
          : '—',
        sub: selectedProfile.records.mostWinsInSeason?.seasonName || 'No wins recorded yet',
      },
      {
        label: 'Best Individual Season',
        value: selectedProfile.records.bestIndividualSeason?.seasonName || '—',
        sub: selectedProfile.records.bestIndividualSeason?.summary || 'Insufficient match history',
      },
      {
        label: 'Player of the Match Awards',
        value: String(selectedProfile.records.playerOfTheMatchAwards),
        sub: 'Official match awards',
      },
      {
        label: 'Season Awards',
        value: String(selectedProfile.seasonAwards.length),
        sub:
          selectedProfile.seasonAwards.length > 0
            ? selectedProfile.seasonAwards
                .map((a) => `${a.awardType || 'Player of the Season'} (${a.seasonName})`)
                .join(' · ')
            : 'No season award yet',
      },
      {
        label: 'Hat-Tricks',
        value: String(selectedProfile.records.hatTricks),
        sub: selectedProfile.records.hatTricks > 0 ? 'Recorded career hat-tricks' : 'None recorded',
      },
    ];

    const extendedManualStats: Array<{ label: string; value: string }> = [
      ...(typeof selectedProfile.battingAverage === 'number'
        ? [{ label: 'Batting Average', value: selectedProfile.battingAverage.toFixed(2) }]
        : []),
      ...(typeof selectedProfile.strikeRate === 'number'
        ? [{ label: 'Strike Rate', value: selectedProfile.strikeRate.toFixed(2) }]
        : []),
      ...(typeof selectedProfile.bowlingAverage === 'number'
        ? [{ label: 'Bowling Average', value: selectedProfile.bowlingAverage.toFixed(2) }]
        : []),
      ...(typeof selectedProfile.economyRate === 'number'
        ? [{ label: 'Economy Rate', value: selectedProfile.economyRate.toFixed(2) }]
        : []),
      ...(typeof selectedProfile.fifties === 'number' && selectedProfile.fifties > 0
        ? [{ label: 'Half-Centuries (50s)', value: String(selectedProfile.fifties) }]
        : []),
      ...(typeof selectedProfile.hundreds === 'number' && selectedProfile.hundreds > 0
        ? [{ label: 'Centuries (100s)', value: String(selectedProfile.hundreds) }]
        : []),
      ...(typeof selectedProfile.catches === 'number' && selectedProfile.catches > 0
        ? [{ label: 'Catches', value: String(selectedProfile.catches) }]
        : []),
    ];

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => {
              setHistoryTab('all_time');
              onSelectPlayer(null);
            }}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-white/[0.06] border border-white/15 text-sm font-semibold text-slate-200 hover:bg-white/10 hover:text-white inline-flex items-center gap-2 transition-colors"
          >
            <ArrowLeft className="w-4 h-4 text-sky-400" />
            Back to Player Directory
          </button>
          <button
            type="button"
            onClick={onOpenRankings}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-sky-500/15 border border-sky-400/35 text-sm font-semibold text-sky-200 hover:bg-sky-500/25 inline-flex items-center gap-2 transition-colors"
          >
            <BarChart3 className="w-4 h-4 text-sky-400" />
            View Player Rankings
          </button>
        </div>

        {/* TEXT-ONLY PLAYER INFORMATION HEADER */}
        <section className="dcpl-electric-hero rounded-2xl p-6 sm:p-8">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <p className="text-xs font-semibold uppercase tracking-[0.2em] text-sky-400">
                  DCPL Official Player Career Profile
                </p>
                <span
                  className={`text-[11px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-md border ${getPlayerStatusBadgeClass(
                    selectedProfile.status,
                  )}`}
                >
                  {selectedProfile.status}
                </span>
                {selectedProfile.hasManualStats && (
                  <span className="text-[11px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-md border bg-sky-500/20 border-sky-400/45 text-sky-200">
                    Admin Verified
                  </span>
                )}
              </div>
              <h1 className="font-display text-4xl sm:text-5xl font-extrabold text-white tracking-tight uppercase">
                {selectedProfile.name}
              </h1>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-6 gap-y-2.5 pt-2 text-xs sm:text-sm">
                <div>
                  <span className="block text-[11px] uppercase tracking-wider text-slate-400">Team Name</span>
                  <span className="font-semibold text-slate-100">{selectedProfile.currentTeamName}</span>
                </div>
                <div>
                  <span className="block text-[11px] uppercase tracking-wider text-slate-400">Player ID</span>
                  <span className="font-mono-num font-semibold text-sky-300">
                    {selectedProfile.displayPlayerId}
                  </span>
                </div>
                <div>
                  <span className="block text-[11px] uppercase tracking-wider text-slate-400">Current Season</span>
                  <span className="font-semibold text-slate-100">{selectedProfile.currentSeasonName}</span>
                </div>
                <div>
                  <span className="block text-[11px] uppercase tracking-wider text-slate-400">Role</span>
                  <span className="font-semibold text-slate-100">{formatRoleLabel(selectedProfile.role)}</span>
                </div>
              </div>
              {selectedProfile.bio && (
                <p className="text-sm text-slate-300 max-w-2xl pt-1 leading-relaxed">{selectedProfile.bio}</p>
              )}
              {selectedProfile.status !== 'Active' && (
                <div className="rounded-xl bg-[#060A16]/85 border border-white/15 px-3.5 py-2.5 text-xs text-slate-200 max-w-2xl">
                  <span className="font-semibold text-white">Career Status: {selectedProfile.status}</span>
                  {selectedProfile.statusUpdatedAt && (
                    <span className="text-slate-400 font-mono-num">
                      {' '}· Updated {selectedProfile.statusUpdatedAt.slice(0, 10)}
                    </span>
                  )}
                  {selectedProfile.statusReason && (
                    <p className="text-slate-300 mt-0.5">{selectedProfile.statusReason}</p>
                  )}
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3 sm:min-w-[260px]">
              <div className="rounded-xl bg-[#060A16]/85 border border-sky-400/30 p-4 text-center">
                <span className="block text-[11px] uppercase tracking-wider text-slate-400">
                  Overall Ranking
                </span>
                <span className="font-display text-3xl sm:text-4xl font-extrabold text-sky-400 font-mono-num block mt-1">
                  {selectedProfile.overallRanking ? `#${selectedProfile.overallRanking}` : 'NR'}
                </span>
                <span className="text-[11px] text-slate-400 font-mono-num">
                  {selectedProfile.overallRatingPoints > 0
                    ? `${selectedProfile.overallRatingPoints} pts`
                    : 'Unranked'}
                </span>
              </div>
              <div className="rounded-xl bg-[#060A16]/85 border border-white/10 p-4 text-center">
                <span className="block text-[11px] uppercase tracking-wider text-slate-400">
                  Season Rank
                </span>
                <span className="font-display text-3xl sm:text-4xl font-extrabold text-white font-mono-num block mt-1">
                  {selectedProfile.currentSeasonRanking ? `#${selectedProfile.currentSeasonRanking}` : 'NR'}
                </span>
                <span className="text-[11px] text-slate-400">
                  {selectedProfile.seasonsPlayed} season{selectedProfile.seasonsPlayed === 1 ? '' : 's'}
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* TRANSPARENT SCORECARD INTEGRITY NOTICE */}
        {selectedProfile.missingPerformanceMatches > 0 && (
          <div
            role="note"
            className="rounded-xl bg-sky-500/10 border border-sky-400/25 px-4 py-3 text-xs sm:text-sm text-slate-200 flex items-start gap-2.5"
          >
            <Info className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
            <span>
              Individual batting and bowling scorecards are not yet entered for{' '}
              <strong className="text-white font-mono-num">{selectedProfile.missingPerformanceMatches}</strong>{' '}
              completed match{selectedProfile.missingPerformanceMatches === 1 ? '' : 'es'}. Matches played, wins,
              losses, and win percentage reflect all official results, while runs and wickets strictly reflect verified
              individual scorecards only.
            </span>
          </div>
        )}

        {/* CAREER STATISTICS — ALL 12 MANDATORY METRICS */}
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-white uppercase tracking-wide">
              Career Statistics
            </h2>
            <span className="text-xs text-slate-400">Calculated from official Firebase records</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
            {careerStatsGrid.map((stat) => (
              <div key={stat.label} className="dcpl-career-card rounded-xl p-4">
                <span className="block text-[11px] uppercase tracking-wider text-slate-400 font-medium">
                  {stat.label}
                </span>
                <span
                  className={`font-display text-2xl sm:text-3xl font-extrabold font-mono-num block mt-1.5 ${
                    stat.accent ? 'text-sky-400' : 'text-white'
                  }`}
                >
                  {stat.value}
                </span>
              </div>
            ))}
          </div>
          {extendedManualStats.length > 0 && (
            <div className="pt-2 space-y-2.5">
              <p className="text-xs uppercase tracking-wider text-sky-300 font-semibold">
                Extended Cricket Metrics (Admin Verified)
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                {extendedManualStats.map((stat) => (
                  <div key={stat.label} className="rounded-xl bg-[#070B18]/80 border border-sky-400/20 p-3.5">
                    <span className="block text-[11px] uppercase tracking-wider text-slate-400 font-medium">
                      {stat.label}
                    </span>
                    <span className="font-display text-2xl font-extrabold font-mono-num text-white block mt-1">
                      {stat.value}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
          {selectedProfile.manualNotes && (
            <p className="text-xs text-slate-300 rounded-xl bg-white/[0.03] border border-white/10 px-4 py-2.5">
              <strong className="text-sky-300">Official Note:</strong> {selectedProfile.manualNotes}
            </p>
          )}
        </section>

        {/* CAREER RECORDS — ALL 7 MANDATORY RECORDS */}
        <section className="space-y-3">
          <div className="flex items-center gap-2">
            <Trophy className="w-5 h-5 text-sky-400" />
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-white uppercase tracking-wide">
              Career Records &amp; Honours
            </h2>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {careerRecordsList.map((rec) => (
              <div key={rec.label} className="dcpl-career-card rounded-xl p-4 flex flex-col justify-between gap-2">
                <span className="text-xs uppercase tracking-wider text-slate-400 font-medium">
                  {rec.label}
                </span>
                <div>
                  <span className="font-display text-2xl font-bold text-white font-mono-num block">
                    {rec.value}
                  </span>
                  <span className="text-xs text-sky-300/85 block mt-0.5">{rec.sub}</span>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* SEASON-BY-SEASON CAREER HISTORY & COMPLETE MATCH HISTORY */}
        <section className="dcpl-career-card rounded-2xl p-5 sm:p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/10 pb-4">
            <div>
              <h2 className="font-display text-2xl sm:text-3xl font-bold text-white uppercase tracking-wide">
                Career History
              </h2>
              <p className="text-xs sm:text-sm text-slate-400">
                Permanent season-by-season record — starting new seasons preserves all past data.
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Career History Views">
              {(
                [
                  ['all_time', 'All-Time'],
                  ['current_season', 'Current Season'],
                  ['previous_seasons', 'Previous Seasons'],
                  ['match_history', 'Match History'],
                ] as const
              ).map(([tabId, label]) => (
                <button
                  key={tabId}
                  type="button"
                  role="tab"
                  aria-selected={historyTab === tabId}
                  onClick={() => setHistoryTab(tabId)}
                  className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    historyTab === tabId
                      ? 'bg-sky-500 text-slate-950'
                      : 'bg-white/[0.05] text-slate-300 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {historyTab === 'match_history' ? (
            selectedProfile.matchHistory.length === 0 ? (
              <div className="py-10 text-center text-sm text-slate-400">
                No completed matches recorded for {selectedProfile.name} yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs sm:text-sm">
                  <thead>
                    <tr className="border-b border-white/10 text-[11px] uppercase tracking-wider text-slate-400">
                      <th className="py-3 pr-3">Season</th>
                      <th className="py-3 px-3">Match</th>
                      <th className="py-3 px-3">Opponent</th>
                      <th className="py-3 px-3 text-center">Result</th>
                      <th className="py-3 px-3 text-right">Runs</th>
                      <th className="py-3 px-3 text-right">Wickets</th>
                      <th className="py-3 pl-3 text-right">Notes</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.07]">
                    {selectedProfile.matchHistory.map((m) => (
                      <tr key={`${m.competition}_${m.matchId}`} className="hover:bg-white/[0.03]">
                        <td className="py-3 pr-3 whitespace-nowrap text-slate-300">{m.seasonName}</td>
                        <td className="py-3 px-3 whitespace-nowrap font-mono-num text-white">
                          #{m.matchNumber}{' '}
                          <span className="text-[11px] text-slate-400 uppercase">
                            {m.competition === 'duo' ? 'Duo' : m.stage}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-slate-200">{m.opponentName}</td>
                        <td className="py-3 px-3 text-center">
                          <span
                            className={`inline-block min-w-[28px] px-2 py-0.5 rounded font-mono-num text-xs font-bold ${
                              m.result === 'W'
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : m.result === 'L'
                                  ? 'bg-rose-500/20 text-rose-300'
                                  : 'bg-slate-500/20 text-slate-300'
                            }`}
                          >
                            {m.result}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-right font-mono-num font-semibold text-white">
                          {m.hasIndividualScorecard && m.runs !== null
                            ? `${m.runs}${m.dismissal.toLowerCase().includes('not out') ? '*' : ''}`
                            : '—'}
                        </td>
                        <td className="py-3 px-3 text-right font-mono-num font-semibold text-sky-300">
                          {m.hasIndividualScorecard && m.wickets !== null
                            ? m.oversBowled && m.oversBowled > 0
                              ? `${m.wickets}/${m.runsConceded ?? 0}`
                              : String(m.wickets)
                            : '—'}
                        </td>
                        <td className="py-3 pl-3 text-right text-xs text-slate-400">
                          {m.playerOfTheMatch
                            ? 'Player of the Match'
                            : m.hasIndividualScorecard
                              ? m.dismissal || 'Logged'
                              : 'Team result only'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          ) : (
            (() => {
              const rowsToShow =
                historyTab === 'current_season'
                  ? currentSeasonRow
                    ? [currentSeasonRow]
                    : []
                  : historyTab === 'previous_seasons'
                    ? previousSeasonRows
                    : selectedProfile.seasonHistory;

              if (rowsToShow.length === 0) {
                return (
                  <div className="py-10 text-center text-sm text-slate-400">
                    {historyTab === 'previous_seasons'
                      ? 'No previous completed season records for this player yet.'
                      : 'No season records found for this player.'}
                  </div>
                );
              }

              return (
                <div className="space-y-4">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs sm:text-sm">
                      <thead>
                        <tr className="border-b border-white/10 text-[11px] uppercase tracking-wider text-slate-400">
                          <th className="py-3 pr-3">Season</th>
                          <th className="py-3 px-3">Team</th>
                          <th className="py-3 px-3 text-right">Matches</th>
                          <th className="py-3 px-3 text-right">Runs</th>
                          <th className="py-3 px-3 text-right">Wickets</th>
                          <th className="py-3 px-3 text-right">Wins</th>
                          <th className="py-3 px-3 text-right">Win %</th>
                          <th className="py-3 pl-3 text-right">Ranking</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/[0.07]">
                        {rowsToShow.map((row) => (
                          <tr key={row.seasonId} className="hover:bg-white/[0.03]">
                            <td className="py-3.5 pr-3 whitespace-nowrap">
                              <div className="font-semibold text-white flex items-center gap-1.5 flex-wrap">
                                <span>Season {row.seasonNumber} · {row.seasonName}</span>
                                {row.hasManualStats && (
                                  <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-sky-500/20 border border-sky-400/35 text-sky-300">
                                    Verified
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-slate-400">
                                {row.year} {row.championshipWon ? '· Champion' : ''}
                              </div>
                            </td>
                            <td className="py-3.5 px-3 text-slate-200">{row.teamName}</td>
                            <td className="py-3.5 px-3 text-right font-mono-num text-white">{row.matches}</td>
                            <td className="py-3.5 px-3 text-right font-mono-num font-semibold text-white">
                              {row.runs}
                            </td>
                            <td className="py-3.5 px-3 text-right font-mono-num font-semibold text-sky-300">
                              {row.wickets}
                            </td>
                            <td className="py-3.5 px-3 text-right font-mono-num text-emerald-300">
                              {row.wins}
                            </td>
                            <td className="py-3.5 px-3 text-right font-mono-num text-slate-200">
                              {row.wins + row.losses > 0 ? `${row.winPercentage.toFixed(1)}%` : '0.0%'}
                            </td>
                            <td className="py-3.5 pl-3 text-right font-mono-num font-bold text-sky-400">
                              {row.seasonRanking ? `#${row.seasonRanking}` : 'NR'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })()
          )}
        </section>

        {/* PLAYER OF THE SEASON AWARDS WON BY THIS PLAYER */}
        {selectedProfile.seasonAwards.length > 0 && (
          <section className="dcpl-career-card rounded-2xl p-5 sm:p-6 space-y-3">
            <div className="flex items-center gap-2">
              <Award className="w-5 h-5 text-amber-400" />
              <h2 className="font-display text-2xl font-bold text-white uppercase tracking-wide">
                Season Awards &amp; Honours
              </h2>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {selectedProfile.seasonAwards.map((aw) => (
                <div key={aw.id} className="rounded-xl bg-[#070B18]/80 border border-amber-400/25 p-4 space-y-1.5">
                  <div className="flex items-center justify-between text-xs text-amber-300 font-semibold uppercase tracking-wider gap-2">
                    <span>{aw.awardType || 'Player of the Season'} · Season {aw.seasonNumber}</span>
                    <span className="font-mono-num shrink-0">{aw.year}</span>
                  </div>
                  <p className="text-xs text-sky-300">{aw.seasonName}</p>
                  <p className="text-sm text-slate-200">{aw.description}</p>
                  <div className="text-xs text-slate-400 font-mono-num pt-1">
                    {aw.matchesPlayed}M · {aw.runs} Runs · {aw.wickets} Wkts · {aw.winPercentage.toFixed(1)}% Win
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}
        {/* PLAYER STATUS TIMELINE (IF RECORDED) */}
        {selectedProfile.statusHistory.length > 0 && (
          <section className="dcpl-career-card rounded-2xl p-5 sm:p-6 space-y-3">
            <div className="flex items-center gap-2">
              <Clock className="w-5 h-5 text-sky-400" />
              <h2 className="font-display text-2xl font-bold text-white uppercase tracking-wide">
                Player Status History
              </h2>
            </div>
            <div className="divide-y divide-white/10">
              {selectedProfile.statusHistory.map((entry, idx) => (
                <div key={`${entry.changedAt}_${idx}`} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span
                      className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md border ${getPlayerStatusBadgeClass(
                        entry.status,
                      )}`}
                    >
                      {entry.status}
                    </span>
                    {entry.reason && <span className="text-slate-200">{entry.reason}</span>}
                  </div>
                  <span className="font-mono-num text-xs text-slate-400">{entry.changedAt.slice(0, 10)}</span>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    );
  }

  // ==================== PLAYER DIRECTORY LISTING ====================
  return (
    <div className="space-y-6">
      <section className="dcpl-electric-hero rounded-2xl p-6 sm:p-8">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-5">
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-sky-400">
              DCPL Official Roster &amp; Career Hub
            </p>
            <h1 className="font-display text-3xl sm:text-5xl font-extrabold text-white uppercase tracking-tight">
              DCPL Player Directory
            </h1>
            <p className="text-sm text-slate-300 max-w-2xl">
              Explore every registered DCPL player synced directly from Firebase. Select any player to inspect
              their all-time career statistics, records, season history, and match logs.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div className="rounded-xl bg-[#060A16]/80 border border-sky-400/25 px-4 py-2.5 text-center">
              <span className="block text-[11px] uppercase tracking-wider text-slate-400">
                Registered Players
              </span>
              <span className="font-display text-2xl font-extrabold text-sky-400 font-mono-num">
                {profiles.length}
              </span>
            </div>
            <button
              type="button"
              onClick={onOpenRankings}
              className="min-h-[48px] px-5 py-2.5 rounded-xl bg-sky-500 text-slate-950 font-semibold text-sm hover:bg-sky-400 inline-flex items-center gap-2 transition-colors"
            >
              <BarChart3 className="w-4 h-4" />
              Player Rankings
            </button>
          </div>
        </div>

        {/* SEARCH, SEASON & STATUS FILTERS */}
        <div className="space-y-3 mt-6">
          <div className="grid grid-cols-1 sm:grid-cols-[1fr_220px] gap-3">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <label htmlFor="dcpl-player-search" className="sr-only">
                Search DCPL Players
              </label>
              <input
                id="dcpl-player-search"
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search player name, team, or player ID..."
                className="w-full min-h-[46px] rounded-xl bg-[#060A16]/90 border border-white/15 pl-10 pr-4 text-sm text-white placeholder:text-slate-400 focus:outline-none focus:border-sky-400"
              />
            </div>
            <div>
              <label htmlFor="dcpl-player-season-filter" className="sr-only">
                Filter by Season
              </label>
              <select
                id="dcpl-player-season-filter"
                value={seasonFilter}
                onChange={(e) => setSeasonFilter(e.target.value)}
                className="w-full min-h-[46px] rounded-xl bg-[#060A16]/90 border border-white/15 px-3.5 text-sm text-white focus:outline-none focus:border-sky-400"
              >
                <option value="all">All Seasons</option>
                {seasons.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.year})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div
            role="group"
            aria-label="Filter players by status"
            className="flex flex-wrap items-center gap-1.5"
          >
            {(
              [
                ['all', 'All Players'],
                ['Active', 'Active'],
                ['Retired', 'Retired'],
                ['Left DCPL', 'Left DCPL'],
                ['other', 'Inactive / Suspended'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setStatusFilter(val)}
                className={`min-h-[36px] px-3 py-1 rounded-lg text-xs font-semibold transition-colors ${
                  statusFilter === val
                    ? 'bg-sky-500 text-slate-950'
                    : 'bg-white/[0.06] border border-white/10 text-slate-300 hover:bg-white/10 hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </section>

      {filteredProfiles.length === 0 ? (
        <section className="dcpl-career-card rounded-2xl p-10 text-center space-y-3">
          <Users className="w-10 h-10 text-sky-400/70 mx-auto" />
          <h2 className="font-display text-2xl font-bold text-white uppercase">
            {profiles.length === 0 ? 'No Registered DCPL Players Yet' : 'No Matching Players Found'}
          </h2>
          <p className="text-sm text-slate-400 max-w-md mx-auto">
            {profiles.length === 0
              ? 'No data available. Add information from the Admin Panel.'
              : 'Try a different player name, team name, or clear your season/status filter.'}
          </p>
          {(searchQuery || seasonFilter !== 'all' || statusFilter !== 'all') && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setSeasonFilter('all');
                setStatusFilter('all');
              }}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-sky-500/20 border border-sky-400/35 text-sm font-semibold text-sky-200 hover:bg-sky-500/30"
            >
              Reset Filters
            </button>
          )}
        </section>
      ) : (
        <section
          aria-label="DCPL Players List"
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4"
        >
          {filteredProfiles.map((player) => (
            <article
              key={player.careerId}
              className="dcpl-career-card rounded-2xl p-5 flex flex-col justify-between gap-4"
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[11px] font-mono-num uppercase tracking-wider text-slate-400">
                        {player.displayPlayerId}
                      </span>
                      <span
                        className={`text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded border ${getPlayerStatusBadgeClass(
                          player.status,
                        )}`}
                      >
                        {player.status}
                      </span>
                    </div>
                    <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-white uppercase tracking-tight truncate mt-0.5">
                      {player.name}
                    </h2>
                    <p className="text-xs sm:text-sm text-sky-300 font-medium truncate">
                      {player.currentTeamName}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="block text-[10px] uppercase tracking-wider text-slate-400">
                      Rank
                    </span>
                    <span
                      className={`font-display text-2xl font-extrabold font-mono-num ${
                        player.overallRanking && player.overallRanking <= 3
                          ? 'text-sky-400'
                          : 'text-slate-200'
                      }`}
                    >
                      {player.overallRanking ? `#${player.overallRanking}` : 'NR'}
                    </span>
                  </div>
                </div>

                {/* Clean Text-Only Quick Stats Bar */}
                <div className="grid grid-cols-4 gap-2 pt-3 border-t border-white/10 text-center">
                  <div>
                    <span className="block text-[10px] uppercase tracking-wider text-slate-400">Mat</span>
                    <span className="font-mono-num text-sm font-bold text-white">{player.matchesPlayed}</span>
                  </div>
                  <div>
                    <span className="block text-[10px] uppercase tracking-wider text-slate-400">Runs</span>
                    <span className="font-mono-num text-sm font-bold text-white">{player.runsScored}</span>
                  </div>
                  <div>
                    <span className="block text-[10px] uppercase tracking-wider text-slate-400">Wkts</span>
                    <span className="font-mono-num text-sm font-bold text-sky-300">{player.wicketsTaken}</span>
                  </div>
                  <div>
                    <span className="block text-[10px] uppercase tracking-wider text-slate-400">Win %</span>
                    <span className="font-mono-num text-sm font-bold text-emerald-300">
                      {player.wins + player.losses > 0 ? `${Math.round(player.winPercentage)}%` : '0%'}
                    </span>
                  </div>
                </div>
              </div>

              <button
                type="button"
                aria-label={`View Profile for ${player.name}`}
                onClick={() => onSelectPlayer(player.careerId)}
                className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-sky-500/15 border border-sky-400/35 text-sm font-semibold text-sky-200 hover:bg-sky-500 hover:text-slate-950 transition-colors inline-flex items-center justify-center gap-2"
              >
                View Profile
                <ArrowRight className="w-4 h-4" />
              </button>
            </article>
          ))}
        </section>
      )}
    </div>
  );
};
