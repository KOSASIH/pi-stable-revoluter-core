import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  SlidersHorizontal,
  GitCompareArrows,
  Grid3X3,
  ArrowLeftRight,
  Landmark,
  ShieldCheck,
  Scale,
  History,
  FileJson,
  FileSearch2,
  Gauge,
  Zap,
  KeyRound,
  Building2,
  EyeOff,
  Fingerprint,
  FlaskConical,
  GitCompare,
  Globe2,
  ClipboardCheck,
  FileCheck2,
  Radio,
  FileCode2,
  Vote,
  Settings,
  RotateCcw,
  Download,
  Lock,
  Unlock,
  AlertTriangle,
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
import { ReconciliationLedger } from './modules/ReconciliationLedger';
import { StateReplayVerifier } from './modules/StateReplayVerifier';
import { PolicyEngine } from './modules/PolicyEngine';
import { DualValueSimulator } from './modules/DualValueSimulator';
import { SchemaValidatorConsole } from './modules/SchemaValidatorConsole';
import { BenchmarkSuite } from './modules/BenchmarkSuite';
import { ChaosFaultLab } from './modules/ChaosFaultLab';
import { EpochAuditSeal } from './modules/EpochAuditSeal';
import { InstitutionalClearingHub } from './modules/InstitutionalClearingHub';
import { ZkSolvencyStudio } from './modules/ZkSolvencyStudio';
import { QuantumEnvelopeConsole } from './modules/QuantumEnvelopeConsole';
import { InvariantProverStudio } from './modules/InvariantProverStudio';
import { AirGapDiffConsole } from './modules/AirGapDiffConsole';
import { GlobalLiquidityRouter } from './modules/GlobalLiquidityRouter';
import { JurisdictionRuleMatrix } from './modules/JurisdictionRuleMatrix';
import { ReadinessGate } from './modules/ReadinessGate';
import { ReleaseBundleVerifier } from './modules/ReleaseBundleVerifier';
import { AI_DIRECT_SIGNING } from './lib/readinessGate';
import type { PolicyRuleset } from './lib/policyEngine';
import type { DualValueScenario } from './lib/dualValue';
import type { EpochSealBundleV9 } from './lib/epochSeal';
import type { ClearingState } from './lib/clearingEngine';
import type {
  FxRateOverrides,
  SimulatedQuoteLock,
} from './lib/globalRoutingEngine';
import type { BridgeState } from './lib/bridgeSim';
import {
  appendBalancedLedgerEntry,
  createSeedLedgerEntries,
  type LedgerEntry,
  type LedgerEntryType,
  type LedgerLine,
} from './lib/ledgerChain';
import {
  detectAuditorModeFromUrl,
  runGuardedMutation,
  type BlockedMutationEvent,
} from './state/auditorGuard';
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
  PEG_USD_MICRO,
  computeTotalReserveUsdMicro,
  toBigIntSafe,
} from './lib/microMath';
import { t } from './lib/i18n';
import type {
  BenchmarkHistoryEntry,
  ChaosHistoryEntry,
  DisplayCurrency,
  InvariantRunMeta,
  Locale,
  ModuleId,
  ProtocolState,
  ReserveAsset,
  SettingsState,
  ZkProofSnapshotMeta,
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

  // V4.0 Auditor Read-Only mode (toggleable or activated via ?mode=auditor)
  const [auditorReadOnly, setAuditorReadOnly] = useState<boolean>(() =>
    detectAuditorModeFromUrl(),
  );
  const [blockedEvents, setBlockedEvents] = useState<BlockedMutationEvent[]>([]);
  // Ephemeral display overrides when Auditor Read-Only blocks persisted settings_update
  const [auditorLocaleOverride, setAuditorLocaleOverride] = useState<Locale | null>(
    null,
  );
  const [auditorCurrencyOverride, setAuditorCurrencyOverride] =
    useState<DisplayCurrency | null>(null);
  const [seedLedgerPreview, setSeedLedgerPreview] = useState<LedgerEntry[]>([]);

  const stateRef = useRef(state);
  stateRef.current = state;

  const rpcConfig = useMemo(() => getEnvRpcConfig(), []);
  const locale = auditorReadOnly
    ? (auditorLocaleOverride ?? state.settings.locale)
    : state.settings.locale;
  const currency = auditorReadOnly
    ? (auditorCurrencyOverride ?? state.settings.currency)
    : state.settings.currency;

  const effectiveState = useMemo<ProtocolState>(() => {
    if (!auditorReadOnly || (!auditorLocaleOverride && !auditorCurrencyOverride)) {
      return state;
    }
    return {
      ...state,
      settings: {
        ...state.settings,
        locale,
        currency,
      },
    };
  }, [state, auditorReadOnly, auditorLocaleOverride, auditorCurrencyOverride, locale, currency]);

  const activeLedgerEntries =
    state.ledgerEntries.length > 0 ? state.ledgerEntries : seedLedgerPreview;

  useEffect(() => {
    if (auditorReadOnly) return;
    savePersistedState(state);
  }, [state, auditorReadOnly]);

  // Seed deterministic genesis double-entry ledger entries if empty
  useEffect(() => {
    if (state.ledgerEntries.length > 0) return;
    let cancelled = false;
    void createSeedLedgerEntries().then((seeded) => {
      if (cancelled) return;
      if (auditorReadOnly) {
        setSeedLedgerPreview(seeded);
      } else {
        setState((prev) =>
          prev.ledgerEntries.length > 0
            ? prev
            : {
                ...prev,
                ledgerEntries: seeded,
              },
        );
      }
    });
    return () => {
      cancelled = true;
    };
  }, [state.ledgerEntries.length, auditorReadOnly]);

  const recordBlockedEvent = (event: BlockedMutationEvent) => {
    setBlockedEvents((prev) => [event, ...prev].slice(0, 6));
  };

  const appendLedgerAsync = (input: {
    type: LedgerEntryType;
    memo: string;
    lines: LedgerLine[];
  }) => {
    void (async () => {
      const base =
        stateRef.current.ledgerEntries.length > 0
          ? stateRef.current.ledgerEntries
          : await createSeedLedgerEntries();
      const nextEntries = await appendBalancedLedgerEntry(base, input);
      setState((prev) => ({
        ...prev,
        updatedAt: new Date().toISOString(),
        ledgerEntries: nextEntries,
      }));
    })();
  };

  const navItems: Array<{
    id: ModuleId;
    label: string;
    icon: typeof Activity;
  }> = [
    { id: 'overview', label: t(locale, 'navOverview'), icon: Activity },
    { id: 'simulator', label: t(locale, 'navSimulator'), icon: SlidersHorizontal },
    { id: 'dual', label: t(locale, 'navDual'), icon: GitCompareArrows },
    { id: 'stress', label: t(locale, 'navStress'), icon: Grid3X3 },
    { id: 'bridge', label: t(locale, 'navBridge'), icon: ArrowLeftRight },
    { id: 'reserves', label: t(locale, 'navReserves'), icon: Landmark },
    { id: 'por', label: t(locale, 'navPor'), icon: ShieldCheck },
    { id: 'ledger', label: t(locale, 'navLedger'), icon: Scale },
    { id: 'replay', label: t(locale, 'navReplay'), icon: History },
    { id: 'policy', label: t(locale, 'navPolicy'), icon: FileJson },
    { id: 'schemas', label: t(locale, 'navSchemas'), icon: FileSearch2 },
    { id: 'benchmarks', label: t(locale, 'navBenchmarks'), icon: Gauge },
    { id: 'chaos', label: t(locale, 'navChaos'), icon: Zap },
    { id: 'epochs', label: t(locale, 'navEpochs'), icon: KeyRound },
    { id: 'clearing', label: t(locale, 'navClearing'), icon: Building2 },
    { id: 'zksolvency', label: t(locale, 'navZkSolvency'), icon: EyeOff },
    { id: 'pqenvelope', label: t(locale, 'navPqEnvelope'), icon: Fingerprint },
    { id: 'prover', label: t(locale, 'navProver'), icon: FlaskConical },
    { id: 'airgapdiff', label: t(locale, 'navAirGapDiff'), icon: GitCompare },
    { id: 'routing', label: t(locale, 'navRouting'), icon: Globe2 },
    { id: 'jurisdictions', label: t(locale, 'navJurisdictions'), icon: Scale },
    { id: 'readiness', label: t(locale, 'navReadiness'), icon: ClipboardCheck },
    { id: 'release', label: t(locale, 'navRelease'), icon: FileCheck2 },
    { id: 'rpc', label: t(locale, 'navRpc'), icon: Radio },
    { id: 'contracts', label: t(locale, 'navContracts'), icon: FileCode2 },
    { id: 'governance', label: t(locale, 'navGovernance'), icon: Vote },
  ];

  const activeNav = navItems.find((item) => item.id === activeModule) ?? navItems[0];

  const handleToggleAuditorMode = () => {
    setAuditorReadOnly((prev) => {
      const next = !prev;
      if (!next) {
        setAuditorLocaleOverride(null);
        setAuditorCurrencyOverride(null);
      }
      return next;
    });
  };

  const handleApplySimulation = (params: {
    newSupplyPiMicro: bigint;
    newMarketPriceUsdMicro: bigint;
    supplyDeltaPiMicro: bigint;
    reserveDeltaUsdMicro: bigint;
    action: 'mint' | 'burn' | 'hold';
  }) => {
    runGuardedMutation(
      auditorReadOnly,
      'peg_shock',
      () => {
        setState((prev) => {
          const nextReserves = prev.reserves.map((asset, idx) => {
            if (idx !== 0 || params.reserveDeltaUsdMicro === 0n) return asset;
            const updated =
              toBigIntSafe(asset.valueUsdMicro) + params.reserveDeltaUsdMicro;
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

        // Record balanced double-entry ledger journal for mint/burn or reserve shock
        const absSupply =
          params.supplyDeltaPiMicro < 0n
            ? -params.supplyDeltaPiMicro
            : params.supplyDeltaPiMicro;
        if (params.action === 'mint' && absSupply > 0n) {
          const usdMicro = (absSupply * PEG_USD_MICRO) / MICRO_SCALE;
          if (usdMicro > 0n) {
            appendLedgerAsync({
              type: 'mint',
              memo: `Simulated peg expansion mint (${absSupply.toString()} micro-Pi)`,
              lines: [
                {
                  account: 'Assets:ReserveVault:USD',
                  debitMicro: usdMicro.toString(),
                  creditMicro: '0',
                },
                {
                  account: 'Liabilities:PiStable:Circulating',
                  debitMicro: '0',
                  creditMicro: usdMicro.toString(),
                },
              ],
            });
          }
        } else if (params.action === 'burn' && absSupply > 0n) {
          const usdMicro = (absSupply * PEG_USD_MICRO) / MICRO_SCALE;
          if (usdMicro > 0n) {
            appendLedgerAsync({
              type: 'burn',
              memo: `Simulated peg contraction burn (${absSupply.toString()} micro-Pi)`,
              lines: [
                {
                  account: 'Liabilities:PiStable:Circulating',
                  debitMicro: usdMicro.toString(),
                  creditMicro: '0',
                },
                {
                  account: 'Assets:ReserveVault:USD',
                  debitMicro: '0',
                  creditMicro: usdMicro.toString(),
                },
              ],
            });
          }
        } else if (params.reserveDeltaUsdMicro !== 0n) {
          const absUsd =
            params.reserveDeltaUsdMicro < 0n
              ? -params.reserveDeltaUsdMicro
              : params.reserveDeltaUsdMicro;
          const isInflow = params.reserveDeltaUsdMicro > 0n;
          appendLedgerAsync({
            type: 'reserve_rebalance',
            memo: isInflow
              ? 'Simulated reserve inflow during peg shock'
              : 'Simulated reserve outflow during peg shock',
            lines: isInflow
              ? [
                  {
                    account: 'Assets:ReserveVault:USD',
                    debitMicro: absUsd.toString(),
                    creditMicro: '0',
                  },
                  {
                    account: 'Equity:ReserveSurplusBuffer',
                    debitMicro: '0',
                    creditMicro: absUsd.toString(),
                  },
                ]
              : [
                  {
                    account: 'Equity:ReserveSurplusBuffer',
                    debitMicro: absUsd.toString(),
                    creditMicro: '0',
                  },
                  {
                    account: 'Assets:ReserveVault:USD',
                    debitMicro: '0',
                    creditMicro: absUsd.toString(),
                  },
                ],
          });
        }
      },
      recordBlockedEvent,
    );
  };

  const handleAddReserve = (asset: ReserveAsset) => {
    runGuardedMutation(
      auditorReadOnly,
      'reserve_add',
      () => {
        setState((prev) => ({
          ...prev,
          updatedAt: new Date().toISOString(),
          reserves: [...prev.reserves, asset],
        }));
        const val = toBigIntSafe(asset.valueUsdMicro);
        if (val > 0n) {
          appendLedgerAsync({
            type: 'reserve_rebalance',
            memo: `Added reserve asset ${asset.symbol} (${asset.name})`,
            lines: [
              {
                account: `Assets:ReserveVault:${asset.symbol}`,
                debitMicro: val.toString(),
                creditMicro: '0',
              },
              {
                account: 'Equity:ReserveSurplusBuffer',
                debitMicro: '0',
                creditMicro: val.toString(),
              },
            ],
          });
        }
      },
      recordBlockedEvent,
    );
  };

  const handleRemoveReserve = (id: string) => {
    runGuardedMutation(
      auditorReadOnly,
      'reserve_remove',
      () => {
        const target = stateRef.current.reserves.find((r) => r.id === id);
        setState((prev) => ({
          ...prev,
          updatedAt: new Date().toISOString(),
          reserves: prev.reserves.filter((r) => r.id !== id),
        }));
        if (target) {
          const val = toBigIntSafe(target.valueUsdMicro);
          if (val > 0n) {
            appendLedgerAsync({
              type: 'reserve_rebalance',
              memo: `Removed reserve asset ${target.symbol}`,
              lines: [
                {
                  account: 'Equity:ReserveSurplusBuffer',
                  debitMicro: val.toString(),
                  creditMicro: '0',
                },
                {
                  account: `Assets:ReserveVault:${target.symbol}`,
                  debitMicro: '0',
                  creditMicro: val.toString(),
                },
              ],
            });
          }
        }
      },
      recordBlockedEvent,
    );
  };

  const handleUpdateLimit = (id: string, limitBps: number) => {
    runGuardedMutation(
      auditorReadOnly,
      'reserve_update_limit',
      () => {
        setState((prev) => ({
          ...prev,
          updatedAt: new Date().toISOString(),
          reserves: prev.reserves.map((r) =>
            r.id === id ? { ...r, concentrationLimitBps: limitBps } : r,
          ),
        }));
      },
      recordBlockedEvent,
    );
  };

  const handleCreateProposal = (title: string, description: string) => {
    runGuardedMutation(
      auditorReadOnly,
      'governance_create',
      () => {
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
      },
      recordBlockedEvent,
    );
  };

  const handleVote = (proposalId: number, support: boolean) => {
    runGuardedMutation(
      auditorReadOnly,
      'governance_vote',
      () => {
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
      },
      recordBlockedEvent,
    );
  };

  const handleExecuteProposal = (proposalId: number) => {
    runGuardedMutation(
      auditorReadOnly,
      'governance_execute',
      () => {
        setState((prev) => ({
          ...prev,
          updatedAt: new Date().toISOString(),
          proposals: prev.proposals.map((p) =>
            p.id === proposalId ? { ...p, status: 'Executed' } : p,
          ),
        }));
      },
      recordBlockedEvent,
    );
  };

  const handleCancelProposal = (proposalId: number) => {
    runGuardedMutation(
      auditorReadOnly,
      'governance_cancel',
      () => {
        setState((prev) => ({
          ...prev,
          updatedAt: new Date().toISOString(),
          proposals: prev.proposals.map((p) =>
            p.id === proposalId ? { ...p, status: 'Canceled' } : p,
          ),
        }));
      },
      recordBlockedEvent,
    );
  };

  const handleSaveSettings = (nextSettings: SettingsState) => {
    runGuardedMutation(
      auditorReadOnly,
      'settings_update',
      () => {
        setState((prev) => ({
          ...prev,
          updatedAt: new Date().toISOString(),
          settings: nextSettings,
        }));
      },
      recordBlockedEvent,
    );
  };

  const handleExportAuditJson = async () => {
    const json = await buildDeterministicAuditJson(state);
    const stamp = new Date().toISOString().slice(0, 10);
    triggerJsonDownload(`pistable-audit-${stamp}.json`, json);
  };

  const handleImportJson = (
    rawJson: string,
  ): { ok: boolean; error?: string } => {
    let result: { ok: boolean; error?: string } = {
      ok: false,
      error: 'Blocked in Auditor Read-Only mode.',
    };
    runGuardedMutation(
      auditorReadOnly,
      'state_import',
      () => {
        try {
          const parsed: unknown = JSON.parse(rawJson);
          const check = validateProtocolState(parsed);
          if (!check.valid || !check.state) {
            result = {
              ok: false,
              error: check.error || 'Invalid state schema.',
            };
            return;
          }
          setState(check.state);
          result = { ok: true };
        } catch {
          result = { ok: false, error: 'Malformed JSON file.' };
        }
      },
      recordBlockedEvent,
    );
    return result;
  };

  const handleUpdateBridge = (nextBridge: BridgeState) => {
    runGuardedMutation(
      auditorReadOnly,
      'bridge_transfer',
      () => {
        const prevMessages = stateRef.current.bridge.messages;
        const latestMsg = nextBridge.messages[0];
        const isNewAcceptedMessage =
          latestMsg &&
          !prevMessages.some((m) => m.id === latestMsg.id) &&
          latestMsg.stage !== 'REJECTED';

        setState((prev) => ({
          ...prev,
          updatedAt: new Date().toISOString(),
          bridge: nextBridge,
        }));

        if (isNewAcceptedMessage) {
          const usdMicro =
            (toBigIntSafe(latestMsg.amountPiMicro) * PEG_USD_MICRO) / MICRO_SCALE;
          if (usdMicro > 0n) {
            const isLock = latestMsg.direction === 'lock_and_mint';
            appendLedgerAsync({
              type: isLock ? 'bridge_lock' : 'bridge_release',
              memo: `${isLock ? 'Bridge lock-and-mint' : 'Bridge burn-and-release'} ${latestMsg.nonce} (${latestMsg.sourceLane} -> ${latestMsg.destLane})`,
              lines: isLock
                ? [
                    {
                      account: `Assets:BridgeEscrow:${latestMsg.sourceLane}`,
                      debitMicro: usdMicro.toString(),
                      creditMicro: '0',
                    },
                    {
                      account: `Liabilities:BridgeWrapped:${latestMsg.destLane}`,
                      debitMicro: '0',
                      creditMicro: usdMicro.toString(),
                    },
                  ]
                : [
                    {
                      account: `Liabilities:BridgeWrapped:${latestMsg.sourceLane}`,
                      debitMicro: usdMicro.toString(),
                      creditMicro: '0',
                    },
                    {
                      account: `Assets:BridgeEscrow:${latestMsg.destLane}`,
                      debitMicro: '0',
                      creditMicro: usdMicro.toString(),
                    },
                  ],
            });
          }
        }
      },
      recordBlockedEvent,
    );
  };

  const handlePostLedgerEntry = async (input: {
    type: LedgerEntryType;
    memo: string;
    lines: LedgerLine[];
  }): Promise<boolean> => {
    const allowed = runGuardedMutation(
      auditorReadOnly,
      'ledger_post',
      () => {
        appendLedgerAsync(input);
      },
      recordBlockedEvent,
    );
    return allowed;
  };

  const handleUpdatePolicy = (nextPolicy: PolicyRuleset): boolean => {
    return runGuardedMutation(
      auditorReadOnly,
      'policy_update',
      () => {
        setState((prev) => ({
          ...prev,
          updatedAt: new Date().toISOString(),
          policy: nextPolicy,
        }));
      },
      recordBlockedEvent,
    );
  };

  const handleUpdateDualValue = (nextScenario: DualValueScenario): boolean => {
    return runGuardedMutation(
      auditorReadOnly,
      'dual_value_update',
      () => {
        setState((prev) => ({
          ...prev,
          updatedAt: new Date().toISOString(),
          dualValue: nextScenario,
        }));
      },
      recordBlockedEvent,
    );
  };

  const handleSaveBenchmark = (entry: BenchmarkHistoryEntry): boolean => {
    return runGuardedMutation(
      auditorReadOnly,
      'benchmark_save',
      () => {
        setState((prev) => ({
          ...prev,
          updatedAt: new Date().toISOString(),
          benchmarkHistory: [entry, ...prev.benchmarkHistory].slice(0, 20),
        }));
      },
      recordBlockedEvent,
    );
  };

  const handleSaveChaosRun = (entry: ChaosHistoryEntry): boolean => {
    return runGuardedMutation(
      auditorReadOnly,
      'chaos_save',
      () => {
        setState((prev) => ({
          ...prev,
          updatedAt: new Date().toISOString(),
          chaosHistory: [entry, ...prev.chaosHistory].slice(0, 25),
        }));
      },
      recordBlockedEvent,
    );
  };

  const handleSaveEpochSeal = (seal: EpochSealBundleV9): boolean => {
    return runGuardedMutation(
      auditorReadOnly,
      'epoch_seal_save',
      () => {
        setState((prev) => ({
          ...prev,
          updatedAt: new Date().toISOString(),
          epochSeals: [...prev.epochSeals, seal],
        }));
      },
      recordBlockedEvent,
    );
  };

  const handleCommitClearingBatch = (params: {
    nextClearing: ClearingState;
    journalLines: LedgerLine[];
    batchId: string;
  }): boolean => {
    return runGuardedMutation(
      auditorReadOnly,
      'clearing_commit',
      () => {
        setState((prev) => ({
          ...prev,
          updatedAt: new Date().toISOString(),
          clearing: params.nextClearing,
        }));
        if (params.journalLines.length > 0) {
          appendLedgerAsync({
            type: 'reserve_rebalance',
            memo: `Simulated DvP clearing batch ${params.batchId} (SIM-NON-LIVE)`,
            lines: params.journalLines,
          });
        }
      },
      recordBlockedEvent,
    );
  };

  const handleSaveZkSnapshot = (meta: ZkProofSnapshotMeta): boolean => {
    return runGuardedMutation(
      auditorReadOnly,
      'zk_snapshot_save',
      () => {
        setState((prev) => ({
          ...prev,
          updatedAt: new Date().toISOString(),
          zkSnapshots: [meta, ...prev.zkSnapshots].slice(0, 25),
        }));
      },
      recordBlockedEvent,
    );
  };

  const handleSaveInvariantRun = (meta: InvariantRunMeta): boolean => {
    return runGuardedMutation(
      auditorReadOnly,
      'invariant_run_save',
      () => {
        setState((prev) => ({
          ...prev,
          updatedAt: new Date().toISOString(),
          invariantRuns: [meta, ...prev.invariantRuns].slice(0, 25),
        }));
      },
      recordBlockedEvent,
    );
  };

  const handleSaveQuoteLock = (lock: SimulatedQuoteLock): boolean => {
    return runGuardedMutation(
      auditorReadOnly,
      'routing_quote_save',
      () => {
        setState((prev) => ({
          ...prev,
          updatedAt: new Date().toISOString(),
          routing: {
            ...prev.routing,
            quoteLocks: [lock, ...prev.routing.quoteLocks].slice(0, 25),
          },
        }));
      },
      recordBlockedEvent,
    );
  };

  const handleSaveFxOverrides = (nextRates: FxRateOverrides): boolean => {
    return runGuardedMutation(
      auditorReadOnly,
      'fx_override_update',
      () => {
        setState((prev) => ({
          ...prev,
          updatedAt: new Date().toISOString(),
          routing: {
            ...prev.routing,
            fxRatesPerUsdMicro: nextRates,
          },
        }));
      },
      recordBlockedEvent,
    );
  };

  const handleConfirmReset = () => {
    const allowed = runGuardedMutation(
      auditorReadOnly,
      'state_reset',
      () => {
        const clean = resetPersistedState();
        setState(clean);
        setStorageWarning(null);
        setBackupJson(null);
        setShowMigrationBanner(false);
        setResetOpen(false);
      },
      recordBlockedEvent,
    );
    if (!allowed) {
      setResetOpen(false);
    }
  };

  const handleDownloadBackup = () => {
    if (!backupJson) return;
    triggerJsonDownload('pistable-web-backup-v12.json', backupJson);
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
              onClick={handleToggleAuditorMode}
              aria-pressed={auditorReadOnly}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                auditorReadOnly
                  ? 'border-warning/50 bg-warning-soft text-warning'
                  : 'border-line bg-surface text-ink-muted hover:bg-surface-subtle hover:text-ink'
              }`}
            >
              {auditorReadOnly ? (
                <Lock className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Unlock className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span className="hidden md:inline">
                {auditorReadOnly
                  ? t(locale, 'auditorModeActive')
                  : t(locale, 'auditorModeLabel')}
              </span>
              <span className="md:hidden">Auditor</span>
            </button>

            <button
              type="button"
              onClick={() => {
                const nextCurrency: DisplayCurrency =
                  currency === 'USD' ? 'IDR' : 'USD';
                if (auditorReadOnly) {
                  setAuditorCurrencyOverride(nextCurrency);
                } else {
                  handleSaveSettings({
                    ...state.settings,
                    currency: nextCurrency,
                  });
                }
              }}
              className="rounded-lg border border-line px-3 py-1.5 font-mono text-xs font-semibold text-ink hover:bg-surface-subtle whitespace-nowrap shrink-0"
            >
              {currency}
            </button>
            <button
              type="button"
              onClick={() => {
                const nextLocale: Locale = locale === 'en' ? 'id' : 'en';
                if (auditorReadOnly) {
                  setAuditorLocaleOverride(nextLocale);
                } else {
                  handleSaveSettings({
                    ...state.settings,
                    locale: nextLocale,
                  });
                }
              }}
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

          {blockedEvents.length > 0 && (
            <div className="flex flex-col gap-2 rounded-lg border border-warning/40 bg-warning-soft px-4 py-3 text-xs text-ink sm:flex-row sm:items-start sm:justify-between">
              <div className="space-y-1">
                <p className="flex items-center gap-1.5 font-semibold text-warning">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  Auditor Read-Only Diagnostic ({blockedEvents.length} blocked)
                </p>
                <p className="text-ink-muted">
                  Latest: <span className="font-mono font-semibold">{blockedEvents[0].action}</span> —{' '}
                  {blockedEvents[0].reason} Exports, Merkle verification, and hash-chain audits remain available.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBlockedEvents([])}
                className="shrink-0 rounded border border-line bg-surface px-2.5 py-1 font-medium text-ink-muted hover:text-ink whitespace-nowrap"
              >
                Dismiss
              </button>
            </div>
          )}

          {showMigrationBanner && backupJson && (
            <div className="flex flex-col gap-2 rounded-lg border border-accent/25 bg-accent-soft px-4 py-3 text-xs text-ink sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="font-semibold text-ink">
                  {t(locale, 'migratedV13Title')}
                </p>
                <p className="text-ink-muted">
                  {t(locale, 'migratedV13Body')}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={handleDownloadBackup}
                  className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-3 py-1.5 font-semibold text-ink hover:bg-surface-subtle whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  {t(locale, 'downloadBackupV12')}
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
            <OverviewModule state={effectiveState} onNavigate={handleNavigate} />
          )}
          {activeModule === 'simulator' && (
            <PegSimulatorModule
              state={effectiveState}
              onApplySimulation={handleApplySimulation}
            />
          )}
          {activeModule === 'dual' && (
            <DualValueSimulator
              state={effectiveState}
              auditorReadOnly={auditorReadOnly}
              onUpdateScenario={handleUpdateDualValue}
            />
          )}
          {activeModule === 'stress' && <StressMatrix state={effectiveState} />}
          {activeModule === 'bridge' && (
            <BridgeSimulator
              locale={locale}
              bridge={state.bridge}
              onUpdateBridge={handleUpdateBridge}
            />
          )}
          {activeModule === 'reserves' && (
            <ReserveConsoleModule
              state={effectiveState}
              onAddReserve={handleAddReserve}
              onRemoveReserve={handleRemoveReserve}
              onUpdateLimit={handleUpdateLimit}
            />
          )}
          {activeModule === 'por' && <ReserveProofVerifier state={effectiveState} />}
          {activeModule === 'ledger' && (
            <ReconciliationLedger
              state={effectiveState}
              entries={activeLedgerEntries}
              auditorReadOnly={auditorReadOnly}
              onPostEntry={handlePostLedgerEntry}
            />
          )}
          {activeModule === 'replay' && (
            <StateReplayVerifier
              state={effectiveState}
              ledgerEntries={activeLedgerEntries}
              auditorReadOnly={auditorReadOnly}
            />
          )}
          {activeModule === 'policy' && (
            <PolicyEngine
              state={effectiveState}
              simulationMode={!isLiveConnected || rpcConfig.simulationModeEnv}
              aiDirectSigning={AI_DIRECT_SIGNING}
              auditorReadOnly={auditorReadOnly}
              onUpdatePolicy={handleUpdatePolicy}
            />
          )}
          {activeModule === 'schemas' && (
            <SchemaValidatorConsole
              state={effectiveState}
              ledgerEntries={activeLedgerEntries}
              auditorReadOnly={auditorReadOnly}
            />
          )}
          {activeModule === 'benchmarks' && (
            <BenchmarkSuite
              state={effectiveState}
              ledgerEntries={activeLedgerEntries}
              auditorReadOnly={auditorReadOnly}
              onSaveBenchmark={handleSaveBenchmark}
            />
          )}
          {activeModule === 'chaos' && (
            <ChaosFaultLab
              state={effectiveState}
              ledgerEntries={activeLedgerEntries}
              auditorReadOnly={auditorReadOnly}
              onSaveChaosRun={handleSaveChaosRun}
            />
          )}
          {activeModule === 'epochs' && (
            <EpochAuditSeal
              state={effectiveState}
              ledgerEntries={activeLedgerEntries}
              rpcConfig={rpcConfig}
              simulationMode={!isLiveConnected || rpcConfig.simulationModeEnv}
              aiDirectSigning={AI_DIRECT_SIGNING}
              auditorReadOnly={auditorReadOnly}
              onSaveEpochSeal={handleSaveEpochSeal}
            />
          )}
          {activeModule === 'clearing' && (
            <InstitutionalClearingHub
              state={effectiveState}
              auditorReadOnly={auditorReadOnly}
              onCommitClearingBatch={handleCommitClearingBatch}
            />
          )}
          {activeModule === 'zksolvency' && (
            <ZkSolvencyStudio
              state={effectiveState}
              auditorReadOnly={auditorReadOnly}
              onSaveZkSnapshot={handleSaveZkSnapshot}
            />
          )}
          {activeModule === 'pqenvelope' && (
            <QuantumEnvelopeConsole
              state={effectiveState}
              auditorReadOnly={auditorReadOnly}
            />
          )}
          {activeModule === 'prover' && (
            <InvariantProverStudio
              state={effectiveState}
              auditorReadOnly={auditorReadOnly}
              onSaveInvariantRun={handleSaveInvariantRun}
            />
          )}
          {activeModule === 'airgapdiff' && (
            <AirGapDiffConsole
              state={effectiveState}
              auditorReadOnly={auditorReadOnly}
            />
          )}
          {activeModule === 'routing' && (
            <GlobalLiquidityRouter
              state={effectiveState}
              auditorReadOnly={auditorReadOnly}
              onSaveQuoteLock={handleSaveQuoteLock}
              onSaveFxOverrides={handleSaveFxOverrides}
            />
          )}
          {activeModule === 'jurisdictions' && (
            <JurisdictionRuleMatrix
              state={effectiveState}
              auditorReadOnly={auditorReadOnly}
            />
          )}
          {activeModule === 'readiness' && (
            <ReadinessGate
              state={effectiveState}
              ledgerEntries={activeLedgerEntries}
              rpcConfig={rpcConfig}
              auditorReadOnly={auditorReadOnly}
            />
          )}
          {activeModule === 'release' && (
            <ReleaseBundleVerifier
              state={effectiveState}
              ledgerEntries={activeLedgerEntries}
              rpcConfig={rpcConfig}
              auditorReadOnly={auditorReadOnly}
            />
          )}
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
              state={effectiveState}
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
            <span>PiStable Web Console V13.0 · KOSASIH/pi-stable-revoluter-core</span>
            <span className="font-mono">
              Storage: pistable_web_v13 · Schema v{state.schemaVersion}
            </span>
          </div>
        </footer>
      </div>

      {settingsOpen && (
        <SettingsModal
          settings={effectiveState.settings}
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
