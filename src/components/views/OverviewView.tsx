import {
  Wifi,
  Cable,
  Shield,
  Plane,
  Radio,
  ChevronRight,
  Globe,
  AlertTriangle,
  SlidersHorizontal,
} from 'lucide-react';
import type { NavSection, NetworkState, ThroughputPoint } from '../../types/network';
import { LiveThroughputChart, ToggleSwitch } from '../ui/Primitives';

interface OverviewViewProps {
  state: NetworkState;
  throughput: ThroughputPoint[];
  onNavigate: (section: NavSection) => void;
  onToggleAirplane: (enabled: boolean) => void;
  onToggleWifi: (enabled: boolean) => void;
  onInspectWifi: (id: string) => void;
  onInspectEthernet: (id: string) => void;
}

export function OverviewView({
  state,
  throughput,
  onNavigate,
  onToggleAirplane,
  onToggleWifi,
  onInspectWifi,
  onInspectEthernet,
}: OverviewViewProps) {
  const activeWifi = state.wifiEnabled
    ? state.wifiNetworks.find((n) => n.connected)
    : undefined;
  const activeEth = state.ethernetAdapters.find((a) => a.enabled && a.cablePlugged && a.connected);
  const activeVpn = state.vpns.find((v) => v.connected);

  const primaryConnection = activeEth || activeWifi;
  const isOnline = Boolean(primaryConnection) && !state.airplaneMode;
  const latest = throughput[throughput.length - 1] ?? { rxMbps: 0, txMbps: 0 };

  return (
    <div className="space-y-6">
      {/* Primary Connectivity Anchor Card */}
      <section className="rounded-xl border border-[#E2E5EC] bg-white p-6 dark:border-[#262B36] dark:bg-[#1A1E28]">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
          <div className="flex items-start gap-4">
            <div
              className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl ${
                isOnline
                  ? 'bg-[#3584E4]/10 text-[#3584E4]'
                  : 'bg-[#DC2626]/10 text-[#DC2626]'
              }`}
            >
              {activeEth ? (
                <Cable className="h-6 w-6" />
              ) : activeWifi ? (
                <Wifi className="h-6 w-6" />
              ) : (
                <Globe className="h-6 w-6" />
              )}
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                <h2 className="text-xl font-semibold tracking-tight text-[#14171F] dark:text-[#F4F6FA]">
                  {activeEth
                    ? activeEth.displayName
                    : activeWifi
                    ? activeWifi.ssid
                    : state.airplaneMode
                    ? 'Airplane Mode Active'
                    : 'Not Connected'}
                </h2>
                <span
                  className={`text-xs font-semibold ${
                    isOnline
                      ? 'text-[#16A34A] dark:text-[#4ADE80]'
                      : 'text-[#DC2626] dark:text-[#F87171]'
                  }`}
                >
                  {isOnline ? 'Connected · Internet access' : 'No internet access'}
                </span>
              </div>
              <p className="mt-1 text-xs text-[#616977] dark:text-[#8E97A6]">
                {primaryConnection ? (
                  <>
                    <span>
                      {primaryConnection.networkProfile === 'private'
                        ? 'Private network (firewalld: home)'
                        : 'Public network (firewalld: public)'}
                    </span>
                    <span className="mx-1.5" aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      IPv4 {primaryConnection.ipv4.address}
                    </span>
                    {activeVpn && (
                      <>
                        <span className="mx-1.5" aria-hidden="true">·</span>
                        <span className="font-medium text-[var(--waynet-accent)]">
                          VPN: {activeVpn.name}
                        </span>
                      </>
                    )}
                    {state.wireGuardServer.enabled && (
                      <>
                        <span className="mx-1.5" aria-hidden="true">·</span>
                        <span className="font-medium text-[#16A34A] dark:text-[#4ADE80]">
                          WG Server {state.wireGuardServer.iface}
                        </span>
                      </>
                    )}
                    {state.tor.enabled && (
                      <>
                        <span className="mx-1.5" aria-hidden="true">·</span>
                        <span className="font-medium text-[var(--waynet-accent)]">
                          Tor ({state.tor.hops[2].countryCode} Exit)
                        </span>
                      </>
                    )}
                  </>
                ) : (
                  'Enable Wi-Fi or connect an Ethernet cable to restore network access.'
                )}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {primaryConnection && (
              <button
                type="button"
                onClick={() =>
                  activeEth
                    ? onInspectEthernet(activeEth.id)
                    : activeWifi && onInspectWifi(activeWifi.id)
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4D9E3] bg-white px-3.5 py-2 text-xs font-medium text-[#14171F] hover:bg-[#F3F5F8] dark:border-[#323846] dark:bg-[#222733] dark:text-[#EEF0F4] dark:hover:bg-[#2B3140] whitespace-nowrap"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                Properties
              </button>
            )}
            <button
              type="button"
              onClick={() => onNavigate('diagnostics')}
              className="rounded-lg bg-[#3584E4] px-4 py-2 text-xs font-medium text-white hover:bg-[#2A72CA] whitespace-nowrap"
            >
              Run Troubleshooter
            </button>
          </div>
        </div>

        {/* 4-column Key Telemetry Row */}
        <div className="mt-6 grid grid-cols-2 gap-4 border-t border-[#EBEEF3] pt-5 dark:border-[#262B36] lg:grid-cols-4">
          <div>
            <div className="text-xs text-[#616977] dark:text-[#8E97A6]">Live Receive (Rx)</div>
            <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-[#14171F] dark:text-[#F4F6FA]">
              {isOnline ? latest.rxMbps.toFixed(1) : '0.0'}{' '}
              <span className="text-xs font-normal text-[#616977]">Mbps</span>
            </div>
          </div>
          <div>
            <div className="text-xs text-[#616977] dark:text-[#8E97A6]">Live Transmit (Tx)</div>
            <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-[#14171F] dark:text-[#F4F6FA]">
              {isOnline ? latest.txMbps.toFixed(1) : '0.0'}{' '}
              <span className="text-xs font-normal text-[#616977]">Mbps</span>
            </div>
          </div>
          <div>
            <div className="text-xs text-[#616977] dark:text-[#8E97A6]">Active DNS Resolver</div>
            <div className="mt-1 truncate font-mono text-sm font-medium tabular-nums text-[#14171F] dark:text-[#F4F6FA]">
              {primaryConnection?.dns.servers[0] || 'Automatic'}
            </div>
            <div className="text-xs text-[#616977] dark:text-[#8E97A6]">
              {primaryConnection?.dns.encryption === 'dot-strict'
                ? 'DNS-over-TLS Strict'
                : primaryConnection?.dns.encryption === 'doh'
                ? 'DNS-over-HTTPS'
                : 'Standard UDP/53'}
            </div>
          </div>
          <div>
            <div className="text-xs text-[#616977] dark:text-[#8E97A6]">Kernel & Backend</div>
            <div className="mt-1 truncate font-mono text-sm font-medium tabular-nums text-[#14171F] dark:text-[#F4F6FA]">
              Linux {state.hostInfo.kernel.split('-')[0]}
            </div>
            <div className="truncate text-xs text-[#616977] dark:text-[#8E97A6]">
              {state.hostInfo.nmVersion}
            </div>
          </div>
        </div>

        {/* Live Throughput Chart */}
        <div className="mt-5 border-t border-[#EBEEF3] pt-5 dark:border-[#262B36]">
          <LiveThroughputChart data={throughput} />
        </div>
      </section>

      {/* Hardware Interfaces & Quick Controls */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Interfaces List */}
        <section className="overflow-hidden rounded-xl border border-[#E2E5EC] bg-white dark:border-[#262B36] dark:bg-[#1A1E28]">
          <div className="border-b border-[#EBEEF3] px-5 py-3.5 dark:border-[#262B36]">
            <h3 className="text-sm font-semibold text-[#14171F] dark:text-[#F4F6FA]">
              Network Adapters
            </h3>
          </div>
          <div className="divide-y divide-[#EBEEF3] dark:divide-[#262B36]">
            {/* Wi-Fi Adapter Row */}
            <div className="flex items-center justify-between gap-4 px-5 py-4">
              <button
                type="button"
                onClick={() => onNavigate('wifi')}
                className="flex min-w-0 flex-1 items-center gap-3.5 text-left"
              >
                <Wifi className="h-5 w-5 shrink-0 text-[#3584E4]" />
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium text-[#14171F] dark:text-[#EEF0F4]">
                    Wi-Fi · {state.hostInfo.wifiIface}
                  </div>
                  <div className="truncate text-xs text-[#616977] dark:text-[#8E97A6]">
                    {activeWifi
                      ? `${activeWifi.ssid} · ${activeWifi.protocol} · ${activeWifi.linkRxMbps} Mbps`
                      : state.wifiEnabled
                      ? 'On · Not connected'
                      : 'Radio off'}
                  </div>
                </div>
              </button>
              <div className="flex items-center gap-3">
                <ToggleSwitch
                  checked={state.wifiEnabled && !state.airplaneMode}
                  onChange={onToggleWifi}
                  ariaLabel="Toggle Wi-Fi radio"
                />
                <button
                  type="button"
                  onClick={() => onNavigate('wifi')}
                  className="text-[#7A8291] hover:text-[#14171F] dark:hover:text-white"
                  aria-label="Open Wi-Fi settings"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Ethernet Adapters */}
            {state.ethernetAdapters.map((eth) => (
              <button
                key={eth.id}
                type="button"
                onClick={() => onNavigate('ethernet')}
                className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left hover:bg-[#F8F9FB] dark:hover:bg-[#1F2430]"
              >
                <div className="flex min-w-0 items-center gap-3.5">
                  <Cable
                    className={`h-5 w-5 shrink-0 ${
                      eth.connected ? 'text-[#16A34A]' : 'text-[#8E97A6]'
                    }`}
                  />
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium text-[#14171F] dark:text-[#EEF0F4]">
                      {eth.displayName}
                    </div>
                    <div className="truncate text-xs text-[#616977] dark:text-[#8E97A6]">
                      {eth.connected
                        ? `${eth.iface} · ${eth.speedMbps} Mbps Full Duplex · ${eth.ipv4.address}`
                        : !eth.enabled
                        ? `${eth.iface} · Adapter disabled`
                        : `${eth.iface} · Cable unplugged`}
                    </div>
                  </div>
                </div>
                <ChevronRight className="h-4 w-4 shrink-0 text-[#7A8291]" />
              </button>
            ))}
          </div>
        </section>

        {/* Quick System Switches (Windows + iOS Home parity) */}
        <section className="overflow-hidden rounded-xl border border-[#E2E5EC] bg-white dark:border-[#262B36] dark:bg-[#1A1E28]">
          <div className="border-b border-[#EBEEF3] px-5 py-3.5 dark:border-[#262B36]">
            <h3 className="text-sm font-semibold text-[#14171F] dark:text-[#F4F6FA]">
              Quick Controls & Services
            </h3>
          </div>
          <div className="divide-y divide-[#EBEEF3] dark:divide-[#262B36]">
            <div className="flex items-center justify-between px-5 py-4">
              <div className="flex items-center gap-3.5">
                <Plane className="h-5 w-5 text-[#5A6270] dark:text-[#9AA3B2]" />
                <div>
                  <div className="text-sm font-medium text-[#14171F] dark:text-[#EEF0F4]">
                    Airplane Mode
                  </div>
                  <div className="text-xs text-[#616977] dark:text-[#8E97A6]">
                    Block all wireless radios via rfkill / NetworkManager
                  </div>
                </div>
              </div>
              <ToggleSwitch
                checked={state.airplaneMode}
                onChange={onToggleAirplane}
                ariaLabel="Airplane Mode"
              />
            </div>

            <button
              type="button"
              onClick={() => onNavigate('hotspot')}
              className="flex w-full items-center justify-between px-5 py-4 text-left hover:bg-[#F8F9FB] dark:hover:bg-[#1F2430]"
            >
              <div className="flex items-center gap-3.5">
                <Radio className="h-5 w-5 text-[#5A6270] dark:text-[#9AA3B2]" />
                <div>
                  <div className="text-sm font-medium text-[#14171F] dark:text-[#EEF0F4]">
                    Mobile Hotspot
                  </div>
                  <div className="text-xs text-[#616977] dark:text-[#8E97A6]">
                    {state.hotspot.enabled
                      ? `Broadcasting "${state.hotspot.ssid}" · ${state.hotspot.clients.length} clients connected`
                      : `Off · Ready to share ${state.hotspot.shareFrom}`}
                  </div>
                </div>
              </div>
              <ChevronRight className="h-4 w-4 text-[#7A8291]" />
            </button>

            <button
              type="button"
              onClick={() => onNavigate('vpn')}
              className="flex w-full items-center justify-between px-5 py-4 text-left hover:bg-[#F8F9FB] dark:hover:bg-[#1F2430]"
            >
              <div className="flex items-center gap-3.5">
                <Shield className="h-5 w-5 text-[#5A6270] dark:text-[#9AA3B2]" />
                <div>
                  <div className="text-sm font-medium text-[#14171F] dark:text-[#EEF0F4]">
                    VPN, WireGuard & Tor
                  </div>
                  <div className="text-xs text-[#616977] dark:text-[#8E97A6]">
                    {state.wireGuardServer.enabled || state.tor.enabled || activeVpn
                      ? [
                          state.wireGuardServer.enabled
                            ? `WG Server ${state.wireGuardServer.iface} (${state.wireGuardServer.peers.filter((p) => p.enabled).length} peers)`
                            : null,
                          state.tor.enabled
                            ? `Tor ${state.tor.bootstrapPercent}% (${state.tor.hops[2].countryCode})`
                            : null,
                          activeVpn ? `Tunnel: ${activeVpn.name}` : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')
                      : `Self-hosted WireGuard, ${state.vpns.length} VPN profiles, and Tor daemon`}
                  </div>
                </div>
              </div>
              <ChevronRight className="h-4 w-4 text-[#7A8291]" />
            </button>

            {activeWifi?.captivePortal && (
              <div className="flex items-center justify-between bg-[#FFFBEB] px-5 py-3.5 text-xs text-[#92400E] dark:bg-[#2A2112] dark:text-[#FCD34D]">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>Captive portal sign-in required for {activeWifi.ssid}</span>
                </div>
                <button
                  type="button"
                  onClick={() => onInspectWifi(activeWifi.id)}
                  className="font-semibold underline"
                >
                  Inspect
                </button>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
