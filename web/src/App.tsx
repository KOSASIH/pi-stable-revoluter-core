import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  SlidersHorizontal,
  Grid3X3,
  ArrowLeftRight,
  Landmark,
  ShieldCheck,
  Radio,
  FileCode2,
  Vote,
  Settings,
  RotateCcw,
  Download,
  Menu,
  X,
} from 'lucide-react';
import { SafetyBanner } from './components/SafetyBanner';
import { OverviewModule } from './components/OverviewModule';
import { PegSimulatorModule } from './components/PegSimulatorModule';
import { ReserveConsoleModule } from './components/ReserveConsoleModule';
import { ContractAdapterModule } from './components/ContractAdapterModule';
import { GovernanceModule } from './components/GovernanceModule';
import { SettingsModal } from './components/SettingsModal';
import { RpcInspector } from './modules/RpcInspector';
import { StressMatrix } from './modules/StressMatrix';
import { BridgeSimulator } from './modules/BridgeSimulator';
import { ReserveProofVerifier } from './modules/ReserveProofVerifier';
import type { BridgeState } from './lib/bridgeSim';
import {
  loadPersistedState,
  resetPersistedState,
  savePersistedState,
  validateProtocolState,
} from './state/store';
import { getEnvRpcConfig } from './lib/rpcClient';
import {
  buildDeterministicAuditJson,
  triggerJsonDownload,
} from './lib/snapshot';
import {
  MICRO_SCALE,
  computeTotalReserveUsdMicro,
  toBigIntSafe,
} from './lib/microMath';
import { t } from './lib/i18n';
import type {
  ModuleId,
  ProtocolState,
  ReserveAsset,
  SettingsState,
} from './types/protocol';

export function App() {
  const initialLoad = useMemo(() => loadPersistedState(), []);
  const [state, setState] = useState<ProtocolState>(initialLoad.state);
  const [storageWarning, setStorageWarning] = useState<string | null>(
    initialLoad.warning,
  );
  const [backupJson, setBackupJson] = useState<string | null>(
    initialLoad.backupJson,
  );
  const [showMigrationBanner, setShowMigrationBanner] = useState<boolean>(
    Boolean(initialLoad.migratedFromVersion),
  );
  const [activeModule, setActiveModule] = useState<ModuleId>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [isLiveConnected, setIsLiveConnected] = useState(false);

  const rpcConfig = useMemo(() => getEnvRpcConfig(), []);
  const { locale, currency } = state.settings;

  useEffect(() => {
    savePersistedState(state);
  }, [state]);

  const navItems: Array<{
    id: ModuleId;
    label: string;
    icon: typeof Activity;
  }> = [
    { id: 'overview', label: t(locale, 'navOverview'), icon: Activity },
    { id: 'simulator', label: t(locale, 'navSimulator'), icon: SlidersHorizontal },
    { id: 'stress', label: t(locale, 'navStress'), icon: Grid3X3 },
    { id: 'bridge', label: t(locale, 'navBridge'), icon: ArrowLeftRight },
    { id: 'reserves', label: t(locale, 'navReserves'), icon: Landmark },
    { id: 'por', label: t(locale, 'navPor'), icon: ShieldCheck },
    { id: 'rpc', label: t(locale, 'navRpc'), icon: Radio },
    { id: 'contracts', label: t(locale, 'navContracts'), icon: FileCode2 },
    { id: 'governance', label: t(locale, 'navGovernance'), icon: Vote },
  ];

  const activeNav = navItems.find((item) => item.id === activeModule) ?? navItems[0];

  const handleApplySimulation = (params: {
    newSupplyPiMicro: bigint;
    newMarketPriceUsdMicro: bigint;
    supplyDeltaPiMicro: bigint;
    reserveDeltaUsdMicro: bigint;
    action: 'mint' | 'burn' | 'hold';
  }) => {
    setState((prev) => {
      const nextReserves = prev.reserves.map((asset, idx) => {
        if (idx !== 0 || params.reserveDeltaUsdMicro === 0n) return asset;
        const updated = toBigIntSafe(asset.valueUsdMicro) + params.reserveDeltaUsdMicro;
        return {
          ...asset,
          valueUsdMicro: (updated > 0n ? updated : 0n).toString(),
          lastAttestedAt: new Date().toISOString(),
        };
      });
      const nextReserveTotal = computeTotalReserveUsdMicro(nextReserves);
      const nextIndex = prev.pegHistory.length + 1;
      return {
        ...prev,
        updatedAt: new Date().toISOString(),
        circulatingSupplyPiMicro: params.newSupplyPiMicro.toString(),
        marketPriceUsdMicro: params.newMarketPriceUsdMicro.toString(),
        lastAdjustmentPiMicro: params.supplyDeltaPiMicro.toString(),
        reserves: nextReserves,
        pegHistory: [
          ...prev.pegHistory.slice(-11),
          {
            id: `sim-${Date.now()}`,
            label: `S${nextIndex}`,
            marketPriceUsdMicro: params.newMarketPriceUsdMicro.toString(),
            supplyPiMicro: params.newSupplyPiMicro.toString(),
            reserveUsdMicro: nextReserveTotal.toString(),
            action: params.action,
          },
        ],
      };
    });
  };

  const handleAddReserve = (asset: ReserveAsset) => {
    setState((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      reserves: [...prev.reserves, asset],
    }));
  };

  const handleRemoveReserve = (id: string) => {
    setState((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      reserves: prev.reserves.filter((r) => r.id !== id),
    }));
  };

  const handleUpdateLimit = (id: string, limitBps: number) => {
    setState((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      reserves: prev.reserves.map((r) =>
        r.id === id ? { ...r, concentrationLimitBps: limitBps } : r,
      ),
    }));
  };

  const handleCreateProposal = (title: string, description: string) => {
    const now = Date.now();
    setState((prev) => {
      const nextId =
        prev.proposals.reduce((max, p) => (p.id > max ? p.id : max), 0) + 1;
      return {
        ...prev,
        updatedAt: new Date(now).toISOString(),
        proposals: [
          {
            id: nextId,
            title,
            description,
            proposer: '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266',
            votesForMicro: '0',
            votesAgainstMicro: '0',
            votingEndsAt: now + 7 * 24 * 60 * 60 * 1000,
            timelockEndsAt: now + 9 * 24 * 60 * 60 * 1000,
            status: 'Active',
            hasVoted: false,
            userSupport: null,
            createdAt: now,
          },
          ...prev.proposals,
        ],
      };
    });
  };

  const handleVote = (proposalId: number, support: boolean) => {
    const voterPowerMicro = 50n * MICRO_SCALE;
    setState((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      proposals: prev.proposals.map((p) => {
        if (p.id !== proposalId || p.hasVoted) return p;
        return {
          ...p,
          hasVoted: true,
          userSupport: support,
          votesForMicro: (
            toBigIntSafe(p.votesForMicro) + (support ? voterPowerMicro : 0n)
          ).toString(),
          votesAgainstMicro: (
            toBigIntSafe(p.votesAgainstMicro) + (support ? 0n : voterPowerMicro)
          ).toString(),
        };
      }),
    }));
  };

  const handleExecuteProposal = (proposalId: number) => {
    setState((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      proposals: prev.proposals.map((p) =>
        p.id === proposalId ? { ...p, status: 'Executed' } : p,
      ),
    }));
  };

  const handleCancelProposal = (proposalId: number) => {
    setState((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      proposals: prev.proposals.map((p) =>
        p.id === proposalId ? { ...p, status: 'Canceled' } : p,
      ),
    }));
  };

  const handleSaveSettings = (nextSettings: SettingsState) => {
    setState((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      settings: nextSettings,
    }));
  };

  const handleExportAuditJson = async () => {
    const json = await buildDeterministicAuditJson(state);
    const stamp = new Date().toISOString().slice(0, 10);
    triggerJsonDownload(`pistable-audit-${stamp}.json`, json);
  };

  const handleImportJson = (
    rawJson: string,
  ): { ok: boolean; error?: string } => {
    try {
      const parsed: unknown = JSON.parse(rawJson);
      const check = validateProtocolState(parsed);
      if (!check.valid || !check.state) {
        return { ok: false, error: check.error || 'Invalid state schema.' };
      }
      setState(check.state);
      return { ok: true };
    } catch {
      return { ok: false, error: 'Malformed JSON file.' };
    }
  };

  const handleUpdateBridge = (nextBridge: BridgeState) => {
    setState((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      bridge: nextBridge,
    }));
  };

  const handleConfirmReset = () => {
    const clean = resetPersistedState();
    setState(clean);
    setStorageWarning(null);
    setBackupJson(null);
    setShowMigrationBanner(false);
    setResetOpen(false);
  };

  const handleDownloadBackup = () => {
    if (!backupJson) return;
    triggerJsonDownload('pistable-web-backup-v2.json', backupJson);
  };

  const handleNavigate = (mod: ModuleId) => {
    setActiveModule(mod);
    setMobileMenuOpen(false);
  };

  return (
    <div className="flex min-h-screen bg-canvas text-ink">
      {/* Desktop Sidebar */}
      <aside className="hidden w-60 shrink-0 flex-col border-r border-line bg-surface lg:flex">
        <div className="flex h-16 items-center border-b border-line px-6">
          <button
            type="button"
            onClick={() => handleNavigate('overview')}
            className="font-display text-lg font-bold tracking-tight text-ink whitespace-nowrap"
          >
            {t(locale, 'brand')}
          </button>
        </div>

        <nav className="flex-1 space-y-1 p-3" aria-label="Protocol modules">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeModule === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavigate(item.id)}
                className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-accent-soft text-accent'
                    : 'text-ink-muted hover:bg-surface-subtle hover:text-ink'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="space-y-1 border-t border-line p-3">
          <button
            type="button"
            onClick={() => void handleExportAuditJson()}
            className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-ink-muted hover:bg-surface-subtle hover:text-ink whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            {t(locale, 'exportSnapshot')}
          </button>
          <button
            type="button"
            onClick={() => setResetOpen(true)}
            className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-ink-muted hover:bg-critical-soft hover:text-critical whitespace-nowrap"
          >
            <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            {t(locale, 'resetSandbox')}
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-ink/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-50 flex w-64 flex-col bg-surface shadow-lg">
            <div className="flex h-16 items-center justify-between border-b border-line px-5">
              <span className="font-display text-lg font-bold text-ink">
                {t(locale, 'brand')}
              </span>
              <button
                type="button"
                aria-label="Close navigation"
                onClick={() => setMobileMenuOpen(false)}
                className="rounded p-1.5 text-ink-muted hover:bg-surface-subtle"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            <nav className="flex-1 space-y-1 p-3">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = activeModule === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNavigate(item.id)}
                    className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium ${
                      active
                        ? 'bg-accent-soft text-accent'
                        : 'text-ink-muted hover:bg-surface-subtle hover:text-ink'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    {item.label}
                  </button>
                );
              })}
            </nav>
            <div className="space-y-1 border-t border-line p-3">
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  void handleExportAuditJson();
                }}
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-ink-muted hover:bg-surface-subtle"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                {t(locale, 'exportSnapshot')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setResetOpen(true);
                }}
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-critical hover:bg-critical-soft"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                {t(locale, 'resetSandbox')}
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-line bg-surface px-4 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              aria-label="Open navigation"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-lg p-2 text-ink-muted hover:bg-surface-subtle lg:hidden"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>
            <p className="truncate text-sm text-ink-subtle">
              <span>{t(locale, 'brand')}</span>
              <span className="mx-2" aria-hidden="true">
                /
              </span>
              <span className="font-semibold text-ink">{activeNav.label}</span>
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() =>
                handleSaveSettings({
                  ...state.settings,
                  currency: currency === 'USD' ? 'IDR' : 'USD',
                })
              }
              className="rounded-lg border border-line px-3 py-1.5 font-mono text-xs font-semibold text-ink hover:bg-surface-subtle whitespace-nowrap shrink-0"
            >
              {currency}
            </button>
            <button
              type="button"
              onClick={() =>
                handleSaveSettings({
                  ...state.settings,
                  locale: locale === 'en' ? 'id' : 'en',
                })
              }
              className="rounded-lg border border-line px-3 py-1.5 font-mono text-xs font-semibold uppercase text-ink hover:bg-surface-subtle whitespace-nowrap shrink-0"
            >
              {locale}
            </button>
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              aria-label={t(locale, 'settings')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-white hover:bg-accent-hover whitespace-nowrap shrink-0"
            >
              <Settings className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">{t(locale, 'settings')}</span>
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 space-y-6 p-4 sm:p-6 lg:p-8">
          <SafetyBanner
            locale={locale}
            rpcConfig={rpcConfig}
            isLiveConnected={isLiveConnected}
          />

          {showMigrationBanner && backupJson && (
            <div className="flex flex-col gap-2 rounded-lg border border-accent/25 bg-accent-soft px-4 py-3 text-xs text-ink sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="font-semibold text-ink">
                  {t(locale, 'migratedV3Title')}
                </p>
                <p className="text-ink-muted">
                  {t(locale, 'migratedV3Body')}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={handleDownloadBackup}
                  className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-3 py-1.5 font-semibold text-ink hover:bg-surface-subtle whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  {t(locale, 'downloadBackupV2')}
                </button>
                <button
                  type="button"
                  onClick={() => setShowMigrationBanner(false)}
                  className="rounded px-2 py-1 text-ink-muted hover:text-ink whitespace-nowrap"
                >
                  {t(locale, 'close')}
                </button>
              </div>
            </div>
          )}

          {storageWarning && (
            <div className="rounded-lg border border-warning/30 bg-warning-soft px-4 py-2.5 text-xs text-ink">
              {storageWarning}
            </div>
          )}

          {activeModule === 'overview' && (
            <OverviewModule state={state} onNavigate={handleNavigate} />
          )}
          {activeModule === 'simulator' && (
            <PegSimulatorModule
              state={state}
              onApplySimulation={handleApplySimulation}
            />
          )}
          {activeModule === 'stress' && <StressMatrix state={state} />}
          {activeModule === 'bridge' && (
            <BridgeSimulator
              locale={locale}
              bridge={state.bridge}
              onUpdateBridge={handleUpdateBridge}
            />
          )}
          {activeModule === 'reserves' && (
            <ReserveConsoleModule
              state={state}
              onAddReserve={handleAddReserve}
              onRemoveReserve={handleRemoveReserve}
              onUpdateLimit={handleUpdateLimit}
            />
          )}
          {activeModule === 'por' && <ReserveProofVerifier state={state} />}
          {activeModule === 'rpc' && (
            <RpcInspector
              locale={locale}
              rpcConfig={rpcConfig}
              onStatusChange={setIsLiveConnected}
            />
          )}
          {activeModule === 'contracts' && (
            <ContractAdapterModule
              locale={locale}
              rpcConfig={rpcConfig}
              onConnectionChange={setIsLiveConnected}
            />
          )}
          {activeModule === 'governance' && (
            <GovernanceModule
              state={state}
              onCreateProposal={handleCreateProposal}
              onVote={handleVote}
              onExecute={handleExecuteProposal}
              onCancel={handleCancelProposal}
              onExportJson={() => void handleExportAuditJson()}
              onImportJson={handleImportJson}
            />
          )}
        </main>

        <footer className="border-t border-line px-6 py-4 text-xs text-ink-subtle">
          <div className="mx-auto flex max-w-7xl flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
            <span>PiStable Web Console V3.0 · KOSASIH/pi-stable-revoluter-core</span>
            <span className="font-mono">
              Storage: pistable_web_v3 · Schema v{state.schemaVersion}
            </span>
          </div>
        </footer>
      </div>

      {settingsOpen && (
        <SettingsModal
          settings={state.settings}
          onSave={handleSaveSettings}
          onClose={() => setSettingsOpen(false)}
        />
      )}

      {resetOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="reset-heading"
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4"
        >
          <div className="w-full max-w-sm rounded-lg border border-line bg-surface p-6">
            <h2 id="reset-heading" className="text-base font-semibold text-ink">
              {t(locale, 'resetConfirmTitle')}
            </h2>
            <p className="mt-2 text-sm text-ink-muted">
              {t(locale, 'resetConfirmBody')}
            </p>
            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setResetOpen(false)}
                className="rounded-lg border border-line px-4 py-2 text-xs font-semibold text-ink hover:bg-surface-subtle"
              >
                {t(locale, 'cancel')}
              </button>
              <button
                type="button"
                onClick={handleConfirmReset}
                className="rounded-lg bg-critical px-4 py-2 text-xs font-semibold text-white hover:bg-critical/90"
              >
                {t(locale, 'confirmReset')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
