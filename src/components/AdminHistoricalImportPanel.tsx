import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  FileJson,
  Info,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import type {
  Announcement,
  BackgroundSettings,
  BackupPayload,
  ChampionRecord,
  DuoMatch,
  DuoTeam,
  Match,
  Player,
  PlayerPerformance,
  RulesSection,
  Season,
  SeasonAward,
  SiteConfig,
  Team,
} from '../types/cricket';
import {
  analyzeHistoricalImport,
  generateHistoricalImportTemplate,
  selectRecordsForImport,
  type ExistingDataset,
  type HistoricalImportPlan,
  type ImportConflictPolicy,
} from '../utils/dataManagementEngine';
import { importHistoricalDataToFirestore } from '../lib/dcplService';
import { formatReadableFirestoreError } from '../utils/firestorePayloadSanitizer';

interface AdminHistoricalImportPanelProps {
  isOnline: boolean;
  seasons: Season[];
  teams: Team[];
  duoTeams: DuoTeam[];
  players: Player[];
  matches: Match[];
  duoMatches: DuoMatch[];
  performances: PlayerPerformance[];
  champions: ChampionRecord[];
  seasonAwards: SeasonAward[];
  announcements: Announcement[];
  backgrounds: BackgroundSettings;
  siteConfig: SiteConfig;
  rulesSections: RulesSection[];
  onRefreshReference: () => Promise<void>;
}

export const AdminHistoricalImportPanel: React.FC<AdminHistoricalImportPanelProps> = ({
  isOnline,
  seasons,
  teams,
  duoTeams,
  players,
  matches,
  duoMatches,
  performances,
  champions,
  seasonAwards,
  announcements,
  backgrounds,
  siteConfig,
  rulesSections,
  onRefreshReference,
}) => {
  const [rawJsonText, setRawJsonText] = useState('');
  const [fileName, setFileName] = useState('');
  const [parseError, setParseError] = useState('');
  const [plan, setPlan] = useState<HistoricalImportPlan | null>(null);
  const [conflictPolicy, setConflictPolicy] = useState<ImportConflictPolicy>('skip_duplicates');
  const [confirmOverwriteChecked, setConfirmOverwriteChecked] = useState(false);
  const [downloadPreBackup, setDownloadPreBackup] = useState(true);
  const [showGuide, setShowGuide] = useState(false);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const existingDataset: ExistingDataset = useMemo(
    () => ({
      seasons,
      teams,
      duoTeams,
      players,
      matches,
      duoMatches,
      performances,
      champions,
      seasonAwards,
      announcements,
    }),
    [seasons, teams, duoTeams, players, matches, duoMatches, performances, champions, seasonAwards, announcements],
  );

  const handleDownloadTemplate = () => {
    const template = generateHistoricalImportTemplate();
    const blob = new Blob([JSON.stringify(template, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'dcpl-historical-data-template.json';
    a.click();
    URL.revokeObjectURL(url);
    setStatusMsg('Downloaded dcpl-historical-data-template.json with sample multi-season format.');
    setErrorMsg('');
  };

  const runValidation = (jsonString: string, sourceLabel?: string) => {
    setParseError('');
    setErrorMsg('');
    setStatusMsg('');
    setConfirmOverwriteChecked(false);
    setConflictPolicy('skip_duplicates');
    if (!jsonString.trim()) {
      setPlan(null);
      return;
    }
    try {
      const parsed = JSON.parse(jsonString);
      const nextPlan = analyzeHistoricalImport(parsed, existingDataset);
      setPlan(nextPlan);
      if (sourceLabel) setFileName(sourceLabel);
    } catch (err) {
      setPlan(null);
      setParseError(
        `Invalid JSON syntax: ${err instanceof Error ? err.message : 'Unable to parse file.'}`,
      );
    }
  };

  const handleFileChange = async (file: File | undefined) => {
    if (!file) return;
    try {
      const text = await file.text();
      setRawJsonText(text);
      runValidation(text, file.name);
    } catch {
      setParseError('Could not read the selected file.');
      setPlan(null);
    }
  };

  const selectedPreviewCounts = useMemo(() => {
    if (!plan || !plan.valid) return null;
    const selected = selectRecordsForImport(plan, conflictPolicy);
    const totalToWrite =
      selected.seasons.length +
      selected.teams.length +
      (selected.duoTeams?.length || 0) +
      selected.players.length +
      selected.matches.length +
      (selected.duoMatches?.length || 0) +
      selected.performances.length +
      (selected.champions?.length || 0) +
      (selected.seasonAwards?.length || 0) +
      (selected.announcements?.length || 0);
    return { selected, totalToWrite };
  }, [plan, conflictPolicy]);

  const handleConfirmImport = async () => {
    if (!plan || !plan.valid || !selectedPreviewCounts) return;
    if (!isOnline) {
      setErrorMsg('An active internet connection is required to commit historical data to Firestore.');
      return;
    }
    if (conflictPolicy === 'overwrite_confirmed' && !confirmOverwriteChecked) {
      setErrorMsg('Please confirm the overwrite checkbox before overwriting existing records.');
      return;
    }
    if (selectedPreviewCounts.totalToWrite === 0) {
      setErrorMsg('All records in this JSON already exist in Firestore and are currently skipped.');
      return;
    }

    setBusy(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      // Optional local backup download before committing to Firestore
      if (downloadPreBackup) {
        const preBackup: BackupPayload = {
          version: '2.3',
          exportedAt: new Date().toISOString(),
          seasons,
          teams,
          duoTeams,
          players,
          matches,
          duoMatches,
          performances,
          seasonAwards,
          champions,
          announcements,
          backgrounds,
          siteConfig,
          rulesSections,
        };
        const blob = new Blob([JSON.stringify(preBackup, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `dcpl-pre-import-backup-${new Date().toISOString().slice(0, 10)}.json`;
        a.click();
        URL.revokeObjectURL(url);
      }

      const result = await importHistoricalDataToFirestore(plan, conflictPolicy, existingDataset);
      await onRefreshReference();
      const parts: string[] = [];
      if (result.newlyCreatedCount > 0) parts.push(`${result.newlyCreatedCount} new`);
      if (result.updatedExistingCount > 0) parts.push(`${result.updatedExistingCount} updated`);
      if (result.skippedExistingCount > 0) parts.push(`${result.skippedExistingCount} existing skipped`);
      const breakdown = parts.length > 0 ? ` (${parts.join(', ')})` : '';
      setStatusMsg(
        `Historical import succeeded: saved ${result.importedTotal} record(s)${breakdown} to Cloud Firestore and recalculated ${result.standingsUpdatedCount} standings row(s). Backup ID: ${result.backupId}`,
      );
      setPlan(null);
      setRawJsonText('');
      setFileName('');
    } catch (err) {
      setErrorMsg(formatReadableFirestoreError(err, 'Historical import failed.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Template Download */}
      <section className="dcpl-surface rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div className="space-y-1">
            <p className="text-xs font-semibold uppercase tracking-widest text-sky-400">
              Historical Migration Engine
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-white uppercase">
              Old DCPL Data Import System
            </h2>
            <p className="text-xs sm:text-sm text-slate-300 max-w-2xl">
              Import multiple previous DCPL seasons, players (including Retired &amp; Left DCPL statuses), match scores,
              individual scorecards, champions, and awards safely with strict schema validation, duplicate detection,
              and a full preview before saving.
            </p>
          </div>
          <div className="flex flex-wrap gap-2 shrink-0">
            <button
              type="button"
              onClick={handleDownloadTemplate}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-sky-500 text-slate-950 font-semibold text-xs sm:text-sm hover:bg-sky-400 inline-flex items-center gap-2"
            >
              <Download className="w-4 h-4" />
              Download JSON Template
            </button>
            <button
              type="button"
              onClick={() => setShowGuide((v) => !v)}
              aria-expanded={showGuide}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-white/10 text-slate-100 font-semibold text-xs sm:text-sm hover:bg-white/15 inline-flex items-center gap-1.5"
            >
              <Info className="w-4 h-4 text-sky-400" />
              Field Guide
              {showGuide ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {showGuide && (
          <div className="rounded-xl bg-[#060A16]/90 border border-white/10 p-4 space-y-3 text-xs text-slate-300">
            <p className="font-semibold text-white text-sm">Mandatory vs. Optional Import Rules</p>
            <ul className="space-y-1.5 list-disc pl-5">
              <li>
                <strong className="text-sky-300">IDs:</strong> All IDs (<code className="text-amber-300">id</code>,{' '}
                <code className="text-amber-300">seasonId</code>, <code className="text-amber-300">teamId</code>,{' '}
                <code className="text-amber-300">playerId</code>, <code className="text-amber-300">careerId</code>) must
                contain only letters, digits, <code className="text-amber-300">_</code>, or{' '}
                <code className="text-amber-300">-</code>.
              </li>
              <li>
                <strong className="text-sky-300">Seasons (Required fields):</strong> <code>id</code>, <code>name</code>,{' '}
                <code>year</code> (2000–2100), <code>status</code> (<code>upcoming</code> | <code>active</code> |{' '}
                <code>completed</code>), <code>oversPerInnings</code>. Optional: <code>startDate</code>,{' '}
                <code>endDate</code>, <code>championTeamId</code>.
              </li>
              <li>
                <strong className="text-sky-300">Players (Required):</strong> <code>id</code>, <code>seasonId</code>,{' '}
                <code>teamId</code>, <code>name</code>, <code>role</code>. Optional: shared <code>careerId</code> across
                seasons, <code>status</code> (<code>Active</code> | <code>Retired</code> | <code>Left DCPL</code> |{' '}
                <code>Inactive</code> | <code>Suspended</code>), <code>statusReason</code>, <code>statusUpdatedAt</code>,{' '}
                <code>statusHistory</code>, <code>hatTricks</code>, <code>isHallOfFame</code>.
              </li>
              <li>
                <strong className="text-sky-300">Matches &amp; Overs:</strong> Cricket overs must end in{' '}
                <code>.0</code> through <code>.5</code> (e.g., <code>18.4</code>). Points tables &amp; NRR recalculate
                automatically from completed matches.
              </li>
              <li>
                <strong className="text-sky-300">Safety Guarantee:</strong> Existing Firestore records are skipped by
                default and are never overwritten without your explicit confirmation.
              </li>
            </ul>
          </div>
        )}

        {statusMsg && (
          <div role="status" className="rounded-xl bg-emerald-500/15 border border-emerald-500/35 px-4 py-3 text-sm text-emerald-200 flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
            <span>{statusMsg}</span>
          </div>
        )}
        {(errorMsg || parseError) && (
          <div role="alert" className="rounded-xl bg-red-500/15 border border-red-500/35 px-4 py-3 text-sm text-red-200 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
            <span>{errorMsg || parseError}</span>
          </div>
        )}

        {/* Upload or Paste JSON */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 pt-2">
          <div className="lg:col-span-5 rounded-xl bg-white/[0.03] border border-dashed border-white/20 p-5 flex flex-col items-center justify-center text-center gap-3">
            <FileJson className="w-8 h-8 text-amber-400" />
            <div>
              <p className="font-semibold text-white text-sm">Upload Historical JSON File</p>
              <p className="text-xs text-slate-400 mt-0.5">
                {fileName ? `Loaded: ${fileName}` : 'Supports multiple seasons, players, matches, performances, champions & awards'}
              </p>
            </div>
            <label className="min-h-[44px] px-5 py-2 rounded-xl bg-amber-500 text-slate-950 font-semibold text-sm hover:bg-amber-400 inline-flex items-center gap-2 cursor-pointer">
              <Upload className="w-4 h-4" />
              Select JSON File
              <input
                type="file"
                accept="application/json,.json"
                className="hidden"
                onChange={(e) => handleFileChange(e.target.files?.[0])}
              />
            </label>
          </div>

          <div className="lg:col-span-7 space-y-2">
            <label htmlFor="historical-json-textarea" className="block text-xs font-semibold text-slate-300">
              Or Paste Historical JSON Directly
            </label>
            <textarea
              id="historical-json-textarea"
              rows={6}
              value={rawJsonText}
              onChange={(e) => setRawJsonText(e.target.value)}
              placeholder='Paste your historical DCPL JSON here (click "Validate & Preview" below)...'
              className="w-full rounded-xl bg-[#070B18] border border-white/15 p-3 text-xs font-mono-num text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-400"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => runValidation(rawJsonText, fileName || 'Pasted JSON')}
                disabled={!rawJsonText.trim()}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-sky-500/20 border border-sky-400/40 text-sky-200 font-semibold text-xs hover:bg-sky-500/30 disabled:opacity-40"
              >
                Validate &amp; Preview Import
              </button>
              {rawJsonText && (
                <button
                  type="button"
                  onClick={() => {
                    setRawJsonText('');
                    setFileName('');
                    setPlan(null);
                    setParseError('');
                  }}
                  className="text-xs text-slate-400 hover:text-white underline"
                >
                  Clear Input
                </button>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Validation & Preview Section */}
      {plan && (
        <section className="dcpl-surface rounded-2xl p-5 sm:p-6 space-y-5 border border-sky-400/25">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-2xl font-bold text-white uppercase">
                Import Validation &amp; Preview
              </h3>
              <p className="text-xs text-slate-400">
                Review every detected season, new record, and duplicate before confirming database write.
              </p>
            </div>
            <span
              className={`px-3 py-1 rounded-lg text-xs font-bold uppercase ${
                plan.valid
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/35'
                  : 'bg-red-500/20 text-red-200 border border-red-500/35'
              }`}
            >
              {plan.valid ? 'Validation Passed' : `${plan.errors.length} Error(s) Found`}
            </span>
          </div>

          {/* Errors */}
          {plan.errors.length > 0 && (
            <div className="rounded-xl bg-red-500/10 border border-red-500/30 p-4 space-y-2">
              <p className="text-xs font-bold uppercase tracking-wider text-red-300">
                Fix These Import Errors Before Saving ({plan.errors.length})
              </p>
              <ul className="text-xs text-red-200 space-y-1 max-h-48 overflow-y-auto list-disc pl-5">
                {plan.errors.map((err, idx) => (
                  <li key={idx}>{err}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Warnings */}
          {plan.warnings.length > 0 && (
            <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-4 space-y-1.5">
              <p className="text-xs font-bold uppercase tracking-wider text-amber-300">
                Duplicate &amp; Safety Notices
              </p>
              {plan.warnings.map((w, idx) => (
                <p key={idx} className="text-xs text-amber-100">
                  {w}
                </p>
              ))}
            </div>
          )}

          {/* Summary KPI Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 text-xs">
            {[
              { label: 'Seasons', data: plan.counts.seasons },
              { label: 'Teams', data: { total: plan.counts.teams.total + plan.counts.duoTeams.total, newCount: plan.counts.teams.newCount + plan.counts.duoTeams.newCount, duplicateCount: plan.counts.teams.duplicateCount + plan.counts.duoTeams.duplicateCount } },
              { label: 'Players', data: plan.counts.players },
              { label: 'Matches', data: { total: plan.counts.matches.total + plan.counts.duoMatches.total, newCount: plan.counts.matches.newCount + plan.counts.duoMatches.newCount, duplicateCount: plan.counts.matches.duplicateCount + plan.counts.duoMatches.duplicateCount } },
              { label: 'Performances', data: plan.counts.performances },
              { label: 'Champions', data: plan.counts.champions },
              { label: 'Season Awards', data: plan.counts.seasonAwards },
              { label: 'Announcements', data: plan.counts.announcements },
            ]
              .filter((item) => item.data.total > 0)
              .map((item) => (
                <div key={item.label} className="rounded-xl bg-white/[0.03] border border-white/10 p-3">
                  <p className="text-slate-400">{item.label}</p>
                  <p className="font-mono-num text-xl font-bold text-white mt-0.5">{item.data.total}</p>
                  <p className="text-[11px] mt-0.5">
                    <span className="text-emerald-300">{item.data.newCount} new</span>
                    {item.data.duplicateCount > 0 && (
                      <span className="text-amber-300"> · {item.data.duplicateCount} existing</span>
                    )}
                  </p>
                </div>
              ))}
          </div>

          {/* Season Breakdown Table */}
          {plan.seasonBreakdown.length > 0 && (
            <div className="overflow-x-auto rounded-xl border border-white/10">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#060A16] border-b border-white/10 text-[11px] uppercase text-slate-400">
                    <th className="py-2.5 px-3">Season</th>
                    <th className="py-2.5 px-3">DB Status</th>
                    <th className="py-2.5 px-3 text-right">Teams</th>
                    <th className="py-2.5 px-3 text-right">Players</th>
                    <th className="py-2.5 px-3 text-right">Matches</th>
                    <th className="py-2.5 px-3 text-right">Scorecards</th>
                    <th className="py-2.5 px-3 text-right">Champions</th>
                    <th className="py-2.5 px-3 text-right">Awards</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {plan.seasonBreakdown.map((row) => (
                    <tr key={row.seasonId}>
                      <td className="py-2.5 px-3 font-semibold text-white">
                        {row.seasonName} <span className="text-slate-400 font-normal">({row.year})</span>
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={
                            row.isExistingSeason
                              ? 'text-amber-300 font-semibold'
                              : 'text-emerald-300 font-semibold'
                          }
                        >
                          {row.isExistingSeason ? 'Already in DB' : 'New Season'}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono-num">{row.teamsCount}</td>
                      <td className="py-2.5 px-3 text-right font-mono-num">{row.playersCount}</td>
                      <td className="py-2.5 px-3 text-right font-mono-num">{row.matchesCount}</td>
                      <td className="py-2.5 px-3 text-right font-mono-num">{row.performancesCount}</td>
                      <td className="py-2.5 px-3 text-right font-mono-num">{row.championsCount}</td>
                      <td className="py-2.5 px-3 text-right font-mono-num">{row.awardsCount}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Duplicates Detail List */}
          {plan.duplicates.length > 0 && (
            <div className="rounded-xl bg-white/[0.03] border border-white/10 p-4 space-y-2">
              <p className="text-xs font-semibold text-amber-300">
                Detected Duplicates ({plan.duplicates.length})
              </p>
              <div className="max-h-36 overflow-y-auto divide-y divide-white/5 text-xs">
                {plan.duplicates.slice(0, 30).map((d, idx) => (
                  <div key={`${d.entityType}-${d.id}-${idx}`} className="py-1.5 flex items-center justify-between gap-2">
                    <span className="text-slate-200 truncate">
                      <span className="uppercase text-[10px] text-slate-400 mr-1.5">[{d.entityType}]</span>
                      {d.label}
                    </span>
                    <span className="font-mono-num text-[11px] text-amber-300 shrink-0">{d.id}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Conflict Resolution & Final Confirmation */}
          {plan.valid && selectedPreviewCounts && (
            <div className="rounded-xl bg-[#060A16]/90 border border-white/15 p-4 space-y-4">
              {plan.totalDuplicateRecords > 0 && (
                <div className="space-y-2.5">
                  <p className="text-xs font-semibold text-white">Duplicate Handling Policy</p>
                  <div className="flex flex-col sm:flex-row gap-3 text-xs">
                    <label className="flex items-center gap-2 cursor-pointer text-slate-200">
                      <input
                        type="radio"
                        name="import-conflict-policy"
                        checked={conflictPolicy === 'skip_duplicates'}
                        onChange={() => {
                          setConflictPolicy('skip_duplicates');
                          setConfirmOverwriteChecked(false);
                        }}
                        className="accent-sky-500"
                      />
                      <span>Skip existing records (Safe default — import only {plan.totalNewRecords} new)</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer text-amber-200">
                      <input
                        type="radio"
                        name="import-conflict-policy"
                        checked={conflictPolicy === 'overwrite_confirmed'}
                        onChange={() => setConflictPolicy('overwrite_confirmed')}
                        className="accent-amber-500"
                      />
                      <span>Overwrite matching existing records ({plan.totalRecords} total)</span>
                    </label>
                  </div>
                  {conflictPolicy === 'overwrite_confirmed' && (
                    <label className="flex items-center gap-2 text-xs text-amber-300 cursor-pointer pt-1">
                      <input
                        type="checkbox"
                        checked={confirmOverwriteChecked}
                        onChange={(e) => setConfirmOverwriteChecked(e.target.checked)}
                        className="w-4 h-4 accent-amber-500"
                      />
                      <span>I confirm overwriting {plan.totalDuplicateRecords} existing Firestore record(s) with data from this file.</span>
                    </label>
                  )}
                </div>
              )}

              <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={downloadPreBackup}
                  onChange={(e) => setDownloadPreBackup(e.target.checked)}
                  className="w-4 h-4 accent-sky-500"
                />
                <span>Automatically download a full JSON safety backup to my device before importing</span>
              </label>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-white/10">
                <div className="text-xs text-slate-300 flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>
                    Ready to write <strong className="text-white">{selectedPreviewCounts.totalToWrite}</strong> record(s)
                    to Cloud Firestore &amp; auto-calculate standings.
                  </span>
                </div>
                <button
                  type="button"
                  disabled={
                    busy ||
                    !isOnline ||
                    selectedPreviewCounts.totalToWrite === 0 ||
                    (conflictPolicy === 'overwrite_confirmed' && !confirmOverwriteChecked)
                  }
                  onClick={handleConfirmImport}
                  className="min-h-[44px] px-5 py-2.5 rounded-xl bg-emerald-500 text-slate-950 font-semibold text-sm hover:bg-emerald-400 disabled:opacity-40 inline-flex items-center gap-2"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {busy ? 'Importing to Firestore...' : `Confirm & Import (${selectedPreviewCounts.totalToWrite})`}
                </button>
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
};
