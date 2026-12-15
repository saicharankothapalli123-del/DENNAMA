import type { DuoStanding, ManualPlayerStat, Standing } from '../types/cricket';
import { normalizePlayerKey } from './playerCareerEngine';

export interface ManualStatValidationResult {
  valid: boolean;
  error?: string;
}

/**
 * Validates admin-entered manual player statistics before persisting to Firestore.
 * Blocks invalid numeric ranges, impossible win/loss combinations, and duplicate
 * (player, season) entries when creating a new record.
 */
export function validateManualPlayerStatInput(
  input: {
    careerId: string;
    playerName: string;
    seasonId: string;
    matchesPlayed: number;
    matchesWon: number;
    matchesLost: number;
    runs: number;
    wickets: number;
    battingAverage?: number;
    strikeRate?: number;
    bowlingAverage?: number;
    economyRate?: number;
    highestScore: number;
    bestBowlingWickets: number;
    bestBowlingRuns: number;
    playerOfTheMatchAwards: number;
    hatTricks: number;
    fifties: number;
    hundreds: number;
    catches: number;
    manualRankOverride?: number;
    manualRatingOverride?: number;
  },
  existingStats: ManualPlayerStat[],
  editingId?: string,
): ManualStatValidationResult {
  const cleanName = (input.playerName || '').trim();
  if (cleanName.length < 2 || cleanName.length > 80) {
    return { valid: false, error: 'Select a valid player (name must be 2–80 characters).' };
  }
  const canonicalCareerId = normalizePlayerKey(input.careerId || cleanName);
  if (!canonicalCareerId) {
    return { valid: false, error: 'Unable to determine canonical player career ID.' };
  }
  if (!input.seasonId || !input.seasonId.trim()) {
    return { valid: false, error: 'Please select a season or All-Time Career Override.' };
  }

  const nonNegativeInts: Array<[string, number, number]> = [
    ['Matches played', input.matchesPlayed, 2000],
    ['Matches won', input.matchesWon, 2000],
    ['Matches lost', input.matchesLost, 2000],
    ['Total runs', input.runs, 100000],
    ['Total wickets', input.wickets, 5000],
    ['Highest score', input.highestScore, 500],
    ['Best bowling wickets', input.bestBowlingWickets, 10],
    ['Best bowling runs', input.bestBowlingRuns, 300],
    ['Player of the Match awards', input.playerOfTheMatchAwards, 500],
    ['Hat-tricks', input.hatTricks, 100],
    ['50s', input.fifties, 500],
    ['100s', input.hundreds, 500],
    ['Catches', input.catches, 1000],
  ];

  for (const [label, val, max] of nonNegativeInts) {
    if (!Number.isFinite(val) || val < 0 || val > max) {
      return { valid: false, error: `${label} must be between 0 and ${max}.` };
    }
  }

  if (input.matchesWon + input.matchesLost > input.matchesPlayed) {
    return {
      valid: false,
      error: `Matches won (${input.matchesWon}) + lost (${input.matchesLost}) cannot exceed matches played (${input.matchesPlayed}).`,
    };
  }

  if (input.highestScore > input.runs && input.runs > 0) {
    return {
      valid: false,
      error: `Highest score (${input.highestScore}) cannot exceed total runs (${input.runs}).`,
    };
  }

  if (input.bestBowlingWickets > input.wickets && input.wickets > 0) {
    return {
      valid: false,
      error: `Best bowling wickets (${input.bestBowlingWickets}) cannot exceed total wickets (${input.wickets}).`,
    };
  }

  const optionalRates: Array<[string, number | undefined, number]> = [
    ['Batting average', input.battingAverage, 1000],
    ['Strike rate', input.strikeRate, 1000],
    ['Bowling average', input.bowlingAverage, 1000],
    ['Economy rate', input.economyRate, 100],
    ['Manual rating override', input.manualRatingOverride, 100000],
  ];
  for (const [label, val, max] of optionalRates) {
    if (val !== undefined && (!Number.isFinite(val) || val < 0 || val > max)) {
      return { valid: false, error: `${label} must be between 0 and ${max}.` };
    }
  }

  if (
    input.manualRankOverride !== undefined &&
    (!Number.isFinite(input.manualRankOverride) || input.manualRankOverride < 1 || input.manualRankOverride > 500)
  ) {
    return { valid: false, error: 'Manual rank override must be a positive whole number between 1 and 500.' };
  }

  const duplicate = existingStats.find(
    (s) =>
      s.isDemo !== true &&
      s.id !== editingId &&
      normalizePlayerKey(s.careerId || s.playerName) === canonicalCareerId &&
      s.seasonId === input.seasonId,
  );
  if (duplicate) {
    return {
      valid: false,
      error: `A manual statistics entry for ${cleanName} in "${duplicate.seasonName}" already exists. Edit the existing entry instead of creating a duplicate.`,
    };
  }

  return { valid: true };
}

/**
 * Merges auto-calculated Normal DCPL standings with admin-saved manual overrides
 * stored in Firestore (`standings` collection where `manualOverride === true`).
 * Non-overridden teams stay automatically calculated; manual overrides are never lost.
 */
export function mergeStandingsWithManualOverrides(
  autoStandings: Standing[],
  storedStandings: Standing[],
): Standing[] {
  const manualById = new Map<string, Standing>();
  for (const st of storedStandings) {
    if (st.manualOverride === true) {
      manualById.set(st.id, st);
    }
  }

  if (manualById.size === 0) return autoStandings;

  const merged = autoStandings.map((autoRow) => {
    const manual = manualById.get(autoRow.id);
    if (!manual) return autoRow;
    return {
      ...autoRow,
      played: Number(manual.played ?? autoRow.played),
      won: Number(manual.won ?? autoRow.won),
      lost: Number(manual.lost ?? autoRow.lost),
      tied: Number(manual.tied ?? autoRow.tied),
      noResult: Number(manual.noResult ?? autoRow.noResult),
      points: Number(manual.points ?? autoRow.points),
      netRunRate: Number(manual.netRunRate ?? autoRow.netRunRate),
      runsScored: Number(manual.runsScored ?? autoRow.runsScored),
      oversFaced: Number(manual.oversFaced ?? autoRow.oversFaced),
      runsConceded: Number(manual.runsConceded ?? autoRow.runsConceded),
      oversBowled: Number(manual.oversBowled ?? autoRow.oversBowled),
      form: Array.isArray(manual.form) && manual.form.length > 0 ? manual.form : autoRow.form,
      manualOverride: true,
      manualNote: manual.manualNote || '',
    };
  });

  return merged.sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    if (b.netRunRate !== a.netRunRate) return b.netRunRate - a.netRunRate;
    if (b.won !== a.won) return b.won - a.won;
    return a.teamName.localeCompare(b.teamName);
  });
}

/**
 * Merges auto-calculated Duo Championship standings with admin-saved manual overrides
 * stored in Firestore (`duoStandings` collection where `manualOverride === true`).
 */
export function mergeDuoStandingsWithManualOverrides(
  autoStandings: DuoStanding[],
  storedStandings: DuoStanding[],
): DuoStanding[] {
  const manualById = new Map<string, DuoStanding>();
  for (const st of storedStandings) {
    if (st.manualOverride === true) {
      manualById.set(st.id, st);
    }
  }

  if (manualById.size === 0) return autoStandings;

  const merged = autoStandings.map((autoRow) => {
    const manual = manualById.get(autoRow.id);
    if (!manual) return autoRow;
    return {
      ...autoRow,
      played: Number(manual.played ?? autoRow.played),
      won: Number(manual.won ?? autoRow.won),
      lost: Number(manual.lost ?? autoRow.lost),
      tied: Number(manual.tied ?? autoRow.tied),
      noResult: Number(manual.noResult ?? autoRow.noResult),
      points: Number(manual.points ?? autoRow.points),
      netRunRate: Number(manual.netRunRate ?? autoRow.netRunRate),
      runsScored: Number(manual.runsScored ?? autoRow.runsScored),
      oversFaced: Number(manual.oversFaced ?? autoRow.oversFaced),
      runsConceded: Number(manual.runsConceded ?? autoRow.runsConceded),
      oversBowled: Number(manual.oversBowled ?? autoRow.oversBowled),
      form: Array.isArray(manual.form) && manual.form.length > 0 ? manual.form : autoRow.form,
      manualOverride: true,
      manualNote: manual.manualNote || '',
    };
  });

  return merged.sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    if (b.netRunRate !== a.netRunRate) return b.netRunRate - a.netRunRate;
    if (b.won !== a.won) return b.won - a.won;
    return a.duoTeamName.localeCompare(b.duoTeamName);
  });
}
