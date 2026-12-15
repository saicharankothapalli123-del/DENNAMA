import type {
  BackgroundSettings,
  BackupPayload,
  CareerRecordItem,
  DuoMatch,
  DuoPlayerSlot,
  DuoStanding,
  DuoTeam,
  DuoTeamScoreRow,
  InningsSummary,
  Match,
  Player,
  PlayerAggregatedStats,
  PlayerPerformance,
  Season,
  Standing,
  Team,
  TeamScoreRow,
} from '../types/cricket';

export const DEFAULT_MOBILE_BACKGROUND = '/assets/aistudio/background_27e871dd.jpg';
export const DEFAULT_DESKTOP_BACKGROUND = '/assets/aistudio/IMG-20261212-WA0154_4309b9db.jpg';

/**
 * Convert cricket over notation (e.g. 18.4 = 18 overs, 4 balls) to total legal balls.
 */
export function oversToBalls(overs: number): number {
  if (!Number.isFinite(overs) || overs <= 0) return 0;
  const whole = Math.floor(overs);
  const partialBalls = Math.round((overs - whole) * 10);
  const clampedPartial = Math.min(Math.max(partialBalls, 0), 5);
  return whole * 6 + clampedPartial;
}

/**
 * Convert total legal balls to cricket over notation (e.g. 112 balls -> 18.4).
 */
export function ballsToOvers(balls: number): number {
  if (!Number.isFinite(balls) || balls <= 0) return 0;
  const whole = Math.floor(balls / 6);
  const rem = balls % 6;
  return Number(`${whole}.${rem}`);
}

/**
 * Convert cricket over notation (18.3) to decimal overs (18.5) for run rate math.
 */
export function oversToDecimal(overs: number): number {
  return oversToBalls(overs) / 6;
}

export function formatOvers(overs: number): string {
  const balls = oversToBalls(overs);
  const whole = Math.floor(balls / 6);
  const rem = balls % 6;
  return rem === 0 ? `${whole}.0` : `${whole}.${rem}`;
}

export function formatNRR(nrr: number): string {
  if (!Number.isFinite(nrr) || Math.abs(nrr) < 0.0005) return '0.000';
  return `${nrr > 0 ? '+' : ''}${nrr.toFixed(3)}`;
}

export function calculateRunRate(runs: number, overs: number): number {
  const dec = oversToDecimal(overs);
  if (dec <= 0) return 0;
  return Number((runs / dec).toFixed(2));
}

/**
 * Resolve the innings batted by a specific team regardless of batting order
 * (inningsA = 1st innings, inningsB = 2nd innings; either teamA or teamB may bat first).
 */
export function getInningsForTeam(match: Match, teamId: string): InningsSummary | undefined {
  if (match.inningsA?.battingTeamId === teamId) return match.inningsA;
  if (match.inningsB?.battingTeamId === teamId) return match.inningsB;
  if (teamId === match.teamAId && match.inningsA && !match.inningsA.battingTeamId) return match.inningsA;
  if (teamId === match.teamBId && match.inningsB && !match.inningsB.battingTeamId) return match.inningsB;
  return undefined;
}

/**
 * Repeatable, idempotent points table calculation for a season.
 * Recalculates from scratch on every publish/edit/delete so stats are never double-counted.
 */
export function calculatePointsTable(
  seasonId: string,
  teams: Team[],
  matches: Match[],
): Standing[] {
  const seasonTeams = teams.filter((t) => t.seasonId === seasonId);
  const map = new Map<string, Standing>();

  for (const team of seasonTeams) {
    map.set(team.id, {
      id: `${seasonId}_${team.id}`,
      seasonId,
      teamId: team.id,
      teamName: team.name,
      shortName: team.shortName,
      primaryColor: team.primaryColor,
      played: 0,
      won: 0,
      lost: 0,
      tied: 0,
      noResult: 0,
      points: 0,
      netRunRate: 0,
      runsScored: 0,
      oversFaced: 0,
      runsConceded: 0,
      oversBowled: 0,
      form: [],
    });
  }

  // Only completed league matches count toward league points table
  const completedLeagueMatches = matches
    .filter((m) => m.seasonId === seasonId && m.stage === 'league' && m.status === 'completed')
    .sort((a, b) => a.matchNumber - b.matchNumber);

  for (const match of completedLeagueMatches) {
    const rowA = map.get(match.teamAId);
    const rowB = map.get(match.teamBId);
    if (!rowA || !rowB) continue;

    rowA.played += 1;
    rowB.played += 1;

    if (match.winnerTeamId === match.teamAId) {
      rowA.won += 1;
      rowA.points += 2;
      rowA.form.push('W');
      rowB.lost += 1;
      rowB.form.push('L');
    } else if (match.winnerTeamId === match.teamBId) {
      rowB.won += 1;
      rowB.points += 2;
      rowB.form.push('W');
      rowA.lost += 1;
      rowA.form.push('L');
    } else if (match.resultSummary?.toLowerCase().includes('tie')) {
      rowA.tied += 1;
      rowB.tied += 1;
      rowA.points += 1;
      rowB.points += 1;
      rowA.form.push('T');
      rowB.form.push('T');
    } else {
      rowA.noResult += 1;
      rowB.noResult += 1;
      rowA.points += 1;
      rowB.points += 1;
      rowA.form.push('NR');
      rowB.form.push('NR');
    }

    // NRR accumulation using official cricket all-out rule:
    // If a team is bowled out (10 wickets or allOut === true), they are charged full oversLimit.
    // No-Result matches do NOT contribute to Net Run Rate.
    const isNoResult = !match.winnerTeamId && !match.resultSummary?.toLowerCase().includes('tie');
    if (!isNoResult && match.inningsA && match.inningsB) {
      const innA = match.inningsA;
      const innB = match.inningsB;

      const batRowA = map.get(innA.battingTeamId);
      const batRowB = map.get(innB.battingTeamId);

      if (batRowA && batRowB) {
        const oversA =
          innA.allOut || innA.wickets >= 10
            ? match.oversLimit
            : oversToDecimal(innA.overs);
        const oversB =
          innB.allOut || innB.wickets >= 10
            ? match.oversLimit
            : oversToDecimal(innB.overs);

        batRowA.runsScored += innA.runs;
        batRowA.oversFaced += oversA;
        batRowA.runsConceded += innB.runs;
        batRowA.oversBowled += oversB;

        batRowB.runsScored += innB.runs;
        batRowB.oversFaced += oversB;
        batRowB.runsConceded += innA.runs;
        batRowB.oversBowled += oversA;
      }
    }
  }

  const standings = Array.from(map.values()).map((row) => {
    const forRate = row.oversFaced > 0 ? row.runsScored / row.oversFaced : 0;
    const againstRate = row.oversBowled > 0 ? row.runsConceded / row.oversBowled : 0;
    return {
      ...row,
      oversFaced: Number(row.oversFaced.toFixed(3)),
      oversBowled: Number(row.oversBowled.toFixed(3)),
      netRunRate: Number((forRate - againstRate).toFixed(3)),
      form: row.form.slice(-5),
    };
  });

  standings.sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    if (Math.abs(b.netRunRate - a.netRunRate) > 0.0001) return b.netRunRate - a.netRunRate;
    if (b.won !== a.won) return b.won - a.won;
    return a.teamName.localeCompare(b.teamName);
  });

  return standings;
}

/**
 * Automatically calculates each team's season score summary strictly from saved completed match results.
 * Keeps each season completely isolated and uses getInningsForTeam so batting order never flips runs.
 */
export function calculateTeamScores(
  seasonId: string,
  teams: Team[],
  matches: Match[],
): TeamScoreRow[] {
  const seasonTeams = teams.filter((t) => t.seasonId === seasonId);
  const map = new Map<
    string,
    TeamScoreRow & { oversFaced: number; oversBowled: number }
  >();

  for (const team of seasonTeams) {
    map.set(team.id, {
      teamId: team.id,
      seasonId,
      teamName: team.name,
      shortName: team.shortName,
      playerName: team.captainName || team.name,
      primaryColor: team.primaryColor,
      matchesPlayed: 0,
      runsScored: 0,
      runsConceded: 0,
      wins: 0,
      losses: 0,
      tied: 0,
      noResult: 0,
      points: 0,
      netRunRate: 0,
      oversFaced: 0,
      oversBowled: 0,
    });
  }

  const completedMatches = matches
    .filter((m) => m.seasonId === seasonId && m.status === 'completed')
    .sort((a, b) => a.matchNumber - b.matchNumber);

  for (const match of completedMatches) {
    const rowA = map.get(match.teamAId);
    const rowB = map.get(match.teamBId);
    if (!rowA || !rowB) continue;

    rowA.matchesPlayed += 1;
    rowB.matchesPlayed += 1;

    if (match.winnerTeamId === match.teamAId) {
      rowA.wins += 1;
      rowA.points += 2;
      rowB.losses += 1;
    } else if (match.winnerTeamId === match.teamBId) {
      rowB.wins += 1;
      rowB.points += 2;
      rowA.losses += 1;
    } else if (match.resultSummary?.toLowerCase().includes('tie')) {
      rowA.tied += 1;
      rowB.tied += 1;
      rowA.points += 1;
      rowB.points += 1;
    } else {
      rowA.noResult += 1;
      rowB.noResult += 1;
      rowA.points += 1;
      rowB.points += 1;
    }

    const isNoResult = !match.winnerTeamId && !match.resultSummary?.toLowerCase().includes('tie');
    const innA = getInningsForTeam(match, match.teamAId);
    const innB = getInningsForTeam(match, match.teamBId);

    if (!isNoResult && innA && innB) {
      const oversA =
        innA.allOut || innA.wickets >= 10
          ? match.oversLimit
          : oversToDecimal(innA.overs);
      const oversB =
        innB.allOut || innB.wickets >= 10
          ? match.oversLimit
          : oversToDecimal(innB.overs);

      rowA.runsScored += innA.runs;
      rowA.runsConceded += innB.runs;
      rowA.oversFaced += oversA;
      rowA.oversBowled += oversB;

      rowB.runsScored += innB.runs;
      rowB.runsConceded += innA.runs;
      rowB.oversFaced += oversB;
      rowB.oversBowled += oversA;
    }
  }

  const rows: TeamScoreRow[] = Array.from(map.values()).map(
    ({ oversFaced, oversBowled, ...row }) => {
      const forRate = oversFaced > 0 ? row.runsScored / oversFaced : 0;
      const againstRate = oversBowled > 0 ? row.runsConceded / oversBowled : 0;
      return {
        ...row,
        netRunRate: Number((forRate - againstRate).toFixed(3)),
      };
    },
  );

  rows.sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    if (b.wins !== a.wins) return b.wins - a.wins;
    if (b.runsScored !== a.runsScored) return b.runsScored - a.runsScored;
    if (Math.abs(b.netRunRate - a.netRunRate) > 0.0001) return b.netRunRate - a.netRunRate;
    return a.teamName.localeCompare(b.teamName);
  });

  return rows;
}

/**
 * Team-only tournament records across all seasons (zero player-management dependencies).
 */
export function calculateTeamRecords(
  matches: Match[],
  teams: Team[],
  seasons: Season[],
): CareerRecordItem[] {
  const teamMap = new Map(teams.map((t) => [t.id, t]));
  const seasonMap = new Map(seasons.map((s) => [s.id, s]));
  const completed = matches.filter((m) => m.status === 'completed');
  const records: CareerRecordItem[] = [];

  let highestInnings = 0;
  let highestTeam = '';
  let highestContext = '';
  let lowestDefended = Number.POSITIVE_INFINITY;
  let lowestDefendedTeam = '';
  let lowestDefendedContext = '';
  let biggestRunMargin = 0;
  let biggestMarginTeam = '';
  let biggestMarginContext = '';

  const winsByName = new Map<string, { wins: number; runs: number; playerName: string }>();

  for (const m of completed) {
    const seasonName = seasonMap.get(m.seasonId)?.name ?? m.seasonId;
    const innA = getInningsForTeam(m, m.teamAId);
    const innB = getInningsForTeam(m, m.teamBId);

    for (const inn of [innA, innB]) {
      if (!inn) continue;
      const t = teamMap.get(inn.battingTeamId);
      const tName = t?.name ?? inn.battingTeamId;
      const entry = winsByName.get(tName) || { wins: 0, runs: 0, playerName: t?.captainName || '' };
      entry.runs += inn.runs;
      winsByName.set(tName, entry);

      if (inn.runs > highestInnings) {
        highestInnings = inn.runs;
        highestTeam = tName;
        highestContext = `${inn.runs}/${inn.wickets} (${formatOvers(inn.overs)} ov) · ${seasonName}`;
      }
    }

    if (m.winnerTeamId) {
      const winner = teamMap.get(m.winnerTeamId);
      const wName = winner?.name ?? m.winnerTeamId;
      const entry = winsByName.get(wName) || { wins: 0, runs: 0, playerName: winner?.captainName || '' };
      entry.wins += 1;
      winsByName.set(wName, entry);

      const winInn = getInningsForTeam(m, m.winnerTeamId);
      const loserId = m.winnerTeamId === m.teamAId ? m.teamBId : m.teamAId;
      const loseInn = getInningsForTeam(m, loserId);
      if (winInn && loseInn) {
        const diff = winInn.runs - loseInn.runs;
        if (diff > biggestRunMargin) {
          biggestRunMargin = diff;
          biggestMarginTeam = wName;
          biggestMarginContext = `${winInn.runs}/${winInn.wickets} vs ${loseInn.runs}/${loseInn.wickets} · ${seasonName}`;
        }
        if (m.inningsA?.battingTeamId === m.winnerTeamId && winInn.runs < lowestDefended) {
          lowestDefended = winInn.runs;
          lowestDefendedTeam = wName;
          lowestDefendedContext = `Defended ${winInn.runs}/${winInn.wickets} vs ${loseInn.runs}/${loseInn.wickets} · ${seasonName}`;
        }
      }
    }
  }

  if (highestInnings > 0) {
    records.push({
      label: 'Highest Team Score',
      value: `${highestInnings} runs`,
      holderName: highestTeam,
      context: highestContext,
    });
  }

  const mostWinsEntry = Array.from(winsByName.entries()).sort((a, b) => b[1].wins - a[1].wins || b[1].runs - a[1].runs)[0];
  if (mostWinsEntry && mostWinsEntry[1].wins > 0) {
    records.push({
      label: 'Most All-Time Wins',
      value: `${mostWinsEntry[1].wins} wins`,
      holderName: mostWinsEntry[0],
      context: mostWinsEntry[1].playerName
        ? `Player: ${mostWinsEntry[1].playerName} · ${mostWinsEntry[1].runs} total runs`
        : `${mostWinsEntry[1].runs} total runs`,
    });
  }

  const mostRunsEntry = Array.from(winsByName.entries()).sort((a, b) => b[1].runs - a[1].runs)[0];
  if (mostRunsEntry && mostRunsEntry[1].runs > 0) {
    records.push({
      label: 'Most Aggregate Runs',
      value: `${mostRunsEntry[1].runs} runs`,
      holderName: mostRunsEntry[0],
      context: mostRunsEntry[1].playerName
        ? `Player: ${mostRunsEntry[1].playerName} · ${mostRunsEntry[1].wins} wins`
        : `${mostRunsEntry[1].wins} wins`,
    });
  }

  if (biggestRunMargin > 0) {
    records.push({
      label: 'Largest Victory Margin',
      value: `${biggestRunMargin} runs`,
      holderName: biggestMarginTeam,
      context: biggestMarginContext,
    });
  }

  if (Number.isFinite(lowestDefended)) {
    records.push({
      label: 'Lowest Total Defended',
      value: `${lowestDefended} runs`,
      holderName: lowestDefendedTeam,
      context: lowestDefendedContext,
    });
  }

  return records;
}

/**
 * Compute aggregated player statistics across a specific season or full career.
 */
export function calculatePlayerStats(
  players: Player[],
  performances: PlayerPerformance[],
  teams: Team[],
  seasonId?: string,
): PlayerAggregatedStats[] {
  const teamMap = new Map(teams.map((t) => [t.id, t]));
  const scopedPlayers = seasonId ? players.filter((p) => p.seasonId === seasonId) : players;
  const scopedPerf = seasonId ? performances.filter((p) => p.seasonId === seasonId) : performances;

  // Group players by unique player name when aggregating career stats across seasons,
  // or by player.id when scoped to a single season.
  const bucketMap = new Map<
    string,
    {
      player: Player;
      matchIds: Set<string>;
      inningsBatted: number;
      notOuts: number;
      runs: number;
      ballsFaced: number;
      highestScore: number;
      highestScoreNotOut: boolean;
      fours: number;
      sixes: number;
      fifties: number;
      hundreds: number;
      ballsBowled: number;
      runsConceded: number;
      wickets: number;
      maidens: number;
      bestBowlingWickets: number;
      bestBowlingRuns: number;
      threeWicketHauls: number;
      fiveWicketHauls: number;
      catches: number;
      stumpings: number;
      runOuts: number;
    }
  >();

  for (const player of scopedPlayers) {
    const key = seasonId ? player.id : player.name.toLowerCase();
    if (!bucketMap.has(key)) {
      bucketMap.set(key, {
        player,
        matchIds: new Set<string>(),
        inningsBatted: 0,
        notOuts: 0,
        runs: 0,
        ballsFaced: 0,
        highestScore: 0,
        highestScoreNotOut: false,
        fours: 0,
        sixes: 0,
        fifties: 0,
        hundreds: 0,
        ballsBowled: 0,
        runsConceded: 0,
        wickets: 0,
        maidens: 0,
        bestBowlingWickets: 0,
        bestBowlingRuns: 999,
        threeWicketHauls: 0,
        fiveWicketHauls: 0,
        catches: 0,
        stumpings: 0,
        runOuts: 0,
      });
    }
  }

  const playerIdToKey = new Map<string, string>();
  for (const p of scopedPlayers) {
    playerIdToKey.set(p.id, seasonId ? p.id : p.name.toLowerCase());
  }

  for (const perf of scopedPerf) {
    const key = playerIdToKey.get(perf.playerId);
    if (!key) continue;
    const bucket = bucketMap.get(key);
    if (!bucket) continue;

    bucket.matchIds.add(perf.matchId);

    const batted = perf.ballsFaced > 0 || perf.runs > 0 || (perf.dismissal && perf.dismissal !== 'dnb');
    if (batted) {
      bucket.inningsBatted += 1;
      const isNotOut = perf.dismissal.toLowerCase().includes('not out');
      if (isNotOut) bucket.notOuts += 1;
      bucket.runs += perf.runs;
      bucket.ballsFaced += perf.ballsFaced;
      bucket.fours += Number(perf.fours || 0);
      bucket.sixes += Number(perf.sixes || 0);
      if (perf.runs >= 100) bucket.hundreds += 1;
      else if (perf.runs >= 50) bucket.fifties += 1;

      if (
        perf.runs > bucket.highestScore ||
        (perf.runs === bucket.highestScore && isNotOut && !bucket.highestScoreNotOut)
      ) {
        bucket.highestScore = perf.runs;
        bucket.highestScoreNotOut = isNotOut;
      }
    }

    const bowledBalls = oversToBalls(perf.oversBowled);
    if (bowledBalls > 0) {
      bucket.ballsBowled += bowledBalls;
      bucket.runsConceded += perf.runsConceded;
      bucket.wickets += perf.wickets;
      bucket.maidens += perf.maidens;
      if (perf.wickets >= 5) bucket.fiveWicketHauls += 1;
      else if (perf.wickets >= 3) bucket.threeWicketHauls += 1;

      if (
        perf.wickets > bucket.bestBowlingWickets ||
        (perf.wickets === bucket.bestBowlingWickets && perf.runsConceded < bucket.bestBowlingRuns)
      ) {
        bucket.bestBowlingWickets = perf.wickets;
        bucket.bestBowlingRuns = perf.runsConceded;
      }
    }

    bucket.catches += perf.catches;
    bucket.stumpings += perf.stumpings;
    bucket.runOuts += perf.runOuts;
  }

  return Array.from(bucketMap.values()).map((b) => {
    const dismissals = Math.max(0, b.inningsBatted - b.notOuts);
    const battingAverage =
      dismissals > 0 ? Number((b.runs / dismissals).toFixed(2)) : Number(b.runs.toFixed(2));
    const strikeRate =
      b.ballsFaced > 0 ? Number(((b.runs / b.ballsFaced) * 100).toFixed(2)) : 0;
    const oversBowled = ballsToOvers(b.ballsBowled);
    const decimalOvers = b.ballsBowled / 6;
    const economy = decimalOvers > 0 ? Number((b.runsConceded / decimalOvers).toFixed(2)) : 0;
    const bowlingAverage =
      b.wickets > 0 ? Number((b.runsConceded / b.wickets).toFixed(2)) : 0;

    // Transparent, reproducible DCPL MVP impact formula (no boundary bonus)
    const mvpPoints = Number(
      (
        b.runs * 1 +
        b.wickets * 22 +
        b.maidens * 8 +
        (b.catches + b.stumpings + b.runOuts) * 6 +
        b.fifties * 8 +
        b.hundreds * 16
      ).toFixed(1),
    );

    const team = teamMap.get(b.player.teamId);

    return {
      playerId: b.player.id,
      playerName: b.player.name,
      teamId: b.player.teamId,
      teamShortName: team?.shortName ?? 'DCPL',
      role: b.player.role,
      matches: b.matchIds.size,
      inningsBatted: b.inningsBatted,
      notOuts: b.notOuts,
      runs: b.runs,
      ballsFaced: b.ballsFaced,
      highestScore: b.highestScore,
      highestScoreNotOut: b.highestScoreNotOut,
      battingAverage,
      strikeRate,
      fours: b.fours,
      sixes: b.sixes,
      fifties: b.fifties,
      hundreds: b.hundreds,
      oversBowled,
      runsConceded: b.runsConceded,
      wickets: b.wickets,
      maidens: b.maidens,
      economy,
      bowlingAverage,
      bestBowlingWickets: b.bestBowlingWickets,
      bestBowlingRuns: b.bestBowlingRuns === 999 ? 0 : b.bestBowlingRuns,
      threeWicketHauls: b.threeWicketHauls,
      fiveWicketHauls: b.fiveWicketHauls,
      catches: b.catches,
      stumpings: b.stumpings,
      runOuts: b.runOuts,
      mvpPoints,
    };
  });
}

export function calculateRankings(stats: PlayerAggregatedStats[]) {
  const orangeCap = [...stats]
    .filter((s) => s.runs > 0)
    .sort((a, b) => b.runs - a.runs || b.strikeRate - a.strikeRate);

  const purpleCap = [...stats]
    .filter((s) => s.wickets > 0)
    .sort((a, b) => b.wickets - a.wickets || a.economy - b.economy);

  const mvp = [...stats]
    .filter((s) => s.mvpPoints > 0)
    .sort((a, b) => b.mvpPoints - a.mvpPoints || b.runs - a.runs);

  const bestStrikeRate = [...stats]
    .filter((s) => s.ballsFaced >= 15)
    .sort((a, b) => b.strikeRate - a.strikeRate);

  const bestEconomy = [...stats]
    .filter((s) => oversToBalls(s.oversBowled) >= 12)
    .sort((a, b) => a.economy - b.economy);

  return { orangeCap, purpleCap, mvp, bestStrikeRate, bestEconomy };
}

export function calculateCareerRecords(
  players: Player[],
  performances: PlayerPerformance[],
  matches: Match[],
  teams: Team[],
  seasons: Season[],
): CareerRecordItem[] {
  const careerStats = calculatePlayerStats(players, performances, teams);
  const rankings = calculateRankings(careerStats);
  const teamMap = new Map(teams.map((t) => [t.id, t]));
  const records: CareerRecordItem[] = [];

  if (rankings.orangeCap[0]) {
    const top = rankings.orangeCap[0];
    records.push({
      label: 'All-Time Leading Run Scorer',
      value: `${top.runs} runs`,
      holderName: top.playerName,
      context: `${top.teamShortName} · Avg ${top.battingAverage} · SR ${top.strikeRate}`,
    });
  }

  if (rankings.purpleCap[0]) {
    const top = rankings.purpleCap[0];
    records.push({
      label: 'All-Time Leading Wicket Taker',
      value: `${top.wickets} wkts`,
      holderName: top.playerName,
      context: `${top.teamShortName} · Econ ${top.economy} · Best ${top.bestBowlingWickets}/${top.bestBowlingRuns}`,
    });
  }

  const highestKnock = [...careerStats].sort((a, b) => b.highestScore - a.highestScore)[0];
  if (highestKnock && highestKnock.highestScore > 0) {
    records.push({
      label: 'Highest Individual Score',
      value: `${highestKnock.highestScore}${highestKnock.highestScoreNotOut ? '*' : ''}`,
      holderName: highestKnock.playerName,
      context: `${highestKnock.teamShortName} · Avg ${highestKnock.battingAverage} · SR ${highestKnock.strikeRate}`,
    });
  }

  let highestTeamRuns = 0;
  let highestTeamName = '';
  let highestTeamContext = '';
  for (const m of matches) {
    for (const inn of [m.inningsA, m.inningsB]) {
      if (inn && inn.runs > highestTeamRuns) {
        highestTeamRuns = inn.runs;
        const t = teamMap.get(inn.battingTeamId);
        highestTeamName = t?.name ?? inn.battingTeamId;
        const season = seasons.find((s) => s.id === m.seasonId);
        highestTeamContext = `${inn.runs}/${inn.wickets} (${formatOvers(inn.overs)} ov) · ${season?.name ?? m.seasonId}`;
      }
    }
  }
  if (highestTeamRuns > 0) {
    records.push({
      label: 'Highest Team Innings Total',
      value: `${highestTeamRuns}`,
      holderName: highestTeamName,
      context: highestTeamContext,
    });
  }

  const bestBowling = [...careerStats]
    .filter((s) => s.bestBowlingWickets > 0)
    .sort(
      (a, b) =>
        b.bestBowlingWickets - a.bestBowlingWickets || a.bestBowlingRuns - b.bestBowlingRuns,
    )[0];
  if (bestBowling) {
    records.push({
      label: 'Best Bowling Figures',
      value: `${bestBowling.bestBowlingWickets}/${bestBowling.bestBowlingRuns}`,
      holderName: bestBowling.playerName,
      context: `${bestBowling.teamShortName} · Economy ${bestBowling.economy}`,
    });
  }

  return records;
}

/**
 * Ensures mobile background and desktop background remain strictly independent.
 * Never falls back to desktop image on mobile or mobile image on desktop.
 */
export function resolveEffectiveBackgrounds(settings?: Partial<BackgroundSettings> | null): {
  mobileUrl: string;
  desktopUrl: string;
  overlayOpacity: number;
} {
  const defaultMobile = settings?.defaultMobileBackgroundUrl || DEFAULT_MOBILE_BACKGROUND;
  const defaultDesktop = settings?.defaultDesktopBackgroundUrl || DEFAULT_DESKTOP_BACKGROUND;

  const mobileUrl =
    settings && typeof settings.mobileBackgroundUrl === 'string'
      ? settings.mobileBackgroundUrl
      : defaultMobile;

  const desktopUrl =
    settings && typeof settings.desktopBackgroundUrl === 'string'
      ? settings.desktopBackgroundUrl
      : defaultDesktop;

  const rawOpacity = settings?.overlayOpacity;
  const overlayOpacity =
    typeof rawOpacity === 'number' && Number.isFinite(rawOpacity)
      ? Math.min(0.92, Math.max(0.25, rawOpacity))
      : 0.72;

  return { mobileUrl, desktopUrl, overlayOpacity };
}

/**
 * Validates JSON backup payloads before restoration and ensures historical seasons
 * cannot be accidentally wiped out unless explicitly confirmed.
 */
export function validateBackupPayload(input: unknown): {
  valid: boolean;
  errors: string[];
  summary?: { seasons: number; teams: number; players: number; matches: number; performances: number };
} {
  const errors: string[] = [];
  if (!input || typeof input !== 'object') {
    return { valid: false, errors: ['Backup file must be a valid JSON object.'] };
  }
  const obj = input as Partial<BackupPayload>;
  if (!Array.isArray(obj.seasons) || obj.seasons.length === 0) {
    errors.push('Backup must contain at least one season.');
  }
  if (!Array.isArray(obj.teams)) errors.push('Missing teams array.');
  if (!Array.isArray(obj.players)) errors.push('Missing players array.');
  if (!Array.isArray(obj.matches)) errors.push('Missing matches array.');
  if (!Array.isArray(obj.performances)) errors.push('Missing performances array.');

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return {
    valid: true,
    errors: [],
    summary: {
      seasons: obj.seasons!.length,
      teams: obj.teams!.length,
      players: obj.players!.length,
      matches: obj.matches!.length,
      performances: obj.performances!.length,
    },
  };
}

export const LOGO_MAX_BYTES = 2 * 1024 * 1024; // 2 MB
export const BACKGROUND_MAX_BYTES = 5 * 1024 * 1024; // 5 MB
export const ALLOWED_IMAGE_MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
export const ALLOWED_IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp']);

/**
 * Validates uploaded image files (PNG, JPG, JPEG, WebP) by MIME type, extension, and byte size.
 */
export function validateImageUpload(
  file: { name: string; type: string; size: number },
  maxBytes: number = BACKGROUND_MAX_BYTES,
  label: string = 'Image',
): { valid: boolean; error?: string } {
  const mime = (file.type || '').toLowerCase();
  const lowerName = (file.name || '').toLowerCase();
  const extMatch = lowerName.match(/\.[a-z0-9]+$/);
  const ext = extMatch ? extMatch[0] : '';

  if (!ALLOWED_IMAGE_MIME_TYPES.has(mime)) {
    return {
      valid: false,
      error: `${label} must be a PNG, JPG, JPEG, or WebP file.`,
    };
  }
  if (ext && !ALLOWED_IMAGE_EXTENSIONS.has(ext)) {
    return {
      valid: false,
      error: `${label} file extension must be .png, .jpg, .jpeg, or .webp.`,
    };
  }
  if (!Number.isFinite(file.size) || file.size <= 0) {
    return { valid: false, error: `${label} file appears empty.` };
  }
  if (file.size > maxBytes) {
    const maxMb = (maxBytes / (1024 * 1024)).toFixed(0);
    return {
      valid: false,
      error: `${label} exceeds the ${maxMb} MB limit. Please choose a smaller image.`,
    };
  }
  return { valid: true };
}

export function validateLogoFile(file: { name: string; type: string; size: number }): {
  valid: boolean;
  error?: string;
} {
  return validateImageUpload(file, LOGO_MAX_BYTES, 'Website logo');
}

/**
 * Validates 1-Team = 1-Player registration and blocks duplicate team names or short codes within the same season.
 */
export function validateTeamRegistration(
  input: {
    name: string;
    shortName: string;
    playerName: string;
    seasonId: string;
    editingTeamId?: string | null;
  },
  existingTeams: Team[],
): { valid: boolean; error?: string } {
  const cleanName = input.name.trim();
  const cleanShort = input.shortName.trim().toUpperCase();
  const cleanPlayer = input.playerName.trim();

  if (cleanName.length < 2 || cleanName.length > 80) {
    return { valid: false, error: 'Team name must be between 2 and 80 characters.' };
  }
  if (cleanPlayer.length < 2 || cleanPlayer.length > 80) {
    return { valid: false, error: 'Each team must have exactly 1 assigned player name (2–80 characters).' };
  }
  if (cleanShort.length < 2 || cleanShort.length > 6 || !/^[A-Z0-9]+$/.test(cleanShort)) {
    return { valid: false, error: 'Short code must be 2–6 letters or numbers (e.g. RST).' };
  }

  const sameSeasonTeams = existingTeams.filter(
    (t) => t.seasonId === input.seasonId && t.id !== input.editingTeamId,
  );

  if (sameSeasonTeams.some((t) => t.name.trim().toLowerCase() === cleanName.toLowerCase())) {
    return {
      valid: false,
      error: `A team named "${cleanName}" is already registered in this season.`,
    };
  }

  if (sameSeasonTeams.some((t) => t.shortName.trim().toUpperCase() === cleanShort)) {
    return {
      valid: false,
      error: `Short code "${cleanShort}" is already used by another team in this season.`,
    };
  }

  return { valid: true };
}

/**
 * Checks whether a numeric over notation (e.g. 19.4) has valid cricket balls (.0 through .5) and stays within oversLimit.
 */
export function isValidCricketOvers(overs: number, oversLimit: number): boolean {
  if (!Number.isFinite(overs) || overs < 0) return false;
  // Require at most one decimal digit (e.g. 19.4 is valid, 19.45 is invalid)
  if (Math.abs(overs * 10 - Math.round(overs * 10)) > 1e-6) return false;
  const whole = Math.floor(overs);
  const tenths = Math.round((overs - whole) * 10);
  if (tenths < 0 || tenths > 5) return false;
  const totalBalls = whole * 6 + tenths;
  const maxBalls = Math.max(1, Math.round(oversLimit)) * 6;
  return totalBalls <= maxBalls;
}

/**
 * Automatically determines the match winner and official result summary from Team A & Team B totals.
 * Uses only runs, wickets, overs, and match status (no extras or boundary counts).
 */
export function computeSimplifiedMatchOutcome(input: {
  status: 'scheduled' | 'completed' | 'cancelled';
  matchNumber?: number;
  teamAId: string;
  teamAName: string;
  teamARuns: number;
  teamAWickets: number;
  teamBId: string;
  teamBName: string;
  teamBRuns: number;
  teamBWickets: number;
  selectedWinnerTeamId?: string;
}): {
  winnerTeamId: string;
  resultSummary: string;
  isTie: boolean;
} {
  const {
    status,
    matchNumber,
    teamAId,
    teamAName,
    teamARuns,
    teamBId,
    teamBName,
    teamBRuns,
    teamBWickets,
    selectedWinnerTeamId,
  } = input;

  if (status === 'scheduled') {
    return { winnerTeamId: '', resultSummary: '', isTie: false };
  }
  if (status === 'cancelled') {
    return {
      winnerTeamId: '',
      resultSummary: matchNumber ? `Match #${matchNumber} cancelled` : 'Match cancelled',
      isTie: false,
    };
  }

  if (teamARuns > teamBRuns) {
    const margin = teamARuns - teamBRuns;
    return {
      winnerTeamId: teamAId,
      resultSummary: `${teamAName} won by ${margin} ${margin === 1 ? 'run' : 'runs'}`,
      isTie: false,
    };
  }

  if (teamBRuns > teamARuns) {
    const wicketsLeft = Math.max(0, 10 - teamBWickets);
    const margin = teamBRuns - teamARuns;
    const summary =
      wicketsLeft > 0
        ? `${teamBName} won by ${wicketsLeft} ${wicketsLeft === 1 ? 'wicket' : 'wickets'}`
        : `${teamBName} won by ${margin} ${margin === 1 ? 'run' : 'runs'}`;
    return {
      winnerTeamId: teamBId,
      resultSummary: summary,
      isTie: false,
    };
  }

  // Equal runs: tie or tie-breaker winner
  if (selectedWinnerTeamId === teamAId) {
    return {
      winnerTeamId: teamAId,
      resultSummary: `${teamAName} won (Tie-breaker)`,
      isTie: true,
    };
  }
  if (selectedWinnerTeamId === teamBId) {
    return {
      winnerTeamId: teamBId,
      resultSummary: `${teamBName} won (Tie-breaker)`,
      isTie: true,
    };
  }

  return {
    winnerTeamId: '',
    resultSummary: 'Match tied',
    isTie: true,
  };
}

/**
 * Validates simplified match score submission before persisting to Firestore and recalculating Team Scores / Points Table.
 */
export function validateMatchResult(input: {
  status: 'scheduled' | 'completed' | 'cancelled';
  oversLimit: number;
  teamAId: string;
  teamBId: string;
  teamARuns: number;
  teamAWickets: number;
  teamAOvers: number;
  teamBRuns: number;
  teamBWickets: number;
  teamBOvers: number;
  winnerTeamId?: string;
}): { valid: boolean; error?: string } {
  const {
    status,
    oversLimit,
    teamAId,
    teamBId,
    teamARuns,
    teamAWickets,
    teamAOvers,
    teamBRuns,
    teamBWickets,
    teamBOvers,
    winnerTeamId,
  } = input;

  if (status === 'scheduled' || status === 'cancelled') {
    return { valid: true };
  }

  for (const [label, runs, wkts, overs] of [
    ['Team A', teamARuns, teamAWickets, teamAOvers],
    ['Team B', teamBRuns, teamBWickets, teamBOvers],
  ] as const) {
    if (!Number.isFinite(runs) || !Number.isInteger(runs) || runs < 0 || runs > 999) {
      return { valid: false, error: `${label} runs must be a whole number between 0 and 999.` };
    }
    if (!Number.isFinite(wkts) || !Number.isInteger(wkts) || wkts < 0 || wkts > 10) {
      return { valid: false, error: `${label} wickets must be a whole number between 0 and 10.` };
    }
    if (!isValidCricketOvers(overs, oversLimit)) {
      return {
        valid: false,
        error: `${label} overs (${overs}) is invalid. Use cricket notation (.0–.5) up to ${oversLimit}.0 overs.`,
      };
    }
    if ((runs > 0 || wkts > 0) && overs === 0) {
      return {
        valid: false,
        error: `${label} cannot record ${runs}/${wkts} in 0.0 overs. Enter valid overs faced.`,
      };
    }
  }

  if (teamARuns === 0 && teamBRuns === 0 && teamAOvers === 0 && teamBOvers === 0) {
    return {
      valid: false,
      error: 'Completed match scores cannot both be 0/0 in 0.0 overs. Enter valid innings totals or mark the match as Scheduled/Cancelled.',
    };
  }

  if (winnerTeamId && winnerTeamId !== teamAId && winnerTeamId !== teamBId) {
    return { valid: false, error: 'Selected match winner must be one of the two participating teams.' };
  }

  if (winnerTeamId && teamARuns > teamBRuns && winnerTeamId !== teamAId) {
    return {
      valid: false,
      error: 'Selected winning team does not match the entered runs (Team A scored more runs).',
    };
  }

  if (winnerTeamId && teamBRuns > teamARuns && winnerTeamId !== teamBId) {
    return {
      valid: false,
      error: 'Selected winning team does not match the entered runs (Team B scored more runs).',
    };
  }

  return { valid: true };
}

/**
 * Validates a new scheduled match and prevents duplicate same-day fixtures between the same pair of teams.
 */
export function validateNewMatch(
  input: {
    seasonId: string;
    teamAId: string;
    teamBId: string;
    venue: string;
    scheduledAt: string;
    stage: string;
  },
  existingMatches: Match[],
): { valid: boolean; error?: string } {
  if (!input.teamAId || !input.teamBId) {
    return { valid: false, error: 'Select both Team A and Team B.' };
  }
  if (input.teamAId === input.teamBId) {
    return { valid: false, error: 'A team cannot play against itself.' };
  }
  if (input.venue.trim().length < 2) {
    return { valid: false, error: 'Please enter a valid match venue.' };
  }
  const parsedDate = new Date(input.scheduledAt);
  if (Number.isNaN(parsedDate.getTime())) {
    return { valid: false, error: 'Please provide a valid match date and time.' };
  }
  const targetDay = parsedDate.toISOString().slice(0, 10);
  const pairKey = [input.teamAId, input.teamBId].sort().join('::');

  const duplicate = existingMatches.find((m) => {
    if (m.seasonId !== input.seasonId || m.status === 'cancelled') return false;
    const mPair = [m.teamAId, m.teamBId].sort().join('::');
    const mDay = (m.scheduledAt || '').slice(0, 10);
    return mPair === pairKey && mDay === targetDay && m.stage === input.stage;
  });

  if (duplicate) {
    return {
      valid: false,
      error: `Duplicate match blocked: Match #${duplicate.matchNumber} already schedules these teams on ${targetDay}.`,
    };
  }

  return { valid: true };
}

/**
 * Resolve innings batted by a specific Duo Team regardless of batting order.
 */
export function getDuoInningsForTeam(match: DuoMatch, duoTeamId: string): InningsSummary | undefined {
  if (match.inningsA?.battingTeamId === duoTeamId) return match.inningsA;
  if (match.inningsB?.battingTeamId === duoTeamId) return match.inningsB;
  if (duoTeamId === match.duoTeamAId && match.inningsA && !match.inningsA.battingTeamId) return match.inningsA;
  if (duoTeamId === match.duoTeamBId && match.inningsB && !match.inningsB.battingTeamId) return match.inningsB;
  return undefined;
}

/**
 * Validates Duo Championship team registration:
 * - Exactly 1 combined team with 2 distinct individual players (Player 1 & Player 2).
 * - Blocks duplicate team names, duplicate short codes, and duplicate player registrations within the same season.
 */
export function validateDuoTeamRegistration(
  input: {
    name: string;
    shortName: string;
    player1Name: string;
    player2Name: string;
    seasonId: string;
    editingDuoTeamId?: string | null;
  },
  existingDuoTeams: DuoTeam[],
): { valid: boolean; error?: string } {
  const cleanName = input.name.trim();
  const cleanShort = input.shortName.trim().toUpperCase();
  const cleanP1 = input.player1Name.trim();
  const cleanP2 = input.player2Name.trim();

  if (cleanName.length < 2 || cleanName.length > 80) {
    return { valid: false, error: 'Duo team name must be between 2 and 80 characters.' };
  }
  if (cleanShort.length < 2 || cleanShort.length > 6 || !/^[A-Z0-9]+$/.test(cleanShort)) {
    return { valid: false, error: 'Short code must be 2–6 letters or numbers (e.g. THD).' };
  }
  if (cleanP1.length < 2 || cleanP1.length > 80) {
    return { valid: false, error: 'Player 1 name must be between 2 and 80 characters.' };
  }
  if (cleanP2.length < 2 || cleanP2.length > 80) {
    return { valid: false, error: 'Player 2 name must be between 2 and 80 characters.' };
  }
  if (cleanP1.toLowerCase() === cleanP2.toLowerCase()) {
    return { valid: false, error: 'Player 1 and Player 2 must be two different individual players.' };
  }

  const sameSeasonTeams = existingDuoTeams.filter(
    (t) => t.seasonId === input.seasonId && t.id !== input.editingDuoTeamId,
  );

  if (sameSeasonTeams.some((t) => t.name.trim().toLowerCase() === cleanName.toLowerCase())) {
    return {
      valid: false,
      error: `A Duo team named "${cleanName}" is already registered in this season.`,
    };
  }

  if (sameSeasonTeams.some((t) => t.shortName.trim().toUpperCase() === cleanShort)) {
    return {
      valid: false,
      error: `Short code "${cleanShort}" is already used by another Duo team in this season.`,
    };
  }

  const registeredPlayers = new Set<string>();
  for (const t of sameSeasonTeams) {
    registeredPlayers.add(t.player1Name.trim().toLowerCase());
    registeredPlayers.add(t.player2Name.trim().toLowerCase());
  }
  if (registeredPlayers.has(cleanP1.toLowerCase())) {
    return {
      valid: false,
      error: `Player "${cleanP1}" is already registered in another Duo team for this season.`,
    };
  }
  if (registeredPlayers.has(cleanP2.toLowerCase())) {
    return {
      valid: false,
      error: `Player "${cleanP2}" is already registered in another Duo team for this season.`,
    };
  }

  return { valid: true };
}

/**
 * Validates a Duo Championship match schedule:
 * - Two distinct Duo Teams in the same season
 * - Explicit Player 1 or Player 2 slot selected for each Duo Team
 * - Enforces the 2-separate-matches-per-duo-team league rule so each duo team plays 2 separate matches cleanly
 * - Prevents duplicate same-day fixtures between the same pair
 */
export function validateDuoMatch(
  input: {
    seasonId: string;
    duoTeamAId: string;
    duoTeamBId: string;
    teamAPlayerSlot: DuoPlayerSlot;
    teamBPlayerSlot: DuoPlayerSlot;
    venue: string;
    scheduledAt: string;
    stage: string;
    editingMatchId?: string | null;
  },
  existingDuoTeams: DuoTeam[],
  existingDuoMatches: DuoMatch[],
): { valid: boolean; error?: string } {
  if (!input.duoTeamAId || !input.duoTeamBId) {
    return { valid: false, error: 'Select both Duo Team A and Duo Team B.' };
  }
  if (input.duoTeamAId === input.duoTeamBId) {
    return { valid: false, error: 'A Duo team cannot play against itself.' };
  }
  const teamA = existingDuoTeams.find(
    (t) => t.id === input.duoTeamAId && t.seasonId === input.seasonId,
  );
  const teamB = existingDuoTeams.find(
    (t) => t.id === input.duoTeamBId && t.seasonId === input.seasonId,
  );
  if (!teamA || !teamB) {
    return { valid: false, error: 'Both Duo teams must belong to the selected season.' };
  }
  if (input.teamAPlayerSlot !== 1 && input.teamAPlayerSlot !== 2) {
    return { valid: false, error: 'Select Player 1 or Player 2 for Duo Team A.' };
  }
  if (input.teamBPlayerSlot !== 1 && input.teamBPlayerSlot !== 2) {
    return { valid: false, error: 'Select Player 1 or Player 2 for Duo Team B.' };
  }
  if (input.venue.trim().length < 2) {
    return { valid: false, error: 'Please enter a valid match venue.' };
  }
  const parsedDate = new Date(input.scheduledAt);
  if (Number.isNaN(parsedDate.getTime())) {
    return { valid: false, error: 'Please provide a valid match date and time.' };
  }

  const activeSeasonMatches = existingDuoMatches.filter(
    (m) =>
      m.seasonId === input.seasonId &&
      m.status !== 'cancelled' &&
      m.id !== input.editingMatchId,
  );

  // Each duo team plays 2 separate league matches in a season
  if (input.stage === 'league') {
    const teamALeagueCount = activeSeasonMatches.filter(
      (m) => m.stage === 'league' && (m.duoTeamAId === teamA.id || m.duoTeamBId === teamA.id),
    ).length;
    if (teamALeagueCount >= 2) {
      return {
        valid: false,
        error: `${teamA.name} already has 2 separate league matches scheduled in this season.`,
      };
    }

    const teamBLeagueCount = activeSeasonMatches.filter(
      (m) => m.stage === 'league' && (m.duoTeamAId === teamB.id || m.duoTeamBId === teamB.id),
    ).length;
    if (teamBLeagueCount >= 2) {
      return {
        valid: false,
        error: `${teamB.name} already has 2 separate league matches scheduled in this season.`,
      };
    }
  }

  const targetDay = parsedDate.toISOString().slice(0, 10);
  const pairKey = [input.duoTeamAId, input.duoTeamBId].sort().join('::');
  const duplicate = activeSeasonMatches.find((m) => {
    const mPair = [m.duoTeamAId, m.duoTeamBId].sort().join('::');
    const mDay = (m.scheduledAt || '').slice(0, 10);
    return mPair === pairKey && mDay === targetDay && m.stage === input.stage;
  });
  if (duplicate) {
    return {
      valid: false,
      error: `Duplicate Duo match blocked: Duo Match #${duplicate.matchNumber} already schedules these teams on ${targetDay}.`,
    };
  }

  return { valid: true };
}

/**
 * Calculates the Duo Championship Points Table strictly isolated from Normal DCPL.
 * Produces strictly 1 row per combined Duo Team (never splits Player 1 and Player 2 into separate teams).
 */
export function calculateDuoPointsTable(
  seasonId: string,
  duoTeams: DuoTeam[],
  duoMatches: DuoMatch[],
): DuoStanding[] {
  const seasonDuoTeams = duoTeams.filter((t) => t.seasonId === seasonId);
  const map = new Map<string, DuoStanding>();

  for (const team of seasonDuoTeams) {
    map.set(team.id, {
      id: `${seasonId}_${team.id}`,
      seasonId,
      duoTeamId: team.id,
      duoTeamName: team.name,
      shortName: team.shortName,
      primaryColor: team.primaryColor,
      player1Name: team.player1Name,
      player2Name: team.player2Name,
      played: 0,
      won: 0,
      lost: 0,
      tied: 0,
      noResult: 0,
      points: 0,
      netRunRate: 0,
      runsScored: 0,
      oversFaced: 0,
      runsConceded: 0,
      oversBowled: 0,
      form: [],
    });
  }

  const completedLeagueMatches = duoMatches
    .filter((m) => m.seasonId === seasonId && m.stage === 'league' && m.status === 'completed')
    .sort((a, b) => a.matchNumber - b.matchNumber);

  for (const match of completedLeagueMatches) {
    const rowA = map.get(match.duoTeamAId);
    const rowB = map.get(match.duoTeamBId);
    if (!rowA || !rowB) continue;

    rowA.played += 1;
    rowB.played += 1;

    if (match.winnerTeamId === match.duoTeamAId) {
      rowA.won += 1;
      rowA.points += 2;
      rowA.form.push('W');
      rowB.lost += 1;
      rowB.form.push('L');
    } else if (match.winnerTeamId === match.duoTeamBId) {
      rowB.won += 1;
      rowB.points += 2;
      rowB.form.push('W');
      rowA.lost += 1;
      rowA.form.push('L');
    } else if (match.resultSummary?.toLowerCase().includes('tie')) {
      rowA.tied += 1;
      rowB.tied += 1;
      rowA.points += 1;
      rowB.points += 1;
      rowA.form.push('T');
      rowB.form.push('T');
    } else {
      rowA.noResult += 1;
      rowB.noResult += 1;
      rowA.points += 1;
      rowB.points += 1;
      rowA.form.push('NR');
      rowB.form.push('NR');
    }

    const isNoResult = !match.winnerTeamId && !match.resultSummary?.toLowerCase().includes('tie');
    const innA = getDuoInningsForTeam(match, match.duoTeamAId);
    const innB = getDuoInningsForTeam(match, match.duoTeamBId);

    if (!isNoResult && innA && innB) {
      const oversA =
        innA.allOut || innA.wickets >= 10
          ? match.oversLimit
          : oversToDecimal(innA.overs);
      const oversB =
        innB.allOut || innB.wickets >= 10
          ? match.oversLimit
          : oversToDecimal(innB.overs);

      rowA.runsScored += innA.runs;
      rowA.oversFaced += oversA;
      rowA.runsConceded += innB.runs;
      rowA.oversBowled += oversB;

      rowB.runsScored += innB.runs;
      rowB.oversFaced += oversB;
      rowB.runsConceded += innA.runs;
      rowB.oversBowled += oversA;
    }
  }

  const standings = Array.from(map.values()).map((row) => {
    const forRate = row.oversFaced > 0 ? row.runsScored / row.oversFaced : 0;
    const againstRate = row.oversBowled > 0 ? row.runsConceded / row.oversBowled : 0;
    return {
      ...row,
      oversFaced: Number(row.oversFaced.toFixed(3)),
      oversBowled: Number(row.oversBowled.toFixed(3)),
      netRunRate: Number((forRate - againstRate).toFixed(3)),
      form: row.form.slice(-5),
    };
  });

  standings.sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    if (Math.abs(b.netRunRate - a.netRunRate) > 0.0001) return b.netRunRate - a.netRunRate;
    if (b.won !== a.won) return b.won - a.won;
    if (b.runsScored !== a.runsScored) return b.runsScored - a.runsScored;
    return a.duoTeamName.localeCompare(b.duoTeamName);
  });

  return standings;
}

/**
 * Auto-calculates Duo Championship Team Statistics (isolated per season & strictly separate from Normal DCPL).
 */
export function calculateDuoTeamScores(
  seasonId: string,
  duoTeams: DuoTeam[],
  duoMatches: DuoMatch[],
): DuoTeamScoreRow[] {
  const seasonDuoTeams = duoTeams.filter((t) => t.seasonId === seasonId);
  const map = new Map<
    string,
    DuoTeamScoreRow & { oversFaced: number; oversBowled: number }
  >();

  for (const team of seasonDuoTeams) {
    map.set(team.id, {
      duoTeamId: team.id,
      seasonId,
      duoTeamName: team.name,
      shortName: team.shortName,
      player1Name: team.player1Name,
      player2Name: team.player2Name,
      primaryColor: team.primaryColor,
      matchesPlayed: 0,
      runsScored: 0,
      runsConceded: 0,
      wins: 0,
      losses: 0,
      tied: 0,
      noResult: 0,
      points: 0,
      netRunRate: 0,
      oversFaced: 0,
      oversBowled: 0,
    });
  }

  const completedMatches = duoMatches
    .filter((m) => m.seasonId === seasonId && m.status === 'completed')
    .sort((a, b) => a.matchNumber - b.matchNumber);

  for (const match of completedMatches) {
    const rowA = map.get(match.duoTeamAId);
    const rowB = map.get(match.duoTeamBId);
    if (!rowA || !rowB) continue;

    rowA.matchesPlayed += 1;
    rowB.matchesPlayed += 1;

    if (match.winnerTeamId === match.duoTeamAId) {
      rowA.wins += 1;
      rowA.points += 2;
      rowB.losses += 1;
    } else if (match.winnerTeamId === match.duoTeamBId) {
      rowB.wins += 1;
      rowB.points += 2;
      rowA.losses += 1;
    } else if (match.resultSummary?.toLowerCase().includes('tie')) {
      rowA.tied += 1;
      rowB.tied += 1;
      rowA.points += 1;
      rowB.points += 1;
    } else {
      rowA.noResult += 1;
      rowB.noResult += 1;
      rowA.points += 1;
      rowB.points += 1;
    }

    const isNoResult = !match.winnerTeamId && !match.resultSummary?.toLowerCase().includes('tie');
    const innA = getDuoInningsForTeam(match, match.duoTeamAId);
    const innB = getDuoInningsForTeam(match, match.duoTeamBId);

    if (!isNoResult && innA && innB) {
      const oversA =
        innA.allOut || innA.wickets >= 10
          ? match.oversLimit
          : oversToDecimal(innA.overs);
      const oversB =
        innB.allOut || innB.wickets >= 10
          ? match.oversLimit
          : oversToDecimal(innB.overs);

      rowA.runsScored += innA.runs;
      rowA.runsConceded += innB.runs;
      rowA.oversFaced += oversA;
      rowA.oversBowled += oversB;

      rowB.runsScored += innB.runs;
      rowB.runsConceded += innA.runs;
      rowB.oversFaced += oversB;
      rowB.oversBowled += oversA;
    }
  }

  const rows: DuoTeamScoreRow[] = Array.from(map.values()).map(
    ({ oversFaced, oversBowled, ...row }) => {
      const forRate = oversFaced > 0 ? row.runsScored / oversFaced : 0;
      const againstRate = oversBowled > 0 ? row.runsConceded / oversBowled : 0;
      return {
        ...row,
        netRunRate: Number((forRate - againstRate).toFixed(3)),
      };
    },
  );

  rows.sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    if (b.wins !== a.wins) return b.wins - a.wins;
    if (b.runsScored !== a.runsScored) return b.runsScored - a.runsScored;
    if (Math.abs(b.netRunRate - a.netRunRate) > 0.0001) return b.netRunRate - a.netRunRate;
    return a.duoTeamName.localeCompare(b.duoTeamName);
  });

  return rows;
}

/**
 * Determines strictly whether a document is demo/sample data.
 * Any record explicitly flagged isDemo === false is ALWAYS treated as real production data.
 */
export function isDemoDocument(
  record: { id: string; isDemo?: boolean },
  knownDemoIds: Set<string>,
): boolean {
  if (record.isDemo === false) return false;
  if (record.isDemo === true) return true;
  return knownDemoIds.has(record.id);
}

export interface DemoCleanupPlan {
  demoIds: {
    seasons: string[];
    teams: string[];
    duoTeams: string[];
    players: string[];
    matches: string[];
    duoMatches: string[];
    performances: string[];
    announcements: string[];
    notifications: string[];
  };
  preservedCounts: {
    seasons: number;
    teams: number;
    duoTeams: number;
    matches: number;
    duoMatches: number;
    announcements: number;
  };
  totalDemoRecords: number;
}

/**
 * Pure planner that separates demo/sample records from real production records before any deletion occurs.
 * Guarantees real normal teams, real duo teams, real normal/duo matches, real/previous non-demo seasons,
 * and real announcements are never included in deletion.
 */
export function planDemoDataCleanup(
  data: {
    seasons: Array<{ id: string; isDemo?: boolean }>;
    teams: Array<{ id: string; isDemo?: boolean }>;
    duoTeams?: Array<{ id: string; isDemo?: boolean }>;
    players: Array<{ id: string; isDemo?: boolean }>;
    matches: Array<{ id: string; isDemo?: boolean }>;
    duoMatches?: Array<{ id: string; isDemo?: boolean }>;
    performances: Array<{ id: string; isDemo?: boolean }>;
    announcements: Array<{ id: string; isDemo?: boolean }>;
    notifications: Array<{ id: string; isDemo?: boolean }>;
  },
  knownIds: {
    seasons: Set<string>;
    teams: Set<string>;
    duoTeams?: Set<string>;
    players: Set<string>;
    matches: Set<string>;
    duoMatches?: Set<string>;
    performances: Set<string>;
    announcements: Set<string>;
    notifications: Set<string>;
  },
): DemoCleanupPlan {
  const duoTeamsList = data.duoTeams ?? [];
  const duoMatchesList = data.duoMatches ?? [];
  const knownDuoTeams = knownIds.duoTeams ?? new Set<string>();
  const knownDuoMatches = knownIds.duoMatches ?? new Set<string>();

  const demoSeasons = data.seasons.filter((s) => isDemoDocument(s, knownIds.seasons)).map((s) => s.id);
  const demoTeams = data.teams.filter((t) => isDemoDocument(t, knownIds.teams)).map((t) => t.id);
  const demoDuoTeams = duoTeamsList.filter((t) => isDemoDocument(t, knownDuoTeams)).map((t) => t.id);
  const demoPlayers = data.players.filter((p) => isDemoDocument(p, knownIds.players)).map((p) => p.id);
  const demoMatches = data.matches.filter((m) => isDemoDocument(m, knownIds.matches)).map((m) => m.id);
  const demoDuoMatches = duoMatchesList.filter((m) => isDemoDocument(m, knownDuoMatches)).map((m) => m.id);
  const demoPerformances = data.performances
    .filter((p) => isDemoDocument(p, knownIds.performances))
    .map((p) => p.id);
  const demoAnnouncements = data.announcements
    .filter((a) => isDemoDocument(a, knownIds.announcements))
    .map((a) => a.id);
  const demoNotifications = data.notifications
    .filter((n) => isDemoDocument(n, knownIds.notifications))
    .map((n) => n.id);

  const totalDemoRecords =
    demoSeasons.length +
    demoTeams.length +
    demoDuoTeams.length +
    demoPlayers.length +
    demoMatches.length +
    demoDuoMatches.length +
    demoPerformances.length +
    demoAnnouncements.length +
    demoNotifications.length;

  return {
    demoIds: {
      seasons: demoSeasons,
      teams: demoTeams,
      duoTeams: demoDuoTeams,
      players: demoPlayers,
      matches: demoMatches,
      duoMatches: demoDuoMatches,
      performances: demoPerformances,
      announcements: demoAnnouncements,
      notifications: demoNotifications,
    },
    preservedCounts: {
      seasons: data.seasons.length - demoSeasons.length,
      teams: data.teams.length - demoTeams.length,
      duoTeams: duoTeamsList.length - demoDuoTeams.length,
      matches: data.matches.length - demoMatches.length,
      duoMatches: duoMatchesList.length - demoDuoMatches.length,
      announcements: data.announcements.length - demoAnnouncements.length,
    },
    totalDemoRecords,
  };
}

