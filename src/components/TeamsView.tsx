import React, { useState } from 'react';
import { ArrowLeft, BarChart3, MapPin, Trophy, User } from 'lucide-react';
import type { Match, Standing, Team, TeamScoreRow } from '../types/cricket';
import { formatNRR } from '../utils/cricketEngine';

interface TeamsViewProps {
  teams: Team[];
  standings: Standing[];
  teamScores: TeamScoreRow[];
  matches: Match[];
  selectedSeasonId: string;
  onOpenMatch: (matchId: string) => void;
}

export const TeamsView: React.FC<TeamsViewProps> = ({
  teams,
  standings,
  teamScores,
  matches,
  selectedSeasonId,
  onOpenMatch,
}) => {
  const [selectedTeamId, setSelectedTeamId] = useState<string | null>(null);
  const seasonTeams = teams.filter((t) => t.seasonId === selectedSeasonId);
  const standingMap = new Map(standings.map((s) => [s.teamId, s]));
  const scoreMap = new Map(teamScores.map((s) => [s.teamId, s]));

  const selectedTeam = selectedTeamId ? seasonTeams.find((t) => t.id === selectedTeamId) || null : null;

  if (selectedTeam) {
    const st = standingMap.get(selectedTeam.id);
    const score = scoreMap.get(selectedTeam.id);
    const teamMatches = matches
      .filter((m) => m.seasonId === selectedSeasonId && (m.teamAId === selectedTeam.id || m.teamBId === selectedTeam.id))
      .sort((a, b) => a.matchNumber - b.matchNumber);

    return (
      <div className="space-y-6">
        <button
          type="button"
          onClick={() => setSelectedTeamId(null)}
          className="min-h-[44px] px-3.5 py-2 rounded-xl dcpl-surface text-sm font-medium text-white hover:bg-white/10 transition-colors flex items-center gap-2"
        >
          <ArrowLeft className="w-4 h-4" />
          All Teams
        </button>

        <section className="dcpl-surface rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-5">
          <div className="flex items-center gap-4">
            <div
              className="w-16 h-16 rounded-2xl flex items-center justify-center font-display text-2xl font-extrabold text-slate-950 shrink-0"
              style={{ backgroundColor: selectedTeam.primaryColor }}
            >
              {selectedTeam.logoUrl ? (
                <img
                  src={selectedTeam.logoUrl}
                  alt={selectedTeam.name}
                  className="w-full h-full object-cover rounded-2xl"
                  referrerPolicy="no-referrer"
                />
              ) : (
                selectedTeam.shortName
              )}
            </div>
            <div>
              <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-white">
                {selectedTeam.name}
              </h1>
              <p className="text-xs sm:text-sm text-slate-300 mt-1">
                Player: <strong className="text-white">{selectedTeam.captainName || 'TBA'}</strong> · {selectedTeam.homeGround || 'DCPL Central Arena'} · Titles: {selectedTeam.titlesCount || 0}
              </p>
            </div>
          </div>

          {st && (
            <div className="grid grid-cols-4 gap-4 text-center font-mono-num">
              <div>
                <p className="text-xs text-slate-400">Played</p>
                <p className="text-xl font-bold text-white">{score?.matchesPlayed ?? st.played}</p>
              </div>
              <div>
                <p className="text-xs text-slate-400">Won</p>
                <p className="text-xl font-bold text-emerald-300">{score?.wins ?? st.won}</p>
              </div>
              <div>
                <p className="text-xs text-slate-400">Pts</p>
                <p className="text-xl font-bold text-amber-300">{score?.points ?? st.points}</p>
              </div>
              <div>
                <p className="text-xs text-slate-400">NRR</p>
                <p className="text-xl font-bold text-white">{formatNRR(score?.netRunRate ?? st.netRunRate)}</p>
              </div>
            </div>
          )}
        </section>

        {/* Automatic Season Team Score Summary */}
        <section className="dcpl-surface rounded-2xl p-5 space-y-4">
          <div className="flex items-center gap-2">
            <BarChart3 className="w-5 h-5 text-amber-400" />
            <h2 className="font-display text-2xl font-bold text-white">
              Team Score Summary
            </h2>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 font-mono-num">
            <div className="rounded-xl bg-white/[0.03] border border-white/10 p-3.5">
              <p className="text-xs text-slate-400 font-sans">Matches Played</p>
              <p className="text-xl font-bold text-white mt-1">{score?.matchesPlayed ?? 0}</p>
            </div>
            <div className="rounded-xl bg-white/[0.03] border border-white/10 p-3.5">
              <p className="text-xs text-slate-400 font-sans">Runs Scored</p>
              <p className="text-xl font-bold text-amber-300 mt-1">{score?.runsScored ?? 0}</p>
            </div>
            <div className="rounded-xl bg-white/[0.03] border border-white/10 p-3.5">
              <p className="text-xs text-slate-400 font-sans">Runs Conceded</p>
              <p className="text-xl font-bold text-slate-200 mt-1">{score?.runsConceded ?? 0}</p>
            </div>
            <div className="rounded-xl bg-white/[0.03] border border-white/10 p-3.5">
              <p className="text-xs text-slate-400 font-sans">Wins</p>
              <p className="text-xl font-bold text-emerald-300 mt-1">{score?.wins ?? 0}</p>
            </div>
            <div className="rounded-xl bg-white/[0.03] border border-white/10 p-3.5">
              <p className="text-xs text-slate-400 font-sans">Losses</p>
              <p className="text-xl font-bold text-red-300 mt-1">{score?.losses ?? 0}</p>
            </div>
            <div className="rounded-xl bg-white/[0.03] border border-white/10 p-3.5">
              <p className="text-xs text-slate-400 font-sans">Points</p>
              <p className="text-xl font-bold text-amber-300 mt-1">{score?.points ?? 0}</p>
            </div>
          </div>
        </section>

        {/* Team Matches */}
        <section className="dcpl-surface rounded-2xl p-5 space-y-3">
          <h2 className="font-display text-2xl font-bold text-white">Season Fixtures & Results</h2>
          <div className="divide-y divide-white/10">
            {teamMatches.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => onOpenMatch(m.id)}
                className="w-full py-3 flex items-center justify-between gap-3 text-left hover:bg-white/5 px-2 rounded-lg transition-colors"
              >
                <div>
                  <p className="text-sm font-semibold text-white">
                    Match #{m.matchNumber} · <span className="capitalize">{m.status === 'live' ? 'In Progress' : m.status}</span>
                  </p>
                  <p className="text-xs text-slate-300 mt-0.5">
                    {m.resultSummary || `${new Date(m.scheduledAt).toLocaleDateString()} · ${m.venue}`}
                  </p>
                </div>
                <span className="text-xs font-semibold text-amber-300 shrink-0">View →</span>
              </button>
            ))}
            {teamMatches.length === 0 && (
              <p className="text-xs text-slate-400 py-3">No matches scheduled yet for this team.</p>
            )}
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-white">
          Teams
        </h1>
        <p className="text-sm text-slate-300 mt-1">
          Each DCPL team has one player (1 Team = 1 Player) with automatic season scores and match history.
        </p>
      </div>

      {seasonTeams.length === 0 ? (
        <div className="dcpl-surface rounded-2xl p-8 text-center space-y-2">
          <Trophy className="w-8 h-8 text-amber-400/70 mx-auto" />
          <p className="font-display text-xl font-bold text-white">No Teams Registered Yet</p>
          <p className="text-xs text-slate-400 max-w-md mx-auto">
            No data available. Add information from the Admin Panel.
          </p>
        </div>
      ) : (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {seasonTeams.map((team) => {
          const score = scoreMap.get(team.id);
          return (
            <button
              key={team.id}
              type="button"
              onClick={() => setSelectedTeamId(team.id)}
              className="dcpl-surface rounded-2xl p-5 text-left hover:bg-white/10 transition-colors space-y-4 w-full"
            >
              <div className="flex items-center gap-3.5">
                <div
                  className="w-12 h-12 rounded-xl flex items-center justify-center font-display text-xl font-extrabold text-slate-950 shrink-0"
                  style={{ backgroundColor: team.primaryColor }}
                >
                  {team.logoUrl ? (
                    <img
                      src={team.logoUrl}
                      alt={team.name}
                      className="w-full h-full object-cover rounded-xl"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    team.shortName
                  )}
                </div>
                <div className="min-w-0">
                  <h2 className="font-display text-2xl font-bold text-white truncate">
                    {team.name}
                  </h2>
                  <p className="text-xs text-slate-300 truncate flex items-center gap-1">
                    <User className="w-3 h-3 text-amber-400 shrink-0" />
                    Player: {team.captainName || 'TBA'}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 pt-3 border-t border-white/10 text-xs font-mono-num">
                <div>
                  <p className="text-slate-400">Record</p>
                  <p className="text-white font-semibold mt-0.5">
                    {score ? `${score.wins}W-${score.losses}L` : '0W-0L'}
                  </p>
                </div>
                <div>
                  <p className="text-slate-400">Runs</p>
                  <p className="text-white font-semibold mt-0.5">{score?.runsScored ?? 0}</p>
                </div>
                <div>
                  <p className="text-slate-400">Points</p>
                  <p className="text-amber-300 font-semibold mt-0.5">{score?.points ?? 0}</p>
                </div>
              </div>

              <div className="flex items-center justify-between text-xs text-slate-400">
                <span className="truncate flex items-center gap-1">
                  <MapPin className="w-3 h-3 shrink-0" />
                  {team.homeGround || 'DCPL Central Arena'}
                </span>
                {(team.titlesCount || 0) > 0 && (
                  <span className="text-amber-300 font-semibold flex items-center gap-1 shrink-0">
                    <Trophy className="w-3 h-3" />
                    {team.titlesCount}×
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>
      )}
    </div>
  );
};
