import React, { useState } from 'react';
import { ArrowLeft, Calendar, Clock, MapPin, Trophy } from 'lucide-react';
import type { Match, Team } from '../types/cricket';
import { calculateRunRate, formatOvers, getInningsForTeam } from '../utils/cricketEngine';

interface MatchesViewProps {
  matches: Match[];
  teams: Team[];
  selectedSeasonId: string;
  selectedMatchId: string | null;
  onSelectMatch: (matchId: string | null) => void;
}

export const MatchesView: React.FC<MatchesViewProps> = ({
  matches,
  teams,
  selectedSeasonId,
  selectedMatchId,
  onSelectMatch,
}) => {
  const [filter, setFilter] = useState<'all' | 'scheduled' | 'completed'>('all');
  const teamMap = new Map(teams.map((t) => [t.id, t]));

  const seasonMatches = matches
    .filter((m) => m.seasonId === selectedSeasonId)
    .sort((a, b) => a.matchNumber - b.matchNumber);

  const selectedMatch = selectedMatchId
    ? matches.find((m) => m.id === selectedMatchId) || null
    : null;

  if (selectedMatch) {
    const teamA = teamMap.get(selectedMatch.teamAId);
    const teamB = teamMap.get(selectedMatch.teamBId);
    const teamAInnings = getInningsForTeam(selectedMatch, selectedMatch.teamAId);
    const teamBInnings = getInningsForTeam(selectedMatch, selectedMatch.teamBId);
    const firstBattingId = selectedMatch.inningsA?.battingTeamId || selectedMatch.teamAId;
    const secondBattingId =
      selectedMatch.inningsB?.battingTeamId ||
      (firstBattingId === selectedMatch.teamAId ? selectedMatch.teamBId : selectedMatch.teamAId);
    const firstTeam = teamMap.get(firstBattingId);
    const secondTeam = teamMap.get(secondBattingId);
    const winnerTeam = selectedMatch.winnerTeamId ? teamMap.get(selectedMatch.winnerTeamId) : undefined;

    return (
      <div className="space-y-6">
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => onSelectMatch(null)}
            className="min-h-[44px] px-3.5 py-2 rounded-xl dcpl-surface text-sm font-medium text-white hover:bg-white/10 transition-colors flex items-center gap-2"
          >
            <ArrowLeft className="w-4 h-4" />
            All Matches
          </button>
          <span className="text-xs text-slate-300 font-mono-num">
            Updated {new Date(selectedMatch.lastUpdatedAt || selectedMatch.scheduledAt).toLocaleString()}
          </span>
        </div>

        {/* Official Match Summary Header */}
        <section className="dcpl-surface rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-amber-300 capitalize">
                {selectedMatch.status === 'live' ? 'In Progress' : selectedMatch.status}
              </span>
              <span aria-hidden="true">·</span>
              <span>Match #{selectedMatch.matchNumber}</span>
              <span aria-hidden="true">·</span>
              <span className="capitalize">{selectedMatch.stage}</span>
            </div>
            <div className="flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5 text-amber-400" />
              <span>{selectedMatch.venue}</span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
            <div className="flex items-center justify-between gap-3 border-b sm:border-b-0 sm:border-r border-white/10 pb-3 sm:pb-0 sm:pr-4">
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className="w-11 h-11 rounded-xl flex items-center justify-center font-display text-lg font-extrabold text-slate-950 shrink-0 overflow-hidden"
                  style={{ backgroundColor: teamA?.primaryColor || '#F59E0B' }}
                >
                  {teamA?.logoUrl ? (
                    <img
                      src={teamA.logoUrl}
                      alt={teamA.name}
                      className="w-full h-full object-cover"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    teamA?.shortName || 'TMA'
                  )}
                </div>
                <div className="min-w-0">
                  <p className="font-display text-2xl font-bold text-white truncate">{teamA?.name}</p>
                  <p className="text-xs text-slate-400 truncate">
                    {teamA?.captainName ? `${teamA.captainName} · ` : ''}
                    {firstBattingId === selectedMatch.teamAId ? '1st Innings' : '2nd Innings'}
                  </p>
                </div>
              </div>
              {teamAInnings ? (
                <div className="text-right font-mono-num">
                  <p
                    className={`text-2xl font-bold ${
                      selectedMatch.winnerTeamId === selectedMatch.teamAId || !selectedMatch.winnerTeamId
                        ? 'text-amber-300'
                        : 'text-white'
                    }`}
                  >
                    {teamAInnings.runs}/{teamAInnings.wickets}
                  </p>
                  <p className="text-xs text-slate-300">
                    {formatOvers(teamAInnings.overs)} ov · RR{' '}
                    {calculateRunRate(teamAInnings.runs, teamAInnings.overs).toFixed(2)}
                  </p>
                </div>
              ) : (
                <span className="text-xs text-slate-400">Scheduled</span>
              )}
            </div>

            <div className="flex items-center justify-between gap-3 sm:pl-2">
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className="w-11 h-11 rounded-xl flex items-center justify-center font-display text-lg font-extrabold text-white shrink-0 overflow-hidden"
                  style={{ backgroundColor: teamB?.primaryColor || '#3B82F6' }}
                >
                  {teamB?.logoUrl ? (
                    <img
                      src={teamB.logoUrl}
                      alt={teamB.name}
                      className="w-full h-full object-cover"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    teamB?.shortName || 'TMB'
                  )}
                </div>
                <div className="min-w-0">
                  <p className="font-display text-2xl font-bold text-white truncate">{teamB?.name}</p>
                  <p className="text-xs text-slate-400 truncate">
                    {teamB?.captainName ? `${teamB.captainName} · ` : ''}
                    {firstBattingId === selectedMatch.teamBId ? '1st Innings' : '2nd Innings'}
                  </p>
                </div>
              </div>
              {teamBInnings ? (
                <div className="text-right font-mono-num">
                  <p
                    className={`text-2xl font-bold ${
                      selectedMatch.winnerTeamId === selectedMatch.teamBId ? 'text-amber-300' : 'text-white'
                    }`}
                  >
                    {teamBInnings.runs}/{teamBInnings.wickets}
                  </p>
                  <p className="text-xs text-slate-300">
                    {formatOvers(teamBInnings.overs)} ov · RR{' '}
                    {calculateRunRate(teamBInnings.runs, teamBInnings.overs).toFixed(2)}
                  </p>
                </div>
              ) : (
                <span className="text-xs text-slate-400">Scheduled</span>
              )}
            </div>
          </div>

          <div className="pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-2 text-sm">
            <p className="font-semibold text-amber-300">
              {selectedMatch.resultSummary || 'Match scheduled'}
            </p>
            {winnerTeam && (
              <p className="text-xs text-slate-200 flex items-center gap-1.5">
                <Trophy className="w-3.5 h-3.5 text-amber-400" />
                Winner: <strong>{winnerTeam.name}</strong>
              </p>
            )}
          </div>
        </section>

        {/* Team Innings Summaries (1st & 2nd Innings) */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[
            { label: `${firstTeam?.name || '1st Innings'}`, sub: '1st Innings', team: firstTeam, innings: selectedMatch.inningsA },
            { label: `${secondTeam?.name || '2nd Innings'}`, sub: '2nd Innings', team: secondTeam, innings: selectedMatch.inningsB },
          ].map((block, idx) => (
            <section key={idx} className="dcpl-surface rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-3">
                <div>
                  <p className="text-xs text-amber-400 font-medium">{block.sub}</p>
                  <h2 className="font-display text-2xl font-bold text-white">{block.label}</h2>
                  {block.team?.captainName && (
                    <p className="text-xs text-slate-400">Player: {block.team.captainName}</p>
                  )}
                </div>
                {block.innings && (
                  <p className="font-mono-num text-2xl font-bold text-amber-300">
                    {block.innings.runs}/{block.innings.wickets}
                  </p>
                )}
              </div>

              {block.innings ? (
                <div className="grid grid-cols-3 gap-3 font-mono-num text-center">
                  <div className="rounded-xl bg-white/[0.03] border border-white/10 p-3">
                    <p className="text-[11px] text-slate-400 font-sans">Score</p>
                    <p className="text-base font-bold text-amber-300 mt-0.5">
                      {block.innings.runs}/{block.innings.wickets}
                    </p>
                  </div>
                  <div className="rounded-xl bg-white/[0.03] border border-white/10 p-3">
                    <p className="text-[11px] text-slate-400 font-sans">Overs</p>
                    <p className="text-base font-bold text-white mt-0.5">{formatOvers(block.innings.overs)}</p>
                  </div>
                  <div className="rounded-xl bg-white/[0.03] border border-white/10 p-3">
                    <p className="text-[11px] text-slate-400 font-sans">Run Rate</p>
                    <p className="text-base font-bold text-emerald-300 mt-0.5">
                      {calculateRunRate(block.innings.runs, block.innings.overs).toFixed(2)}
                    </p>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-slate-400">
                  Team totals will appear once an administrator saves the official match result.
                </p>
              )}
            </section>
          ))}
        </div>
      </div>
    );
  }

  const filtered = seasonMatches.filter((m) => (filter === 'all' ? true : m.status === filter));

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-white">
            Match Center
          </h1>
          <p className="text-sm text-slate-300 mt-1">
            Official match results, team totals, and upcoming tournament fixtures.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-xl bg-[#0C1328] border border-white/10 self-start">
          {(
            [
              ['all', 'All'],
              ['scheduled', 'Upcoming'],
              ['completed', 'Completed'],
            ] as const
          ).map(([tab, label]) => (
            <button
              key={tab}
              type="button"
              onClick={() => setFilter(tab)}
              className={`min-h-[40px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                filter === tab
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="dcpl-surface rounded-2xl p-8 text-center">
          <Calendar className="w-8 h-8 text-slate-400 mx-auto" />
          <p className="text-sm text-slate-300 mt-3">
            {seasonMatches.length === 0
              ? 'No data available. Add information from the Admin Panel.'
              : 'No matches found for this filter in the selected season.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filtered.map((m) => {
            const teamA = teamMap.get(m.teamAId);
            const teamB = teamMap.get(m.teamBId);
            const innA = getInningsForTeam(m, m.teamAId);
            const innB = getInningsForTeam(m, m.teamBId);

            return (
              <button
                key={m.id}
                type="button"
                onClick={() => onSelectMatch(m.id)}
                className="dcpl-surface rounded-2xl p-5 text-left hover:bg-white/10 transition-colors space-y-4 w-full"
              >
                <div className="flex items-center justify-between gap-2 text-xs text-slate-300">
                  <span>
                    Match {m.matchNumber} · <span className="capitalize">{m.stage}</span>
                  </span>
                  <span className="font-semibold text-slate-300 capitalize">
                    {m.status === 'live' ? 'In Progress' : m.status}
                  </span>
                </div>

                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="w-8 h-8 rounded-lg flex items-center justify-center font-display text-sm font-bold text-slate-950 shrink-0 overflow-hidden"
                        style={{ backgroundColor: teamA?.primaryColor || '#F59E0B' }}
                      >
                        {teamA?.logoUrl ? (
                          <img
                            src={teamA.logoUrl}
                            alt={teamA.name}
                            className="w-full h-full object-cover"
                            referrerPolicy="no-referrer"
                          />
                        ) : (
                          teamA?.shortName || 'TMA'
                        )}
                      </span>
                      <span className="font-semibold text-white truncate">{teamA?.name || m.teamAId}</span>
                    </div>
                    <span
                      className={`font-mono-num font-bold whitespace-nowrap ${
                        m.winnerTeamId === m.teamAId || !m.winnerTeamId ? 'text-amber-300' : 'text-slate-200'
                      }`}
                    >
                      {innA ? `${innA.runs}/${innA.wickets} (${formatOvers(innA.overs)})` : '—'}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="w-8 h-8 rounded-lg flex items-center justify-center font-display text-sm font-bold text-white shrink-0 overflow-hidden"
                        style={{ backgroundColor: teamB?.primaryColor || '#3B82F6' }}
                      >
                        {teamB?.logoUrl ? (
                          <img
                            src={teamB.logoUrl}
                            alt={teamB.name}
                            className="w-full h-full object-cover"
                            referrerPolicy="no-referrer"
                          />
                        ) : (
                          teamB?.shortName || 'TMB'
                        )}
                      </span>
                      <span className="font-semibold text-white truncate">{teamB?.name || m.teamBId}</span>
                    </div>
                    <span
                      className={`font-mono-num font-bold whitespace-nowrap ${
                        m.winnerTeamId === m.teamBId ? 'text-amber-300' : 'text-slate-200'
                      }`}
                    >
                      {innB ? `${innB.runs}/${innB.wickets} (${formatOvers(innB.overs)})` : '—'}
                    </span>
                  </div>
                </div>

                <div className="pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-amber-300 font-medium truncate max-w-[65%]">
                    {m.resultSummary || `${new Date(m.scheduledAt).toLocaleDateString()} · ${m.venue}`}
                  </span>
                  <span className="text-slate-400 flex items-center gap-1 whitespace-nowrap">
                    <Clock className="w-3.5 h-3.5" />
                    Match Summary
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
