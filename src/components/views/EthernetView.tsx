import { useState } from 'react';
import { Cable, SlidersHorizontal, PlugZap, Unplug } from 'lucide-react';
import type {
  EapMethod,
  EthernetAdapter,
  NetworkProfileType,
  WolMode,
} from '../../types/network';
import { SegmentedControl, SettingRow, ToggleSwitch } from '../ui/Primitives';
import { generateLocallyAdministeredMac, isValidMac } from '../../utils/macUtils';

interface EthernetViewProps {
  adapters: EthernetAdapter[];
  onUpdateAdapter: (updated: EthernetAdapter) => void;
  onInspectAdapter: (id: string) => void;
}

export function EthernetView({
  adapters,
  onUpdateAdapter,
  onInspectAdapter,
}: EthernetViewProps) {
  const [selectedId, setSelectedId] = useState(adapters[0]?.id ?? '');
  const adapter = adapters.find((a) => a.id === selectedId) ?? adapters[0];
  const [macError, setMacError] = useState('');

  if (!adapter) {
    return (
      <div className="rounded-xl border border-[#E2E5EC] bg-white p-10 text-center text-sm text-[#616977] dark:border-[#262B36] dark:bg-[#1A1E28]">
        No wired Ethernet interfaces detected by libnm.
      </div>
    );
  }

  const update = (patch: Partial<EthernetAdapter>) => {
    const next = { ...adapter, ...patch };
    next.connected = next.enabled && next.cablePlugged;
    onUpdateAdapter(next);
  };

  return (
    <div className="space-y-6">
      {/* Adapter Selector Strip */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {adapters.map((eth) => {
          const isSelected = eth.id === adapter.id;
          return (
            <button
              key={eth.id}
              type="button"
              onClick={() => {
                setSelectedId(eth.id);
                setMacError('');
              }}
              className={`flex items-start justify-between gap-4 rounded-xl border p-4 text-left transition-colors ${
                isSelected
                  ? 'border-[#3584E4] bg-white dark:bg-[#1A1E28]'
                  : 'border-[#E2E5EC] bg-white hover:border-[#C5CCD8] dark:border-[#262B36] dark:bg-[#1A1E28] dark:hover:border-[#3A4152]'
              }`}
            >
              <div className="flex items-start gap-3 min-w-0">
                <Cable
                  className={`mt-0.5 h-5 w-5 shrink-0 ${
                    eth.connected ? 'text-[#16A34A]' : 'text-[#8E97A6]'
                  }`}
                />
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold text-[#14171F] dark:text-[#F4F6FA]">
                    {eth.displayName}
                  </div>
                  <div className="mt-0.5 truncate text-xs text-[#616977] dark:text-[#8E97A6]">
                    <span className="font-mono">{eth.iface}</span> · {eth.manufacturer}
                  </div>
                  <div className="mt-1.5 text-xs">
                    <span
                      className={
                        eth.connected
                          ? 'font-medium text-[#16A34A] dark:text-[#4ADE80]'
                          : 'font-medium text-[#616977] dark:text-[#8E97A6]'
                      }
                    >
                      {eth.connected
                        ? `Connected · ${eth.speedMbps} Mbps ${eth.fullDuplex ? 'Full' : 'Half'}`
                        : !eth.enabled
                        ? 'Disabled'
                        : 'Cable Unplugged'}
                    </span>
                  </div>
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Active Adapter Actions & Summary */}
      <section className="rounded-xl border border-[#E2E5EC] bg-white p-5 dark:border-[#262B36] dark:bg-[#1A1E28]">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold text-[#14171F] dark:text-[#F4F6FA]">
              {adapter.displayName}
            </h2>
            <p className="mt-0.5 text-xs text-[#616977] dark:text-[#8E97A6]">
              Driver: <span className="font-mono">{adapter.driver}</span> · IPv4:{' '}
              <span className="font-mono tabular-nums">
                {adapter.connected ? adapter.ipv4.address : 'No carrier'}
              </span>{' '}
              · MAC: <span className="font-mono tabular-nums">{adapter.effectiveMac}</span>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => update({ cablePlugged: !adapter.cablePlugged })}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4D9E3] bg-white px-3 py-1.5 text-xs font-medium text-[#14171F] hover:bg-[#F3F5F8] dark:border-[#323846] dark:bg-[#222733] dark:text-[#EEF0F4] whitespace-nowrap"
            >
              {adapter.cablePlugged ? (
                <>
                  <Unplug className="h-3.5 w-3.5" />
                  Unplug Cable
                </>
              ) : (
                <>
                  <PlugZap className="h-3.5 w-3.5 text-[#16A34A]" />
                  Plug In Cable
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => onInspectAdapter(adapter.id)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#3584E4] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#2A72CA] whitespace-nowrap"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              IPv4 / IPv6 / DNS / Proxy
            </button>
          </div>
        </div>
      </section>

      {/* Network Policies & Link Hardware Settings */}
      <section className="overflow-hidden rounded-xl border border-[#E2E5EC] bg-white dark:border-[#262B36] dark:bg-[#1A1E28]">
        <div className="border-b border-[#EBEEF3] px-5 py-3 dark:border-[#262B36]">
          <h3 className="text-sm font-semibold text-[#14171F] dark:text-[#F4F6FA]">
            Adapter Policies & Hardware (NMSettingWired)
          </h3>
        </div>
        <div className="divide-y divide-[#EBEEF3] dark:divide-[#262B36]">
          <SettingRow
            title="Enable Ethernet Adapter"
            description="Toggle interface management state in NetworkManager"
            control={
              <ToggleSwitch
                checked={adapter.enabled}
                onChange={(enabled) => update({ enabled })}
                ariaLabel="Enable Ethernet Adapter"
              />
            }
          />
          <SettingRow
            title="Network Profile Type (firewalld)"
            description="Public blocks unsolicited inbound LAN discovery; Private enables local sharing"
            control={
              <SegmentedControl<NetworkProfileType>
                value={adapter.networkProfile}
                onChange={(networkProfile) => update({ networkProfile })}
                options={[
                  { value: 'public', label: 'Public' },
                  { value: 'private', label: 'Private' },
                ]}
              />
            }
          />
          <SettingRow
            title="Metered Connection / Low Data Mode"
            description="Limit background OS updates and sync over this wired interface"
            control={
              <ToggleSwitch
                checked={adapter.lowDataMode}
                onChange={(lowDataMode) => update({ lowDataMode })}
                ariaLabel="Metered Ethernet"
              />
            }
          />
          <SettingRow
            title="Link Negotiation & Speed"
            description="Auto-negotiate via PHY or lock link rate & duplex"
            control={
              <div className="flex flex-wrap items-center gap-2">
                <ToggleSwitch
                  checked={adapter.autoNegotiate}
                  onChange={(autoNegotiate) => update({ autoNegotiate })}
                  ariaLabel="Auto-negotiate link speed"
                />
                <select
                  value={`${adapter.speedMbps}-${adapter.fullDuplex ? 'full' : 'half'}`}
                  disabled={adapter.autoNegotiate}
                  onChange={(e) => {
                    const [spd, dup] = e.target.value.split('-');
                    update({
                      speedMbps: Number(spd) as 100 | 1000 | 2500 | 10000,
                      fullDuplex: dup === 'full',
                    });
                  }}
                  className="rounded-lg border border-[#D4D9E3] bg-white px-2.5 py-1.5 font-mono text-xs text-[#14171F] disabled:opacity-50 dark:border-[#323846] dark:bg-[#14171F] dark:text-[#EEF0F4]"
                >
                  <option value="10000-full">10 Gbps Full Duplex</option>
                  <option value="2500-full">2.5 Gbps Full Duplex</option>
                  <option value="1000-full">1 Gbps Full Duplex</option>
                  <option value="100-full">100 Mbps Full Duplex</option>
                  <option value="100-half">100 Mbps Half Duplex</option>
                </select>
              </div>
            }
          />
          <SettingRow
            title="MTU (Maximum Transmission Unit)"
            description="Standard Ethernet is 1500 bytes; 9000 enables Jumbo Frames for 2.5G/10G NAS links"
            control={
              <div className="flex items-center gap-2">
                <SegmentedControl<'1500' | '9000'>
                  value={adapter.mtu >= 9000 ? '9000' : '1500'}
                  onChange={(v) => update({ mtu: Number(v) })}
                  options={[
                    { value: '1500', label: '1500 Std' },
                    { value: '9000', label: '9000 Jumbo' },
                  ]}
                />
                <input
                  type="number"
                  min={576}
                  max={9216}
                  value={adapter.mtu}
                  onChange={(e) => update({ mtu: Math.max(576, Math.min(9216, Number(e.target.value) || 1500)) })}
                  className="w-20 rounded-lg border border-[#D4D9E3] bg-white px-2 py-1 text-right font-mono text-xs tabular-nums text-[#14171F] dark:border-[#323846] dark:bg-[#14171F] dark:text-[#EEF0F4]"
                />
              </div>
            }
          />
          <SettingRow
            title="MAC Address Cloning"
            description={`Active hardware MAC: ${adapter.effectiveMac}`}
            control={
              <div className="flex flex-col items-end gap-2">
                <SegmentedControl<'permanent' | 'random' | 'custom'>
                  value={adapter.macCloneMode}
                  onChange={(mode) => {
                    setMacError('');
                    if (mode === 'permanent') {
                      update({ macCloneMode: mode, effectiveMac: adapter.permanentMac });
                    } else if (mode === 'random') {
                      update({
                        macCloneMode: mode,
                        effectiveMac: generateLocallyAdministeredMac(),
                      });
                    } else {
                      update({ macCloneMode: mode, effectiveMac: adapter.customMac });
                    }
                  }}
                  options={[
                    { value: 'permanent', label: 'Permanent' },
                    { value: 'random', label: 'Random' },
                    { value: 'custom', label: 'Custom' },
                  ]}
                />
                {adapter.macCloneMode === 'custom' && (
                  <div className="flex flex-col items-end">
                    <input
                      type="text"
                      value={adapter.customMac}
                      onChange={(e) => {
                        const val = e.target.value.toUpperCase();
                        setMacError(isValidMac(val) ? '' : 'Format: AA:BB:CC:DD:EE:FF');
                        update({
                          customMac: val,
                          effectiveMac: isValidMac(val) ? val : adapter.effectiveMac,
                        });
                      }}
                      className="w-44 rounded-lg border border-[#D4D9E3] bg-white px-2.5 py-1 font-mono text-xs text-[#14171F] dark:border-[#323846] dark:bg-[#14171F] dark:text-[#EEF0F4]"
                    />
                    {macError && <span className="mt-0.5 text-[11px] text-[#DC2626]">{macError}</span>}
                  </div>
                )}
              </div>
            }
          />
          <SettingRow
            title="Wake-on-LAN (ethtool / NM)"
            description="Allow waking this Fedora workstation from S3/S5 via Ethernet magic packets"
            control={
              <SegmentedControl<WolMode>
                value={adapter.wolMode}
                onChange={(wolMode) => update({ wolMode })}
                options={[
                  { value: 'disabled', label: 'Off' },
                  { value: 'magic', label: 'Magic Packet' },
                  { value: 'phy-magic', label: 'PHY + Magic' },
                ]}
              />
            }
          />
          <SettingRow
            title="IEEE 802.1Q VLAN Tagging"
            description="Tag egress Ethernet frames on a dedicated VLAN ID (1–4094)"
            control={
              <div className="flex items-center gap-3">
                <ToggleSwitch
                  checked={adapter.vlanEnabled}
                  onChange={(vlanEnabled) => update({ vlanEnabled })}
                  ariaLabel="Enable 802.1Q VLAN"
                />
                {adapter.vlanEnabled && (
                  <input
                    type="number"
                    min={1}
                    max={4094}
                    value={adapter.vlanId}
                    onChange={(e) =>
                      update({ vlanId: Math.max(1, Math.min(4094, Number(e.target.value) || 1)) })
                    }
                    className="w-20 rounded-lg border border-[#D4D9E3] bg-white px-2.5 py-1 text-right font-mono text-xs tabular-nums text-[#14171F] dark:border-[#323846] dark:bg-[#14171F] dark:text-[#EEF0F4]"
                  />
                )}
              </div>
            }
          />
          <SettingRow
            title="IEEE 802.1X Wired Authentication"
            description="Authenticate with enterprise switch ports using EAP-TLS, PEAP, or TTLS"
            control={
              <SegmentedControl<EapMethod>
                value={adapter.wired8021x}
                onChange={(wired8021x) => update({ wired8021x })}
                options={[
                  { value: 'none', label: 'Off' },
                  { value: 'eap-tls', label: 'EAP-TLS' },
                  { value: 'peap', label: 'PEAP' },
                  { value: 'ttls', label: 'TTLS' },
                ]}
              />
            }
          />
        </div>
      </section>
    </div>
  );
}
