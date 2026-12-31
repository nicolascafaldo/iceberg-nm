import { useState } from 'react';
import { Search, ArrowUp, ArrowDown, Info, Trash2 } from 'lucide-react';
import type { WifiNetwork } from '../../types/network';
import { SegmentedControl, ToggleSwitch } from '../ui/Primitives';

interface KnownNetworksViewProps {
  networks: WifiNetwork[];
  onToggleAutoJoin: (id: string, autoJoin: boolean) => void;
  onMovePriority: (id: string, direction: 'up' | 'down') => void;
  onForget: (id: string) => void;
  onInspect: (id: string) => void;
}

type FilterKey = 'all' | 'autojoin' | 'metered';

export function KnownNetworksView({
  networks,
  onToggleAutoJoin,
  onMovePriority,
  onForget,
  onInspect,
}: KnownNetworksViewProps) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<FilterKey>('all');

  const saved = networks
    .filter((n) => n.saved)
    .sort((a, b) => b.priority - a.priority)
    .filter((n) => {
      if (filter === 'autojoin' && !n.autoJoin) return false;
      if (filter === 'metered' && !n.lowDataMode) return false;
      if (query.trim() && !n.ssid.toLowerCase().includes(query.trim().toLowerCase())) {
        return false;
      }
      return true;
    });

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#7A8291]" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search saved network profiles..."
            className="w-full rounded-lg border border-[#D4D9E3] bg-white py-2 pr-3 pl-9 text-sm text-[#14171F] dark:border-[#323846] dark:bg-[#1A1E28] dark:text-[#EEF0F4]"
          />
        </div>
        <SegmentedControl<FilterKey>
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: 'All Saved' },
            { value: 'autojoin', label: 'Auto-Join' },
            { value: 'metered', label: 'Metered' },
          ]}
        />
      </div>

      <section className="overflow-hidden rounded-xl border border-[#E2E5EC] bg-white dark:border-[#262B36] dark:bg-[#1A1E28]">
        <div className="border-b border-[#EBEEF3] px-5 py-3 text-xs text-[#616977] dark:border-[#262B36] dark:text-[#8E97A6]">
          Higher priority networks connect first when multiple known SSIDs are in range (NM autoconnect-priority).
        </div>

        {saved.length === 0 ? (
          <div className="px-6 py-12 text-center text-xs text-[#7A8291]">
            No known networks match your current filter.
          </div>
        ) : (
          <div className="divide-y divide-[#EBEEF3] dark:divide-[#262B36]">
            {saved.map((net, idx) => (
              <div
                key={net.id}
                className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-sm font-semibold text-[#14171F] dark:text-[#F4F6FA]">
                      {net.ssid}
                    </span>
                    {net.connected && (
                      <span className="text-xs font-semibold text-[#16A34A] dark:text-[#4ADE80]">
                        Connected
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 text-xs text-[#616977] dark:text-[#8E97A6]">
                    {net.security} · {net.networkProfile === 'private' ? 'Private' : 'Public'} · Priority{' '}
                    <span className="font-mono tabular-nums">{net.priority}</span> · {net.lastConnected}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex items-center gap-1.5 text-xs text-[#616977] dark:text-[#8E97A6]">
                    <span>Auto-Join</span>
                    <ToggleSwitch
                      checked={net.autoJoin}
                      onChange={(val) => onToggleAutoJoin(net.id, val)}
                      ariaLabel={`Auto-Join ${net.ssid}`}
                    />
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => onMovePriority(net.id, 'up')}
                      aria-label={`Increase priority for ${net.ssid}`}
                      className="flex h-8 w-8 items-center justify-center rounded-md border border-[#DCE0E8] text-[#3C4351] hover:bg-[#F3F5F8] disabled:opacity-35 dark:border-[#323846] dark:text-[#CBD2DE] dark:hover:bg-[#262C38]"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === saved.length - 1}
                      onClick={() => onMovePriority(net.id, 'down')}
                      aria-label={`Decrease priority for ${net.ssid}`}
                      className="flex h-8 w-8 items-center justify-center rounded-md border border-[#DCE0E8] text-[#3C4351] hover:bg-[#F3F5F8] disabled:opacity-35 dark:border-[#323846] dark:text-[#CBD2DE] dark:hover:bg-[#262C38]"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => onInspect(net.id)}
                    className="inline-flex items-center gap-1 rounded-md border border-[#DCE0E8] px-2.5 py-1.5 text-xs font-medium text-[#14171F] hover:bg-[#F3F5F8] dark:border-[#323846] dark:text-[#EEF0F4] dark:hover:bg-[#262C38]"
                  >
                    <Info className="h-3.5 w-3.5 text-[#3584E4]" />
                    Properties
                  </button>
                  <button
                    type="button"
                    onClick={() => onForget(net.id)}
                    className="inline-flex items-center gap-1 rounded-md border border-[#FCA5A5] px-2.5 py-1.5 text-xs font-medium text-[#DC2626] hover:bg-[#FEF2F2] dark:border-[#7F1D1D] dark:text-[#F87171] dark:hover:bg-[#2F1B1E]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Forget
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
