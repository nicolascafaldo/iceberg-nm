import { useState } from 'react';
import { RotateCcw, SlidersHorizontal, X } from 'lucide-react';
import type { AppUsageEntry, DataLimitConfig } from '../../types/network';
import { SegmentedControl } from '../ui/Primitives';
import { formatBytesFromMb } from '../../utils/macUtils';

interface DataUsageViewProps {
  usage: AppUsageEntry[];
  dataLimit: DataLimitConfig;
  onUpdateLimit: (limit: DataLimitConfig) => void;
  onResetUsage: () => void;
}

type InterfaceScope = 'all' | 'wifi' | 'ethernet';

export function DataUsageView({
  usage,
  dataLimit,
  onUpdateLimit,
  onResetUsage,
}: DataUsageViewProps) {
  const [scope, setScope] = useState<InterfaceScope>('all');
  const [showLimitModal, setShowLimitModal] = useState(false);
  const [limitGbInput, setLimitGbInput] = useState(String(dataLimit.limitGb));
  const [resetDayInput, setResetDayInput] = useState(String(dataLimit.resetDay));
  const [limitTypeInput, setLimitTypeInput] = useState<'monthly' | 'one-time'>(dataLimit.limitType);

  const rows = usage
    .map((u) => {
      const dl =
        scope === 'wifi'
          ? u.wifiDownloadMb
          : scope === 'ethernet'
          ? u.ethDownloadMb
          : u.wifiDownloadMb + u.ethDownloadMb;
      const ul =
        scope === 'wifi'
          ? u.wifiUploadMb
          : scope === 'ethernet'
          ? u.ethUploadMb
          : u.wifiUploadMb + u.ethUploadMb;
      return { ...u, dl, ul, total: dl + ul };
    })
    .sort((a, b) => b.total - a.total);

  const totalMb = rows.reduce((sum, r) => sum + r.total, 0);
  const totalGb = totalMb / 1024;
  const maxRowMb = Math.max(1, rows[0]?.total ?? 1);
  const limitPercent = dataLimit.enabled
    ? Math.min(100, (totalGb / Math.max(1, dataLimit.limitGb)) * 100)
    : 0;

  const saveLimit = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdateLimit({
      ...dataLimit,
      enabled: true,
      limitGb: Math.max(1, Number(limitGbInput) || 100),
      resetDay: Math.max(1, Math.min(28, Number(resetDayInput) || 1)),
      limitType: limitTypeInput,
    });
    setShowLimitModal(false);
  };

  return (
    <div className="space-y-6">
      {/* Header Controls & Data Cap Progress */}
      <section className="rounded-xl border border-[#E2E5EC] bg-white p-6 dark:border-[#262B36] dark:bg-[#1A1E28]">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold text-[#14171F] dark:text-[#F4F6FA]">
              30-Day Data Usage
            </h2>
            <p className="mt-0.5 text-xs text-[#616977] dark:text-[#8E97A6]">
              Per-process accounting via Linux 7.3.1 eBPF cgroup socket counters
            </p>
          </div>
          <SegmentedControl<InterfaceScope>
            value={scope}
            onChange={setScope}
            options={[
              { value: 'all', label: 'All Interfaces' },
              { value: 'wifi', label: 'Wi-Fi (wlp0s20f3)' },
              { value: 'ethernet', label: 'Ethernet (enp4s0)' },
            ]}
          />
        </div>

        <div className="mt-5 flex flex-col gap-4 border-t border-[#EBEEF3] pt-5 sm:flex-row sm:items-end sm:justify-between dark:border-[#262B36]">
          <div>
            <div className="text-xs text-[#616977] dark:text-[#8E97A6]">Total Consumed</div>
            <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#14171F] dark:text-[#F4F6FA]">
              {formatBytesFromMb(totalMb)}
            </div>
            {dataLimit.enabled ? (
              <div className="mt-1 text-xs text-[#616977] dark:text-[#8E97A6]">
                {dataLimit.limitType === 'monthly' ? 'Monthly cap' : 'One-time cap'}:{' '}
                <span className="font-mono font-medium tabular-nums text-[#14171F] dark:text-[#EEF0F4]">
                  {dataLimit.limitGb} GB
                </span>{' '}
                · Resets day {dataLimit.resetDay} · {limitPercent.toFixed(1)}% used
              </div>
            ) : (
              <div className="mt-1 text-xs text-[#616977] dark:text-[#8E97A6]">
                No data limit configured
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowLimitModal(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4D9E3] bg-white px-3.5 py-2 text-xs font-medium text-[#14171F] hover:bg-[#F3F5F8] dark:border-[#323846] dark:bg-[#222733] dark:text-[#EEF0F4] whitespace-nowrap"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              {dataLimit.enabled ? 'Edit Limit' : 'Enter Limit'}
            </button>
            {dataLimit.enabled && (
              <button
                type="button"
                onClick={() => onUpdateLimit({ ...dataLimit, enabled: false })}
                className="rounded-lg border border-[#D4D9E3] px-3 py-2 text-xs font-medium text-[#616977] hover:bg-[#F3F5F8] dark:border-[#323846] dark:text-[#9AA3B2] whitespace-nowrap"
              >
                Remove Limit
              </button>
            )}
            <button
              type="button"
              onClick={onResetUsage}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4D9E3] px-3 py-2 text-xs font-medium text-[#14171F] hover:bg-[#F3F5F8] dark:border-[#323846] dark:text-[#EEF0F4] whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset Stats
            </button>
          </div>
        </div>

        {dataLimit.enabled && (
          <div className="mt-4">
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#EBEEF3] dark:bg-[#262B36]">
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  limitPercent >= 90
                    ? 'bg-[#DC2626]'
                    : limitPercent >= dataLimit.warnAtPercent
                    ? 'bg-[#D97706]'
                    : 'bg-[#3584E4]'
                }`}
                style={{ width: `${limitPercent}%` }}
              />
            </div>
          </div>
        )}
      </section>

      {/* Application Breakdown Table */}
      <section className="overflow-hidden rounded-xl border border-[#E2E5EC] bg-white dark:border-[#262B36] dark:bg-[#1A1E28]">
        <div className="border-b border-[#EBEEF3] px-5 py-3 dark:border-[#262B36]">
          <h3 className="text-sm font-semibold text-[#14171F] dark:text-[#F4F6FA]">
            Usage by Application
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#EBEEF3] text-[#616977] dark:border-[#262B36] dark:text-[#8E97A6]">
                <th className="px-5 py-2.5 font-medium">Application</th>
                <th className="px-4 py-2.5 font-medium">Share</th>
                <th className="px-4 py-2.5 text-right font-medium">Download</th>
                <th className="px-4 py-2.5 text-right font-medium">Upload</th>
                <th className="px-5 py-2.5 text-right font-medium">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EBEEF3] dark:divide-[#262B36]">
              {rows.map((row) => (
                <tr key={row.id}>
                  <td className="px-5 py-3.5">
                    <div className="font-medium text-[#14171F] dark:text-[#EEF0F4]">
                      {row.appName}
                    </div>
                    <div className="font-mono text-[11px] text-[#7A8291]">{row.binary}</div>
                  </td>
                  <td className="w-40 px-4 py-3.5">
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#EBEEF3] dark:bg-[#262B36]">
                      <div
                        className="h-full rounded-full bg-[#3584E4]"
                        style={{ width: `${(row.total / maxRowMb) * 100}%` }}
                      />
                    </div>
                  </td>
                  <td className="px-4 py-3.5 text-right font-mono tabular-nums text-[#3C4351] dark:text-[#CBD2DE]">
                    {formatBytesFromMb(row.dl)}
                  </td>
                  <td className="px-4 py-3.5 text-right font-mono tabular-nums text-[#616977] dark:text-[#8E97A6]">
                    {formatBytesFromMb(row.ul)}
                  </td>
                  <td className="px-5 py-3.5 text-right font-mono font-semibold tabular-nums text-[#14171F] dark:text-[#F4F6FA]">
                    {formatBytesFromMb(row.total)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Edit Data Limit Modal */}
      {showLimitModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]">
          <form
            onSubmit={saveLimit}
            className="w-full max-w-sm rounded-xl border border-[#DCE0E8] bg-white p-6 shadow-xl dark:border-[#2A303D] dark:bg-[#1A1E28]"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-[#14171F] dark:text-[#F4F6FA]">
                Set Data Limit
              </h3>
              <button
                type="button"
                onClick={() => setShowLimitModal(false)}
                className="text-[#7A8291] hover:text-[#14171F] dark:hover:text-white"
              >
                <X className="h-4.5 w-4.5" />
              </button>
            </div>
            <div className="mt-4 space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-[#5A6270] dark:text-[#9AA3B2]">
                  Limit Type
                </label>
                <select
                  value={limitTypeInput}
                  onChange={(e) => setLimitTypeInput(e.target.value as 'monthly' | 'one-time')}
                  className="mt-1 w-full rounded-lg border border-[#D4D9E3] bg-white px-3 py-2 text-sm text-[#14171F] dark:border-[#323846] dark:bg-[#14171F] dark:text-[#EEF0F4]"
                >
                  <option value="monthly">Monthly Recurring</option>
                  <option value="one-time">One-Time Cap</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#5A6270] dark:text-[#9AA3B2]">
                    Data Limit (GB)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={10000}
                    value={limitGbInput}
                    onChange={(e) => setLimitGbInput(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#D4D9E3] bg-white px-3 py-2 font-mono text-sm tabular-nums text-[#14171F] dark:border-[#323846] dark:bg-[#14171F] dark:text-[#EEF0F4]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#5A6270] dark:text-[#9AA3B2]">
                    Monthly Reset Day
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={28}
                    value={resetDayInput}
                    onChange={(e) => setResetDayInput(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#D4D9E3] bg-white px-3 py-2 font-mono text-sm tabular-nums text-[#14171F] dark:border-[#323846] dark:bg-[#14171F] dark:text-[#EEF0F4]"
                  />
                </div>
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowLimitModal(false)}
                className="rounded-lg border border-[#D4D9E3] px-4 py-2 text-xs font-medium text-[#14171F] dark:border-[#323846] dark:text-[#EEF0F4]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-[#3584E4] px-4 py-2 text-xs font-medium text-white hover:bg-[#2A72CA]"
              >
                Save Limit
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
