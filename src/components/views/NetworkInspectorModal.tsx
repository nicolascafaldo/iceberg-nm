import { useState } from 'react';
import {
  X,
  Eye,
  EyeOff,
  Copy,
  Check,
  RefreshCw,
  Trash2,
  QrCode,
  ShieldAlert,
  Plus,
} from 'lucide-react';
import type {
  WifiNetwork,
  EthernetAdapter,
  DnsEncryption,
  IPv4Method,
  IPv6Method,
  PrivateMacMode,
  ProxyMode,
  NetworkProfileType,
} from '../../types/network';
import { SegmentedControl, SettingRow, ToggleSwitch } from '../ui/Primitives';
import { WifiQrCode } from '../ui/WifiQrCode';
import {
  formatLeaseDuration,
  generateLocallyAdministeredMac,
  isValidIpv4,
} from '../../utils/macUtils';

interface WifiInspectorProps {
  mode: 'wifi';
  network: WifiNetwork;
  permanentMac: string;
  onUpdate: (updated: WifiNetwork) => void;
  onForget: (id: string) => void;
  onDisconnect: (id: string) => void;
  onConnect: (id: string) => void;
  onClose: () => void;
}

interface EthInspectorProps {
  mode: 'ethernet';
  adapter: EthernetAdapter;
  onUpdate: (updated: EthernetAdapter) => void;
  onClose: () => void;
}

type InspectorProps = WifiInspectorProps | EthInspectorProps;

type InspectorTab = 'general' | 'ip' | 'dns' | 'proxy' | 'properties';

export function NetworkInspectorModal(props: InspectorProps) {
  const [tab, setTab] = useState<InspectorTab>('general');
  const [showPassword, setShowPassword] = useState(false);
  const [showQr, setShowQr] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [renewing, setRenewing] = useState(false);
  const [newDnsServer, setNewDnsServer] = useState('');
  const [newDomain, setNewDomain] = useState('');
  const [ipError, setIpError] = useState('');

  const isWifi = props.mode === 'wifi';
  const item = isWifi ? props.network : props.adapter;
  const title = isWifi ? props.network.ssid : props.adapter.displayName;

  const commit = (next: WifiNetwork | EthernetAdapter) => {
    if (props.mode === 'wifi') {
      props.onUpdate(next as WifiNetwork);
    } else {
      props.onUpdate(next as EthernetAdapter);
    }
  };

  const copyText = (key: string, text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1600);
  };

  const handleRenewLease = () => {
    setRenewing(true);
    setTimeout(() => {
      const updated = {
        ...item,
        ipv4: {
          ...item.ipv4,
          leaseObtained: 'Just now',
          leaseExpiresInSec: 86400,
        },
      };
      commit(updated);
      setRenewing(false);
    }, 550);
  };

  const handleAddDns = () => {
    const trimmed = newDnsServer.trim();
    if (!trimmed) return;
    if (item.dns.servers.includes(trimmed)) {
      setNewDnsServer('');
      return;
    }
    commit({
      ...item,
      dns: {
        ...item.dns,
        automatic: false,
        servers: [...item.dns.servers, trimmed],
      },
    });
    setNewDnsServer('');
  };

  const handleRemoveDns = (server: string) => {
    commit({
      ...item,
      dns: {
        ...item.dns,
        servers: item.dns.servers.filter((s) => s !== server),
      },
    });
  };

  const handleAddDomain = () => {
    const trimmed = newDomain.trim();
    if (!trimmed) return;
    if (!item.dns.searchDomains.includes(trimmed)) {
      commit({
        ...item,
        dns: {
          ...item.dns,
          searchDomains: [...item.dns.searchDomains, trimmed],
        },
      });
    }
    setNewDomain('');
  };

  const applyDnsPreset = (servers: string[], encryption: DnsEncryption) => {
    commit({
      ...item,
      dns: {
        ...item.dns,
        automatic: false,
        servers,
        encryption,
      },
    });
  };

  const buildAllPropertiesText = () => {
    const lines = [
      `Name: ${title}`,
      `UUID: ${item.uuid}`,
      `Profile (firewalld): ${item.networkProfile === 'private' ? 'Private (home)' : 'Public (public)'}`,
      `Low Data / Metered: ${item.lowDataMode ? 'Yes' : 'No'}`,
      `Limit IP Tracking: ${item.limitIpTracking ? 'Enabled' : 'Disabled'}`,
      `IPv4 Method: ${item.ipv4.method}`,
      `IPv4 Address: ${item.ipv4.address || '—'}`,
      `Subnet Mask: ${item.ipv4.subnetMask || '—'}`,
      `Default Gateway: ${item.ipv4.gateway || '—'}`,
      `IPv6 Address: ${item.ipv6.address || '—'}`,
      `Link-Local IPv6: ${item.ipv6.linkLocal || '—'}`,
      `DNS Servers: ${item.dns.servers.join(', ') || 'Automatic'}`,
      `DNS Encryption: ${item.dns.encryption}`,
      `Effective MAC: ${item.effectiveMac}`,
    ];
    if (isWifi) {
      lines.splice(
        1,
        0,
        `SSID: ${props.network.ssid}`,
        `BSSID: ${props.network.bssid}`,
        `Protocol: ${props.network.protocol}`,
        `Security: ${props.network.security}`,
        `Band / Channel: ${props.network.band} · Ch ${props.network.channel}`,
        `Link Speed (Rx/Tx): ${props.network.linkRxMbps} / ${props.network.linkTxMbps} Mbps`
      );
    } else {
      lines.splice(
        1,
        0,
        `Interface: ${props.adapter.iface}`,
        `Manufacturer: ${props.adapter.manufacturer}`,
        `Driver: ${props.adapter.driver}`,
        `Link Speed: ${props.adapter.speedMbps} Mbps ${props.adapter.fullDuplex ? 'Full Duplex' : 'Half Duplex'}`,
        `MTU: ${props.adapter.mtu}`
      );
    }
    return lines.join('\n');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label={`${title} network settings`}
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-[#DCE0E8] bg-[#F5F6F8] shadow-xl dark:border-[#2A303D] dark:bg-[#14171F]">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 border-b border-[#E2E5EC] bg-white px-5 py-4 dark:border-[#262B36] dark:bg-[#1A1E28]">
          <div className="min-w-0">
            <h2 className="truncate text-base font-semibold text-[#14171F] dark:text-[#F4F6FA]">
              {title}
            </h2>
            <p className="mt-0.5 truncate text-xs text-[#616977] dark:text-[#8E97A6]">
              {isWifi
                ? `${props.network.connected ? 'Connected' : props.network.saved ? 'Saved network' : 'Available'} · ${props.network.security} · ${props.network.band}`
                : `${props.adapter.iface} · ${props.adapter.connected ? `${props.adapter.speedMbps} Mbps` : 'Disconnected'} · ${props.adapter.driver}`}
            </p>
          </div>
          <button
            type="button"
            onClick={props.onClose}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[#5A6270] hover:bg-[#EBEEF3] hover:text-[#14171F] dark:text-[#9AA3B2] dark:hover:bg-[#262C38] dark:hover:text-white"
            aria-label="Close inspector"
          >
            <X className="h-4.5 w-4.5" />
          </button>
        </div>

        {/* Sub-Navigation */}
        <div className="flex items-center justify-between gap-3 overflow-x-auto border-b border-[#E2E5EC] bg-white px-5 py-2.5 dark:border-[#262B36] dark:bg-[#1A1E28]">
          <SegmentedControl<InspectorTab>
            value={tab}
            onChange={setTab}
            options={[
              { value: 'general', label: 'Policies & Privacy' },
              { value: 'ip', label: 'IPv4 & IPv6' },
              { value: 'dns', label: 'DNS & Encryption' },
              { value: 'proxy', label: 'HTTP Proxy' },
              { value: 'properties', label: 'Hardware Properties' },
            ]}
          />
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {tab === 'general' && (
            <>
              {/* Security Advisory for Open / WEP networks (iOS parity) */}
              {isWifi && (props.network.security === 'Open' || props.network.security === 'WEP') && (
                <div className="flex items-start gap-3 rounded-lg border border-[#F59E0B]/40 bg-[#FFFBEB] px-4 py-3 text-xs text-[#92400E] dark:border-[#D97706]/40 dark:bg-[#2A2112] dark:text-[#FCD34D]">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                  <div>
                    <div className="font-semibold">
                      {props.network.security === 'WEP' ? 'Weak Security (WEP)' : 'Open Network · Privacy Warning'}
                    </div>
                    <p className="mt-0.5 opacity-90">
                      {props.network.security === 'WEP'
                        ? 'WEP is deprecated and insecure. Configure the access point to use WPA2/WPA3-Personal (AES/SAE).'
                        : 'Traffic on this network is unencrypted. Keep Private Wi-Fi Address and Limit IP Address Tracking enabled.'}
                    </p>
                  </div>
                </div>
              )}

              {/* Primary Actions Row (Wi-Fi) */}
              {isWifi && (
                <div className="flex flex-wrap items-center gap-2.5">
                  {props.network.connected ? (
                    <button
                      type="button"
                      onClick={() => props.onDisconnect(props.network.id)}
                      className="rounded-lg border border-[#D4D9E3] bg-white px-4 py-2 text-xs font-medium text-[#14171F] hover:bg-[#F1F3F7] dark:border-[#323846] dark:bg-[#222733] dark:text-[#EEF0F4] dark:hover:bg-[#2B3140] whitespace-nowrap"
                    >
                      Disconnect
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => props.onConnect(props.network.id)}
                      className="rounded-lg bg-[#3584E4] px-4 py-2 text-xs font-medium text-white hover:bg-[#2A72CA] whitespace-nowrap"
                    >
                      Connect Now
                    </button>
                  )}

                  {props.network.saved && (
                    <>
                      <button
                        type="button"
                        onClick={() => setShowQr((s) => !s)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4D9E3] bg-white px-3.5 py-2 text-xs font-medium text-[#14171F] hover:bg-[#F1F3F7] dark:border-[#323846] dark:bg-[#222733] dark:text-[#EEF0F4] dark:hover:bg-[#2B3140] whitespace-nowrap"
                      >
                        <QrCode className="h-3.5 w-3.5" />
                        {showQr ? 'Hide QR Code' : 'Share via QR'}
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          props.onForget(props.network.id);
                          props.onClose();
                        }}
                        className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-[#FCA5A5] bg-white px-3.5 py-2 text-xs font-medium text-[#DC2626] hover:bg-[#FEF2F2] dark:border-[#7F1D1D] dark:bg-[#222733] dark:text-[#F87171] dark:hover:bg-[#2F1B1E] whitespace-nowrap"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Forget This Network
                      </button>
                    </>
                  )}
                </div>
              )}

              {/* Share Password & QR Drawer */}
              {isWifi && props.network.saved && props.network.security !== 'Open' && (
                <div className="divide-y divide-[#EBEEF3] rounded-xl border border-[#E2E5EC] bg-white dark:divide-[#262B36] dark:border-[#262B36] dark:bg-[#1A1E28]">
                  <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
                    <div>
                      <div className="text-sm font-medium text-[#14171F] dark:text-[#EEF0F4]">
                        Wi-Fi Security Key
                      </div>
                      <div className="mt-0.5 font-mono text-xs text-[#616977] dark:text-[#8E97A6]">
                        {props.network.passphrase
                          ? showPassword
                            ? props.network.passphrase
                            : '••••••••••••••••'
                          : props.network.eapIdentity
                          ? `802.1X Identity: ${props.network.eapIdentity}`
                          : 'Stored in NetworkManager Secret Agent (D-Bus)'}
                      </div>
                    </div>
                    {props.network.passphrase && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setShowPassword((v) => !v)}
                          className="inline-flex items-center gap-1 rounded-md border border-[#DCE0E8] px-2.5 py-1.5 text-xs font-medium text-[#3C4351] hover:bg-[#F3F5F8] dark:border-[#323846] dark:text-[#CBD2DE] dark:hover:bg-[#262C38]"
                        >
                          {showPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                          {showPassword ? 'Hide' : 'Reveal'}
                        </button>
                        <button
                          type="button"
                          onClick={() => copyText('pass', props.network.passphrase)}
                          className="inline-flex items-center gap-1 rounded-md border border-[#DCE0E8] px-2.5 py-1.5 text-xs font-medium text-[#3C4351] hover:bg-[#F3F5F8] dark:border-[#323846] dark:text-[#CBD2DE] dark:hover:bg-[#262C38]"
                        >
                          {copiedKey === 'pass' ? <Check className="h-3.5 w-3.5 text-[#16A34A]" /> : <Copy className="h-3.5 w-3.5" />}
                          {copiedKey === 'pass' ? 'Copied' : 'Copy'}
                        </button>
                      </div>
                    )}
                  </div>

                  {showQr && (
                    <div className="flex justify-center px-5 py-5">
                      <WifiQrCode
                        ssid={props.network.ssid}
                        passphrase={props.network.passphrase}
                        security={props.network.security}
                        hidden={props.network.hidden}
                      />
                    </div>
                  )}
                </div>
              )}

              {/* Unified iOS + Windows Connection Policies */}
              <div className="divide-y divide-[#EBEEF3] rounded-xl border border-[#E2E5EC] bg-white dark:divide-[#262B36] dark:border-[#262B36] dark:bg-[#1A1E28]">
                <SettingRow
                  title="Network Profile Type (firewalld)"
                  description={
                    item.networkProfile === 'private'
                      ? 'Private (zone: home) · Device is discoverable for local sharing and mDNS'
                      : 'Public (zone: public) · Recommended for cafes & untrusted networks'
                  }
                  control={
                    <SegmentedControl<NetworkProfileType>
                      value={item.networkProfile}
                      onChange={(val) => commit({ ...item, networkProfile: val })}
                      options={[
                        { value: 'public', label: 'Public' },
                        { value: 'private', label: 'Private' },
                      ]}
                    />
                  }
                />

                <SettingRow
                  title="Auto-Join / Connect Automatically"
                  description="Automatically activate this connection when available (NM autoconnect)"
                  control={
                    <ToggleSwitch
                      checked={item.autoJoin}
                      onChange={(val) => commit({ ...item, autoJoin: val })}
                      ariaLabel="Auto-Join"
                    />
                  }
                />

                {isWifi && (
                  <SettingRow
                    title="Auto-Login (Captive Portal)"
                    description="Automatically open sign-in portal detection when connecting to public hotspots"
                    control={
                      <ToggleSwitch
                        checked={props.network.autoLogin}
                        onChange={(val) => commit({ ...props.network, autoLogin: val })}
                        ariaLabel="Auto-Login"
                      />
                    }
                  />
                )}

                <SettingRow
                  title="Low Data Mode / Metered Connection"
                  description="Reduces background traffic, pauses dnf5 auto-metadata and cloud sync (NM_METERED_YES)"
                  control={
                    <ToggleSwitch
                      checked={item.lowDataMode}
                      onChange={(val) => commit({ ...item, lowDataMode: val })}
                      ariaLabel="Low Data Mode"
                    />
                  }
                />

                <SettingRow
                  title="Limit IP Address Tracking"
                  description="Enables DNS-over-TLS and RFC 8981 temporary IPv6 privacy addresses"
                  control={
                    <ToggleSwitch
                      checked={item.limitIpTracking}
                      onChange={(val) =>
                        commit({
                          ...item,
                          limitIpTracking: val,
                          ipv6: { ...item.ipv6, privacyTempAddresses: val },
                          dns: {
                            ...item.dns,
                            encryption: val
                              ? item.dns.encryption === 'off'
                                ? 'dot-strict'
                                : item.dns.encryption
                              : item.dns.encryption,
                          },
                        })
                      }
                      ariaLabel="Limit IP Address Tracking"
                    />
                  }
                />

                {isWifi && (
                  <SettingRow
                    title="Private Wi-Fi Address (Random Hardware Address)"
                    description={`Effective MAC: ${props.network.effectiveMac}`}
                    control={
                      <SegmentedControl<PrivateMacMode>
                        value={props.network.privateMacMode}
                        onChange={(mode) => {
                          const nextMac =
                            mode === 'off'
                              ? props.permanentMac
                              : mode === 'fixed'
                              ? generateLocallyAdministeredMac(props.network.ssid)
                              : generateLocallyAdministeredMac();
                          commit({
                            ...props.network,
                            privateMacMode: mode,
                            effectiveMac: nextMac,
                          });
                        }}
                        options={[
                          { value: 'off', label: 'Off' },
                          { value: 'fixed', label: 'Fixed' },
                          { value: 'rotating', label: 'Rotating' },
                        ]}
                      />
                    }
                  />
                )}
              </div>
            </>
          )}

          {tab === 'ip' && (
            <>
              {/* IPv4 Block */}
              <div className="divide-y divide-[#EBEEF3] rounded-xl border border-[#E2E5EC] bg-white dark:divide-[#262B36] dark:border-[#262B36] dark:bg-[#1A1E28]">
                <SettingRow
                  title="Configure IPv4"
                  description="DHCP automatic assignment, manual static addressing, or BootP"
                  control={
                    <SegmentedControl<IPv4Method>
                      value={item.ipv4.method}
                      onChange={(method) => {
                        setIpError('');
                        commit({ ...item, ipv4: { ...item.ipv4, method } });
                      }}
                      options={[
                        { value: 'automatic', label: 'Automatic' },
                        { value: 'manual', label: 'Manual' },
                        { value: 'bootp', label: 'BootP' },
                      ]}
                    />
                  }
                />

                <div className="grid grid-cols-1 gap-4 px-5 py-4 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-medium text-[#5A6270] dark:text-[#9AA3B2]">
                      IPv4 Address
                    </label>
                    <input
                      type="text"
                      value={item.ipv4.address}
                      disabled={item.ipv4.method !== 'manual'}
                      onChange={(e) => {
                        const val = e.target.value;
                        setIpError(val && !isValidIpv4(val) ? 'Enter a valid IPv4 address (e.g. 192.168.10.50)' : '');
                        commit({ ...item, ipv4: { ...item.ipv4, address: val } });
                      }}
                      placeholder="192.168.10.50"
                      className="mt-1.5 w-full rounded-lg border border-[#D4D9E3] bg-white px-3 py-2 font-mono text-sm tabular-nums text-[#14171F] disabled:bg-[#F5F6F8] disabled:text-[#616977] dark:border-[#323846] dark:bg-[#14171F] dark:text-[#EEF0F4] dark:disabled:bg-[#1E222B] dark:disabled:text-[#8E97A6]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#5A6270] dark:text-[#9AA3B2]">
                      Subnet Mask
                    </label>
                    <input
                      type="text"
                      value={item.ipv4.subnetMask}
                      disabled={item.ipv4.method !== 'manual'}
                      onChange={(e) =>
                        commit({ ...item, ipv4: { ...item.ipv4, subnetMask: e.target.value } })
                      }
                      placeholder="255.255.255.0"
                      className="mt-1.5 w-full rounded-lg border border-[#D4D9E3] bg-white px-3 py-2 font-mono text-sm tabular-nums text-[#14171F] disabled:bg-[#F5F6F8] disabled:text-[#616977] dark:border-[#323846] dark:bg-[#14171F] dark:text-[#EEF0F4] dark:disabled:bg-[#1E222B] dark:disabled:text-[#8E97A6]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#5A6270] dark:text-[#9AA3B2]">
                      Router / Default Gateway
                    </label>
                    <input
                      type="text"
                      value={item.ipv4.gateway}
                      disabled={item.ipv4.method !== 'manual'}
                      onChange={(e) =>
                        commit({ ...item, ipv4: { ...item.ipv4, gateway: e.target.value } })
                      }
                      placeholder="192.168.10.1"
                      className="mt-1.5 w-full rounded-lg border border-[#D4D9E3] bg-white px-3 py-2 font-mono text-sm tabular-nums text-[#14171F] disabled:bg-[#F5F6F8] disabled:text-[#616977] dark:border-[#323846] dark:bg-[#14171F] dark:text-[#EEF0F4] dark:disabled:bg-[#1E222B] dark:disabled:text-[#8E97A6]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#5A6270] dark:text-[#9AA3B2]">
                      DHCP Client ID
                    </label>
                    <input
                      type="text"
                      value={item.ipv4.dhcpClientId}
                      onChange={(e) =>
                        commit({ ...item, ipv4: { ...item.ipv4, dhcpClientId: e.target.value } })
                      }
                      placeholder="Optional client identifier"
                      className="mt-1.5 w-full rounded-lg border border-[#D4D9E3] bg-white px-3 py-2 font-mono text-sm text-[#14171F] dark:border-[#323846] dark:bg-[#14171F] dark:text-[#EEF0F4]"
                    />
                  </div>
                </div>

                {ipError && (
                  <div className="px-5 py-2 text-xs text-[#DC2626] dark:text-[#F87171]">{ipError}</div>
                )}

                {item.ipv4.method === 'automatic' && (
                  <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
                    <div className="text-xs text-[#616977] dark:text-[#8E97A6]">
                      Lease obtained: <span className="font-medium text-[#14171F] dark:text-[#EEF0F4]">{item.ipv4.leaseObtained}</span>
                      <span className="mx-1.5" aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{formatLeaseDuration(item.ipv4.leaseExpiresInSec)}</span>
                    </div>
                    <button
                      type="button"
                      onClick={handleRenewLease}
                      disabled={renewing}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4D9E3] bg-white px-3.5 py-1.5 text-xs font-medium text-[#14171F] hover:bg-[#F1F3F7] dark:border-[#323846] dark:bg-[#222733] dark:text-[#EEF0F4] dark:hover:bg-[#2B3140] whitespace-nowrap"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${renewing ? 'animate-spin' : ''}`} />
                      {renewing ? 'Renewing...' : 'Renew Lease'}
                    </button>
                  </div>
                )}
              </div>

              {/* IPv6 Block */}
              <div className="divide-y divide-[#EBEEF3] rounded-xl border border-[#E2E5EC] bg-white dark:divide-[#262B36] dark:border-[#262B36] dark:bg-[#1A1E28]">
                <SettingRow
                  title="Configure IPv6"
                  description="SLAAC / DHCPv6 automatic, static, link-local only, or disabled"
                  control={
                    <SegmentedControl<IPv6Method>
                      value={item.ipv6.method}
                      onChange={(method) => commit({ ...item, ipv6: { ...item.ipv6, method } })}
                      options={[
                        { value: 'automatic', label: 'Auto' },
                        { value: 'manual', label: 'Manual' },
                        { value: 'link-local', label: 'Link-Local' },
                        { value: 'disabled', label: 'Off' },
                      ]}
                    />
                  }
                />

                {item.ipv6.method !== 'disabled' && (
                  <div className="grid grid-cols-1 gap-4 px-5 py-4 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-medium text-[#5A6270] dark:text-[#9AA3B2]">
                        IPv6 Global Address
                      </label>
                      <input
                        type="text"
                        value={item.ipv6.address}
                        disabled={item.ipv6.method !== 'manual'}
                        onChange={(e) =>
                          commit({ ...item, ipv6: { ...item.ipv6, address: e.target.value } })
                        }
                        placeholder="2001:db8::1"
                        className="mt-1.5 w-full rounded-lg border border-[#D4D9E3] bg-white px-3 py-2 font-mono text-xs tabular-nums text-[#14171F] disabled:bg-[#F5F6F8] disabled:text-[#616977] dark:border-[#323846] dark:bg-[#14171F] dark:text-[#EEF0F4] dark:disabled:bg-[#1E222B] dark:disabled:text-[#8E97A6]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#5A6270] dark:text-[#9AA3B2]">
                        Link-Local Address
                      </label>
                      <input
                        type="text"
                        value={item.ipv6.linkLocal || 'fe80::/64'}
                        disabled
                        className="mt-1.5 w-full rounded-lg border border-[#D4D9E3] bg-[#F5F6F8] px-3 py-2 font-mono text-xs tabular-nums text-[#616977] dark:border-[#323846] dark:bg-[#1E222B] dark:text-[#8E97A6]"
                      />
                    </div>
                  </div>
                )}

                <SettingRow
                  title="RFC 8981 Temporary IPv6 Privacy Addresses"
                  description="Rotate ephemeral outbound IPv6 addresses to prevent cross-site host tracking"
                  control={
                    <ToggleSwitch
                      checked={item.ipv6.privacyTempAddresses}
                      onChange={(val) =>
                        commit({ ...item, ipv6: { ...item.ipv6, privacyTempAddresses: val } })
                      }
                      ariaLabel="IPv6 Privacy Extensions"
                    />
                  }
                />
              </div>
            </>
          )}

          {tab === 'dns' && (
            <div className="divide-y divide-[#EBEEF3] rounded-xl border border-[#E2E5EC] bg-white dark:divide-[#262B36] dark:border-[#262B36] dark:bg-[#1A1E28]">
              <SettingRow
                title="DNS Server Assignment"
                description="Use DHCP-provided resolvers or manually override with encrypted DNS"
                control={
                  <SegmentedControl<'auto' | 'manual'>
                    value={item.dns.automatic ? 'auto' : 'manual'}
                    onChange={(v) =>
                      commit({ ...item, dns: { ...item.dns, automatic: v === 'auto' } })
                    }
                    options={[
                      { value: 'auto', label: 'Automatic' },
                      { value: 'manual', label: 'Manual' },
                    ]}
                  />
                }
              />

              <SettingRow
                title="DNS Encryption (systemd-resolved / libnm)"
                description="Encrypt DNS queries using DNS-over-TLS (DoT) or DNS-over-HTTPS (DoH)"
                control={
                  <SegmentedControl<DnsEncryption>
                    value={item.dns.encryption}
                    onChange={(encryption) =>
                      commit({ ...item, dns: { ...item.dns, encryption } })
                    }
                    options={[
                      { value: 'off', label: 'Off' },
                      { value: 'dot-opportunistic', label: 'DoT Auto' },
                      { value: 'dot-strict', label: 'DoT Strict' },
                      { value: 'doh', label: 'DoH' },
                    ]}
                  />
                }
              />

              {/* Quick Encrypted DNS Presets */}
              <div className="px-5 py-3.5">
                <div className="text-xs font-medium text-[#5A6270] dark:text-[#9AA3B2]">
                  Quick Resolver Presets
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => applyDnsPreset(['1.1.1.1', '1.0.0.1'], 'dot-strict')}
                    className="rounded-lg border border-[#DCE0E8] px-3 py-1.5 text-xs font-medium text-[#14171F] hover:bg-[#F3F5F8] dark:border-[#323846] dark:text-[#EEF0F4] dark:hover:bg-[#262C38]"
                  >
                    Cloudflare (1.1.1.1 · DoT)
                  </button>
                  <button
                    type="button"
                    onClick={() => applyDnsPreset(['9.9.9.9', '149.112.112.112'], 'dot-strict')}
                    className="rounded-lg border border-[#DCE0E8] px-3 py-1.5 text-xs font-medium text-[#14171F] hover:bg-[#F3F5F8] dark:border-[#323846] dark:text-[#EEF0F4] dark:hover:bg-[#262C38]"
                  >
                    Quad9 (9.9.9.9 · DoT)
                  </button>
                  <button
                    type="button"
                    onClick={() => applyDnsPreset(['8.8.8.8', '8.8.4.4'], 'doh')}
                    className="rounded-lg border border-[#DCE0E8] px-3 py-1.5 text-xs font-medium text-[#14171F] hover:bg-[#F3F5F8] dark:border-[#323846] dark:text-[#EEF0F4] dark:hover:bg-[#262C38]"
                  >
                    Google (8.8.8.8 · DoH)
                  </button>
                </div>
              </div>

              {/* DNS Servers List */}
              <div className="px-5 py-4">
                <div className="text-xs font-medium text-[#5A6270] dark:text-[#9AA3B2]">
                  DNS Servers
                </div>
                <div className="mt-2 divide-y divide-[#EBEEF3] rounded-lg border border-[#E2E5EC] dark:divide-[#262B36] dark:border-[#2C3240]">
                  {item.dns.servers.length === 0 ? (
                    <div className="px-3 py-2.5 text-xs text-[#7A8291]">
                      Inherited automatically from DHCP
                    </div>
                  ) : (
                    item.dns.servers.map((srv) => (
                      <div key={srv} className="flex items-center justify-between px-3 py-2 text-sm">
                        <span className="font-mono tabular-nums text-[#14171F] dark:text-[#EEF0F4]">
                          {srv}
                        </span>
                        {!item.dns.automatic && (
                          <button
                            type="button"
                            onClick={() => handleRemoveDns(srv)}
                            className="text-xs font-medium text-[#DC2626] hover:underline dark:text-[#F87171]"
                          >
                            Remove
                          </button>
                        )}
                      </div>
                    ))
                  )}
                </div>

                {!item.dns.automatic && (
                  <div className="mt-2.5 flex gap-2">
                    <input
                      type="text"
                      value={newDnsServer}
                      onChange={(e) => setNewDnsServer(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && handleAddDns()}
                      placeholder="Add IPv4 or IPv6 DNS server (e.g. 1.1.1.1)"
                      className="flex-1 rounded-lg border border-[#D4D9E3] bg-white px-3 py-1.5 font-mono text-xs text-[#14171F] dark:border-[#323846] dark:bg-[#14171F] dark:text-[#EEF0F4]"
                    />
                    <button
                      type="button"
                      onClick={handleAddDns}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#3584E4] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#2A72CA] whitespace-nowrap"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add Server
                    </button>
                  </div>
                )}
              </div>

              {/* Search Domains */}
              <div className="px-5 py-4">
                <div className="text-xs font-medium text-[#5A6270] dark:text-[#9AA3B2]">
                  Search Domains
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-[#14171F] dark:text-[#EEF0F4]">
                  {item.dns.searchDomains.length === 0 ? (
                    <span className="text-[#7A8291]">None configured</span>
                  ) : (
                    item.dns.searchDomains.map((dom) => (
                      <span
                        key={dom}
                        className="inline-flex items-center gap-1.5 font-mono"
                      >
                        {dom}
                        <button
                          type="button"
                          onClick={() =>
                            commit({
                              ...item,
                              dns: {
                                ...item.dns,
                                searchDomains: item.dns.searchDomains.filter((d) => d !== dom),
                              },
                            })
                          }
                          className="text-[#DC2626] hover:underline"
                          aria-label={`Remove ${dom}`}
                        >
                          ×
                        </button>
                      </span>
                    ))
                  )}
                </div>
                <div className="mt-2.5 flex gap-2">
                  <input
                    type="text"
                    value={newDomain}
                    onChange={(e) => setNewDomain(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleAddDomain()}
                    placeholder="Add search domain (e.g. corp.local)"
                    className="flex-1 rounded-lg border border-[#D4D9E3] bg-white px-3 py-1.5 font-mono text-xs text-[#14171F] dark:border-[#323846] dark:bg-[#14171F] dark:text-[#EEF0F4]"
                  />
                  <button
                    type="button"
                    onClick={handleAddDomain}
                    className="rounded-lg border border-[#D4D9E3] bg-white px-3 py-1.5 text-xs font-medium text-[#14171F] hover:bg-[#F1F3F7] dark:border-[#323846] dark:bg-[#222733] dark:text-[#EEF0F4] whitespace-nowrap"
                  >
                    Add Domain
                  </button>
                </div>
              </div>
            </div>
          )}

          {tab === 'proxy' && (
            <div className="divide-y divide-[#EBEEF3] rounded-xl border border-[#E2E5EC] bg-white dark:divide-[#262B36] dark:border-[#262B36] dark:bg-[#1A1E28]">
              <SettingRow
                title="Configure HTTP Proxy (Per-Network)"
                description="Matches iOS HTTP Proxy (Off / Manual / Auto PAC) and libnm NMSettingProxy"
                control={
                  <SegmentedControl<ProxyMode>
                    value={item.proxy.mode}
                    onChange={(mode) => commit({ ...item, proxy: { ...item.proxy, mode } })}
                    options={[
                      { value: 'off', label: 'Off' },
                      { value: 'manual', label: 'Manual' },
                      { value: 'auto', label: 'Auto (PAC)' },
                    ]}
                  />
                }
              />

              {item.proxy.mode === 'auto' && (
                <div className="px-5 py-4">
                  <label className="block text-xs font-medium text-[#5A6270] dark:text-[#9AA3B2]">
                    PAC Script URL
                  </label>
                  <input
                    type="url"
                    value={item.proxy.pacUrl}
                    onChange={(e) =>
                      commit({ ...item, proxy: { ...item.proxy, pacUrl: e.target.value } })
                    }
                    placeholder="http://wpad.local/proxy.pac"
                    className="mt-1.5 w-full rounded-lg border border-[#D4D9E3] bg-white px-3 py-2 font-mono text-xs text-[#14171F] dark:border-[#323846] dark:bg-[#14171F] dark:text-[#EEF0F4]"
                  />
                </div>
              )}

              {item.proxy.mode === 'manual' && (
                <div className="space-y-4 px-5 py-4">
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-[#5A6270] dark:text-[#9AA3B2]">
                        Server Hostname / IP
                      </label>
                      <input
                        type="text"
                        value={item.proxy.httpHost}
                        onChange={(e) =>
                          commit({ ...item, proxy: { ...item.proxy, httpHost: e.target.value } })
                        }
                        placeholder="proxy.company.internal"
                        className="mt-1.5 w-full rounded-lg border border-[#D4D9E3] bg-white px-3 py-2 font-mono text-xs text-[#14171F] dark:border-[#323846] dark:bg-[#14171F] dark:text-[#EEF0F4]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#5A6270] dark:text-[#9AA3B2]">
                        Port
                      </label>
                      <input
                        type="number"
                        value={item.proxy.httpPort}
                        onChange={(e) =>
                          commit({
                            ...item,
                            proxy: { ...item.proxy, httpPort: Number(e.target.value) || 8080 },
                          })
                        }
                        className="mt-1.5 w-full rounded-lg border border-[#D4D9E3] bg-white px-3 py-2 font-mono text-xs tabular-nums text-[#14171F] dark:border-[#323846] dark:bg-[#14171F] dark:text-[#EEF0F4]"
                      />
                    </div>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-[#14171F] dark:text-[#EEF0F4]">
                      Proxy Authentication
                    </span>
                    <ToggleSwitch
                      checked={item.proxy.authEnabled}
                      onChange={(authEnabled) =>
                        commit({ ...item, proxy: { ...item.proxy, authEnabled } })
                      }
                      ariaLabel="Proxy Authentication"
                    />
                  </div>
                  {item.proxy.authEnabled && (
                    <div>
                      <label className="block text-xs font-medium text-[#5A6270] dark:text-[#9AA3B2]">
                        Username
                      </label>
                      <input
                        type="text"
                        value={item.proxy.username}
                        onChange={(e) =>
                          commit({ ...item, proxy: { ...item.proxy, username: e.target.value } })
                        }
                        placeholder="user@domain"
                        className="mt-1.5 w-full rounded-lg border border-[#D4D9E3] bg-white px-3 py-2 text-xs text-[#14171F] dark:border-[#323846] dark:bg-[#14171F] dark:text-[#EEF0F4]"
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {tab === 'properties' && (
            <div className="overflow-hidden rounded-xl border border-[#E2E5EC] bg-white dark:border-[#262B36] dark:bg-[#1A1E28]">
              <div className="flex items-center justify-between border-b border-[#EBEEF3] px-5 py-3 dark:border-[#262B36]">
                <span className="text-xs font-semibold text-[#14171F] dark:text-[#EEF0F4]">
                  Hardware & Connection Properties
                </span>
                <button
                  type="button"
                  onClick={() => copyText('all', buildAllPropertiesText())}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[#D4D9E3] px-2.5 py-1 text-xs font-medium text-[#14171F] hover:bg-[#F1F3F7] dark:border-[#323846] dark:text-[#EEF0F4] dark:hover:bg-[#262C38]"
                >
                  {copiedKey === 'all' ? (
                    <Check className="h-3.5 w-3.5 text-[#16A34A]" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  {copiedKey === 'all' ? 'Copied' : 'Copy All'}
                </button>
              </div>
              <dl className="divide-y divide-[#EBEEF3] text-xs dark:divide-[#262B36]">
                {(isWifi
                  ? [
                      ['SSID', props.network.ssid],
                      ['BSSID', props.network.bssid],
                      ['Protocol', props.network.protocol],
                      ['Security Type', props.network.security],
                      ['Network Band', props.network.band],
                      ['Channel', `Channel ${props.network.channel}`],
                      ['Signal Strength', `${props.network.signalDbm} dBm (${props.network.signalPercent}%)`],
                      ['Link Speed (Rx / Tx)', `${props.network.linkRxMbps} / ${props.network.linkTxMbps} Mbps`],
                      ['Effective MAC Address', props.network.effectiveMac],
                      ['Permanent Hardware MAC', props.permanentMac],
                      ['IPv4 Address', props.network.ipv4.address || '—'],
                      ['IPv6 Address', props.network.ipv6.address || '—'],
                      ['Link-Local IPv6', props.network.ipv6.linkLocal || '—'],
                      ['NetworkManager UUID', props.network.uuid],
                    ]
                  : [
                      ['Interface', props.adapter.iface],
                      ['Manufacturer', props.adapter.manufacturer],
                      ['Kernel Driver', props.adapter.driver],
                      ['Firmware', props.adapter.firmwareVersion],
                      ['Link Speed & Duplex', `${props.adapter.speedMbps} Mbps ${props.adapter.fullDuplex ? 'Full' : 'Half'}`],
                      ['MTU', `${props.adapter.mtu} bytes`],
                      ['Permanent MAC', props.adapter.permanentMac],
                      ['Effective MAC', props.adapter.effectiveMac],
                      ['IPv4 Address', props.adapter.ipv4.address || '—'],
                      ['Default Gateway', props.adapter.ipv4.gateway || '—'],
                      ['IPv6 Address', props.adapter.ipv6.address || '—'],
                      ['NetworkManager UUID', props.adapter.uuid],
                    ]
                ).map(([k, v]) => (
                  <div key={k} className="grid grid-cols-3 gap-4 px-5 py-2.5">
                    <dt className="text-[#616977] dark:text-[#8E97A6]">{k}</dt>
                    <dd className="col-span-2 truncate text-right font-mono tabular-nums text-[#14171F] dark:text-[#EEF0F4]">
                      {v}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-[#E2E5EC] bg-white px-5 py-3 dark:border-[#262B36] dark:bg-[#1A1E28]">
          <span className="text-xs text-[#616977] dark:text-[#8E97A6]">
            Changes commit immediately to NetworkManager profile
          </span>
          <button
            type="button"
            onClick={props.onClose}
            className="rounded-lg bg-[#3584E4] px-4 py-2 text-xs font-medium text-white hover:bg-[#2A72CA] whitespace-nowrap"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
