export type MutatingActionType =
  | 'peg_shock'
  | 'reserve_add'
  | 'reserve_remove'
  | 'reserve_update_limit'
  | 'bridge_transfer'
  | 'governance_create'
  | 'governance_vote'
  | 'governance_execute'
  | 'governance_cancel'
  | 'ledger_post'
  | 'state_import'
  | 'state_reset'
  | 'settings_update'
  | 'policy_update'
  | 'readiness_save'
  | 'dual_value_update'
  | 'benchmark_save'
  | 'chaos_save'
  | 'epoch_seal_save'
  | 'clearing_commit'
  | 'zk_snapshot_save'
  | 'invariant_run_save'
  | 'routing_quote_save'
  | 'fx_override_update';

export interface BlockedMutationEvent {
  id: string;
  action: MutatingActionType;
  timestamp: string;
  reason: string;
}

export class AuditorReadOnlyError extends Error {
  public readonly action: MutatingActionType;

  constructor(action: MutatingActionType) {
    super(
      `Mutation blocked in Auditor Read-Only mode: action "${action}" is disallowed.`,
    );
    this.name = 'AuditorReadOnlyError';
    this.action = action;
  }
}

export function detectAuditorModeFromUrl(search?: string): boolean {
  const query =
    search ?? (typeof window !== 'undefined' ? window.location.search : '');
  if (!query) return false;
  try {
    const params = new URLSearchParams(query);
    return params.get('mode')?.toLowerCase() === 'auditor';
  } catch {
    return false;
  }
}

/**
 * Handler-level guard enforcing Auditor Read-Only mode inside every dispatch/action handler.
 * Throws AuditorReadOnlyError when readOnly is true and invokes optional diagnostic recorder.
 */
export function assertMutable(
  auditorReadOnly: boolean,
  action: MutatingActionType,
  onBlocked?: (event: BlockedMutationEvent) => void,
): void {
  if (!auditorReadOnly) return;
  const event: BlockedMutationEvent = {
    id: `blk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    action,
    timestamp: new Date().toISOString(),
    reason: `Blocked "${action}" — Auditor Read-Only mode is active.`,
  };
  onBlocked?.(event);
  throw new AuditorReadOnlyError(action);
}

/**
 * Wrap a mutating handler callback so it cannot execute while Auditor Read-Only is enabled.
 */
export function runGuardedMutation(
  auditorReadOnly: boolean,
  action: MutatingActionType,
  fn: () => void,
  onBlocked?: (event: BlockedMutationEvent) => void,
): boolean {
  try {
    assertMutable(auditorReadOnly, action, onBlocked);
    fn();
    return true;
  } catch (err) {
    if (err instanceof AuditorReadOnlyError) {
      return false;
    }
    throw err;
  }
}
