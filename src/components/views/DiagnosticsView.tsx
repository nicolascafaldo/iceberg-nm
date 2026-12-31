import { useState } from 'react';
import {
  Play,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  RotateCcw,
  RefreshCw,
  Terminal,
} from 'lucide-react';
import type { NetworkState } from '../../types/network';

interface DiagnosticsViewProps {
  state: NetworkState;
  onQuickFixRadios: () => void;
  onFlushDns: () => void;
  onRenewAllDhcp: () => void;
  onFullNetworkReset: () => void;
}

interface DiagCheck {
  id: string;
  label: string;
  status: 'pending' | 'pass' | 'warn' | 'fail';
  detail: string;
}

export function DiagnosticsView({
  state,
  onQuickFixRadios,
  onFlushDns,
  onRenewAllDhcp,
  onFullNetworkReset,
}: DiagnosticsViewProps) {
  const [running, setRunning] = useState(false);
  const [checks, setChecks] = useState<DiagCheck[]>([]);
  const [actionNotice, setActionNotice] = useState('');
  const [pingHost, setPingHost] = useState('1.1.1.1');
  const [pingOutput, setPingOutput] = useState<string[]>([]);
  const [confirmReset, setConfirmReset] = useState(false);

  const activeEth = state.ethernetAdapters.find((a) => a.connected);
  const activeWifi = state.wifiEnabled && !state.airplaneMode
    ? state.wifiNetworks.find((n) => n.connected)
    : undefined;
  const hasUplink = Boolean(activeEth || activeWifi);

  const runTroubleshooter = () => {
    setRunning(true);
    setChecks([]);
    const plan: DiagCheck[] = [
      {
        id: 'kernel',
        label: 'Linux Kernel & Netlink Subsystem',
        status: 'pass',
        detail: `${state.hostInfo.kernel} (>= 7.3.1 verified, rtnetlink & mac80211 MLO active)`,
      },
      {
        id: 'nm',
        label: 'NetworkManager Daemon (D-Bus org.freedesktop.NetworkManager)',
        status: 'pass',
        detail: `${state.hostInfo.nmVersion} active and responding`,
      },
      {
        id: 'rfkill',
        label: 'Wireless RFKill & Airplane Mode State',
        status: state.airplaneMode ? 'fail' : !state.wifiEnabled ? 'warn' : 'pass',
        detail: state.airplaneMode
          ? 'Airplane Mode is blocking wireless radios'
          : !state.wifiEnabled
          ? 'Wi-Fi software radio is switched off'
          : 'Unblocked (wlp0s20f3 active)',
      },
      {
        id: 'link',
        label: 'Active Interface Carrier & IPv4 Lease',
        status: hasUplink ? 'pass' : 'fail',
        detail: activeEth
          ? `${activeEth.iface} UP (${activeEth.speedMbps} Mbps · ${activeEth.ipv4.address})`
          : activeWifi
          ? `${state.hostInfo.wifiIface} associated with ${activeWifi.ssid} (${activeWifi.ipv4.address})`
          : 'No active Ethernet or Wi-Fi uplink available',
      },
      {
        id: 'gateway',
        label: 'Default Gateway ICMP Reachability',
        status: hasUplink ? 'pass' : 'fail',
        detail: hasUplink
          ? `Reply from ${(activeEth ?? activeWifi)?.ipv4.gateway || '192.168.10.1'} in 0.8 ms`
          : 'Unreachable — no default route in main routing table',
      },
      {
        id: 'dns',
        label: 'systemd-resolved & Encrypted DNS Probe',
        status: hasUplink ? 'pass' : 'fail',
        detail: hasUplink
          ? `Resolved fedoraproject.org via ${(activeEth ?? activeWifi)?.dns.servers[0] || 'DHCP DNS'} (11.4 ms)`
          : 'DNS resolution failed — offline',
      },
      {
        id: 'portal',
        label: 'Captive Portal & Internet Connectivity Check',
        status: !hasUplink
          ? 'fail'
          : activeWifi?.captivePortal && !activeEth
          ? 'warn'
          : 'pass',
        detail: !hasUplink
          ? 'Connectivity state: NM_CONNECTIVITY_NONE'
          : activeWifi?.captivePortal && !activeEth
          ? 'Connectivity state: NM_CONNECTIVITY_PORTAL (sign-in required)'
          : 'Connectivity state: NM_CONNECTIVITY_FULL',
      },
    ];

    plan.forEach((step, idx) => {
      setTimeout(() => {
        setChecks((prev) => [...prev, step]);
        if (idx === plan.length - 1) {
          setRunning(false);
        }
      }, (idx + 1) * 180);
    });
  };

  const runPing = (e: React.FormEvent) => {
    e.preventDefault();
    const target = pingHost.trim() || '1.1.1.1';
    if (!hasUplink) {
      setPingOutput([
        `PING ${target}: connect: Network is unreachable`,
      ]);
      return;
    }
    const baseMs = activeEth ? 6.4 : 11.2;
    const lines = [
      `PING ${target} (${target}) 56(84) bytes of data.`,
      `64 bytes from ${target}: icmp_seq=1 ttl=57 time=${(baseMs + Math.random() * 1.4).toFixed(2)} ms`,
      `64 bytes from ${target}: icmp_seq=2 ttl=57 time=${(baseMs + Math.random() * 1.4).toFixed(2)} ms`,
      `64 bytes from ${target}: icmp_seq=3 ttl=57 time=${(baseMs + Math.random() * 1.4).toFixed(2)} ms`,
      `--- ${target} ping statistics ---`,
      `3 packets transmitted, 3 received, 0% packet loss`,
    ];
    setPingOutput(lines);
  };

  const triggerAction = (msg: string, fn: () => void) => {
    fn();
    setActionNotice(msg);
    setTimeout(() => setActionNotice(''), 3000);
  };

  return (
    <div className="space-y-6">
      {/* Automated Troubleshooter */}
      <section className="rounded-xl border border-[#E2E5EC] bg-white p-6 dark:border-[#262B36] dark:bg-[#1A1E28]">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold text-[#14171F] dark:text-[#F4F6FA]">
              Network Troubleshooter
            </h2>
            <p className="mt-0.5 text-xs text-[#616977] dark:text-[#8E97A6]">
              Diagnoses Kernel 7.3.1 netlink, NetworkManager D-Bus, RFKill, DHCP, Gateway, DNS, and Captive Portal
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            {(!hasUplink || state.airplaneMode) && (
              <button
                type="button"
                onClick={() => triggerAction('Radios restored and reconnected.', onQuickFixRadios)}
                className="rounded-lg border border-[#D4D9E3] px-3.5 py-2 text-xs font-medium text-[#14171F] hover:bg-[#F3F5F8] dark:border-[#323846] dark:text-[#EEF0F4] whitespace-nowrap"
              >
                Auto-Restore Connection
              </button>
            )}
            <button
              type="button"
              disabled={running}
              onClick={runTroubleshooter}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#3584E4] px-4 py-2 text-xs font-medium text-white hover:bg-[#2A72CA] disabled:opacity-50 whitespace-nowrap"
            >
              <Play className="h-3.5 w-3.5" />
              {running ? 'Diagnosing...' : 'Run Diagnostics'}
            </button>
          </div>
        </div>

        {checks.length > 0 && (
          <div className="mt-5 divide-y divide-[#EBEEF3] rounded-lg border border-[#E2E5EC] dark:divide-[#262B36] dark:border-[#262B36]">
            {checks.map((c) => (
              <div key={c.id} className="flex items-start gap-3 px-4 py-3 text-xs">
                {c.status === 'pass' ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#16A34A]" />
                ) : c.status === 'warn' ? (
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#D97706]" />
                ) : (
                  <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#DC2626]" />
                )}
                <div className="min-w-0">
                  <div className="font-medium text-[#14171F] dark:text-[#EEF0F4]">{c.label}</div>
                  <div className="mt-0.5 font-mono text-[11px] text-[#616977] dark:text-[#8E97A6]">
                    {c.detail}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Ping & Maintenance Utilities */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-[#E2E5EC] bg-white p-5 dark:border-[#262B36] dark:bg-[#1A1E28]">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#14171F] dark:text-[#F4F6FA]">
            <Terminal className="h-4 w-4 text-[#3584E4]" />
            ICMP Ping Probe
          </div>
          <form onSubmit={runPing} className="mt-3 flex gap-2">
            <input
              type="text"
              value={pingHost}
              onChange={(e) => setPingHost(e.target.value)}
              placeholder="1.1.1.1 or fedoraproject.org"
              className="flex-1 rounded-lg border border-[#D4D9E3] bg-white px-3 py-1.5 font-mono text-xs text-[#14171F] dark:border-[#323846] dark:bg-[#14171F] dark:text-[#EEF0F4]"
            />
            <button
              type="submit"
              className="rounded-lg bg-[#3584E4] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#2A72CA] whitespace-nowrap"
            >
              Ping
            </button>
          </form>
          {pingOutput.length > 0 && (
            <pre className="mt-3 overflow-x-auto rounded-lg bg-[#111318] p-3 font-mono text-[11px] leading-relaxed text-[#DCE2EC]">
              {pingOutput.join('\n')}
            </pre>
          )}
        </section>

        <section className="rounded-xl border border-[#E2E5EC] bg-white p-5 dark:border-[#262B36] dark:bg-[#1A1E28]">
          <h3 className="text-sm font-semibold text-[#14171F] dark:text-[#F4F6FA]">
            Maintenance & Network Reset
          </h3>
          <p className="mt-1 text-xs text-[#616977] dark:text-[#8E97A6]">
            Flush resolver cache, renew DHCP leases, or restore all NetworkManager profiles to factory defaults.
          </p>

          {actionNotice && (
            <div className="mt-3 rounded-lg bg-[#ECFDF5] px-3 py-2 text-xs font-medium text-[#15803D] dark:bg-[#132A1E] dark:text-[#4ADE80]">
              {actionNotice}
            </div>
          )}

          <div className="mt-4 flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={() =>
                triggerAction('systemd-resolved DNS cache flushed (resolvectl flush-caches).', onFlushDns)
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4D9E3] px-3.5 py-2 text-xs font-medium text-[#14171F] hover:bg-[#F3F5F8] dark:border-[#323846] dark:text-[#EEF0F4] dark:hover:bg-[#262C38]"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Flush DNS Cache
            </button>
            <button
              type="button"
              onClick={() =>
                triggerAction('DHCPv4 & DHCPv6 leases renewed across active adapters.', onRenewAllDhcp)
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4D9E3] px-3.5 py-2 text-xs font-medium text-[#14171F] hover:bg-[#F3F5F8] dark:border-[#323846] dark:text-[#EEF0F4] dark:hover:bg-[#262C38]"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Renew All DHCP Leases
            </button>
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#FCA5A5] px-3.5 py-2 text-xs font-medium text-[#DC2626] hover:bg-[#FEF2F2] dark:border-[#7F1D1D] dark:text-[#F87171] dark:hover:bg-[#2F1B1E]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Network Reset
            </button>
          </div>
        </section>
      </div>

      {/* Confirm Full Network Reset */}
      {confirmReset && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]">
          <div className="w-full max-w-md rounded-xl border border-[#DCE0E8] bg-white p-6 shadow-xl dark:border-[#2A303D] dark:bg-[#1A1E28]">
            <h3 className="text-base font-semibold text-[#14171F] dark:text-[#F4F6FA]">
              Confirm Full Network Reset
            </h3>
            <p className="mt-1.5 text-xs text-[#616977] dark:text-[#8E97A6]">
              This restores all Wi-Fi profiles, Ethernet settings, VPN connections, Hotspot credentials, and Proxy rules back to default Fedora 45 NetworkManager settings.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="rounded-lg border border-[#D4D9E3] px-4 py-2 text-xs font-medium text-[#14171F] dark:border-[#323846] dark:text-[#EEF0F4]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  onFullNetworkReset();
                  setConfirmReset(false);
                  setActionNotice('NetworkManager stack reset to defaults.');
                }}
                className="rounded-lg bg-[#DC2626] px-4 py-2 text-xs font-medium text-white hover:bg-[#B91C1C]"
              >
                Reset Now
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
