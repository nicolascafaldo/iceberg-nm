import { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { TorConfig, TorSafeLoggingMode } from '../../types/network';

interface TorAdvancedPanelProps {
  tor: TorConfig;
  onUpdateTor: (updated: TorConfig) => void;
}

export function TorAdvancedPanel({ tor, onUpdateTor }: TorAdvancedPanelProps) {
  const [open, setOpen] = useState(false);

  const inputCls =
    'mt-1 w-full rounded-lg border border-[#D4D9E3] bg-white px-2.5 py-1.5 font-mono text-xs text-[#14171F] dark:border-[#323846] dark:bg-[#14171F] dark:text-[#EEF0F4]';
  const labelCls = 'block text-xs font-medium text-[#5A6270] dark:text-[#9AA3B2]';
  const checkCls = 'inline-flex items-center gap-2 text-xs text-[#3C4351] dark:text-[#CBD2DE] cursor-pointer';

  return (
    <section className="overflow-hidden rounded-xl border border-[#E2E5EC] bg-white dark:border-[#262B36] dark:bg-[#1A1E28]">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between px-5 py-3.5 text-left hover:bg-[#FAFBFD] dark:hover:bg-[#1E232F]"
      >
        <div>
          <h3 className="text-sm font-semibold text-[#14171F] dark:text-[#F4F6FA]">
            Advanced Tor Configuration (/etc/tor/torrc.d/99-waynet.conf)
          </h3>
          <p className="mt-0.5 text-xs text-[#616977] dark:text-[#8E97A6]">
            Ports, SocksPort stream isolation, node policies, guard & circuit timers, firewall/IPv6, bandwidth, upstream proxies, and raw torrc directives
          </p>
        </div>
        {open ? (
          <ChevronDown className="h-4 w-4 shrink-0 text-[#616977] dark:text-[#8E97A6]" />
        ) : (
          <ChevronRight className="h-4 w-4 shrink-0 text-[#616977] dark:text-[#8E97A6]" />
        )}
      </button>

      {open && (
        <div className="divide-y divide-[#EBEEF3] border-t border-[#EBEEF3] dark:divide-[#262B36] dark:border-[#262B36]">
          {/* 1. Ports, Control Auth & Stream Isolation */}
          <div className="space-y-4 px-5 py-4">
            <div className="text-xs font-semibold text-[#14171F] dark:text-[#F4F6FA]">
              Ports, ControlPort Cookie Auth & Stream Isolation
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              <div>
                <label className={labelCls}>SocksPort</label>
                <input
                  type="number"
                  min={1}
                  max={65535}
                  value={tor.socksPort}
                  onChange={(e) => onUpdateTor({ ...tor, socksPort: Number(e.target.value) || 9050 })}
                  className={`${inputCls} tabular-nums`}
                />
              </div>
              <div>
                <label className={labelCls}>HTTPTunnelPort</label>
                <input
                  type="number"
                  min={0}
                  max={65535}
                  value={tor.httpTunnelPort}
                  onChange={(e) => onUpdateTor({ ...tor, httpTunnelPort: Math.max(0, Number(e.target.value) || 0) })}
                  placeholder="0 = off"
                  className={`${inputCls} tabular-nums`}
                />
              </div>
              <div>
                <label className={labelCls}>DNSPort</label>
                <input
                  type="number"
                  min={1}
                  max={65535}
                  value={tor.dnsPort}
                  onChange={(e) => onUpdateTor({ ...tor, dnsPort: Number(e.target.value) || 9053 })}
                  className={`${inputCls} tabular-nums`}
                />
              </div>
              <div>
                <label className={labelCls}>TransPort</label>
                <input
                  type="number"
                  min={1}
                  max={65535}
                  value={tor.transPort}
                  onChange={(e) => onUpdateTor({ ...tor, transPort: Number(e.target.value) || 9040 })}
                  className={`${inputCls} tabular-nums`}
                />
              </div>
              <div>
                <label className={labelCls}>ControlPort</label>
                <input
                  type="number"
                  min={1}
                  max={65535}
                  value={tor.controlPort}
                  onChange={(e) => onUpdateTor({ ...tor, controlPort: Number(e.target.value) || 9051 })}
                  className={`${inputCls} tabular-nums`}
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-x-5 gap-y-2">
              <label className={checkCls}>
                <input
                  type="checkbox"
                  checked={tor.cookieAuth}
                  onChange={(e) => onUpdateTor({ ...tor, cookieAuth: e.target.checked })}
                  className="h-3.5 w-3.5 rounded accent-[var(--waynet-accent)]"
                />
                CookieAuthentication
              </label>
              <label className={checkCls}>
                <input
                  type="checkbox"
                  checked={tor.cookieGroupReadable}
                  onChange={(e) => onUpdateTor({ ...tor, cookieGroupReadable: e.target.checked })}
                  className="h-3.5 w-3.5 rounded accent-[var(--waynet-accent)]"
                />
                CookieAuthFileGroupReadable
              </label>
              <label className={checkCls}>
                <input
                  type="checkbox"
                  checked={tor.isolateClientAddr}
                  onChange={(e) => onUpdateTor({ ...tor, isolateClientAddr: e.target.checked })}
                  className="h-3.5 w-3.5 rounded accent-[var(--waynet-accent)]"
                />
                IsolateClientAddr
              </label>
              <label className={checkCls}>
                <input
                  type="checkbox"
                  checked={tor.isolateSocksAuth}
                  onChange={(e) => onUpdateTor({ ...tor, isolateSocksAuth: e.target.checked })}
                  className="h-3.5 w-3.5 rounded accent-[var(--waynet-accent)]"
                />
                IsolateSOCKSAuth
              </label>
              <label className={checkCls}>
                <input
                  type="checkbox"
                  checked={tor.isolateClientProtocol}
                  onChange={(e) => onUpdateTor({ ...tor, isolateClientProtocol: e.target.checked })}
                  className="h-3.5 w-3.5 rounded accent-[var(--waynet-accent)]"
                />
                IsolateClientProtocol
              </label>
              <label className={checkCls}>
                <input
                  type="checkbox"
                  checked={tor.isolateDestPort}
                  onChange={(e) => onUpdateTor({ ...tor, isolateDestPort: e.target.checked })}
                  className="h-3.5 w-3.5 rounded accent-[var(--waynet-accent)]"
                />
                IsolateDestPort
              </label>
              <label className={checkCls}>
                <input
                  type="checkbox"
                  checked={tor.isolateDestAddr}
                  onChange={(e) => onUpdateTor({ ...tor, isolateDestAddr: e.target.checked })}
                  className="h-3.5 w-3.5 rounded accent-[var(--waynet-accent)]"
                />
                IsolateDestAddr
              </label>
            </div>
          </div>

          {/* 2. DNS VirtualAddrNetwork & Node Selection */}
          <div className="space-y-4 px-5 py-4">
            <div className="text-xs font-semibold text-[#14171F] dark:text-[#F4F6FA]">
              DNS Automap & Relay Path Constraints
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className={labelCls}>VirtualAddrNetworkIPv4</label>
                <input
                  type="text"
                  value={tor.virtualAddrV4}
                  onChange={(e) => onUpdateTor({ ...tor, virtualAddrV4: e.target.value })}
                  placeholder="10.192.0.0/10"
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>VirtualAddrNetworkIPv6</label>
                <input
                  type="text"
                  value={tor.virtualAddrV6}
                  onChange={(e) => onUpdateTor({ ...tor, virtualAddrV6: e.target.value })}
                  placeholder="[FC00::]/7"
                  className={inputCls}
                />
              </div>
              <div className="flex items-end pb-1.5">
                <label className={checkCls}>
                  <input
                    type="checkbox"
                    checked={tor.automapHostsOnResolve}
                    onChange={(e) => onUpdateTor({ ...tor, automapHostsOnResolve: e.target.checked })}
                    className="h-3.5 w-3.5 rounded accent-[var(--waynet-accent)]"
                  />
                  AutomapHostsOnResolve
                </label>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label className={labelCls}>EntryNodes</label>
                <input
                  type="text"
                  value={tor.entryNodes}
                  onChange={(e) => onUpdateTor({ ...tor, entryNodes: e.target.value })}
                  placeholder="{ch},{se}"
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Custom ExitNodes</label>
                <input
                  type="text"
                  value={tor.customExitNodes}
                  onChange={(e) => onUpdateTor({ ...tor, customExitNodes: e.target.value })}
                  placeholder="{is},{ch} (overrides dropdown)"
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>ExcludeNodes</label>
                <input
                  type="text"
                  value={tor.excludeNodes}
                  onChange={(e) => onUpdateTor({ ...tor, excludeNodes: e.target.value })}
                  placeholder="{cn},{ru}"
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>ExcludeExitNodes</label>
                <input
                  type="text"
                  value={tor.excludeExitNodes}
                  onChange={(e) => onUpdateTor({ ...tor, excludeExitNodes: e.target.value })}
                  placeholder="{us},{gb}"
                  className={inputCls}
                />
              </div>
            </div>

            <label className={checkCls}>
              <input
                type="checkbox"
                checked={tor.strictExitNodes}
                onChange={(e) => onUpdateTor({ ...tor, strictExitNodes: e.target.checked })}
                className="h-3.5 w-3.5 rounded accent-[var(--waynet-accent)]"
              />
              StrictNodes 1 (never fall back outside configured Entry/Exit/Exclude lists)
            </label>
          </div>

          {/* 3. Guards & Circuit Timers */}
          <div className="space-y-4 px-5 py-4">
            <div className="text-xs font-semibold text-[#14171F] dark:text-[#F4F6FA]">
              Entry Guards & Circuit Lifetimes
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div>
                <label className={labelCls}>NumEntryGuards</label>
                <input
                  type="number"
                  min={1}
                  max={8}
                  value={tor.numEntryGuards}
                  onChange={(e) => onUpdateTor({ ...tor, numEntryGuards: Math.max(1, Number(e.target.value) || 1) })}
                  className={`${inputCls} tabular-nums`}
                />
              </div>
              <div>
                <label className={labelCls}>MaxCircuitDirtiness (s)</label>
                <input
                  type="number"
                  min={10}
                  max={86400}
                  value={tor.maxCircuitDirtiness}
                  onChange={(e) => onUpdateTor({ ...tor, maxCircuitDirtiness: Number(e.target.value) || 600 })}
                  className={`${inputCls} tabular-nums`}
                />
              </div>
              <div>
                <label className={labelCls}>NewCircuitPeriod (s)</label>
                <input
                  type="number"
                  min={5}
                  max={3600}
                  value={tor.newCircuitPeriod}
                  onChange={(e) => onUpdateTor({ ...tor, newCircuitPeriod: Number(e.target.value) || 30 })}
                  className={`${inputCls} tabular-nums`}
                />
              </div>
              <div>
                <label className={labelCls}>CircuitBuildTimeout (s)</label>
                <input
                  type="number"
                  min={10}
                  max={600}
                  value={tor.circuitBuildTimeout}
                  onChange={(e) => onUpdateTor({ ...tor, circuitBuildTimeout: Number(e.target.value) || 60 })}
                  className={`${inputCls} tabular-nums`}
                />
              </div>
            </div>
            <div className="flex flex-wrap gap-x-5 gap-y-2">
              <label className={checkCls}>
                <input
                  type="checkbox"
                  checked={tor.useEntryGuards}
                  onChange={(e) => onUpdateTor({ ...tor, useEntryGuards: e.target.checked })}
                  className="h-3.5 w-3.5 rounded accent-[var(--waynet-accent)]"
                />
                UseEntryGuards
              </label>
              <label className={checkCls}>
                <input
                  type="checkbox"
                  checked={tor.enforceDistinctSubnets}
                  onChange={(e) => onUpdateTor({ ...tor, enforceDistinctSubnets: e.target.checked })}
                  className="h-3.5 w-3.5 rounded accent-[var(--waynet-accent)]"
                />
                EnforceDistinctSubnets
              </label>
            </div>
          </div>

          {/* 4. Firewall, IPv6, Bandwidth, Upstream Proxy & Custom torrc */}
          <div className="space-y-4 px-5 py-4">
            <div className="text-xs font-semibold text-[#14171F] dark:text-[#F4F6FA]">
              Firewall, IPv6, Bandwidth, Logging & Upstream Proxy
            </div>
            <div className="flex flex-wrap gap-x-5 gap-y-2">
              <label className={checkCls}>
                <input
                  type="checkbox"
                  checked={tor.fascistFirewall}
                  onChange={(e) => onUpdateTor({ ...tor, fascistFirewall: e.target.checked })}
                  className="h-3.5 w-3.5 rounded accent-[var(--waynet-accent)]"
                />
                FascistFirewall (80/443 only)
              </label>
              <label className={checkCls}>
                <input
                  type="checkbox"
                  checked={tor.clientOnly}
                  onChange={(e) => onUpdateTor({ ...tor, clientOnly: e.target.checked })}
                  className="h-3.5 w-3.5 rounded accent-[var(--waynet-accent)]"
                />
                ClientOnly
              </label>
              <label className={checkCls}>
                <input
                  type="checkbox"
                  checked={tor.clientUseIpv4}
                  onChange={(e) => onUpdateTor({ ...tor, clientUseIpv4: e.target.checked })}
                  className="h-3.5 w-3.5 rounded accent-[var(--waynet-accent)]"
                />
                ClientUseIPv4
              </label>
              <label className={checkCls}>
                <input
                  type="checkbox"
                  checked={tor.clientUseIpv6}
                  onChange={(e) => onUpdateTor({ ...tor, clientUseIpv6: e.target.checked })}
                  className="h-3.5 w-3.5 rounded accent-[var(--waynet-accent)]"
                />
                ClientUseIPv6
              </label>
              <label className={checkCls}>
                <input
                  type="checkbox"
                  checked={tor.ipv6Exit}
                  onChange={(e) => onUpdateTor({ ...tor, ipv6Exit: e.target.checked })}
                  className="h-3.5 w-3.5 rounded accent-[var(--waynet-accent)]"
                />
                IPv6Exit
              </label>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label className={labelCls}>ReachableAddresses</label>
                <input
                  type="text"
                  value={tor.reachableAddresses}
                  onChange={(e) => onUpdateTor({ ...tor, reachableAddresses: e.target.value })}
                  placeholder="*:80, *:443"
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>BandwidthRate</label>
                <input
                  type="text"
                  value={tor.bandwidthRate}
                  onChange={(e) => onUpdateTor({ ...tor, bandwidthRate: e.target.value })}
                  placeholder="e.g. 5 MB"
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>BandwidthBurst</label>
                <input
                  type="text"
                  value={tor.bandwidthBurst}
                  onChange={(e) => onUpdateTor({ ...tor, bandwidthBurst: e.target.value })}
                  placeholder="e.g. 10 MB"
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>SafeLogging</label>
                <select
                  value={tor.safeLogging}
                  onChange={(e) => onUpdateTor({ ...tor, safeLogging: e.target.value as TorSafeLoggingMode })}
                  className={inputCls}
                >
                  <option value="1">1 (Scrub all sensitive strings)</option>
                  <option value="relay">relay (Scrub client addresses)</option>
                  <option value="0">0 (Full debug logging)</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className={labelCls}>Upstream HTTPSProxy (host:port)</label>
                <input
                  type="text"
                  value={tor.upstreamHttpsProxy}
                  onChange={(e) => onUpdateTor({ ...tor, upstreamHttpsProxy: e.target.value })}
                  placeholder="10.0.0.1:8080"
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Upstream Socks5Proxy (host:port)</label>
                <input
                  type="text"
                  value={tor.upstreamSocks5Proxy}
                  onChange={(e) => onUpdateTor({ ...tor, upstreamSocks5Proxy: e.target.value })}
                  placeholder="127.0.0.1:1080"
                  className={inputCls}
                />
              </div>
            </div>

            <div>
              <label className={labelCls}>Extra Raw torrc Directives (appended verbatim)</label>
              <textarea
                rows={3}
                value={tor.extraTorrc}
                onChange={(e) => onUpdateTor({ ...tor, extraTorrc: e.target.value })}
                placeholder={`# Optional custom directives\nKeepalivePeriod 60`}
                className={inputCls}
              />
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
