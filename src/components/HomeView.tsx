import React from 'react';
import {
  ArrowRight,
  Award,
  BarChart3,
  Calendar,
  ChevronRight,
  Crown,
  MapPin,
  Megaphone,
  Trophy,
  Users,
} from 'lucide-react';
import type {
  Announcement,
  AppView,
  ChampionRecord,
  DuoMatch,
  DuoStanding,
  DuoTeam,
  Match,
  PlayerCareerProfile,
  Season,
  SeasonAward,
  SiteConfig,
  Standing,
  Team,
  TeamScoreRow,
} from '../types/cricket';
import { calculateRunRate, formatNRR, formatOvers, getInningsForTeam } from '../utils/cricketEngine';
import { buildChampionsHistory } from '../utils/playerCareerEngine';
import { InlineInstallBanner } from './PWABanners';

interface HomeViewProps {
  activeSeason: Season | undefined;
  seasons: Season[];
  selectedSeasonId: string;
  onSelectSeason: (seasonId: string) => void;
  teams: Team[];
  matches: Match[];
  standings: Standing[];
  teamScores: TeamScoreRow[];
  duoTeams: DuoTeam[];
  duoMatches: DuoMatch[];
  duoStandings: DuoStanding[];
  careerProfiles: PlayerCareerProfile[];
  seasonAwards: SeasonAward[];
  champions: ChampionRecord[];
  announcements: Announcement[];
  siteConfig: SiteConfig;
  onNavigate: (view: AppView, matchId?: string) => void;
  onOpenPlayerProfile: (careerId: string) => void;
  pwaInstall: {
    isInstallable: boolean;
    isInstalled: boolean;
    isInstalling?: boolean;
    isIOS: boolean;
    bannerDismissed: boolean;
    install: () => Promise<'accepted' | 'dismissed' | 'unavailable'>;
    dismissBanner: () => void;
  };
}

export const HomeView: React.FC<HomeViewProps> = ({
  activeSeason,
  seasons,
  selectedSeasonId,
  onSelectSeason,
  teams,
  matches,
  standings,
  teamScores,
  duoTeams,
  duoMatches,
  duoStandings,
  careerProfiles,
  seasonAwards,
  champions,
  announcements,
  siteConfig,
  onNavigate,
  onOpenPlayerProfile,
  pwaInstall,
}) => {
  const teamMap = new Map(teams.map((t) => [t.id, t]));
  const seasonTeams = teams.filter((t) => t.seasonId === selectedSeasonId);
  const seasonDuoTeams = duoTeams.filter((t) => t.seasonId === selectedSeasonId);
  const seasonDuoMatches = duoMatches.filter((m) => m.seasonId === selectedSeasonId);
  const seasonMatches = matches
    .filter((m) => m.seasonId === selectedSeasonId)
    .sort((a, b) => a.matchNumber - b.matchNumber);

  const latestCompleted = [...seasonMatches]
    .filter((m) => m.status === 'completed')
    .sort((a, b) => b.matchNumber - a.matchNumber)[0];
  const nextUpcoming = seasonMatches.find((m) => m.status === 'scheduled');
  const featuredMatch = latestCompleted || nextUpcoming;

  const totalRuns = seasonMatches
    .filter((m) => m.status === 'completed')
    .reduce((sum, m) => sum + (m.inningsA?.runs || 0) + (m.inningsB?.runs || 0), 0);
  const completedCount = seasonMatches.filter((m) => m.status === 'completed').length;

  const featuredA = featuredMatch ? teamMap.get(featuredMatch.teamAId) : undefined;
  const featuredB = featuredMatch ? teamMap.get(featuredMatch.teamBId) : undefined;
  const featuredInningsA = featuredMatch ? getInningsForTeam(featuredMatch, featuredMatch.teamAId) : undefined;
  const featuredInningsB = featuredMatch ? getInningsForTeam(featuredMatch, featuredMatch.teamBId) : undefined;

  const sections = siteConfig.homepageSections;
  const topRankedPlayer = careerProfiles.find((p) => p.overallRanking === 1) || careerProfiles[0] || null;
  const latestChampion = buildChampionsHistory({ seasons, teams, duoTeams, champions })[0] || null;
  const latestPots = [...seasonAwards]
    .filter((a) => a.isDemo !== true && a.published)
    .sort((a, b) => (b.seasonNumber !== a.seasonNumber ? b.seasonNumber - a.seasonNumber : b.year - a.year))[0] || null;

  return (
    <div className="space-y-6 sm:space-y-8">
      {/* Season Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="text-xs text-sky-400 font-semibold uppercase tracking-[0.16em] truncate">
            {siteConfig.tagline}
          </p>
          <h1 className="font-display text-3xl sm:text-5xl font-extrabold text-white leading-none mt-1 text-balance">
            {activeSeason?.name || 'DCPL Cricket Tournament'}
          </h1>
        </div>
        <div className="flex items-center gap-3">
          <label htmlFor="home-season-select" className="text-xs text-slate-300 whitespace-nowrap">
            Season
          </label>
          <select
            id="home-season-select"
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

      {/* Clean Empty State when Firestore has no seasons or matches yet */}
      {seasons.length === 0 && (
        <section
          aria-label="Tournament Empty State"
          className="dcpl-surface rounded-2xl p-6 sm:p-8 text-center space-y-3 border border-white/10"
        >
          <div className="w-12 h-12 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center mx-auto">
            <Trophy className="w-6 h-6 text-amber-400" />
          </div>
          <h2 className="font-display text-2xl sm:text-3xl font-bold text-white">
            Ready for the New Season
          </h2>
          <p className="text-sm text-slate-300 max-w-lg mx-auto leading-relaxed">
            No data available. Add information from the Admin Panel.
          </p>
        </section>
      )}

      {/* Primary Focal Anchor: Featured Official Match Result / Next Fixture */}
      {sections.showFeaturedMatch && featuredMatch && featuredA && featuredB && (
        <section
          aria-label="Featured Match"
          className="dcpl-surface rounded-2xl p-5 sm:p-7 space-y-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-amber-300 capitalize">
                {featuredMatch.status === 'completed' ? 'Latest Result' : featuredMatch.status}
              </span>
              <span aria-hidden="true">·</span>
              <span>Match {featuredMatch.matchNumber}</span>
              <span aria-hidden="true">·</span>
              <span className="capitalize">{featuredMatch.stage}</span>
            </div>
            <div className="flex items-center gap-1.5 text-slate-300">
              <MapPin className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span>{featuredMatch.venue}</span>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-[1fr_auto_1fr] items-center gap-4 sm:gap-6">
            {/* Team A */}
            <div className="flex items-center justify-start gap-4">
              <div
                className="w-12 h-12 sm:w-14 sm:h-14 rounded-xl flex items-center justify-center font-display text-xl font-extrabold text-slate-950 shrink-0"
                style={{ backgroundColor: featuredA.primaryColor }}
              >
                {featuredA.logoUrl ? (
                  <img
                    src={featuredA.logoUrl}
                    alt={featuredA.name}
                    className="w-full h-full object-cover rounded-xl"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  featuredA.shortName
                )}
              </div>
              <div className="min-w-0">
                <p className="font-display text-2xl sm:text-3xl font-bold text-white truncate">
                  {featuredA.name}
                </p>
                {featuredInningsA ? (
                  <p className="font-mono-num text-xl sm:text-2xl font-bold text-amber-300 mt-0.5">
                    {featuredInningsA.runs}/{featuredInningsA.wickets}
                    <span className="text-sm font-normal text-slate-300 ml-2">
                      ({formatOvers(featuredInningsA.overs)} ov · RR{' '}
                      {calculateRunRate(featuredInningsA.runs, featuredInningsA.overs).toFixed(2)})
                    </span>
                  </p>
                ) : (
                  <p className="text-sm text-slate-300 mt-0.5">Scheduled</p>
                )}
              </div>
            </div>

            <div className="hidden md:flex flex-col items-center px-3">
              <span className="font-display text-lg font-bold text-slate-400">VS</span>
              <span className="text-xs text-slate-400 mt-1">{featuredMatch.oversLimit} Overs</span>
            </div>

            {/* Team B */}
            <div className="flex items-center justify-start md:justify-end gap-4 md:flex-row-reverse">
              <div
                className="w-12 h-12 sm:w-14 sm:h-14 rounded-xl flex items-center justify-center font-display text-xl font-extrabold text-white shrink-0"
                style={{ backgroundColor: featuredB.primaryColor }}
              >
                {featuredB.logoUrl ? (
                  <img
                    src={featuredB.logoUrl}
                    alt={featuredB.name}
                    className="w-full h-full object-cover rounded-xl"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  featuredB.shortName
                )}
              </div>
              <div className="min-w-0 text-left md:text-right">
                <p className="font-display text-2xl sm:text-3xl font-bold text-white truncate">
                  {featuredB.name}
                </p>
                {featuredInningsB ? (
                  <p className="font-mono-num text-xl sm:text-2xl font-bold text-white mt-0.5">
                    {featuredInningsB.runs}/{featuredInningsB.wickets}
                    <span className="text-sm font-normal text-slate-300 ml-2">
                      ({formatOvers(featuredInningsB.overs)} ov · RR{' '}
                      {calculateRunRate(featuredInningsB.runs, featuredInningsB.overs).toFixed(2)})
                    </span>
                  </p>
                ) : (
                  <p className="text-sm text-slate-300 mt-0.5">Scheduled</p>
                )}
              </div>
            </div>
          </div>

          <div className="pt-4 border-t border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <p className="text-sm font-semibold text-amber-300">
              {featuredMatch.resultSummary ||
                `Scheduled ${new Date(featuredMatch.scheduledAt).toLocaleString([], {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                })}`}
            </p>

            <button
              type="button"
              onClick={() => onNavigate('matches', featuredMatch.id)}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-amber-500 text-slate-950 font-semibold text-sm hover:bg-amber-400 transition-colors flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
            >
              View Match Summary
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </section>
      )}

      {/* Install DCPL PWA Banner */}
      <InlineInstallBanner
        siteConfig={siteConfig}
        isInstallable={pwaInstall.isInstallable}
        isInstalled={pwaInstall.isInstalled}
        isInstalling={pwaInstall.isInstalling}
        isIOS={pwaInstall.isIOS}
        bannerDismissed={pwaInstall.bannerDismissed}
        onInstall={pwaInstall.install}
        onDismiss={pwaInstall.dismissBanner}
      />

      {/* Full-Width 4-Column Season Metrics Strip */}
      {sections.showQuickStats && (
        <section aria-label="Season Overview" className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <div className="dcpl-surface rounded-2xl p-4">
            <p className="text-xs text-slate-400">Matches Completed</p>
            <p className="font-mono-num text-2xl sm:text-3xl font-bold text-white mt-1">
              {completedCount}
              <span className="text-sm text-slate-400 font-normal"> / {seasonMatches.length}</span>
            </p>
          </div>
          <div className="dcpl-surface rounded-2xl p-4">
            <p className="text-xs text-slate-400">Season Runs Scored</p>
            <p className="font-mono-num text-2xl sm:text-3xl font-bold text-amber-300 mt-1">
              {totalRuns.toLocaleString()}
            </p>
          </div>
          <div className="dcpl-surface rounded-2xl p-4">
            <p className="text-xs text-slate-400">Registered Teams</p>
            <p className="font-mono-num text-2xl sm:text-3xl font-bold text-emerald-300 mt-1">
              {seasonTeams.length}
            </p>
          </div>
          <div className="dcpl-surface rounded-2xl p-4">
            <p className="text-xs text-slate-400">Table Leader</p>
            <p className="font-display text-2xl sm:text-3xl font-bold text-white mt-1 truncate">
              {standings[0]?.teamName || 'TBD'}
            </p>
          </div>
        </section>
      )}

      {/* Two-Column Standings Preview + Team Scores & Announcements */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {sections.showStandingsPreview && (
          <section className="lg:col-span-7 dcpl-surface rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Trophy className="w-5 h-5 text-amber-400" />
                <h2 className="font-display text-2xl font-bold text-white">Points Table</h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('points')}
                className="min-h-[40px] px-2 text-xs font-semibold text-amber-300 hover:text-amber-200 flex items-center gap-1 whitespace-nowrap"
              >
                Full Table & Playoffs
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            {standings.length === 0 ? (
              <p className="text-xs sm:text-sm text-slate-400 py-4">
                No data available. Add information from the Admin Panel.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-white/10 text-xs text-slate-400 text-left">
                      <th className="py-2.5 pr-2 font-medium">#</th>
                      <th className="py-2.5 pr-3 font-medium">Team</th>
                      <th className="py-2.5 px-2 text-right font-medium">P</th>
                      <th className="py-2.5 px-2 text-right font-medium">W</th>
                      <th className="py-2.5 px-2 text-right font-medium">L</th>
                      <th className="py-2.5 px-2 text-right font-medium">NRR</th>
                      <th className="py-2.5 pl-2 text-right font-medium">Pts</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5">
                    {standings.slice(0, 6).map((row, idx) => (
                      <tr
                        key={row.id}
                        className={`hover:bg-white/5 transition-colors ${
                          idx === 3 ? 'border-b border-amber-500/40' : ''
                        }`}
                      >
                        <td className="py-3 pr-2 font-mono-num text-xs text-slate-400">{idx + 1}</td>
                        <td className="py-3 pr-3 font-medium text-white whitespace-nowrap">
                          <span
                            className="inline-block w-2.5 h-2.5 rounded-sm mr-2 align-middle"
                            style={{ backgroundColor: row.primaryColor }}
                          />
                          {row.teamName}
                        </td>
                        <td className="py-3 px-2 text-right font-mono-num text-slate-300">{row.played}</td>
                        <td className="py-3 px-2 text-right font-mono-num text-emerald-300">{row.won}</td>
                        <td className="py-3 px-2 text-right font-mono-num text-slate-300">{row.lost}</td>
                        <td className="py-3 px-2 text-right font-mono-num text-slate-200">
                          {formatNRR(row.netRunRate)}
                        </td>
                        <td className="py-3 pl-2 text-right font-mono-num font-bold text-amber-300">
                          {row.points}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}

        <div className="lg:col-span-5 space-y-6">
          {/* Team Scores Preview */}
          {sections.showTopPerformers && (
            <section className="dcpl-surface rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <BarChart3 className="w-5 h-5 text-amber-400" />
                  <h2 className="font-display text-2xl font-bold text-white">Team Scores</h2>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('stats')}
                  className="min-h-[40px] px-2 text-xs font-semibold text-amber-300 hover:text-amber-200 flex items-center gap-1 whitespace-nowrap"
                >
                  Full Team Scores
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              <div className="divide-y divide-white/10">
                {teamScores.slice(0, 3).map((row) => (
                  <div key={row.teamId} className="py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-base font-semibold text-white truncate">{row.teamName}</p>
                      <p className="text-xs text-slate-400 truncate">
                        {row.playerName} · {row.wins}W-{row.losses}L · {row.runsScored} runs scored
                      </p>
                    </div>
                    <div className="text-right font-mono-num shrink-0">
                      <p className="text-xl font-bold text-amber-300">{row.points} pts</p>
                      <p className="text-[11px] text-slate-400">{row.matchesPlayed} M</p>
                    </div>
                  </div>
                ))}
                {teamScores.length === 0 && (
                  <p className="text-xs text-slate-400 py-3">
                    No data available. Add information from the Admin Panel.
                  </p>
                )}
              </div>
            </section>
          )}

          {/* Announcements Preview */}
          {sections.showAnnouncements && (
            <section className="dcpl-surface rounded-2xl p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Megaphone className="w-5 h-5 text-amber-400" />
                  <h2 className="font-display text-2xl font-bold text-white">Announcements</h2>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('community')}
                  className="min-h-[40px] px-2 text-xs font-semibold text-amber-300 hover:text-amber-200 flex items-center gap-1 whitespace-nowrap"
                >
                  View All
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
              <div className="divide-y divide-white/10">
                {announcements.length === 0 ? (
                  <p className="text-xs text-slate-400 py-3">
                    No data available. Add information from the Admin Panel.
                  </p>
                ) : (
                  announcements.slice(0, 2).map((ann) => (
                    <article key={ann.id} className="py-3 first:pt-1 last:pb-0">
                      <p className="text-xs text-slate-400 capitalize">
                        {ann.pinned ? 'Pinned · ' : ''}
                        {ann.category} · {new Date(ann.createdAt).toLocaleDateString()}
                      </p>
                      <h3 className="text-sm font-semibold text-white mt-0.5 leading-snug">
                        {ann.title}
                      </h3>
                      <p className="text-xs text-slate-300 mt-1 line-clamp-2 leading-relaxed">
                        {ann.body}
                      </p>
                    </article>
                  ))
                )}
              </div>
            </section>
          )}
        </div>
      </div>

      {/* Player Careers, Rankings & DCPL Honours Strip (Text-Only Dark Navy + Electric Blue) */}
      <section aria-label="Player Careers, Rankings and Honours" className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <button
          type="button"
          onClick={() => (topRankedPlayer ? onOpenPlayerProfile(topRankedPlayer.careerId) : onNavigate('players'))}
          className="dcpl-career-card rounded-2xl p-5 text-left transition-all flex flex-col justify-between gap-3 group"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-sky-400">
              Player Directory
            </span>
            <Users className="w-4 h-4 text-sky-400 shrink-0" />
          </div>
          <div>
            <p className="font-display text-2xl font-extrabold text-white group-hover:text-sky-300 transition-colors truncate">
              {topRankedPlayer ? topRankedPlayer.name : `${careerProfiles.length} Registered Players`}
            </p>
            <p className="text-xs text-slate-300 mt-1">
              {topRankedPlayer
                ? `${topRankedPlayer.overallRanking ? `Rank #${topRankedPlayer.overallRanking} · ` : ''}${topRankedPlayer.currentTeamName} · ${careerProfiles.length} total DCPL players`
                : 'Explore individual DCPL player career dashboards and season history.'}
            </p>
          </div>
          <span className="text-xs font-semibold text-sky-300 inline-flex items-center gap-1">
            {topRankedPlayer ? 'View Profile & Directory' : 'Open Player Directory'}
            <ChevronRight className="w-3.5 h-3.5" />
          </span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('rankings')}
          className="dcpl-career-card rounded-2xl p-5 text-left transition-all flex flex-col justify-between gap-3 group"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-sky-400">
              Official Rankings
            </span>
            <BarChart3 className="w-4 h-4 text-sky-400 shrink-0" />
          </div>
          <div>
            <p className="font-display text-2xl font-extrabold text-white group-hover:text-sky-300 transition-colors">
              DCPL Player Rankings
            </p>
            <p className="text-xs text-slate-300 mt-1">
              Overall rating, Most Runs, Most Wickets, Most Wins &amp; Best Win % across all seasons.
            </p>
          </div>
          <span className="text-xs font-semibold text-sky-300 inline-flex items-center gap-1">
            Open Rankings Table
            <ChevronRight className="w-3.5 h-3.5" />
          </span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('champions')}
          className="dcpl-career-card rounded-2xl p-5 text-left transition-all flex flex-col justify-between gap-3 group"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-amber-300">
              Honours &amp; Awards
            </span>
            {latestChampion ? (
              <Crown className="w-4 h-4 text-amber-400 shrink-0" />
            ) : (
              <Award className="w-4 h-4 text-sky-400 shrink-0" />
            )}
          </div>
          <div>
            <p className="font-display text-2xl font-extrabold text-white group-hover:text-amber-300 transition-colors truncate">
              {latestChampion
                ? latestChampion.championTeamName
                : latestPots
                  ? latestPots.playerName
                  : 'Champions & Awards'}
            </p>
            <p className="text-xs text-slate-300 mt-1 truncate">
              {latestChampion
                ? `Season ${latestChampion.seasonNumber} Champion (${latestChampion.year})${latestPots ? ` · POTS: ${latestPots.playerName}` : ''}`
                : latestPots
                  ? `Season ${latestPots.seasonNumber} Player of the Season`
                  : 'Permanent DCPL season champions archive & Player of the Season winners.'}
            </p>
          </div>
          <span className="text-xs font-semibold text-sky-300 inline-flex items-center gap-1">
            View Champions &amp; Awards
            <ChevronRight className="w-3.5 h-3.5" />
          </span>
        </button>
      </section>

      {/* Quick App Shortcuts Row */}
      <section aria-label="Quick Navigation" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => onNavigate('matches')}
          className="dcpl-surface rounded-2xl p-4 text-left hover:bg-white/10 transition-colors flex items-center justify-between gap-3 min-h-[64px]"
        >
          <div className="flex items-center gap-3 min-w-0">
            <Calendar className="w-5 h-5 text-amber-400 shrink-0" />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-white truncate">Match Center</p>
              <p className="text-xs text-slate-400 truncate">Official results &amp; fixtures</p>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
        </button>

        <button
          type="button"
          onClick={() => onNavigate('duo')}
          className="dcpl-surface rounded-2xl p-4 text-left hover:bg-white/10 transition-colors flex items-center justify-between gap-3 min-h-[64px] border border-amber-500/25"
        >
          <div className="flex items-center gap-3 min-w-0">
            <Trophy className="w-5 h-5 text-amber-400 shrink-0" />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-white truncate">Duo Championship</p>
              <p className="text-xs text-slate-400 truncate">
                {seasonDuoTeams.length} duo teams · {seasonDuoMatches.length} matches
                {duoStandings[0] ? ` · #1 ${duoStandings[0].shortName}` : ''}
              </p>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-amber-300 shrink-0" />
        </button>

        <button
          type="button"
          onClick={() => onNavigate('teams')}
          className="dcpl-surface rounded-2xl p-4 text-left hover:bg-white/10 transition-colors flex items-center justify-between gap-3 min-h-[64px]"
        >
          <div className="flex items-center gap-3 min-w-0">
            <Users className="w-5 h-5 text-amber-400 shrink-0" />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-white truncate">Normal Teams</p>
              <p className="text-xs text-slate-400 truncate">1 team = 1 player profiles</p>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
        </button>

        <button
          type="button"
          onClick={() => onNavigate('stats')}
          className="dcpl-surface rounded-2xl p-4 text-left hover:bg-white/10 transition-colors flex items-center justify-between gap-3 min-h-[64px]"
        >
          <div className="flex items-center gap-3 min-w-0">
            <BarChart3 className="w-5 h-5 text-amber-400 shrink-0" />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-white truncate">Team Scores</p>
              <p className="text-xs text-slate-400 truncate">Normal &amp; Duo team stats</p>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
        </button>
      </section>
    </div>
  );
};
