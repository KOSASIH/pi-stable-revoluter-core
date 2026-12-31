import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Download, Upload, Plus } from 'lucide-react';
import {
  computeQuorumProgressBps,
  formatBps,
  formatMicro,
  toBigIntSafe,
} from '../lib/microMath';
import { t } from '../lib/i18n';
import type { GovernanceProposal, ProtocolState } from '../types/protocol';

interface GovernanceModuleProps {
  state: ProtocolState;
  onCreateProposal: (title: string, description: string) => void;
  onVote: (proposalId: number, support: boolean) => void;
  onExecute: (proposalId: number) => void;
  onCancel: (proposalId: number) => void;
  onExportJson: () => void;
  onImportJson: (rawJson: string) => { ok: boolean; error?: string };
}

function formatCountdown(remainingMs: number): string {
  if (remainingMs <= 0) return '00:00:00';
  const totalSec = Math.floor(remainingMs / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const hhmmss = [hours, mins, secs]
    .map((n) => n.toString().padStart(2, '0'))
    .join(':');
  return days > 0 ? `${days}d ${hhmmss}` : hhmmss;
}

export function GovernanceModule({
  state,
  onCreateProposal,
  onVote,
  onExecute,
  onCancel,
  onExportJson,
  onImportJson,
}: GovernanceModuleProps) {
  const { locale, quorumBps } = state.settings;
  const supplyPiMicro = toBigIntSafe(state.circulatingSupplyPiMicro);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [importNotice, setImportNotice] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!title.trim() || !description.trim()) {
      setFormError('Title and description are required.');
      return;
    }
    onCreateProposal(title.trim(), description.trim());
    setTitle('');
    setDescription('');
  };

  const handleFileImport = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const result = onImportJson(String(reader.result));
      setImportNotice({
        ok: result.ok,
        message: result.ok
          ? 'Sandbox state imported and validated against schema v1.'
          : result.error || 'Import failed.',
      });
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const statusColor = (status: GovernanceProposal['status']) => {
    if (status === 'Executed') return 'text-nominal';
    if (status === 'Canceled') return 'text-ink-subtle';
    if (status === 'Pending') return 'text-warning';
    return 'text-accent';
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">
            {t(locale, 'governanceTitle')}
          </h1>
          <p className="max-w-2xl text-sm text-ink-muted">
            {t(locale, 'governanceSubtitle')}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-2 text-xs font-semibold text-ink hover:bg-surface-subtle whitespace-nowrap"
          >
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            {t(locale, 'importJson')}
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            onChange={handleFileImport}
            className="hidden"
          />
          <button
            type="button"
            onClick={onExportJson}
            className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-2 text-xs font-semibold text-white hover:bg-accent-hover whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            {t(locale, 'exportJson')}
          </button>
        </div>
      </div>

      {importNotice && (
        <p
          className={`rounded-lg border px-4 py-2.5 text-xs font-medium ${
            importNotice.ok
              ? 'border-nominal/30 bg-nominal-soft text-nominal'
              : 'border-critical/30 bg-critical-soft text-critical'
          }`}
        >
          {importNotice.message}
        </p>
      )}

      {/* Create Proposal Form */}
      <form
        onSubmit={handleSubmit}
        className="rounded-lg border border-line bg-surface p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-ink">
            {t(locale, 'newProposalHeading')}
          </h2>
          <span className="font-mono text-xs text-ink-subtle tabular-nums">
            {t(locale, 'quorumLabel')}: {formatBps(BigInt(quorumBps))}
          </span>
        </div>
        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="lg:col-span-4">
            <label
              htmlFor="prop-title"
              className="block text-xs font-medium text-ink-muted"
            >
              {t(locale, 'proposalTitleLabel')}
            </label>
            <input
              id="prop-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Adjust reserve fee allocation"
              className="mt-1 w-full rounded-lg border border-line px-3 py-2 text-sm text-ink"
            />
          </div>
          <div className="lg:col-span-6">
            <label
              htmlFor="prop-desc"
              className="block text-xs font-medium text-ink-muted"
            >
              {t(locale, 'proposalDescLabel')}
            </label>
            <input
              id="prop-desc"
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe the parameter change and rationale."
              className="mt-1 w-full rounded-lg border border-line px-3 py-2 text-sm text-ink"
            />
          </div>
          <div className="flex items-end lg:col-span-2">
            <button
              type="submit"
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white hover:bg-accent-hover whitespace-nowrap"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              {t(locale, 'createProposalBtn')}
            </button>
          </div>
        </div>
        {formError && <p className="mt-2 text-xs text-critical">{formError}</p>}
      </form>

      {/* Proposals List */}
      <div className="space-y-4">
        {state.proposals.map((prop) => {
          const votesFor = toBigIntSafe(prop.votesForMicro);
          const votesAgainst = toBigIntSafe(prop.votesAgainstMicro);
          const quorumProgressBps = computeQuorumProgressBps(
            votesFor,
            votesAgainst,
            supplyPiMicro,
          );
          const quorumReached = quorumProgressBps >= BigInt(quorumBps);
          const timelockRemainingMs = prop.timelockEndsAt - nowMs;
          const canExecute =
            (prop.status === 'Pending' || prop.status === 'Active') &&
            quorumReached &&
            votesFor > votesAgainst &&
            timelockRemainingMs <= 0;

          const fillPct = Math.min(
            100,
            Math.round((Number(quorumProgressBps) / Math.max(1, quorumBps)) * 100),
          );

          return (
            <article
              key={prop.id}
              className="rounded-lg border border-line bg-surface p-5"
            >
              <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-ink-subtle">
                    <span className="font-mono">#{prop.id}</span>
                    <span aria-hidden="true">·</span>
                    <span className={`font-semibold ${statusColor(prop.status)}`}>
                      {prop.status}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">
                      {prop.proposer.slice(0, 6)}...{prop.proposer.slice(-4)}
                    </span>
                  </div>
                  <h3 className="text-base font-semibold text-ink">
                    {prop.title}
                  </h3>
                  <p className="max-w-3xl text-sm text-ink-muted">
                    {prop.description}
                  </p>
                </div>

                <div className="shrink-0 text-left font-mono text-xs tabular-nums sm:text-right">
                  <p className={quorumReached ? 'font-semibold text-nominal' : 'text-ink-muted'}>
                    {quorumReached ? t(locale, 'quorumMet') : t(locale, 'quorumNotMet')}{' '}
                    ({formatBps(quorumProgressBps)} / {formatBps(BigInt(quorumBps))})
                  </p>
                  {prop.status !== 'Executed' && prop.status !== 'Canceled' && (
                    <p className="mt-1 text-ink-subtle">
                      {timelockRemainingMs > 0
                        ? `${t(locale, 'timelockRemaining')}: ${formatCountdown(timelockRemainingMs)}`
                        : t(locale, 'timelockReady')}
                    </p>
                  )}
                </div>
              </div>

              {/* Quorum Progress Bar */}
              <div className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-surface-subtle">
                <div
                  className={`h-full transition-all ${
                    quorumReached ? 'bg-nominal' : 'bg-accent'
                  }`}
                  style={{ width: `${fillPct}%` }}
                />
              </div>

              <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex flex-wrap items-center gap-4 font-mono text-xs tabular-nums text-ink-muted">
                  <span>For: {formatMicro(votesFor, 2)} Pi</span>
                  <span>Against: {formatMicro(votesAgainst, 2)} Pi</span>
                  {prop.hasVoted && (
                    <span className="font-sans font-medium text-ink">
                      Voted {prop.userSupport ? 'For' : 'Against'}
                    </span>
                  )}
                </div>

                {(prop.status === 'Active' || prop.status === 'Pending') && (
                  <div className="flex flex-wrap items-center gap-2">
                    {prop.status === 'Active' && !prop.hasVoted && (
                      <>
                        <button
                          type="button"
                          onClick={() => onVote(prop.id, true)}
                          className="rounded-lg border border-line px-3 py-1.5 text-xs font-semibold text-nominal hover:bg-nominal-soft whitespace-nowrap"
                        >
                          {t(locale, 'voteFor')}
                        </button>
                        <button
                          type="button"
                          onClick={() => onVote(prop.id, false)}
                          className="rounded-lg border border-line px-3 py-1.5 text-xs font-semibold text-critical hover:bg-critical-soft whitespace-nowrap"
                        >
                          {t(locale, 'voteAgainst')}
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      disabled={!canExecute}
                      onClick={() => onExecute(prop.id)}
                      className="rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-white hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap"
                    >
                      {t(locale, 'executeProposal')}
                    </button>
                    <button
                      type="button"
                      onClick={() => onCancel(prop.id)}
                      className="rounded-lg border border-line px-3 py-1.5 text-xs font-semibold text-ink-muted hover:bg-surface-subtle whitespace-nowrap"
                    >
                      {t(locale, 'cancelProposal')}
                    </button>
                  </div>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
