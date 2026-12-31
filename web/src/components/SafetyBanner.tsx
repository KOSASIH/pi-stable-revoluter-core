import { ShieldAlert, Radio } from 'lucide-react';
import { t } from '../lib/i18n';
import type { LiveRpcConfig, Locale } from '../types/protocol';

interface SafetyBannerProps {
  locale: Locale;
  rpcConfig: LiveRpcConfig;
  isLiveConnected: boolean;
}

export function SafetyBanner({
  locale,
  rpcConfig,
  isLiveConnected,
}: SafetyBannerProps) {
  const hasEnvRpc =
    Boolean(rpcConfig.rpcUrl) && Boolean(rpcConfig.contractAddress);
  const showLiveNotice = hasEnvRpc || isLiveConnected;

  return (
    <div
      role="status"
      aria-live="polite"
      className={`flex flex-col gap-1.5 rounded-lg border px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between ${
        showLiveNotice
          ? 'border-accent/25 bg-accent-soft text-ink'
          : 'border-warning/30 bg-warning-soft text-ink'
      }`}
    >
      <div className="flex items-start gap-2.5">
        {showLiveNotice ? (
          <Radio
            className="mt-0.5 h-4 w-4 shrink-0 text-accent"
            aria-hidden="true"
          />
        ) : (
          <ShieldAlert
            className="mt-0.5 h-4 w-4 shrink-0 text-warning"
            aria-hidden="true"
          />
        )}
        <div className="space-y-0.5">
          <p className="font-semibold leading-snug text-ink">
            {showLiveNotice
              ? t(locale, 'liveBannerTitle')
              : t(locale, 'simulationBannerTitle')}
            <span className="ml-2 font-mono text-xs font-medium text-ink-muted">
              AI_DIRECT_SIGNING = FALSE
            </span>
          </p>
          <p className="text-xs leading-relaxed text-ink-muted">
            {showLiveNotice
              ? t(locale, 'liveBannerBody')
              : t(locale, 'simulationBannerBody')}
          </p>
        </div>
      </div>
      <div className="shrink-0 pl-6 text-xs font-medium text-ink-muted sm:pl-4">
        {showLiveNotice
          ? t(locale, 'liveReadOnlyTag')
          : t(locale, 'simulatedTag')}
      </div>
    </div>
  );
}
