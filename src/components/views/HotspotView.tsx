import { useState } from 'react';
import { Radio, RefreshCw, Eye, EyeOff, UserX } from 'lucide-react';
import type { HotspotConfig } from '../../types/network';
import { SegmentedControl, SettingRow, ToggleSwitch } from '../ui/Primitives';
import { WifiQrCode } from '../ui/WifiQrCode';
import { generatePassphrase } from '../../utils/macUtils';

interface HotspotViewProps {
  hotspot: HotspotConfig;
  airplaneMode: boolean;
  onUpdateHotspot: (updated: HotspotConfig) => void;
}

export function HotspotView({
  hotspot,
  airplaneMode,
  onUpdateHotspot,
}: HotspotViewProps) {
  const [showKey, setShowKey] = useState(false);

  const update = (patch: Partial<HotspotConfig>) => {
    onUpdateHotspot({ ...hotspot, ...patch });
  };

  return (
    <div className="space-y-6">
      {/* Master Toggle & QR Code Split */}
      <section className="rounded-xl border border-[#E2E5EC] bg-white p-6 dark:border-[#262B36] dark:bg-[#1A1E28]">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
          <div className="flex-1 space-y-5">
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-3.5">
                <div
                  className={`flex h-10 w-10 items-center justify-center rounded-lg ${
                    hotspot.enabled
                      ? 'bg-[#16A34A]/10 text-[#16A34A]'
                      : 'bg-[#EBEEF3] text-[#5A6270] dark:bg-[#262B36] dark:text-[#9AA3B2]'
                  }`}
                >
                  <Radio className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-base font-semibold text-[#14171F] dark:text-[#F4F6FA]">
                    Mobile Hotspot (AP Mode)
                  </h2>
                  <p className="text-xs text-[#616977] dark:text-[#8E97A6]">
                    {hotspot.enabled
                      ? `Active · Sharing ${hotspot.shareFrom} on ${hotspot.maxCompatibility ? '2.4 GHz' : hotspot.band}`
                      : airplaneMode
                      ? 'Unavailable while Airplane Mode is active'
                      : 'Share your Fedora 45 internet connection via NetworkManager AP mode'}
                  </p>
                </div>
              </div>
              <ToggleSwitch
                checked={hotspot.enabled && !airplaneMode}
                disabled={airplaneMode}
                onChange={(enabled) => update({ enabled })}
                ariaLabel="Toggle Mobile Hotspot"
              />
            </div>

            <div className="grid grid-cols-1 gap-4 border-t border-[#EBEEF3] pt-4 dark:border-[#262B36] sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-[#5A6270] dark:text-[#9AA3B2]">
                  Network Name (SSID)
                </label>
                <input
                  type="text"
                  value={hotspot.ssid}
                  onChange={(e) => update({ ssid: e.target.value })}
                  className="mt-1.5 w-full rounded-lg border border-[#D4D9E3] bg-white px-3 py-2 text-sm text-[#14171F] dark:border-[#323846] dark:bg-[#14171F] dark:text-[#EEF0F4]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#5A6270] dark:text-[#9AA3B2]">
                  WPA3/WPA2 Passphrase
                </label>
                <div className="mt-1.5 flex gap-1.5">
                  <div className="relative flex-1">
                    <input
                      type={showKey ? 'text' : 'password'}
                      value={hotspot.passphrase}
                      onChange={(e) => update({ passphrase: e.target.value })}
                      className="w-full rounded-lg border border-[#D4D9E3] bg-white py-2 pr-9 pl-3 font-mono text-xs text-[#14171F] dark:border-[#323846] dark:bg-[#14171F] dark:text-[#EEF0F4]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowKey((s) => !s)}
                      className="absolute top-1/2 right-2.5 -translate-y-1/2 text-[#616977] hover:text-[#14171F]"
                      aria-label={showKey ? 'Hide passphrase' : 'Show passphrase'}
                    >
                      {showKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => update({ passphrase: generatePassphrase() })}
                    title="Generate random passphrase"
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#D4D9E3] text-[#3C4351] hover:bg-[#F3F5F8] dark:border-[#323846] dark:text-[#CBD2DE] dark:hover:bg-[#262C38]"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Instant Join QR Code */}
          <div className="flex shrink-0 flex-col items-center border-t border-[#EBEEF3] pt-5 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-6 dark:border-[#262B36]">
            <WifiQrCode
              ssid={hotspot.ssid || 'Fedora45-Workstation'}
              passphrase={hotspot.passphrase}
              security="WPA3-Personal"
              size={148}
            />
          </div>
        </div>
      </section>

      {/* Hotspot Policies (Windows + iOS Personal Hotspot parity) */}
      <section className="overflow-hidden rounded-xl border border-[#E2E5EC] bg-white dark:border-[#262B36] dark:bg-[#1A1E28]">
        <div className="border-b border-[#EBEEF3] px-5 py-3 dark:border-[#262B36]">
          <h3 className="text-sm font-semibold text-[#14171F] dark:text-[#F4F6FA]">
            Broadcast & Sharing Settings
          </h3>
        </div>
        <div className="divide-y divide-[#EBEEF3] dark:divide-[#262B36]">
          <SettingRow
            title="Share Internet Connection From"
            description="Uplink interface NAT-routed through NetworkManager ipv4.method=shared"
            control={
              <SegmentedControl<'enp4s0' | 'wlp0s20f3'>
                value={hotspot.shareFrom}
                onChange={(shareFrom) => update({ shareFrom })}
                options={[
                  { value: 'enp4s0', label: 'Ethernet (enp4s0)' },
                  { value: 'wlp0s20f3', label: 'Wi-Fi (wlp0s20f3)' },
                ]}
              />
            }
          />
          <SettingRow
            title="Network Band"
            description="Select AP radio spectrum (overridden to 2.4 GHz if Maximize Compatibility is on)"
            control={
              <SegmentedControl<'2.4 GHz' | '5 GHz' | '6 GHz'>
                value={hotspot.maxCompatibility ? '2.4 GHz' : hotspot.band}
                onChange={(band) => update({ band, maxCompatibility: band === '2.4 GHz' })}
                options={[
                  { value: '2.4 GHz', label: '2.4 GHz' },
                  { value: '5 GHz', label: '5 GHz' },
                  { value: '6 GHz', label: '6 GHz' },
                ]}
              />
            }
          />
          <SettingRow
            title="Maximize Compatibility (iOS Parity)"
            description="Force 2.4 GHz WPA2 fallback so legacy IoT and older devices can discover the AP"
            control={
              <ToggleSwitch
                checked={hotspot.maxCompatibility}
                onChange={(maxCompatibility) => update({ maxCompatibility })}
                ariaLabel="Maximize Compatibility"
              />
            }
          />
          <SettingRow
            title="Power Saving (Windows Parity)"
            description="Automatically turn off Mobile Hotspot when no clients remain connected for 10 minutes"
            control={
              <ToggleSwitch
                checked={hotspot.powerSaving}
                onChange={(powerSaving) => update({ powerSaving })}
                ariaLabel="Hotspot Power Saving"
              />
            }
          />
        </div>
      </section>

      {/* Connected Clients Table */}
      <section className="overflow-hidden rounded-xl border border-[#E2E5EC] bg-white dark:border-[#262B36] dark:bg-[#1A1E28]">
        <div className="flex items-center justify-between border-b border-[#EBEEF3] px-5 py-3 dark:border-[#262B36]">
          <h3 className="text-sm font-semibold text-[#14171F] dark:text-[#F4F6FA]">
            Connected Devices
          </h3>
          <span className="font-mono text-xs tabular-nums text-[#616977] dark:text-[#8E97A6]">
            {hotspot.enabled ? hotspot.clients.length : 0} / 8 max
          </span>
        </div>

        {!hotspot.enabled ? (
          <div className="px-5 py-8 text-center text-xs text-[#7A8291]">
            Turn on Mobile Hotspot to view connected DHCP leases on 10.42.0.0/24.
          </div>
        ) : hotspot.clients.length === 0 ? (
          <div className="px-5 py-8 text-center text-xs text-[#7A8291]">
            Hotspot is broadcasting. Waiting for client devices to join.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#EBEEF3] text-[#616977] dark:border-[#262B36] dark:text-[#8E97A6]">
                  <th className="px-5 py-2.5 font-medium">Device Name</th>
                  <th className="px-4 py-2.5 font-medium">IPv4 Lease</th>
                  <th className="px-4 py-2.5 font-medium">MAC Address</th>
                  <th className="px-4 py-2.5 text-right font-medium">Rx / Tx</th>
                  <th className="px-5 py-2.5 text-right font-medium">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EBEEF3] dark:divide-[#262B36]">
                {hotspot.clients.map((c) => (
                  <tr key={c.id}>
                    <td className="px-5 py-3 font-medium text-[#14171F] dark:text-[#EEF0F4]">
                      {c.hostname}
                      <div className="text-[11px] font-normal text-[#7A8291]">{c.connectedSince}</div>
                    </td>
                    <td className="px-4 py-3 font-mono tabular-nums text-[#3C4351] dark:text-[#CBD2DE]">
                      {c.ipAddress}
                    </td>
                    <td className="px-4 py-3 font-mono tabular-nums text-[#616977] dark:text-[#8E97A6]">
                      {c.macAddress}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-[#3C4351] dark:text-[#CBD2DE]">
                      {c.rxMb.toFixed(1)} / {c.txMb.toFixed(1)} MB
                    </td>
                    <td className="px-5 py-3 text-right">
                      <button
                        type="button"
                        onClick={() =>
                          update({ clients: hotspot.clients.filter((item) => item.id !== c.id) })
                        }
                        className="inline-flex items-center gap-1 text-xs font-medium text-[#DC2626] hover:underline dark:text-[#F87171]"
                      >
                        <UserX className="h-3.5 w-3.5" />
                        Disconnect
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
