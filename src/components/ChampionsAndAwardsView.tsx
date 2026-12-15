import React, { useMemo, useState } from 'react';
import { Award, Crown, Shield, Trophy } from 'lucide-react';
import type { ChampionRecord, DuoTeam, Season, SeasonAward, Team } from '../types/cricket';
import { buildChampionsHistory, normalizePlayerKey } from '../utils/playerCareerEngine';

interface ChampionsAndAwardsViewProps {
  seasons: Season[];
  teams: Team[];
  duoTeams: DuoTeam[];
  champions: ChampionRecord[];
  seasonAwards: SeasonAward[];
  onOpenPlayerProfile: (careerId: string) => void;
}

type HonoursTab = 'all' | 'champions' | 'awards';

export const ChampionsAndAwardsView: React.FC<ChampionsAndAwardsViewProps> = ({
  seasons,
  teams,
  duoTeams,
  champions,
  seasonAwards,
  onOpenPlayerProfile,
}) => {
  const [tab, setTab] = useState<HonoursTab>('all');

  const championHistory = useMemo(
    () => buildChampionsHistory({ seasons, teams, duoTeams, champions }),
    [seasons, teams, duoTeams, champions],
  );

  const publishedAwards = useMemo(
    () =>
      seasonAwards
        .filter((a) => a.isDemo !== true && a.published)
        .sort((a, b) => {
          if (b.seasonNumber !== a.seasonNumber) return b.seasonNumber - a.seasonNumber;
          return b.year - a.year;
        }),
    [seasonAwards],
  );

  const latestChampions = championHistory.filter((c) => c.isLatest);
  const previousChampions = championHistory.filter((c) => !c.isLatest);

  return (
    <div className="space-y-6">
      {/* HEADER */}
      <section className="dcpl-electric-hero rounded-2xl p-6 sm:p-8 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="space-y-1.5">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-sky-400">
              DCPL Permanent Hall of Honours
            </p>
            <h1 className="font-display text-3xl sm:text-5xl font-extrabold text-white uppercase tracking-tight">
              Champions &amp; Season Awards
            </h1>
            <p className="text-sm text-slate-300 max-w-2xl">
              Permanent official archive of every DCPL season champion and tournament award winner.
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Honours View Filter"
            className="grid grid-cols-3 sm:inline-flex w-full sm:w-auto gap-1 rounded-xl bg-[#060A16]/90 border border-white/15 p-1"
          >
            {(
              [
                ['all', 'All Honours'],
                ['champions', 'Champions'],
                ['awards', 'Season Awards'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                onClick={() => setTab(id)}
                className={`min-h-[40px] px-2 sm:px-3.5 py-1.5 rounded-lg text-[11px] sm:text-xs font-semibold transition-colors text-center leading-tight flex items-center justify-center ${
                  tab === id ? 'bg-sky-500 text-slate-950' : 'text-slate-300 hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* ==================== DCPL CHAMPIONS HISTORY ==================== */}
      {(tab === 'all' || tab === 'champions') && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <div className="flex items-center gap-2 min-w-0">
              <Crown className="w-5 h-5 text-amber-400 shrink-0" />
              <h2 className="font-display text-2xl sm:text-3xl font-bold text-white uppercase tracking-wide leading-tight">
                DCPL Champions History
              </h2>
            </div>
            <span className="text-xs text-slate-400 font-mono-num whitespace-nowrap shrink-0">
              {championHistory.length} title{championHistory.length === 1 ? '' : 's'} archived
            </span>
          </div>

          {championHistory.length === 0 ? (
            <div className="dcpl-career-card rounded-2xl p-8 text-center space-y-2">
              <Trophy className="w-9 h-9 text-sky-400/70 mx-auto" />
              <h3 className="font-display text-xl font-bold text-white uppercase">
                No Confirmed Champions Published Yet
              </h3>
              <p className="text-sm text-slate-400 max-w-md mx-auto">
                No data available. Add information from the Admin Panel.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {/* HIGHLIGHTED LATEST CHAMPION */}
              {latestChampions.map((champ) => (
                <article
                  key={champ.id}
                  className="rounded-2xl p-6 sm:p-7 bg-gradient-to-br from-[#0E1E42]/95 via-[#091229]/95 to-[#1B1830]/90 border border-amber-400/45 shadow-lg space-y-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold uppercase tracking-[0.18em] text-amber-300 inline-flex items-center gap-1.5">
                      <Crown className="w-4 h-4" />
                      Reigning DCPL Champion · Season {champ.seasonNumber} ({champ.year})
                    </span>
                    <span className="text-xs font-semibold uppercase tracking-wider text-sky-300">
                      {champ.competition === 'duo' ? 'Duo Championship' : 'Normal DCPL'}
                    </span>
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                    <div>
                      <h3 className="font-display text-3xl sm:text-4xl font-extrabold text-white uppercase tracking-tight">
                        Season {champ.seasonNumber} – {champ.championTeamName}
                      </h3>
                      <p className="text-sm text-slate-300 mt-1">{champ.seasonName}</p>
                    </div>
                    {champ.runnerUpTeamName && (
                      <div className="text-left sm:text-right">
                        <span className="block text-[11px] uppercase tracking-wider text-slate-400">
                          Runners-Up
                        </span>
                        <span className="text-sm font-semibold text-slate-200">{champ.runnerUpTeamName}</span>
                      </div>
                    )}
                  </div>

                  {champ.championPlayers.length > 0 && (
                    <div className="pt-3 border-t border-white/10 flex flex-wrap items-center gap-2">
                      <span className="text-xs uppercase tracking-wider text-slate-400 mr-1">
                        Champion Player{champ.championPlayers.length === 1 ? '' : 's'}:
                      </span>
                      {champ.championPlayers.map((playerName) => (
                        <button
                          key={playerName}
                          type="button"
                          onClick={() => onOpenPlayerProfile(normalizePlayerKey(playerName))}
                          className="px-3 py-1 rounded-lg bg-sky-500/15 border border-sky-400/35 text-xs font-semibold text-sky-200 hover:bg-sky-500 hover:text-slate-950 transition-colors"
                        >
                          {playerName}
                        </button>
                      ))}
                    </div>
                  )}

                  {champ.notes && <p className="text-xs sm:text-sm text-slate-300">{champ.notes}</p>}
                </article>
              ))}

              {/* PREVIOUS CHAMPIONS LIST */}
              {previousChampions.length > 0 && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {previousChampions.map((champ) => (
                    <article
                      key={champ.id}
                      className="dcpl-career-card rounded-2xl p-5 flex flex-col justify-between gap-3"
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs text-sky-400 font-semibold uppercase tracking-wider">
                          <span>
                            Season {champ.seasonNumber} · {champ.year}
                          </span>
                          <span className="text-slate-400">
                            {champ.competition === 'duo' ? 'Duo' : 'Normal DCPL'}
                          </span>
                        </div>
                        <h3 className="font-display text-2xl font-extrabold text-white uppercase tracking-tight">
                          Season {champ.seasonNumber} – {champ.championTeamName}
                        </h3>
                        <p className="text-xs text-slate-400">{champ.seasonName}</p>
                      </div>

                      {champ.championPlayers.length > 0 && (
                        <div className="pt-2 border-t border-white/10 flex flex-wrap items-center gap-2">
                          <span className="text-[11px] uppercase tracking-wider text-slate-400">
                            Players:
                          </span>
                          {champ.championPlayers.map((playerName) => (
                            <button
                              key={playerName}
                              type="button"
                              onClick={() => onOpenPlayerProfile(normalizePlayerKey(playerName))}
                              className="text-xs font-semibold text-sky-300 hover:text-white underline-offset-4 hover:underline"
                            >
                              {playerName}
                            </button>
                          ))}
                        </div>
                      )}

                      {champ.notes && <p className="text-xs text-slate-300">{champ.notes}</p>}
                    </article>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* ==================== PLAYER OF THE SEASON ARCHIVE ==================== */}
      {(tab === 'all' || tab === 'awards') && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <div className="flex items-center gap-2 min-w-0">
              <Award className="w-5 h-5 text-sky-400 shrink-0" />
              <h2 className="font-display text-2xl sm:text-3xl font-bold text-white uppercase tracking-wide leading-tight">
                Season Awards &amp; Honours
              </h2>
            </div>
            <span className="text-xs text-slate-400 font-mono-num whitespace-nowrap shrink-0">
              {publishedAwards.length} award{publishedAwards.length === 1 ? '' : 's'} published
            </span>
          </div>

          {publishedAwards.length === 0 ? (
            <div className="dcpl-career-card rounded-2xl p-8 text-center space-y-2">
              <Shield className="w-9 h-9 text-sky-400/70 mx-auto" />
              <h3 className="font-display text-xl font-bold text-white uppercase">
                No Season Awards Published Yet
              </h3>
              <p className="text-sm text-slate-400 max-w-md mx-auto">
                No data available. Add information from the Admin Panel.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {publishedAwards.map((aw, idx) => (
                <article
                  key={aw.id}
                  className={`rounded-2xl p-5 sm:p-6 space-y-4 ${
                    idx === 0
                      ? 'dcpl-electric-hero border-sky-400/45'
                      : 'dcpl-career-card'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <span className="text-[11px] font-bold uppercase tracking-[0.18em] text-amber-300 block">
                        {aw.awardType || 'Player of the Season'}
                      </span>
                      <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-sky-400 block mt-0.5">
                        Season {aw.seasonNumber} · {aw.seasonName} ({aw.year})
                      </span>
                      <button
                        type="button"
                        onClick={() => onOpenPlayerProfile(aw.careerId || normalizePlayerKey(aw.playerName))}
                        className="text-left group mt-1 block"
                      >
                        <h3 className="font-display text-3xl font-extrabold text-white uppercase tracking-tight group-hover:text-sky-300 transition-colors">
                          {aw.playerName}
                        </h3>
                      </button>
                      {aw.teamName && <p className="text-xs text-slate-300">{aw.teamName}</p>}
                    </div>
                    {idx === 0 && (
                      <span className="px-2.5 py-1 rounded-lg bg-sky-500/20 border border-sky-400/35 text-[10px] font-bold uppercase tracking-wider text-sky-300 shrink-0">
                        Latest Winner
                      </span>
                    )}
                  </div>

                  {/* Required Stats Strip: Runs, Wickets, Matches Played, Winning Percentage */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 rounded-xl bg-[#060A16]/85 border border-white/10 p-3 text-center">
                    <div>
                      <span className="block text-[10px] uppercase tracking-wider text-slate-400">Runs</span>
                      <span className="font-mono-num text-base font-bold text-white">{aw.runs}</span>
                    </div>
                    <div>
                      <span className="block text-[10px] uppercase tracking-wider text-slate-400">Wickets</span>
                      <span className="font-mono-num text-base font-bold text-sky-300">{aw.wickets}</span>
                    </div>
                    <div>
                      <span className="block text-[10px] uppercase tracking-wider text-slate-400">Matches</span>
                      <span className="font-mono-num text-base font-bold text-white">{aw.matchesPlayed}</span>
                    </div>
                    <div>
                      <span className="block text-[10px] uppercase tracking-wider text-slate-400">Win %</span>
                      <span className="font-mono-num text-base font-bold text-emerald-300">
                        {aw.winPercentage.toFixed(1)}%
                      </span>
                    </div>
                  </div>

                  <p className="text-sm text-slate-200 leading-relaxed">{aw.description}</p>
                </article>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
};
