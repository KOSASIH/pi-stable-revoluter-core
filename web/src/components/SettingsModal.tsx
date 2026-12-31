import { useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import { parseIntegerToBigInt } from '../lib/microMath';
import { t } from '../lib/i18n';
import type {
  DisplayCurrency,
  Locale,
  SettingsState,
} from '../types/protocol';

interface SettingsModalProps {
  settings: SettingsState;
  onSave: (next: SettingsState) => void;
  onClose: () => void;
}

export function SettingsModal({
  settings,
  onSave,
  onClose,
}: SettingsModalProps) {
  const [locale, setLocale] = useState<Locale>(settings.locale);
  const [currency, setCurrency] = useState<DisplayCurrency>(settings.currency);
  const [fxInput, setFxInput] = useState(settings.usdToIdrRate);
  const [quorumPct, setQuorumPct] = useState(
    String(Math.round(settings.quorumBps / 100)),
  );
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleanedFx = fxInput.trim().replaceAll(',', '').replaceAll('.', '');
    if (!/^\d+$/.test(cleanedFx) || BigInt(cleanedFx) <= 0n) {
      setError('USD to IDR rate must be a positive integer.');
      return;
    }
    const q = Number(quorumPct);
    if (!Number.isFinite(q) || q < 1 || q > 100) {
      setError('Quorum must be between 1% and 100%.');
      return;
    }
    const rate = parseIntegerToBigInt(cleanedFx, 16_000n);
    onSave({
      ...settings,
      locale,
      currency,
      usdToIdrRate: rate.toString(),
      quorumBps: Math.round(q * 100),
    });
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-heading"
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md rounded-lg border border-line bg-surface p-6"
      >
        <div className="flex items-center justify-between border-b border-line pb-3">
          <h2 id="settings-heading" className="text-base font-semibold text-ink">
            {t(locale, 'settingsTitle')}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t(locale, 'close')}
            className="rounded p-1 text-ink-subtle hover:bg-surface-subtle hover:text-ink"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-4 space-y-4">
          <div>
            <p className="text-xs font-medium text-ink-muted">
              {t(locale, 'languageLabel')}
            </p>
            <div className="mt-1.5 grid grid-cols-2 gap-1 rounded-lg bg-surface-subtle p-1">
              {(['en', 'id'] as const).map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => setLocale(code)}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                    locale === code
                      ? 'bg-surface text-ink shadow-sm'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  {code === 'en' ? 'English (EN)' : 'Indonesia (ID)'}
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="text-xs font-medium text-ink-muted">
              {t(locale, 'currencyLabel')}
            </p>
            <div className="mt-1.5 grid grid-cols-2 gap-1 rounded-lg bg-surface-subtle p-1">
              {(['USD', 'IDR'] as const).map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => setCurrency(code)}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                    currency === code
                      ? 'bg-surface text-ink shadow-sm'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  {code}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label
              htmlFor="fx-rate-input"
              className="block text-xs font-medium text-ink-muted"
            >
              {t(locale, 'fxRateLabel')} (integer IDR per 1 USD)
            </label>
            <input
              id="fx-rate-input"
              type="text"
              inputMode="numeric"
              value={fxInput}
              onChange={(e) => setFxInput(e.target.value)}
              className="mt-1 w-full rounded-lg border border-line px-3 py-2 font-mono text-sm tabular-nums text-ink"
            />
          </div>

          <div>
            <label
              htmlFor="quorum-input"
              className="block text-xs font-medium text-ink-muted"
            >
              {t(locale, 'quorumLabel')} (%)
            </label>
            <input
              id="quorum-input"
              type="number"
              min={1}
              max={100}
              value={quorumPct}
              onChange={(e) => setQuorumPct(e.target.value)}
              className="mt-1 w-full rounded-lg border border-line px-3 py-2 font-mono text-sm tabular-nums text-ink"
            />
          </div>

          {error && <p className="text-xs text-critical">{error}</p>}
        </div>

        <div className="mt-6 flex items-center justify-end gap-2 border-t border-line pt-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-line px-4 py-2 text-xs font-semibold text-ink hover:bg-surface-subtle"
          >
            {t(locale, 'close')}
          </button>
          <button
            type="submit"
            className="rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-white hover:bg-accent-hover"
          >
            {t(locale, 'saveSettings')}
          </button>
        </div>
      </form>
    </div>
  );
}
