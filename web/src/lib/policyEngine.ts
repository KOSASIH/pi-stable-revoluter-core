import type { ProtocolState } from '../types/protocol';
import {
  MICRO_SCALE,
  computeCollateralRatioBps,
  computeLiabilityUsdMicro,
  computeTotalReserveUsdMicro,
  toBigIntSafe,
} from './microMath';
import { canonicalizeForJson, computeSha256Hex } from './snapshot';

export interface PolicyRuleset {
  format: 'pistable-policy/6.0';
  /** Maximum share of any single reserve asset in basis points (default 4000 = 40.00%) */
  maxSingleAssetConcentrationBps: number;
  /** Minimum total collateralization ratio in basis points as BigInt string (default "10500" = 105.00%) */
  minCollateralRatioBps: string;
  /** Maximum cumulative bridge outflow per lane per epoch in micro-Pi (BigInt string) */
  maxBridgeOutflowPerLanePiMicro: string;
  /** Minimum governance quorum threshold in basis points (default 2000 = 20.00%) */
  minGovernanceQuorumBps: number;
  /** Minimum governance timelock window in seconds (default 7200 = 2h) */
  minTimelockSeconds: number;
  /** Enforce SIMULATION / SANDBOX while AI_DIRECT_SIGNING === false */
  requireSandboxWhenSigningDisabled: boolean;
}

export interface PolicyRuleResult {
  id:
    | 'reserve_concentration_ceiling'
    | 'min_collateralization_floor'
    | 'bridge_outflow_cap'
    | 'governance_quorum_floor'
    | 'governance_timelock_floor'
    | 'sandbox_enforcement';
  order: number;
  title: string;
  status: 'PASS' | 'FAIL';
  observed: string;
  threshold: string;
  detail: string;
}

export interface PolicyEvaluationReport {
  overallStatus: 'PASS' | 'FAIL';
  passedCount: number;
  failedCount: number;
  rules: PolicyRuleResult[];
  evaluatedAt: string;
}

export interface PolicyReportBundleV6 {
  format: 'pistable-policy-report/6.0';
  aiDirectSigning: false;
  policy: PolicyRuleset;
  evaluation: PolicyEvaluationReport;
  reportDigest: string;
}

export function createDefaultPolicyRuleset(): PolicyRuleset {
  return {
    format: 'pistable-policy/6.0',
    maxSingleAssetConcentrationBps: 4_000,
    minCollateralRatioBps: '10500',
    maxBridgeOutflowPerLanePiMicro: (500n * MICRO_SCALE).toString(),
    minGovernanceQuorumBps: 2_000,
    minTimelockSeconds: 7_200, // 2 hours
    requireSandboxWhenSigningDisabled: true,
  };
}

export function isValidPolicyRuleset(raw: unknown): raw is PolicyRuleset {
  if (!raw || typeof raw !== 'object') return false;
  const p = raw as Record<string, unknown>;
  return (
    p.format === 'pistable-policy/6.0' &&
    typeof p.maxSingleAssetConcentrationBps === 'number' &&
    Number.isFinite(p.maxSingleAssetConcentrationBps) &&
    p.maxSingleAssetConcentrationBps > 0 &&
    p.maxSingleAssetConcentrationBps <= 10_000 &&
    typeof p.minCollateralRatioBps === 'string' &&
    /^\d+$/.test(p.minCollateralRatioBps.trim()) &&
    typeof p.maxBridgeOutflowPerLanePiMicro === 'string' &&
    /^\d+$/.test(p.maxBridgeOutflowPerLanePiMicro.trim()) &&
    typeof p.minGovernanceQuorumBps === 'number' &&
    Number.isFinite(p.minGovernanceQuorumBps) &&
    p.minGovernanceQuorumBps > 0 &&
    p.minGovernanceQuorumBps <= 10_000 &&
    typeof p.minTimelockSeconds === 'number' &&
    Number.isFinite(p.minTimelockSeconds) &&
    p.minTimelockSeconds >= 0 &&
    typeof p.requireSandboxWhenSigningDisabled === 'boolean'
  );
}

/**
 * Pure declarative Policy-as-Code evaluator (no eval, no Function, no dynamic code execution).
 * Safe to invoke in Auditor Read-Only mode.
 */
export function evaluatePolicyRuleset(input: {
  policy: PolicyRuleset;
  state: ProtocolState;
  simulationMode: boolean;
  aiDirectSigning: boolean;
  evaluatedAt?: string;
}): PolicyEvaluationReport {
  const { policy, state, simulationMode, aiDirectSigning } = input;
  const evaluatedAt = input.evaluatedAt ?? new Date().toISOString();
  const rules: PolicyRuleResult[] = [];

  // 1. Single-asset reserve concentration ceiling
  const totalReserveMicro = computeTotalReserveUsdMicro(state.reserves);
  let maxShareBps = 0n;
  let maxAssetSymbol = 'NONE';
  if (totalReserveMicro > 0n) {
    for (const asset of state.reserves) {
      const val = toBigIntSafe(asset.valueUsdMicro);
      const shareBps = (val * 10_000n) / totalReserveMicro;
      if (shareBps > maxShareBps) {
        maxShareBps = shareBps;
        maxAssetSymbol = asset.symbol;
      }
    }
  }
  const concentrationCap = BigInt(Math.round(policy.maxSingleAssetConcentrationBps));
  const concentrationOk = maxShareBps <= concentrationCap;
  rules.push({
    id: 'reserve_concentration_ceiling',
    order: 1,
    title: 'Single-asset reserve concentration ceiling',
    status: concentrationOk ? 'PASS' : 'FAIL',
    observed: `${maxAssetSymbol}=${maxShareBps.toString()}n bps`,
    threshold: `<= ${concentrationCap.toString()}n bps`,
    detail: concentrationOk
      ? `Highest single-asset share (${maxAssetSymbol}) stays within concentration ceiling.`
      : `${maxAssetSymbol} share (${maxShareBps.toString()}n bps) breaches ceiling (${concentrationCap.toString()}n bps).`,
  });

  // 2. Minimum collateralization floor
  const supplyMicro = toBigIntSafe(state.circulatingSupplyPiMicro);
  const liabilityUsdMicro = computeLiabilityUsdMicro(supplyMicro);
  const ratioBps = computeCollateralRatioBps(totalReserveMicro, liabilityUsdMicro);
  const floorBps = toBigIntSafe(policy.minCollateralRatioBps, 10_500n);
  const collateralOk = ratioBps >= floorBps;
  rules.push({
    id: 'min_collateralization_floor',
    order: 2,
    title: 'Minimum collateralization floor',
    status: collateralOk ? 'PASS' : 'FAIL',
    observed: `${ratioBps.toString()}n bps`,
    threshold: `>= ${floorBps.toString()}n bps`,
    detail: collateralOk
      ? 'Reserve basket collateralization meets or exceeds policy floor.'
      : `Collateralization ratio (${ratioBps.toString()}n bps) fell below policy floor (${floorBps.toString()}n bps).`,
  });

  // 3. Per-lane cross-chain outflow cap per epoch
  const maxOutflowCap = toBigIntSafe(policy.maxBridgeOutflowPerLanePiMicro, 500n * MICRO_SCALE);
  const laneEntries = Object.entries(state.bridge.laneOutflowPiMicro);
  let highestOutflow = 0n;
  let highestLane = 'NONE';
  const breachedLanes: string[] = [];
  for (const [laneId, outflowStr] of laneEntries) {
    const val = toBigIntSafe(outflowStr);
    if (val > highestOutflow) {
      highestOutflow = val;
      highestLane = laneId;
    }
    if (val > maxOutflowCap) {
      breachedLanes.push(`${laneId}:${val.toString()}n`);
    }
  }
  const outflowOk = breachedLanes.length === 0;
  rules.push({
    id: 'bridge_outflow_cap',
    order: 3,
    title: 'Per-lane cross-chain outflow cap',
    status: outflowOk ? 'PASS' : 'FAIL',
    observed: `${highestLane}=${highestOutflow.toString()}n micro-Pi`,
    threshold: `<= ${maxOutflowCap.toString()}n micro-Pi`,
    detail: outflowOk
      ? 'All bridge sandbox lanes remain within the epoch outflow cap.'
      : `Outflow cap exceeded on lane(s): ${breachedLanes.join(', ')}.`,
  });

  // 4. Governance quorum floor
  const quorumOk = state.settings.quorumBps >= policy.minGovernanceQuorumBps;
  rules.push({
    id: 'governance_quorum_floor',
    order: 4,
    title: 'Governance quorum floor',
    status: quorumOk ? 'PASS' : 'FAIL',
    observed: `${state.settings.quorumBps} bps`,
    threshold: `>= ${policy.minGovernanceQuorumBps} bps`,
    detail: quorumOk
      ? 'Configured quorum threshold satisfies minimum governance policy.'
      : `Active quorum (${state.settings.quorumBps} bps) is below required floor (${policy.minGovernanceQuorumBps} bps).`,
  });

  // 5. Governance timelock floor across Active / Pending proposals
  const activeOrPending = state.proposals.filter(
    (p) => p.status === 'Active' || p.status === 'Pending',
  );
  let minObservedTimelockSec = policy.minTimelockSeconds;
  if (activeOrPending.length > 0) {
    minObservedTimelockSec = Math.min(
      ...activeOrPending.map((p) =>
        Math.max(0, Math.floor((p.timelockEndsAt - p.votingEndsAt) / 1000)),
      ),
    );
  }
  const timelockOk = minObservedTimelockSec >= policy.minTimelockSeconds;
  rules.push({
    id: 'governance_timelock_floor',
    order: 5,
    title: 'Governance timelock floor',
    status: timelockOk ? 'PASS' : 'FAIL',
    observed: `${minObservedTimelockSec}s`,
    threshold: `>= ${policy.minTimelockSeconds}s`,
    detail:
      activeOrPending.length === 0
        ? 'No active or pending proposals; floor invariant satisfied.'
        : timelockOk
          ? 'All active and pending proposals enforce the minimum timelock delay.'
          : `At least one proposal timelock (${minObservedTimelockSec}s) is below floor (${policy.minTimelockSeconds}s).`,
  });

  // 6. Mandatory SIMULATION / SANDBOX enforcement while AI_DIRECT_SIGNING === false
  const sandboxOk =
    !policy.requireSandboxWhenSigningDisabled ||
    aiDirectSigning === true ||
    simulationMode === true;
  rules.push({
    id: 'sandbox_enforcement',
    order: 6,
    title: 'Mandatory sandbox while signing disabled',
    status: sandboxOk ? 'PASS' : 'FAIL',
    observed: `simulationMode=${String(simulationMode)} aiDirectSigning=${String(aiDirectSigning)}`,
    threshold: policy.requireSandboxWhenSigningDisabled
      ? 'simulationMode=true when aiDirectSigning=false'
      : 'optional',
    detail: sandboxOk
      ? 'Sandbox isolation invariant satisfied for current signing posture.'
      : 'Policy requires SIMULATION / SANDBOX mode to remain active while AI_DIRECT_SIGNING === false.',
  });

  const passedCount = rules.filter((r) => r.status === 'PASS').length;
  const failedCount = rules.length - passedCount;
  return {
    overallStatus: failedCount === 0 ? 'PASS' : 'FAIL',
    passedCount,
    failedCount,
    rules,
    evaluatedAt,
  };
}

export async function exportPolicyReportV6(input: {
  policy: PolicyRuleset;
  state: ProtocolState;
  simulationMode: boolean;
  aiDirectSigning: boolean;
  evaluatedAt?: string;
}): Promise<PolicyReportBundleV6> {
  const evaluation = evaluatePolicyRuleset(input);
  const body = {
    format: 'pistable-policy-report/6.0' as const,
    aiDirectSigning: false as const,
    policy: input.policy,
    evaluation,
  };
  const reportDigest = await computeSha256Hex(
    JSON.stringify(canonicalizeForJson(body)),
  );
  return {
    ...body,
    reportDigest,
  };
}

export async function verifyPolicyReportV6(
  raw: unknown,
): Promise<{ valid: boolean; reason: string; overallStatus: 'PASS' | 'FAIL' | null }> {
  if (!raw || typeof raw !== 'object') {
    return { valid: false, reason: 'Invalid JSON object.', overallStatus: null };
  }
  const bundle = raw as Partial<PolicyReportBundleV6>;
  if (bundle.format !== 'pistable-policy-report/6.0') {
    return {
      valid: false,
      reason: `Unsupported format "${String(bundle.format)}" (expected "pistable-policy-report/6.0").`,
      overallStatus: null,
    };
  }
  if (!bundle.policy || !bundle.evaluation || typeof bundle.reportDigest !== 'string') {
    return {
      valid: false,
      reason: 'Missing required policy report fields.',
      overallStatus: null,
    };
  }
  const body = {
    format: bundle.format,
    aiDirectSigning: false as const,
    policy: bundle.policy,
    evaluation: bundle.evaluation,
  };
  const recomputed = await computeSha256Hex(
    JSON.stringify(canonicalizeForJson(body)),
  );
  if (recomputed !== bundle.reportDigest) {
    return {
      valid: false,
      reason: 'Policy report SHA-256 digest mismatch.',
      overallStatus: bundle.evaluation.overallStatus ?? null,
    };
  }
  return {
    valid: true,
    reason: `Canonical SHA-256 digest verified (overall: ${bundle.evaluation.overallStatus}).`,
    overallStatus: bundle.evaluation.overallStatus,
  };
}
