import { useRef, useState } from 'react';
import {
  Shield,
  Plus,
  Trash2,
  X,
  KeyRound,
  QrCode,
  Download,
  Copy,
  Check,
  Upload,
  RefreshCw,
  Globe,
  FileCode2,
  ArrowRight,
  Server,
  ChevronDown,
  ChevronRight,
  Terminal,
} from 'lucide-react';
import type {
  SystemProxyConfig,
  TorBridgeType,
  TorConfig,
  TorExitCountry,
  TorMode,
  VpnProfile,
  WireGuardPeer,
  WireGuardServerConfig,
} from '../../types/network';
import { SegmentedControl, SettingRow, ToggleSwitch } from '../ui/Primitives';
import { WireGuardQrCode } from '../ui/WireGuardQrCode';
import { FedoraRecoveryModal } from './FedoraRecoveryModal';
import { TorAdvancedPanel } from './TorAdvancedPanel';
import {
  allocateNextPeerIp,
  buildNftablesScript,
  buildNmKeyfilePreview,
  buildTorrcDropIn,
  buildWireGuardPeerConf,
  buildWireGuardServerConf,
  generateV3OnionAddress,
  generateWireGuardKeypair,
  parseWireGuardConf,
  triggerTextDownload,
} from '../../utils/wireguardCrypto';

interface VpnProxyViewProps {
  vpns: VpnProfile[];
  wireGuardServer: WireGuardServerConfig;
  tor: TorConfig;
  systemProxy: SystemProxyConfig;
  onToggleVpn: (id: string) => void;
  onUpdateVpn: (updated: VpnProfile) => void;
  onAddVpn: (profile: VpnProfile) => void;
  onDeleteVpn: (id: string) => void;
  onUpdateWireGuardServer: (updated: WireGuardServerConfig) => void;
  onUpdateTor: (updated: TorConfig) => void;
  onToggleTor: (enabled: boolean) => void;
  onRotateTorCircuit: () => void;
  onUpdateSystemProxy: (updated: SystemProxyConfig) => void;
  onNotify: (msg: string) => void;
}

type VpnSubTab = 'wg-server' | 'tunnels' | 'tor' | 'proxy';

const TOR_MODES: { value: TorMode; label: string; detail: string }[] = [
  {
    value: 'socks5',
    label: 'SOCKS5 Proxy',
    detail: 'Expose local 127.0.0.1:9050 SOCKS5 + DNS for apps & browsers',
  },
  {
    value: 'transparent',
    label: 'Transparent System-Wide',
    detail: 'Redirect all TCP & DNS through Tor TransPort via nftables',
  },
  {
    value: 'onion-over-vpn',
    label: 'WireGuard → Tor',
    detail: 'ISP sees WireGuard tunnel; destinations see Tor exit relay',
  },
  {
    value: 'vpn-over-tor',
    label: 'Tor → WireGuard',
    detail: 'Hide WireGuard endpoint behind Tor entry/middle/exit hops',
  },
];

export function VpnProxyView({
  vpns,
  wireGuardServer,
  tor,
  systemProxy,
  onToggleVpn,
  onUpdateVpn,
  onAddVpn,
  onDeleteVpn,
  onUpdateWireGuardServer,
  onUpdateTor,
  onToggleTor,
  onRotateTorCircuit,
  onUpdateSystemProxy,
  onNotify,
}: VpnProxyViewProps) {
  const [subTab, setSubTab] = useState<VpnSubTab>('wg-server');

  // Self-Hosted WireGuard modals & disclosures
  const [showAddPeerModal, setShowAddPeerModal] = useState(false);
  const [peerName, setPeerName] = useState('');
  const [peerDeviceType, setPeerDeviceType] = useState<WireGuardPeer['deviceType']>('iOS');
  const [peerFullTunnel, setPeerFullTunnel] = useState(true);
  const [peerCustomAllowedIps, setPeerCustomAllowedIps] = useState('');
  const [peerEndpoint, setPeerEndpoint] = useState('');
  const [peerKeepalive, setPeerKeepalive] = useState(25);
  const [qrPeerId, setQrPeerId] = useState<string | null>(null);
  const [showServerConfModal, setShowServerConfModal] = useState(false);
  const [serverConfTab, setServerConfTab] = useState<'wg' | 'nm' | 'nft'>('wg');
  const [showWgAdvanced, setShowWgAdvanced] = useState(false);
  const [showRecoveryModal, setShowRecoveryModal] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Client VPN modals
  const [expandedVpnId, setExpandedVpnId] = useState<string | null>(null);
  const [showAddVpnModal, setShowAddVpnModal] = useState(false);
  const [showImportConfModal, setShowImportConfModal] = useState(false);
  const [vpnName, setVpnName] = useState('');
  const [vpnProtocol, setVpnProtocol] = useState<'WireGuard' | 'OpenVPN' | 'IKEv2'>('WireGuard');
  const [vpnEndpoint, setVpnEndpoint] = useState('');
  const [vpnTunnelIp, setVpnTunnelIp] = useState('10.200.90.4/32');
  const [vpnPeerPubKey, setVpnPeerPubKey] = useState('');
  const [vpnPrivKey, setVpnPrivKey] = useState('');
  const [vpnPubKey, setVpnPubKey] = useState('');
  const [vpnKillSwitch, setVpnKillSwitch] = useState(true);
  const [importConfName, setImportConfName] = useState('');
  const [importConfText, setImportConfText] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Tor modal
  const [showTorrcModal, setShowTorrcModal] = useState(false);

  const copyWithFeedback = (id: string, text: string, label: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedId(id);
    onNotify(`Copied ${label} to clipboard`);
    window.setTimeout(() => {
      setCopiedId((curr) => (curr === id ? null : curr));
    }, 1800);
  };

  const handleToggleServer = (enabled: boolean) => {
    onUpdateWireGuardServer({ ...wireGuardServer, enabled });
    onNotify(
      enabled
        ? `WireGuard server ${wireGuardServer.iface} listening on UDP/${wireGuardServer.listenPort}`
        : `WireGuard server ${wireGuardServer.iface} stopped`
    );
  };

  const handleRotateServerKeys = () => {
    const kp = generateWireGuardKeypair();
    onUpdateWireGuardServer({
      ...wireGuardServer,
      privateKey: kp.privateKey,
      publicKey: kp.publicKey,
    });
    onNotify('Generated new Curve25519 keypair for WireGuard server');
  };

  const handleAddPeer = (e: React.FormEvent) => {
    e.preventDefault();
    if (!peerName.trim()) return;
    const kp = generateWireGuardKeypair();
    const { ipv4, ipv6 } = allocateNextPeerIp(wireGuardServer);
    const created: WireGuardPeer = {
      id: `wg-peer-${Date.now()}`,
      name: peerName.trim(),
      deviceType: peerDeviceType,
      publicKey: kp.publicKey,
      privateKey: kp.privateKey,
      presharedKey: kp.presharedKey,
      tunnelIpV4: ipv4,
      tunnelIpV6: ipv6,
      fullTunnel: peerFullTunnel,
      customAllowedIps: peerCustomAllowedIps.trim() || undefined,
      endpoint: peerEndpoint.trim() || undefined,
      persistentKeepalive: peerKeepalive,
      enabled: true,
      latestHandshake: 'Awaiting first handshake',
      rxMb: 0,
      txMb: 0,
    };
    onUpdateWireGuardServer({
      ...wireGuardServer,
      peers: [...wireGuardServer.peers, created],
    });
    setPeerName('');
    setPeerCustomAllowedIps('');
    setPeerEndpoint('');
    setShowAddPeerModal(false);
    setQrPeerId(created.id);
    onNotify(`Provisioned peer "${created.name}" (${ipv4})`);
  };

  const handleCreateVpn = (e: React.FormEvent) => {
    e.preventDefault();
    if (!vpnName.trim() || !vpnEndpoint.trim()) return;
    const kp =
      vpnProtocol === 'WireGuard' && !vpnPrivKey
        ? generateWireGuardKeypair()
        : { privateKey: vpnPrivKey, publicKey: vpnPubKey, presharedKey: '' };

    onAddVpn({
      id: `vpn-${Date.now()}`,
      name: vpnName.trim(),
      protocol: vpnProtocol,
      endpoint: vpnEndpoint.trim(),
      connected: false,
      autoConnect: false,
      killSwitch: vpnKillSwitch,
      allowOnMetered: true,
      allowOnRoaming: false,
      splitTunnel: false,
      tunnelIp: vpnTunnelIp.trim() || '10.200.90.4/32',
      dnsServer: '1.1.1.1',
      connectedSeconds: 0,
      ...(vpnProtocol === 'WireGuard'
        ? {
            privateKey: kp.privateKey,
            publicKey: kp.publicKey,
            peerPublicKey: vpnPeerPubKey.trim(),
            allowedIps: '0.0.0.0/0, ::/0',
            mtu: 1420,
            persistentKeepalive: 25,
            latestHandshake: 'Not connected',
            rxMb: 0,
            txMb: 0,
          }
        : {}),
    });
    setVpnName('');
    setVpnEndpoint('');
    setVpnPeerPubKey('');
    setVpnPrivKey('');
    setVpnPubKey('');
    setShowAddVpnModal(false);
    onNotify(`Saved ${vpnProtocol} tunnel "${vpnName.trim()}"`);
  };

  const handleImportConfSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseWireGuardConf(
      importConfText,
      importConfName.trim() || 'Imported WireGuard Tunnel'
    );
    if (!parsed) {
      setImportError('Could not find valid [Interface] or [Peer] entries in this .conf.');
      return;
    }
    onAddVpn({
      id: `vpn-wg-import-${Date.now()}`,
      name: parsed.name,
      protocol: 'WireGuard',
      endpoint: parsed.endpoint || '0.0.0.0:51820',
      connected: false,
      autoConnect: false,
      killSwitch: true,
      allowOnMetered: true,
      allowOnRoaming: false,
      splitTunnel: !parsed.allowedIps.includes('0.0.0.0/0'),
      tunnelIp: parsed.address,
      tunnelIpV6: parsed.addressV6,
      dnsServer: parsed.dns,
      connectedSeconds: 0,
      privateKey: parsed.privateKey,
      peerPublicKey: parsed.peerPublicKey,
      presharedKey: parsed.presharedKey,
      allowedIps: parsed.allowedIps,
      mtu: parsed.mtu,
      listenPort: parsed.listenPort,
      table: parsed.table,
      fwmark: parsed.fwmark,
      saveConfig: parsed.saveConfig,
      peerRoutes: true,
      firewallZone: 'trusted',
      preUp: parsed.preUp,
      postUp: parsed.postUp,
      preDown: parsed.preDown,
      postDown: parsed.postDown,
      persistentKeepalive: parsed.persistentKeepalive,
      latestHandshake: 'Imported · ready',
      rxMb: 0,
      txMb: 0,
    });
    setImportConfName('');
    setImportConfText('');
    setImportError(null);
    setShowImportConfModal(false);
    onNotify(`Imported WireGuard profile "${parsed.name}"`);
  };

  const handleConfFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const baseName = file.name.replace(/\.conf$/i, '');
    if (!importConfName) setImportConfName(baseName);
    const reader = new FileReader();
    reader.onload = () => {
      setImportConfText(String(reader.result ?? ''));
      setImportError(null);
    };
    reader.readAsText(file);
  };

  const selectedQrPeer = qrPeerId
    ? wireGuardServer.peers.find((p) => p.id === qrPeerId) ?? null
    : null;
  const selectedQrPeerConf = selectedQrPeer
    ? buildWireGuardPeerConf(wireGuardServer, selectedQrPeer)
    : '';
  const serverConfText = buildWireGuardServerConf(wireGuardServer);
  const nmKeyfileText = buildNmKeyfilePreview(wireGuardServer);
  const nftablesText = buildNftablesScript(wireGuardServer, tor);
  const torrcText = buildTorrcDropIn(tor);
  const activeClientVpn = vpns.find((v) => v.connected);

  return (
    <div className="space-y-6">
      {/* Clean Workspace Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedControl<VpnSubTab>
          value={subTab}
          onChange={setSubTab}
          options={[
            { value: 'wg-server', label: 'Self-Hosted WireGuard' },
            { value: 'tunnels', label: 'VPN Tunnels' },
            { value: 'tor', label: 'Tor Network' },
            { value: 'proxy', label: 'System Proxy' },
          ]}
        />
        <div className="flex flex-wrap items-center gap-3 text-xs text-[#616977] dark:text-[#8E97A6]">
          <div>
            <span>
              WG Server:{' '}
              <strong
                className={
                  wireGuardServer.enabled
                    ? 'font-semibold text-[#16A34A] dark:text-[#4ADE80]'
                    : 'font-medium text-[#14171F] dark:text-[#DCE2EC]'
                }
              >
                {wireGuardServer.enabled ? `Active (${wireGuardServer.iface})` : 'Stopped'}
              </strong>
            </span>
            <span className="mx-2" aria-hidden="true">·</span>
            <span>
              Tor:{' '}
              <strong
                className={
                  tor.enabled
                    ? 'font-semibold text-[#16A34A] dark:text-[#4ADE80]'
                    : 'font-medium text-[#14171F] dark:text-[#DCE2EC]'
                }
              >
                {tor.enabled ? `Bootstrapped ${tor.bootstrapPercent}%` : 'Off'}
              </strong>
            </span>
          </div>
          <button
            type="button"
            onClick={() => setShowRecoveryModal(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4D9E3] bg-white px-2.5 py-1.5 text-xs font-medium text-[#14171F] hover:bg-[#F3F5F8] dark:border-[#323846] dark:bg-[#222733] dark:text-[#EEF0F4] dark:hover:bg-[#2B3140] whitespace-nowrap"
          >
            <Terminal className="h-3.5 w-3.5" />
            Paths & Recovery
          </button>
        </div>
      </div>

      {/* ===================================================================== */}
      {/* TAB 1: SELF-HOSTED WIREGUARD SERVER WRAPPER                           */}
      {/* ===================================================================== */}
      {subTab === 'wg-server' && (
        <>
          <section className="overflow-hidden rounded-xl border border-[#E2E5EC] bg-white dark:border-[#262B36] dark:bg-[#1A1E28]">
            <div className="flex flex-col gap-4 border-b border-[#EBEEF3] px-5 py-4 sm:flex-row sm:items-center sm:justify-between dark:border-[#262B36]">
              <div className="flex items-start gap-3">
                <Server
                  className={`mt-0.5 h-5 w-5 shrink-0 ${
                    wireGuardServer.enabled
                      ? 'text-[#16A34A] dark:text-[#4ADE80]'
                      : 'text-[#616977] dark:text-[#8E97A6]'
                  }`}
                />
                <div>
                  <div className="flex flex-wrap items-center gap-x-2">
                    <h2 className="text-sm font-semibold text-[#14171F] dark:text-[#F4F6FA]">
                      {wireGuardServer.name}
                    </h2>
                    <span
                      className={`text-xs font-semibold ${
                        wireGuardServer.enabled
                          ? 'text-[#16A34A] dark:text-[#4ADE80]'
                          : 'text-[#616977] dark:text-[#8E97A6]'
                      }`}
                    >
                      {wireGuardServer.enabled ? 'Listening' : 'Stopped'}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-[#616977] dark:text-[#8E97A6]">
                    <span className="font-mono">{wireGuardServer.iface}</span>
                    <span className="mx-1.5" aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">UDP/{wireGuardServer.listenPort}</span>
                    <span className="mx-1.5" aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{wireGuardServer.subnetV4}</span>
                    <span className="mx-1.5" aria-hidden="true">·</span>
                    <span>
                      {wireGuardServer.peers.filter((p) => p.enabled).length} active peers
                    </span>
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setShowServerConfModal(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4D9E3] bg-white px-3 py-1.5 text-xs font-medium text-[#14171F] hover:bg-[#F3F5F8] dark:border-[#323846] dark:bg-[#222733] dark:text-[#EEF0F4] dark:hover:bg-[#2B3140] whitespace-nowrap"
                >
                  <FileCode2 className="h-3.5 w-3.5" />
                  Server .conf
                </button>
                <ToggleSwitch
                  checked={wireGuardServer.enabled}
                  onChange={handleToggleServer}
                  ariaLabel="Toggle self-hosted WireGuard server"
                />
              </div>
            </div>

            {/* Keypair & Endpoint Configuration Grid */}
            <div className="space-y-4 px-5 py-4">
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <div className="md:col-span-2">
                  <label className="block text-xs font-medium text-[#5A6270] dark:text-[#9AA3B2]">
                    Server Curve25519 Public Key
                  </label>
                  <div className="mt-1 flex items-center gap-2">
                    <input
                      type="text"
                      readOnly
                      value={wireGuardServer.publicKey}
                      className="w-full rounded-lg border border-[#D4D9E3] bg-[#F8F9FB] px-3 py-1.5 font-mono text-xs text-[#14171F] dark:border-[#323846] dark:bg-[#14171F] dark:text-[#EEF0F4]"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        copyWithFeedback('srv-pub', wireGuardServer.publicKey, 'server public key')
                      }
                      aria-label="Copy server public key"
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#D4D9E3] text-[#4E5664] hover:bg-[#F3F5F8] dark:border-[#323846] dark:text-[#9AA3B2] dark:hover:bg-[#222733]"
                    >
                      {copiedId === 'srv-pub' ? (
                        <Check className="h-3.5 w-3.5 text-[#16A34A]" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={handleRotateServerKeys}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4D9E3] px-3 py-1.5 text-xs font-medium text-[#14171F] hover:bg-[#F3F5F8] dark:border-[#323846] dark:text-[#EEF0F4] dark:hover:bg-[#222733] whitespace-nowrap"
                    >
                      <KeyRound className="h-3.5 w-3.5" />
                      Rotate Keys
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#5A6270] dark:text-[#9AA3B2]">
                    Interface & Listen Port
                  </label>
                  <div className="mt-1 flex items-center gap-2">
                    <input
                      type="text"
                      value={wireGuardServer.iface}
                      onChange={(e) =>
                        onUpdateWireGuardServer({ ...wireGuardServer, iface: e.target.value })
                      }
                      className="w-24 rounded-lg border border-[#D4D9E3] bg-white px-2.5 py-1.5 font-mono text-xs text-[#14171F] dark:border-[#323846] dark:bg-[#14171F] dark:text-[#EEF0F4]"
                    />
                    <input
                      type="number"
                      min={1024}
                      max={65535}
                      value={wireGuardServer.listenPort}
                      onChange={(e) =>
                        onUpdateWireGuardServer({
                          ...wireGuardServer,
                          listenPort: Number(e.target.value) || 51820,
                        })
                      }
                      className="w-full rounded-lg border border-[#D4D9E3] bg-white px-2.5 py-1.5 font-mono text-xs tabular-nums text-[#14171F] dark:border-[#323846] dark:bg-[#14171F] dark:text-[#EEF0F4]"
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <label className="block text-xs font-medium text-[#5A6270] dark:text-[#9AA3B2]">
                    Public Endpoint (Host:Port)
                  </label>
                  <input
                    type="text"
                    value={wireGuardServer.publicEndpoint}
                    onChange={(e) =>
                      onUpdateWireGuardServer({
                        ...wireGuardServer,
                        publicEndpoint: e.target.value,
                      })
                    }
                    placeholder="vpn.yourdomain.com:51820"
                    className="mt-1 w-full rounded-lg border border-[#D4D9E3] bg-white px-3 py-1.5 font-mono text-xs text-[#14171F] dark:border-[#323846] dark:bg-[#14171F] dark:text-[#EEF0F4]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#5A6270] dark:text-[#9AA3B2]">
                    Tunnel IPv4 CIDR
                  </label>
                  <input
                    type="text"
                    value={wireGuardServer.subnetV4}
                    onChange={(e) =>
                      onUpdateWireGuardServer({ ...wireGuardServer, subnetV4: e.target.value })
                    }
                    className="mt-1 w-full rounded-lg border border-[#D4D9E3] bg-white px-3 py-1.5 font-mono text-xs tabular-nums text-[#14171F] dark:border-[#323846] dark:bg-[#14171F] dark:text-[#EEF0F4]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#5A6270] dark:text-[#9AA3B2]">
                    Client DNS Servers
                  </label>
                  <input
                    type="text"
                    value={wireGuardServer.dnsServers}
                    onChange={(e) =>
                      onUpdateWireGuardServer({ ...wireGuardServer, dnsServers: e.target.value })
                    }
                    className="mt-1 w-full rounded-lg border border-[#D4D9E3] bg-white px-3 py-1.5 font-mono text-xs text-[#14171F] dark:border-[#323846] dark:bg-[#14171F] dark:text-[#EEF0F4]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#5A6270] dark:text-[#9AA3B2]">
                    Upstream NAT Adapter & MTU
                  </label>
                  <div className="mt-1 flex items-center gap-2">
                    <select
                      value={wireGuardServer.upstreamIface}
                      onChange={(e) =>
                        onUpdateWireGuardServer({
                          ...wireGuardServer,
                          upstreamIface: e.target.value as 'enp4s0' | 'wlp0s20f3',
                        })
                      }
                      className="w-full rounded-lg border border-[#D4D9E3] bg-white px-2.5 py-1.5 font-mono text-xs text-[#14171F] dark:border-[#323846] dark:bg-[#14171F] dark:text-[#EEF0F4]"
                    >
                      <option value="enp4s0">enp4s0 (Eth)</option>
                      <option value="wlp0s20f3">wlp0s20f3 (Wi-Fi)</option>
                    </select>
                    <input
                      type="number"
                      min={1280}
                      max={1500}
                      value={wireGuardServer.mtu}
                      onChange={(e) =>
                        onUpdateWireGuardServer({
                          ...wireGuardServer,
                          mtu: Number(e.target.value) || 1420,
                        })
                      }
                      className="w-20 rounded-lg border border-[#D4D9E3] bg-white px-2 py-1.5 font-mono text-xs tabular-nums text-[#14171F] dark:border-[#323846] dark:bg-[#14171F] dark:text-[#EEF0F4]"
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="divide-y divide-[#EBEEF3] border-t border-[#EBEEF3] dark:divide-[#262B36] dark:border-[#262B36]">
              <SettingRow
                title="IPv4 / IPv6 Forwarding & nftables NAT Masquerade"
                description="Automatically configure sysctl ip_forward and nftables postrouting masquerade on upstream interface"
                control={
                  <ToggleSwitch
                    checked={wireGuardServer.enableNatMasquerade}
                    onChange={(enableNatMasquerade) =>
                      onUpdateWireGuardServer({
                        ...wireGuardServer,
                        enableNatMasquerade,
                        enableIpForward: enableNatMasquerade,
                      })
                    }
                    ariaLabel="Enable NAT masquerade"
                  />
                }
              />
              <SettingRow
                title="Route WireGuard Peers Out Through Tor"
                description="Forward connected WireGuard client traffic through Tor TransPort (9040) & DNSPort (9053) for Onion-over-VPN"
                control={
                  <ToggleSwitch
                    checked={wireGuardServer.routeClientsViaTor}
                    onChange={(routeClientsViaTor) => {
                      onUpdateWireGuardServer({
                        ...wireGuardServer,
                        routeClientsViaTor,
                        mtu: routeClientsViaTor ? 1280 : 1420,
                      });
                      if (routeClientsViaTor && !tor.enabled) {
                        onToggleTor(true);
                        onUpdateTor({ ...tor, enabled: true, mode: 'onion-over-vpn' });
                      }
                      onNotify(
                        routeClientsViaTor
                          ? 'WireGuard gateway chained into Tor TransPort (MTU 1280)'
                          : 'WireGuard gateway reverted to direct NAT egress'
                      );
                    }}
                    ariaLabel="Route WireGuard clients through Tor"
                  />
                }
              />
              <SettingRow
                title="Enforce nftables Kill Switch"
                description="Drop non-tunnel outbound packets outside wg0 using isolated table inet waynet_wg (recoverable via waynet-ctl flush-firewall)"
                control={
                  <ToggleSwitch
                    checked={wireGuardServer.killSwitch}
                    onChange={(killSwitch) =>
                      onUpdateWireGuardServer({ ...wireGuardServer, killSwitch })
                    }
                    ariaLabel="Enable WireGuard kill switch"
                  />
                }
              />
              <SettingRow
                title="Start Self-Hosted Server at Boot"
                description="Persist NetworkManager wireguard connection with autoconnect=true across Fedora 44/45 reboots"
                control={
                  <ToggleSwitch
                    checked={wireGuardServer.autoStartOnBoot}
                    onChange={(autoStartOnBoot) =>
                      onUpdateWireGuardServer({ ...wireGuardServer, autoStartOnBoot })
                    }
                    ariaLabel="Auto start WireGuard server on boot"
                  />
                }
              />
            </div>

            {/* Collapsible Advanced WireGuard [Interface] & NetworkManager Directives */}
            <div className="border-t border-[#EBEEF3] dark:border-[#262B36]">
              <button
                type="button"
                onClick={() => setShowWgAdvanced((v) => !v)}
                className="flex w-full items-center justify-between px-5 py-3 text-left text-xs font-semibold text-[#3C4351] hover:bg-[#FAFBFD] dark:text-[#CBD2DE] dark:hover:bg-[#1E232F]"
              >
                <span>Advanced WireGuard Options (IPv6, Table, FwMark, firewalld Zone, Pre/Post Hooks)</span>
                {showWgAdvanced ? (
                  <ChevronDown className="h-4 w-4 text-[#616977]" />
                ) : (
                  <ChevronRight className="h-4 w-4 text-[#616977]" />
                )}
              </button>

              {showWgAdvanced && (
                <div className="space-y-4 border-t border-[#EBEEF3] bg-[#FAFBFD] px-5 py-4 dark:border-[#262B36] dark:bg-[#14171F]">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <div>
                      <label className="block text-xs font-medium text-[#5A6270] dark:text-[#9AA3B2]">
                        Tunnel IPv6 CIDR
                      </label>
                      <input
                        type="text"
                        value={wireGuardServer.subnetV6}
                        onChange={(e) =>
                          onUpdateWireGuardServer({ ...wireGuardServer, subnetV6: e.target.value })
                        }
                        placeholder="fd45:7767::1/64"
                        className="mt-1 w-full rounded-lg border border-[#D4D9E3] bg-white px-2.5 py-1.5 font-mono text-xs text-[#14171F] dark:border-[#323846] dark:bg-[#1A1E28] dark:text-[#EEF0F4]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#5A6270] dark:text-[#9AA3B2]">
                        Routing Table
                      </label>
                      <input
                        type="text"
                        value={wireGuardServer.table}
                        onChange={(e) =>
                          onUpdateWireGuardServer({ ...wireGuardServer, table: e.target.value })
                        }
                        placeholder="auto | off | 51820"
                        className="mt-1 w-full rounded-lg border border-[#D4D9E3] bg-white px-2.5 py-1.5 font-mono text-xs text-[#14171F] dark:border-[#323846] dark:bg-[#1A1E28] dark:text-[#EEF0F4]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#5A6270] dark:text-[#9AA3B2]">
                        FwMark (Hex / Decimal)
                      </label>
                      <input
                        type="text"
                        value={wireGuardServer.fwmark}
                        onChange={(e) =>
                          onUpdateWireGuardServer({ ...wireGuardServer, fwmark: e.target.value })
                        }
                        placeholder="0xca6c or off"
                        className="mt-1 w-full rounded-lg border border-[#D4D9E3] bg-white px-2.5 py-1.5 font-mono text-xs text-[#14171F] dark:border-[#323846] dark:bg-[#1A1E28] dark:text-[#EEF0F4]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#5A6270] dark:text-[#9AA3B2]">
                        Fedora firewalld Zone
                      </label>
                      <select
                        value={wireGuardServer.firewallZone}
                        onChange={(e) =>
                          onUpdateWireGuardServer({ ...wireGuardServer, firewallZone: e.target.value })
                        }
                        className="mt-1 w-full rounded-lg border border-[#D4D9E3] bg-white px-2.5 py-1.5 font-mono text-xs text-[#14171F] dark:border-[#323846] dark:bg-[#1A1E28] dark:text-[#EEF0F4]"
                      >
                        <option value="trusted">trusted</option>
                        <option value="FedoraWorkstation">FedoraWorkstation</option>
                        <option value="home">home</option>
                        <option value="public">public</option>
                        <option value="external">external</option>
                      </select>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-x-6 gap-y-2 text-xs text-[#3C4351] dark:text-[#CBD2DE]">
                    <label className="inline-flex cursor-pointer items-center gap-2">
                      <input
                        type="checkbox"
                        checked={wireGuardServer.saveConfig}
                        onChange={(e) =>
                          onUpdateWireGuardServer({ ...wireGuardServer, saveConfig: e.target.checked })
                        }
                        className="h-3.5 w-3.5 rounded accent-[var(--waynet-accent)]"
                      />
                      SaveConfig = true (persist live wg state on shutdown)
                    </label>
                    <label className="inline-flex cursor-pointer items-center gap-2">
                      <input
                        type="checkbox"
                        checked={wireGuardServer.peerRoutes}
                        onChange={(e) =>
                          onUpdateWireGuardServer({ ...wireGuardServer, peerRoutes: e.target.checked })
                        }
                        className="h-3.5 w-3.5 rounded accent-[var(--waynet-accent)]"
                      />
                      NetworkManager wireguard.peer-routes (auto-add AllowedIPs routes)
                    </label>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-medium text-[#5A6270] dark:text-[#9AA3B2]">
                        PreUp Command
                      </label>
                      <input
                        type="text"
                        value={wireGuardServer.preUp}
                        onChange={(e) =>
                          onUpdateWireGuardServer({ ...wireGuardServer, preUp: e.target.value })
                        }
                        placeholder="Optional shell hook before interface up"
                        className="mt-1 w-full rounded-lg border border-[#D4D9E3] bg-white px-2.5 py-1.5 font-mono text-xs text-[#14171F] dark:border-[#323846] dark:bg-[#1A1E28] dark:text-[#EEF0F4]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#5A6270] dark:text-[#9AA3B2]">
                        PostUp Command (blank = auto sysctl + nftables)
                      </label>
                      <input
                        type="text"
                        value={wireGuardServer.postUp}
                        onChange={(e) =>
                          onUpdateWireGuardServer({ ...wireGuardServer, postUp: e.target.value })
                        }
                        placeholder="Auto-generated from NAT/Tor/Kill-Switch flags"
                        className="mt-1 w-full rounded-lg border border-[#D4D9E3] bg-white px-2.5 py-1.5 font-mono text-xs text-[#14171F] dark:border-[#323846] dark:bg-[#1A1E28] dark:text-[#EEF0F4]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#5A6270] dark:text-[#9AA3B2]">
                        PreDown Command
                      </label>
                      <input
                        type="text"
                        value={wireGuardServer.preDown}
                        onChange={(e) =>
                          onUpdateWireGuardServer({ ...wireGuardServer, preDown: e.target.value })
                        }
                        placeholder="Optional shell hook before interface down"
                        className="mt-1 w-full rounded-lg border border-[#D4D9E3] bg-white px-2.5 py-1.5 font-mono text-xs text-[#14171F] dark:border-[#323846] dark:bg-[#1A1E28] dark:text-[#EEF0F4]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#5A6270] dark:text-[#9AA3B2]">
                        PostDown Command (blank = auto flush nftables)
                      </label>
                      <input
                        type="text"
                        value={wireGuardServer.postDown}
                        onChange={(e) =>
                          onUpdateWireGuardServer({ ...wireGuardServer, postDown: e.target.value })
                        }
                        placeholder="nft delete table inet waynet_wg 2>/dev/null || true"
                        className="mt-1 w-full rounded-lg border border-[#D4D9E3] bg-white px-2.5 py-1.5 font-mono text-xs text-[#14171F] dark:border-[#323846] dark:bg-[#1A1E28] dark:text-[#EEF0F4]"
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* Provisioned WireGuard Peers */}
          <section className="overflow-hidden rounded-xl border border-[#E2E5EC] bg-white dark:border-[#262B36] dark:bg-[#1A1E28]">
            <div className="flex items-center justify-between border-b border-[#EBEEF3] px-5 py-3.5 dark:border-[#262B36]">
              <div>
                <h3 className="text-sm font-semibold text-[#14171F] dark:text-[#F4F6FA]">
                  Provisioned Client Peers
                </h3>
                <p className="mt-0.5 text-xs text-[#616977] dark:text-[#8E97A6]">
                  Generate Curve25519 keys, preshared keys, and scannable QR configs for iOS, Android, Linux, or Windows
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAddPeerModal(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--waynet-accent)] px-3.5 py-1.5 text-xs font-medium text-white hover:opacity-90 whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Peer
              </button>
            </div>

            {wireGuardServer.peers.length === 0 ? (
              <div className="px-5 py-8 text-center">
                <p className="text-sm font-medium text-[#14171F] dark:text-[#EEF0F4]">
                  No client peers provisioned yet
                </p>
                <p className="mt-1 text-xs text-[#616977] dark:text-[#8E97A6]">
                  Add a device to generate its Curve25519 keypair, preshared key, and WireGuard QR code.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-[#EBEEF3] dark:divide-[#262B36]">
                {wireGuardServer.peers.map((peer) => (
                  <div
                    key={peer.id}
                    className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2">
                        <span className="text-sm font-semibold text-[#14171F] dark:text-[#F4F6FA]">
                          {peer.name}
                        </span>
                        <span className="text-xs text-[#616977] dark:text-[#8E97A6]">
                          {peer.deviceType}
                        </span>
                        <span aria-hidden="true" className="text-[#9AA3B2]">·</span>
                        <span className="font-mono text-xs tabular-nums text-[#3C4351] dark:text-[#CBD2DE]">
                          {peer.tunnelIpV4}
                        </span>
                        <span aria-hidden="true" className="text-[#9AA3B2]">·</span>
                        <span className="text-xs text-[#616977] dark:text-[#8E97A6]">
                          {peer.fullTunnel ? 'Full Tunnel (0.0.0.0/0)' : 'LAN Split Tunnel'}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-[#616977] dark:text-[#8E97A6]">
                        <span className="font-mono">
                          PubKey {peer.publicKey.slice(0, 14)}…{peer.publicKey.slice(-6)}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{peer.latestHandshake}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          ↓ {peer.rxMb.toFixed(1)} MB / ↑ {peer.txMb.toFixed(1)} MB
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setQrPeerId(peer.id)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4D9E3] bg-white px-3 py-1.5 text-xs font-medium text-[#14171F] hover:bg-[#F3F5F8] dark:border-[#323846] dark:bg-[#222733] dark:text-[#EEF0F4] dark:hover:bg-[#2B3140] whitespace-nowrap"
                      >
                        <QrCode className="h-3.5 w-3.5" />
                        QR & .conf
                      </button>
                      <ToggleSwitch
                        checked={peer.enabled}
                        onChange={(enabled) =>
                          onUpdateWireGuardServer({
                            ...wireGuardServer,
                            peers: wireGuardServer.peers.map((p) =>
                              p.id === peer.id ? { ...p, enabled } : p
                            ),
                          })
                        }
                        ariaLabel={`Toggle peer ${peer.name}`}
                      />
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateWireGuardServer({
                            ...wireGuardServer,
                            peers: wireGuardServer.peers.filter((p) => p.id !== peer.id),
                          })
                        }
                        aria-label={`Remove ${peer.name}`}
                        className="flex h-8 w-8 items-center justify-center rounded-lg text-[#7A8291] hover:bg-[#FEF2F2] hover:text-[#DC2626] dark:hover:bg-[#2F1B1E]"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}

      {/* ===================================================================== */}
      {/* TAB 2: CLIENT VPN TUNNELS (WIREGUARD .CONF IMPORT / OPENVPN / IKEV2)  */}
      {/* ===================================================================== */}
      {subTab === 'tunnels' && (
        <section className="overflow-hidden rounded-xl border border-[#E2E5EC] bg-white dark:border-[#262B36] dark:bg-[#1A1E28]">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EBEEF3] px-5 py-3.5 dark:border-[#262B36]">
            <div>
              <h2 className="text-sm font-semibold text-[#14171F] dark:text-[#F4F6FA]">
                Client VPN Tunnels (WireGuard / OpenVPN / IKEv2)
              </h2>
              <p className="mt-0.5 text-xs text-[#616977] dark:text-[#8E97A6]">
                Managed via NetworkManager sd-bus · import any WireGuard .conf or create a custom profile
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setImportError(null);
                  setShowImportConfModal(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4D9E3] bg-white px-3 py-1.5 text-xs font-medium text-[#14171F] hover:bg-[#F3F5F8] dark:border-[#323846] dark:bg-[#222733] dark:text-[#EEF0F4] dark:hover:bg-[#2B3140] whitespace-nowrap"
              >
                <Upload className="h-3.5 w-3.5" />
                Import .conf
              </button>
              <button
                type="button"
                onClick={() => setShowAddVpnModal(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--waynet-accent)] px-3.5 py-1.5 text-xs font-medium text-white hover:opacity-90 whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Tunnel
              </button>
            </div>
          </div>

          <div className="divide-y divide-[#EBEEF3] dark:divide-[#262B36]">
            {vpns.map((vpn) => (
              <div key={vpn.id} className="px-5 py-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-start gap-3">
                    <Shield
                      className={`mt-0.5 h-5 w-5 shrink-0 ${
                        vpn.connected ? 'text-[#16A34A] dark:text-[#4ADE80]' : 'text-[#7A8291]'
                      }`}
                    />
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-[#14171F] dark:text-[#F4F6FA]">
                          {vpn.name}
                        </span>
                        {vpn.connected && (
                          <span className="text-xs font-semibold text-[#16A34A] dark:text-[#4ADE80]">
                            Connected
                          </span>
                        )}
                        {vpn.connected && tor.enabled && (tor.mode === 'onion-over-vpn' || tor.mode === 'vpn-over-tor') && (
                          <span className="text-xs font-medium text-[var(--waynet-accent)]">
                            · Chained with Tor ({tor.mode === 'onion-over-vpn' ? 'WG → Tor' : 'Tor → WG'})
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 text-xs text-[#616977] dark:text-[#8E97A6]">
                        {vpn.protocol} · <span className="font-mono">{vpn.endpoint}</span>
                        <span className="mx-1.5" aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">Tunnel {vpn.tunnelIp}</span>
                        {vpn.protocol === 'WireGuard' && vpn.latestHandshake && (
                          <>
                            <span className="mx-1.5" aria-hidden="true">·</span>
                            <span>Handshake {vpn.latestHandshake}</span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onToggleVpn(vpn.id)}
                      className={`rounded-lg px-3.5 py-1.5 text-xs font-medium whitespace-nowrap ${
                        vpn.connected
                          ? 'border border-[#D4D9E3] bg-white text-[#14171F] hover:bg-[#F3F5F8] dark:border-[#323846] dark:bg-[#222733] dark:text-[#EEF0F4]'
                          : 'bg-[var(--waynet-accent)] text-white hover:opacity-90'
                      }`}
                    >
                      {vpn.connected ? 'Disconnect' : 'Connect'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteVpn(vpn.id)}
                      aria-label={`Remove ${vpn.name}`}
                      className="flex h-8 w-8 items-center justify-center rounded-lg text-[#7A8291] hover:bg-[#FEF2F2] hover:text-[#DC2626] dark:hover:bg-[#2F1B1E]"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <div className="mt-3.5 flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-[#F0F2F6] pt-3 text-xs text-[#5A6270] dark:border-[#222733] dark:text-[#9AA3B2]">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={vpn.killSwitch}
                      onChange={(e) => onUpdateVpn({ ...vpn, killSwitch: e.target.checked })}
                      className="h-3.5 w-3.5 rounded accent-[var(--waynet-accent)]"
                    />
                    Kill Switch (nftables drop)
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={vpn.autoConnect}
                      onChange={(e) => onUpdateVpn({ ...vpn, autoConnect: e.target.checked })}
                      className="h-3.5 w-3.5 rounded accent-[var(--waynet-accent)]"
                    />
                    Connect On Demand
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={vpn.allowOnMetered}
                      onChange={(e) => onUpdateVpn({ ...vpn, allowOnMetered: e.target.checked })}
                      className="h-3.5 w-3.5 rounded accent-[var(--waynet-accent)]"
                    />
                    Allow on Metered
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={vpn.splitTunnel}
                      onChange={(e) => onUpdateVpn({ ...vpn, splitTunnel: e.target.checked })}
                      className="h-3.5 w-3.5 rounded accent-[var(--waynet-accent)]"
                    />
                    Split Tunnel (LAN bypass)
                  </label>
                  {vpn.protocol === 'WireGuard' && (
                    <button
                      type="button"
                      onClick={() => setExpandedVpnId(expandedVpnId === vpn.id ? null : vpn.id)}
                      className="ml-auto inline-flex items-center gap-1 text-xs font-medium text-[var(--waynet-accent)] hover:underline"
                    >
                      {expandedVpnId === vpn.id ? (
                        <ChevronDown className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronRight className="h-3.5 w-3.5" />
                      )}
                      WireGuard Options
                    </button>
                  )}
                </div>

                {vpn.protocol === 'WireGuard' && expandedVpnId === vpn.id && (
                  <div className="mt-3.5 grid grid-cols-1 gap-3 rounded-lg border border-[#E2E5EC] bg-[#FAFBFD] p-3.5 sm:grid-cols-2 lg:grid-cols-4 dark:border-[#2B3140] dark:bg-[#14171F]">
                    <div>
                      <label className="block text-[11px] font-medium text-[#5A6270] dark:text-[#9AA3B2]">
                        AllowedIPs
                      </label>
                      <input
                        type="text"
                        value={vpn.allowedIps ?? '0.0.0.0/0, ::/0'}
                        onChange={(e) => onUpdateVpn({ ...vpn, allowedIps: e.target.value })}
                        className="mt-1 w-full rounded-md border border-[#D4D9E3] bg-white px-2.5 py-1 font-mono text-xs text-[#14171F] dark:border-[#323846] dark:bg-[#1A1E28] dark:text-[#EEF0F4]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-[#5A6270] dark:text-[#9AA3B2]">
                        DNS Servers
                      </label>
                      <input
                        type="text"
                        value={vpn.dnsServer}
                        onChange={(e) => onUpdateVpn({ ...vpn, dnsServer: e.target.value })}
                        className="mt-1 w-full rounded-md border border-[#D4D9E3] bg-white px-2.5 py-1 font-mono text-xs text-[#14171F] dark:border-[#323846] dark:bg-[#1A1E28] dark:text-[#EEF0F4]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-[#5A6270] dark:text-[#9AA3B2]">
                        MTU & Keepalive (s)
                      </label>
                      <div className="mt-1 flex gap-2">
                        <input
                          type="number"
                          min={1280}
                          max={1500}
                          value={vpn.mtu ?? 1420}
                          onChange={(e) => onUpdateVpn({ ...vpn, mtu: Number(e.target.value) || 1420 })}
                          className="w-1/2 rounded-md border border-[#D4D9E3] bg-white px-2 py-1 font-mono text-xs tabular-nums text-[#14171F] dark:border-[#323846] dark:bg-[#1A1E28] dark:text-[#EEF0F4]"
                        />
                        <input
                          type="number"
                          min={0}
                          max={120}
                          value={vpn.persistentKeepalive ?? 25}
                          onChange={(e) => onUpdateVpn({ ...vpn, persistentKeepalive: Number(e.target.value) || 0 })}
                          className="w-1/2 rounded-md border border-[#D4D9E3] bg-white px-2 py-1 font-mono text-xs tabular-nums text-[#14171F] dark:border-[#323846] dark:bg-[#1A1E28] dark:text-[#EEF0F4]"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-[#5A6270] dark:text-[#9AA3B2]">
                        Table / FwMark
                      </label>
                      <div className="mt-1 flex gap-2">
                        <input
                          type="text"
                          value={vpn.table ?? 'auto'}
                          onChange={(e) => onUpdateVpn({ ...vpn, table: e.target.value })}
                          placeholder="auto"
                          className="w-1/2 rounded-md border border-[#D4D9E3] bg-white px-2 py-1 font-mono text-xs text-[#14171F] dark:border-[#323846] dark:bg-[#1A1E28] dark:text-[#EEF0F4]"
                        />
                        <input
                          type="text"
                          value={vpn.fwmark ?? ''}
                          onChange={(e) => onUpdateVpn({ ...vpn, fwmark: e.target.value })}
                          placeholder="0xca6c"
                          className="w-1/2 rounded-md border border-[#D4D9E3] bg-white px-2 py-1 font-mono text-xs text-[#14171F] dark:border-[#323846] dark:bg-[#1A1E28] dark:text-[#EEF0F4]"
                        />
                      </div>
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-medium text-[#5A6270] dark:text-[#9AA3B2]">
                        PresharedKey (optional)
                      </label>
                      <input
                        type="text"
                        value={vpn.presharedKey ?? ''}
                        onChange={(e) => onUpdateVpn({ ...vpn, presharedKey: e.target.value })}
                        placeholder="Base64 256-bit preshared key"
                        className="mt-1 w-full rounded-md border border-[#D4D9E3] bg-white px-2.5 py-1 font-mono text-xs text-[#14171F] dark:border-[#323846] dark:bg-[#1A1E28] dark:text-[#EEF0F4]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-[#5A6270] dark:text-[#9AA3B2]">
                        PostUp Hook
                      </label>
                      <input
                        type="text"
                        value={vpn.postUp ?? ''}
                        onChange={(e) => onUpdateVpn({ ...vpn, postUp: e.target.value })}
                        placeholder="Optional PostUp"
                        className="mt-1 w-full rounded-md border border-[#D4D9E3] bg-white px-2.5 py-1 font-mono text-xs text-[#14171F] dark:border-[#323846] dark:bg-[#1A1E28] dark:text-[#EEF0F4]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-[#5A6270] dark:text-[#9AA3B2]">
                        PostDown Hook
                      </label>
                      <input
                        type="text"
                        value={vpn.postDown ?? ''}
                        onChange={(e) => onUpdateVpn({ ...vpn, postDown: e.target.value })}
                        placeholder="Optional PostDown"
                        className="mt-1 w-full rounded-md border border-[#D4D9E3] bg-white px-2.5 py-1 font-mono text-xs text-[#14171F] dark:border-[#323846] dark:bg-[#1A1E28] dark:text-[#EEF0F4]"
                      />
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* ===================================================================== */}
      {/* TAB 3: TOR ANONYMITY NETWORK & ONION ROUTING                          */}
      {/* ===================================================================== */}
      {subTab === 'tor' && (
        <>
          <section className="overflow-hidden rounded-xl border border-[#E2E5EC] bg-white dark:border-[#262B36] dark:bg-[#1A1E28]">
            <div className="flex flex-col gap-4 border-b border-[#EBEEF3] px-5 py-4 sm:flex-row sm:items-center sm:justify-between dark:border-[#262B36]">
              <div className="flex items-start gap-3">
                <Globe
                  className={`mt-0.5 h-5 w-5 shrink-0 ${
                    tor.enabled
                      ? 'text-[#16A34A] dark:text-[#4ADE80]'
                      : 'text-[#616977] dark:text-[#8E97A6]'
                  }`}
                />
                <div>
                  <div className="flex flex-wrap items-center gap-x-2">
                    <h2 className="text-sm font-semibold text-[#14171F] dark:text-[#F4F6FA]">
                      Tor Daemon (tor.service via systemd sd-bus)
                    </h2>
                    <span
                      className={`text-xs font-semibold ${
                        tor.enabled
                          ? 'text-[#16A34A] dark:text-[#4ADE80]'
                          : 'text-[#616977] dark:text-[#8E97A6]'
                      }`}
                    >
                      {tor.enabled
                        ? tor.bootstrapPercent >= 100
                          ? 'Bootstrapped 100%'
                          : `Bootstrapping ${tor.bootstrapPercent}%`
                        : 'Stopped'}
                    </span>
                  </div>
                  <p className="mt-0.5 font-mono text-xs tabular-nums text-[#616977] dark:text-[#8E97A6]">
                    SOCKS5 127.0.0.1:{tor.socksPort} · DNSPort :{tor.dnsPort} · TransPort :{tor.transPort} · ControlPort :{tor.controlPort}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setShowTorrcModal(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4D9E3] bg-white px-3 py-1.5 text-xs font-medium text-[#14171F] hover:bg-[#F3F5F8] dark:border-[#323846] dark:bg-[#222733] dark:text-[#EEF0F4] dark:hover:bg-[#2B3140] whitespace-nowrap"
                >
                  <FileCode2 className="h-3.5 w-3.5" />
                  View torrc
                </button>
                <ToggleSwitch
                  checked={tor.enabled}
                  onChange={onToggleTor}
                  ariaLabel="Toggle Tor service"
                />
              </div>
            </div>

            {/* Routing Topology Selector */}
            <div className="border-b border-[#EBEEF3] px-5 py-4 dark:border-[#262B36]">
              <div className="text-xs font-medium text-[#5A6270] dark:text-[#9AA3B2]">
                Traffic Routing Topology
              </div>
              <div className="mt-2.5 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                {TOR_MODES.map((m) => {
                  const selected = tor.mode === m.value;
                  return (
                    <button
                      key={m.value}
                      type="button"
                      onClick={() => {
                        onUpdateTor({ ...tor, mode: m.value });
                        onNotify(`Tor routing mode set to ${m.label}`);
                      }}
                      className={`rounded-lg border p-3 text-left transition-colors ${
                        selected
                          ? 'border-[var(--waynet-accent)] bg-[var(--waynet-accent)]/8 dark:bg-[var(--waynet-accent)]/15'
                          : 'border-[#E2E5EC] hover:bg-[#F8F9FB] dark:border-[#2B3140] dark:hover:bg-[#1F2430]'
                      }`}
                    >
                      <div
                        className={`text-xs font-semibold ${
                          selected
                            ? 'text-[var(--waynet-accent)]'
                            : 'text-[#14171F] dark:text-[#EEF0F4]'
                        }`}
                      >
                        {m.label}
                      </div>
                      <div className="mt-1 text-[11px] leading-relaxed text-[#616977] dark:text-[#8E97A6]">
                        {m.detail}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Live 3-Hop Circuit Strip */}
            <div className="px-5 py-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold text-[#14171F] dark:text-[#F4F6FA]">
                    Active Onion Circuit #{tor.circuitId}
                  </div>
                  <div className="mt-0.5 text-xs text-[#616977] dark:text-[#8E97A6]">
                    {tor.mode === 'onion-over-vpn' && activeClientVpn
                      ? `Chained over ${activeClientVpn.name} (${activeClientVpn.tunnelIp})`
                      : tor.mode === 'onion-over-vpn' && wireGuardServer.enabled
                      ? `Serving egress for WireGuard gateway ${wireGuardServer.iface}`
                      : '3-hop encrypted onion circuit via ControlPort 9051'}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={!tor.enabled}
                  onClick={onRotateTorCircuit}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--waynet-accent)] px-3.5 py-1.5 text-xs font-medium text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  New Identity (NEWNYM)
                </button>
              </div>

              <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
                {tor.hops.map((hop, idx) => (
                  <div
                    key={hop.role}
                    className="flex items-start justify-between rounded-lg border border-[#EBEEF3] bg-[#FAFBFD] px-3.5 py-3 dark:border-[#262B36] dark:bg-[#14171F]"
                  >
                    <div className="min-w-0">
                      <div className="text-[11px] font-semibold text-[#616977] dark:text-[#8E97A6]">
                        Hop {idx + 1} · {hop.role}
                      </div>
                      <div className="mt-0.5 truncate text-sm font-semibold text-[#14171F] dark:text-[#F4F6FA]">
                        {hop.nickname}
                      </div>
                      <div className="mt-0.5 text-xs text-[#616977] dark:text-[#8E97A6]">
                        {hop.countryName} ({hop.countryCode})
                      </div>
                      <div className="mt-1 font-mono text-[11px] tabular-nums text-[#4E5664] dark:text-[#9AA3B2]">
                        {hop.ip} · {tor.enabled ? `${hop.latencyMs} ms` : 'idle'}
                      </div>
                    </div>
                    {idx < 2 && (
                      <ArrowRight className="mt-4 hidden h-4 w-4 shrink-0 text-[#9AA3B2] md:block" />
                    )}
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* Bridges, Exit Policy & Self-Hosted Onion Service */}
          <section className="overflow-hidden rounded-xl border border-[#E2E5EC] bg-white dark:border-[#262B36] dark:bg-[#1A1E28]">
            <div className="border-b border-[#EBEEF3] px-5 py-3.5 dark:border-[#262B36]">
              <h3 className="text-sm font-semibold text-[#14171F] dark:text-[#F4F6FA]">
                Bridges, Exit Nodes & Self-Hosted v3 Onion Service
              </h3>
            </div>
            <div className="divide-y divide-[#EBEEF3] dark:divide-[#262B36]">
              <SettingRow
                title="Preferred Exit Country"
                description="Pin Tor exit relays to a specific jurisdiction or allow automatic selection"
                control={
                  <select
                    value={tor.exitCountry}
                    onChange={(e) =>
                      onUpdateTor({
                        ...tor,
                        exitCountry: e.target.value as TorExitCountry,
                      })
                    }
                    className="rounded-lg border border-[#D4D9E3] bg-white px-3 py-1.5 text-xs text-[#14171F] dark:border-[#323846] dark:bg-[#14171F] dark:text-[#EEF0F4]"
                  >
                    <option value="auto">Automatic (Global)</option>
                    <option value="CH">Switzerland (CH)</option>
                    <option value="IS">Iceland (IS)</option>
                    <option value="DE">Germany (DE)</option>
                    <option value="NL">Netherlands (NL)</option>
                    <option value="SE">Sweden (SE)</option>
                  </select>
                }
              />
              <SettingRow
                title="Pluggable Transport Bridges"
                description="Bypass ISP deep-packet inspection when direct Tor guards are blocked"
                control={
                  <select
                    value={tor.bridgeType}
                    onChange={(e) =>
                      onUpdateTor({
                        ...tor,
                        bridgeType: e.target.value as TorBridgeType,
                      })
                    }
                    className="rounded-lg border border-[#D4D9E3] bg-white px-3 py-1.5 text-xs text-[#14171F] dark:border-[#323846] dark:bg-[#14171F] dark:text-[#EEF0F4]"
                  >
                    <option value="none">Direct (No Bridge)</option>
                    <option value="obfs4">obfs4 (lyrebird)</option>
                    <option value="snowflake">Snowflake (WebRTC)</option>
                    <option value="webtunnel">WebTunnel (HTTPS mimic)</option>
                    <option value="meek-azure">meek-azure</option>
                  </select>
                }
              />
              {tor.bridgeType !== 'none' && (
                <div className="px-5 py-3.5">
                  <label className="block text-xs font-medium text-[#5A6270] dark:text-[#9AA3B2]">
                    Custom Bridge Lines (one per line)
                  </label>
                  <textarea
                    rows={2}
                    value={tor.customBridges}
                    onChange={(e) => onUpdateTor({ ...tor, customBridges: e.target.value })}
                    placeholder={`Bridge ${tor.bridgeType} 192.0.2.10:443 FINGERPRINT cert=... iat-mode=0`}
                    className="mt-1.5 w-full rounded-lg border border-[#D4D9E3] bg-white px-3 py-2 font-mono text-xs text-[#14171F] dark:border-[#323846] dark:bg-[#14171F] dark:text-[#EEF0F4]"
                  />
                </div>
              )}
              <SettingRow
                title="DNS-over-Tor & Stream Isolation"
                description="Resolve DNS through Tor DNSPort (9053) and isolate circuits per destination address"
                control={
                  <ToggleSwitch
                    checked={tor.dnsOverTor && tor.isolateDestAddr}
                    onChange={(checked) =>
                      onUpdateTor({
                        ...tor,
                        dnsOverTor: checked,
                        isolateDestAddr: checked,
                      })
                    }
                    ariaLabel="Toggle DNS over Tor and stream isolation"
                  />
                }
              />
              <SettingRow
                title="Self-Hosted v3 Onion Service (.onion)"
                description="Expose your local gateway or SSH management port without opening router ports"
                control={
                  <ToggleSwitch
                    checked={tor.onionServiceEnabled}
                    onChange={(onionServiceEnabled) =>
                      onUpdateTor({
                        ...tor,
                        onionServiceEnabled,
                        onionHostname: tor.onionHostname || generateV3OnionAddress(),
                      })
                    }
                    ariaLabel="Toggle v3 Onion Service"
                  />
                }
              />
              {tor.onionServiceEnabled && (
                <div className="space-y-3 px-5 py-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      readOnly
                      value={tor.onionHostname}
                      className="min-w-0 flex-1 rounded-lg border border-[#D4D9E3] bg-[#F8F9FB] px-3 py-1.5 font-mono text-xs text-[#14171F] dark:border-[#323846] dark:bg-[#14171F] dark:text-[#EEF0F4]"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        copyWithFeedback('onion-host', tor.onionHostname, 'v3 .onion hostname')
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4D9E3] px-3 py-1.5 text-xs font-medium text-[#14171F] hover:bg-[#F3F5F8] dark:border-[#323846] dark:text-[#EEF0F4] dark:hover:bg-[#222733] whitespace-nowrap"
                    >
                      {copiedId === 'onion-host' ? (
                        <Check className="h-3.5 w-3.5 text-[#16A34A]" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      Copy
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onUpdateTor({ ...tor, onionHostname: generateV3OnionAddress() });
                        onNotify('Generated fresh v3 .onion ed25519 identity');
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4D9E3] px-3 py-1.5 text-xs font-medium text-[#14171F] hover:bg-[#F3F5F8] dark:border-[#323846] dark:text-[#EEF0F4] dark:hover:bg-[#222733] whitespace-nowrap"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      Rotate .onion
                    </button>
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 max-w-xl">
                    <div>
                      <label className="block text-xs font-medium text-[#5A6270] dark:text-[#9AA3B2]">
                        Virtual Port
                      </label>
                      <input
                        type="number"
                        value={tor.onionVirtualPort}
                        onChange={(e) =>
                          onUpdateTor({
                            ...tor,
                            onionVirtualPort: Number(e.target.value) || 22,
                          })
                        }
                        className="mt-1 w-full rounded-lg border border-[#D4D9E3] bg-white px-2.5 py-1.5 font-mono text-xs tabular-nums text-[#14171F] dark:border-[#323846] dark:bg-[#14171F] dark:text-[#EEF0F4]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#5A6270] dark:text-[#9AA3B2]">
                        Local Target Port
                      </label>
                      <input
                        type="number"
                        value={tor.onionTargetPort}
                        onChange={(e) =>
                          onUpdateTor({
                            ...tor,
                            onionTargetPort: Number(e.target.value) || 22,
                          })
                        }
                        className="mt-1 w-full rounded-lg border border-[#D4D9E3] bg-white px-2.5 py-1.5 font-mono text-xs tabular-nums text-[#14171F] dark:border-[#323846] dark:bg-[#14171F] dark:text-[#EEF0F4]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#5A6270] dark:text-[#9AA3B2]">
                        Max Streams (0 = unlimited)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={65535}
                        value={tor.onionMaxStreams}
                        onChange={(e) =>
                          onUpdateTor({
                            ...tor,
                            onionMaxStreams: Math.max(0, Number(e.target.value) || 0),
                          })
                        }
                        className="mt-1 w-full rounded-lg border border-[#D4D9E3] bg-white px-2.5 py-1.5 font-mono text-xs tabular-nums text-[#14171F] dark:border-[#323846] dark:bg-[#14171F] dark:text-[#EEF0F4]"
                      />
                    </div>
                  </div>
                  <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[#3C4351] dark:text-[#CBD2DE]">
                    <input
                      type="checkbox"
                      checked={tor.onionIntroDoSDefense}
                      onChange={(e) =>
                        onUpdateTor({ ...tor, onionIntroDoSDefense: e.target.checked })
                      }
                      className="h-3.5 w-3.5 rounded accent-[var(--waynet-accent)]"
                    />
                    HiddenServiceEnableIntroDoSDefense 1 (PoW / rate-limit protection)
                  </label>
                </div>
              )}
            </div>
          </section>

          <TorAdvancedPanel tor={tor} onUpdateTor={onUpdateTor} />
        </>
      )}

      {/* ===================================================================== */}
      {/* TAB 4: SYSTEM PROXY (WPAD / PAC / MANUAL + 1-CLICK TOR SOCKS5)        */}
      {/* ===================================================================== */}
      {subTab === 'proxy' && (
        <section className="overflow-hidden rounded-xl border border-[#E2E5EC] bg-white dark:border-[#262B36] dark:bg-[#1A1E28]">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EBEEF3] px-5 py-3.5 dark:border-[#262B36]">
            <h3 className="text-sm font-semibold text-[#14171F] dark:text-[#F4F6FA]">
              System Proxy & Automatic Setup Script (WPAD / PAC / SOCKS5)
            </h3>
            <button
              type="button"
              onClick={() => {
                onUpdateSystemProxy({
                  ...systemProxy,
                  manualEnabled: true,
                  socksHost: '127.0.0.1',
                  socksPort: tor.socksPort,
                });
                if (!tor.enabled) onToggleTor(true);
                onNotify(`System SOCKS5 proxy pointed to Tor (127.0.0.1:${tor.socksPort})`);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4D9E3] bg-white px-3 py-1.5 text-xs font-medium text-[#14171F] hover:bg-[#F3F5F8] dark:border-[#323846] dark:bg-[#222733] dark:text-[#EEF0F4] dark:hover:bg-[#2B3140] whitespace-nowrap"
            >
              <Globe className="h-3.5 w-3.5" />
              Use Tor SOCKS5 (:{tor.socksPort})
            </button>
          </div>
          <div className="divide-y divide-[#EBEEF3] dark:divide-[#262B36]">
            <SettingRow
              title="Automatically Detect Settings (WPAD)"
              description="Discover corporate proxy configuration over DHCP option 252 / DNS"
              control={
                <ToggleSwitch
                  checked={systemProxy.autoDetect}
                  onChange={(autoDetect) => onUpdateSystemProxy({ ...systemProxy, autoDetect })}
                  ariaLabel="Automatically detect proxy settings"
                />
              }
            />
            <SettingRow
              title="Use Setup Script (PAC)"
              description="Apply a Proxy Auto-Configuration (.pac) URL globally across Wayland session apps"
              control={
                <ToggleSwitch
                  checked={systemProxy.usePacScript}
                  onChange={(usePacScript) => onUpdateSystemProxy({ ...systemProxy, usePacScript })}
                  ariaLabel="Use setup script"
                />
              }
            />
            {systemProxy.usePacScript && (
              <div className="px-5 py-3.5">
                <label className="block text-xs font-medium text-[#5A6270] dark:text-[#9AA3B2]">
                  Script Address
                </label>
                <input
                  type="url"
                  value={systemProxy.pacUrl}
                  onChange={(e) => onUpdateSystemProxy({ ...systemProxy, pacUrl: e.target.value })}
                  placeholder="http://wpad.corp.local/proxy.pac"
                  className="mt-1.5 w-full rounded-lg border border-[#D4D9E3] bg-white px-3 py-2 font-mono text-xs text-[#14171F] dark:border-[#323846] dark:bg-[#14171F] dark:text-[#EEF0F4]"
                />
              </div>
            )}
            <SettingRow
              title="Manual Proxy Server (HTTP / SOCKS5)"
              description="Route system HTTP/HTTPS and SOCKS5 traffic through an explicit gateway"
              control={
                <ToggleSwitch
                  checked={systemProxy.manualEnabled}
                  onChange={(manualEnabled) =>
                    onUpdateSystemProxy({ ...systemProxy, manualEnabled })
                  }
                  ariaLabel="Manual proxy server"
                />
              }
            />
            {systemProxy.manualEnabled && (
              <div className="space-y-3.5 px-5 py-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                  <div className="sm:col-span-3">
                    <label className="block text-xs font-medium text-[#5A6270] dark:text-[#9AA3B2]">
                      HTTP Proxy Host
                    </label>
                    <input
                      type="text"
                      value={systemProxy.httpHost}
                      onChange={(e) =>
                        onUpdateSystemProxy({ ...systemProxy, httpHost: e.target.value })
                      }
                      placeholder="127.0.0.1"
                      className="mt-1 w-full rounded-lg border border-[#D4D9E3] bg-white px-3 py-1.5 font-mono text-xs text-[#14171F] dark:border-[#323846] dark:bg-[#14171F] dark:text-[#EEF0F4]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#5A6270] dark:text-[#9AA3B2]">
                      HTTP Port
                    </label>
                    <input
                      type="number"
                      value={systemProxy.httpPort}
                      onChange={(e) =>
                        onUpdateSystemProxy({
                          ...systemProxy,
                          httpPort: Number(e.target.value) || 8080,
                        })
                      }
                      className="mt-1 w-full rounded-lg border border-[#D4D9E3] bg-white px-3 py-1.5 font-mono text-xs tabular-nums text-[#14171F] dark:border-[#323846] dark:bg-[#14171F] dark:text-[#EEF0F4]"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                  <div className="sm:col-span-3">
                    <label className="block text-xs font-medium text-[#5A6270] dark:text-[#9AA3B2]">
                      SOCKS5 Host (Tor / SSH)
                    </label>
                    <input
                      type="text"
                      value={systemProxy.socksHost}
                      onChange={(e) =>
                        onUpdateSystemProxy({ ...systemProxy, socksHost: e.target.value })
                      }
                      placeholder="127.0.0.1"
                      className="mt-1 w-full rounded-lg border border-[#D4D9E3] bg-white px-3 py-1.5 font-mono text-xs text-[#14171F] dark:border-[#323846] dark:bg-[#14171F] dark:text-[#EEF0F4]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#5A6270] dark:text-[#9AA3B2]">
                      SOCKS5 Port
                    </label>
                    <input
                      type="number"
                      value={systemProxy.socksPort}
                      onChange={(e) =>
                        onUpdateSystemProxy({
                          ...systemProxy,
                          socksPort: Number(e.target.value) || 9050,
                        })
                      }
                      className="mt-1 w-full rounded-lg border border-[#D4D9E3] bg-white px-3 py-1.5 font-mono text-xs tabular-nums text-[#14171F] dark:border-[#323846] dark:bg-[#14171F] dark:text-[#EEF0F4]"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#5A6270] dark:text-[#9AA3B2]">
                    Bypass Proxy For Addresses
                  </label>
                  <input
                    type="text"
                    value={systemProxy.bypassList}
                    onChange={(e) =>
                      onUpdateSystemProxy({ ...systemProxy, bypassList: e.target.value })
                    }
                    className="mt-1 w-full rounded-lg border border-[#D4D9E3] bg-white px-3 py-1.5 font-mono text-xs text-[#14171F] dark:border-[#323846] dark:bg-[#14171F] dark:text-[#EEF0F4]"
                  />
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      {/* ===================================================================== */}
      {/* MODAL: ADD SELF-HOSTED WIREGUARD PEER                                 */}
      {/* ===================================================================== */}
      {showAddPeerModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]">
          <form
            onSubmit={handleAddPeer}
            className="w-full max-w-md rounded-xl border border-[#DCE0E8] bg-white p-6 shadow-xl dark:border-[#2A303D] dark:bg-[#1A1E28]"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-[#14171F] dark:text-[#F4F6FA]">
                Add WireGuard Client Peer
              </h3>
              <button
                type="button"
                onClick={() => setShowAddPeerModal(false)}
                className="text-[#7A8291] hover:text-[#14171F] dark:hover:text-white"
              >
                <X className="h-4.5 w-4.5" />
              </button>
            </div>
            <p className="mt-1 text-xs text-[#616977] dark:text-[#8E97A6]">
              WayNet automatically generates a Curve25519 keypair, 256-bit PresharedKey, and unique subnet IP.
            </p>
            <div className="mt-4 space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-[#5A6270] dark:text-[#9AA3B2]">
                  Device Name
                </label>
                <input
                  type="text"
                  required
                  value={peerName}
                  onChange={(e) => setPeerName(e.target.value)}
                  placeholder="iPhone 17 Pro / Travel Laptop"
                  className="mt-1 w-full rounded-lg border border-[#D4D9E3] bg-white px-3 py-2 text-sm text-[#14171F] dark:border-[#323846] dark:bg-[#14171F] dark:text-[#EEF0F4]"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#5A6270] dark:text-[#9AA3B2]">
                    Platform
                  </label>
                  <select
                    value={peerDeviceType}
                    onChange={(e) =>
                      setPeerDeviceType(e.target.value as WireGuardPeer['deviceType'])
                    }
                    className="mt-1 w-full rounded-lg border border-[#D4D9E3] bg-white px-3 py-2 text-sm text-[#14171F] dark:border-[#323846] dark:bg-[#14171F] dark:text-[#EEF0F4]"
                  >
                    <option value="iOS">iOS</option>
                    <option value="Android">Android</option>
                    <option value="Linux">Linux</option>
                    <option value="Windows">Windows</option>
                    <option value="Router">Router</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#5A6270] dark:text-[#9AA3B2]">
                    Keepalive (sec)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={120}
                    value={peerKeepalive}
                    onChange={(e) => setPeerKeepalive(Number(e.target.value) || 25)}
                    className="mt-1 w-full rounded-lg border border-[#D4D9E3] bg-white px-3 py-2 font-mono text-sm tabular-nums text-[#14171F] dark:border-[#323846] dark:bg-[#14171F] dark:text-[#EEF0F4]"
                  />
                </div>
              </div>
              <label className="flex items-center gap-2 text-xs text-[#3C4351] dark:text-[#CBD2DE]">
                <input
                  type="checkbox"
                  checked={peerFullTunnel}
                  onChange={(e) => setPeerFullTunnel(e.target.checked)}
                  className="h-4 w-4 rounded accent-[var(--waynet-accent)]"
                />
                Full Tunnel (route all internet traffic 0.0.0.0/0 & ::/0 through this server)
              </label>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-[#5A6270] dark:text-[#9AA3B2]">
                    Custom AllowedIPs (optional)
                  </label>
                  <input
                    type="text"
                    value={peerCustomAllowedIps}
                    onChange={(e) => setPeerCustomAllowedIps(e.target.value)}
                    placeholder="e.g. 10.200.45.0/24, 192.168.50.0/24"
                    className="mt-1 w-full rounded-lg border border-[#D4D9E3] bg-white px-2.5 py-1.5 font-mono text-xs text-[#14171F] dark:border-[#323846] dark:bg-[#14171F] dark:text-[#EEF0F4]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#5A6270] dark:text-[#9AA3B2]">
                    Static Peer Endpoint (optional)
                  </label>
                  <input
                    type="text"
                    value={peerEndpoint}
                    onChange={(e) => setPeerEndpoint(e.target.value)}
                    placeholder="site-b.example:51820"
                    className="mt-1 w-full rounded-lg border border-[#D4D9E3] bg-white px-2.5 py-1.5 font-mono text-xs text-[#14171F] dark:border-[#323846] dark:bg-[#14171F] dark:text-[#EEF0F4]"
                  />
                </div>
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddPeerModal(false)}
                className="rounded-lg border border-[#D4D9E3] px-4 py-2 text-xs font-medium text-[#14171F] dark:border-[#323846] dark:text-[#EEF0F4]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-[var(--waynet-accent)] px-4 py-2 text-xs font-medium text-white hover:opacity-90"
              >
                Generate Keys & Add Peer
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL: PEER QR CODE & .CONF EXPORT                                    */}
      {/* ===================================================================== */}
      {selectedQrPeer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]">
          <div className="w-full max-w-2xl rounded-xl border border-[#DCE0E8] bg-white p-6 shadow-xl dark:border-[#2A303D] dark:bg-[#1A1E28]">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-[#14171F] dark:text-[#F4F6FA]">
                  {selectedQrPeer.name} · WireGuard Client Config
                </h3>
                <p className="mt-0.5 text-xs text-[#616977] dark:text-[#8E97A6]">
                  Scan with the WireGuard iOS/Android app or download the .conf file for Fedora / Windows
                </p>
              </div>
              <button
                type="button"
                onClick={() => setQrPeerId(null)}
                className="text-[#7A8291] hover:text-[#14171F] dark:hover:text-white"
              >
                <X className="h-4.5 w-4.5" />
              </button>
            </div>

            <div className="mt-5 grid grid-cols-1 gap-5 md:grid-cols-[224px_1fr]">
              <div className="flex flex-col items-center justify-center">
                <WireGuardQrCode confText={selectedQrPeerConf} size={196} />
                <div className="mt-2 text-center text-xs text-[#616977] dark:text-[#8E97A6]">
                  Scan in WireGuard app
                </div>
              </div>
              <div className="min-w-0">
                <pre className="max-h-64 overflow-auto rounded-lg border border-[#E2E5EC] bg-[#F8F9FB] p-3.5 font-mono text-[11px] leading-relaxed text-[#14171F] dark:border-[#2B3140] dark:bg-[#111318] dark:text-[#DCE2EC]">
                  {selectedQrPeerConf}
                </pre>
                <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      copyWithFeedback('peer-conf', selectedQrPeerConf, `${selectedQrPeer.name}.conf`)
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4D9E3] px-3.5 py-2 text-xs font-medium text-[#14171F] hover:bg-[#F3F5F8] dark:border-[#323846] dark:text-[#EEF0F4] dark:hover:bg-[#222733]"
                  >
                    {copiedId === 'peer-conf' ? (
                      <Check className="h-3.5 w-3.5 text-[#16A34A]" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    Copy .conf
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const slug = selectedQrPeer.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
                      triggerTextDownload(`${slug}.conf`, selectedQrPeerConf);
                      onNotify(`Downloaded ${slug}.conf`);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--waynet-accent)] px-3.5 py-2 text-xs font-medium text-white hover:opacity-90"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download .conf
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL: SELF-HOSTED SERVER FEDORA CONFIG ARTIFACTS                     */}
      {/* ===================================================================== */}
      {showServerConfModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]">
          <div className="w-full max-w-2xl rounded-xl border border-[#DCE0E8] bg-white p-6 shadow-xl dark:border-[#2A303D] dark:bg-[#1A1E28]">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-[#14171F] dark:text-[#F4F6FA]">
                  {serverConfTab === 'wg'
                    ? `/etc/wireguard/${wireGuardServer.iface}.conf`
                    : serverConfTab === 'nm'
                    ? `/etc/NetworkManager/system-connections/${wireGuardServer.iface}.nmconnection`
                    : '/etc/nftables/waynet-wg-tor.nft'}
                </h3>
                <p className="mt-0.5 text-xs text-[#616977] dark:text-[#8E97A6]">
                  Fedora 44 / 45 system configuration artifacts generated atomically by WayNet
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowServerConfModal(false)}
                className="text-[#7A8291] hover:text-[#14171F] dark:hover:text-white"
              >
                <X className="h-4.5 w-4.5" />
              </button>
            </div>

            <div className="mt-4">
              <SegmentedControl<'wg' | 'nm' | 'nft'>
                value={serverConfTab}
                onChange={setServerConfTab}
                options={[
                  { value: 'wg', label: `${wireGuardServer.iface}.conf` },
                  { value: 'nm', label: 'NetworkManager keyfile' },
                  { value: 'nft', label: 'nftables ruleset' },
                ]}
              />
            </div>

            <pre className="mt-3 max-h-80 overflow-auto rounded-lg border border-[#E2E5EC] bg-[#F8F9FB] p-4 font-mono text-[11px] leading-relaxed text-[#14171F] dark:border-[#2B3140] dark:bg-[#111318] dark:text-[#DCE2EC]">
              {serverConfTab === 'wg'
                ? serverConfText
                : serverConfTab === 'nm'
                ? nmKeyfileText
                : nftablesText}
            </pre>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  const activeText =
                    serverConfTab === 'wg'
                      ? serverConfText
                      : serverConfTab === 'nm'
                      ? nmKeyfileText
                      : nftablesText;
                  const activeLabel =
                    serverConfTab === 'wg'
                      ? `${wireGuardServer.iface}.conf`
                      : serverConfTab === 'nm'
                      ? `${wireGuardServer.iface}.nmconnection`
                      : 'waynet-wg-tor.nft';
                  copyWithFeedback('srv-conf', activeText, activeLabel);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4D9E3] px-3.5 py-2 text-xs font-medium text-[#14171F] hover:bg-[#F3F5F8] dark:border-[#323846] dark:text-[#EEF0F4] dark:hover:bg-[#222733]"
              >
                <Copy className="h-3.5 w-3.5" />
                Copy
              </button>
              <button
                type="button"
                onClick={() => {
                  const activeText =
                    serverConfTab === 'wg'
                      ? serverConfText
                      : serverConfTab === 'nm'
                      ? nmKeyfileText
                      : nftablesText;
                  const activeFile =
                    serverConfTab === 'wg'
                      ? `${wireGuardServer.iface}.conf`
                      : serverConfTab === 'nm'
                      ? `${wireGuardServer.iface}.nmconnection`
                      : 'waynet-wg-tor.nft';
                  triggerTextDownload(activeFile, activeText);
                  onNotify(`Downloaded ${activeFile}`);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--waynet-accent)] px-3.5 py-2 text-xs font-medium text-white hover:opacity-90"
              >
                <Download className="h-3.5 w-3.5" />
                Download
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL: TORRC DROP-IN EXPORT                                           */}
      {/* ===================================================================== */}
      {showTorrcModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]">
          <div className="w-full max-w-2xl rounded-xl border border-[#DCE0E8] bg-white p-6 shadow-xl dark:border-[#2A303D] dark:bg-[#1A1E28]">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-[#14171F] dark:text-[#F4F6FA]">
                  /etc/tor/torrc.d/99-waynet.conf
                </h3>
                <p className="mt-0.5 text-xs text-[#616977] dark:text-[#8E97A6]">
                  Drop-in Tor daemon configuration included from /etc/tor/torrc via systemd sd-bus
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowTorrcModal(false)}
                className="text-[#7A8291] hover:text-[#14171F] dark:hover:text-white"
              >
                <X className="h-4.5 w-4.5" />
              </button>
            </div>
            <pre className="mt-4 max-h-80 overflow-auto rounded-lg border border-[#E2E5EC] bg-[#F8F9FB] p-4 font-mono text-[11px] leading-relaxed text-[#14171F] dark:border-[#2B3140] dark:bg-[#111318] dark:text-[#DCE2EC]">
              {torrcText}
            </pre>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => copyWithFeedback('torrc', torrcText, '99-waynet.conf torrc')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4D9E3] px-3.5 py-2 text-xs font-medium text-[#14171F] hover:bg-[#F3F5F8] dark:border-[#323846] dark:text-[#EEF0F4] dark:hover:bg-[#222733]"
              >
                <Copy className="h-3.5 w-3.5" />
                Copy
              </button>
              <button
                type="button"
                onClick={() => {
                  triggerTextDownload('99-waynet.conf', torrcText);
                  onNotify('Downloaded 99-waynet.conf');
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--waynet-accent)] px-3.5 py-2 text-xs font-medium text-white hover:opacity-90"
              >
                <Download className="h-3.5 w-3.5" />
                Download 99-waynet.conf
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL: FEDORA 44/45 CONFIG PATHS & HEADLESS CLI RECOVERY              */}
      {/* ===================================================================== */}
      {showRecoveryModal && (
        <FedoraRecoveryModal
          wgIface={wireGuardServer.iface}
          copiedId={copiedId}
          onCopy={copyWithFeedback}
          onClose={() => setShowRecoveryModal(false)}
        />
      )}

      {/* ===================================================================== */}
      {/* MODAL: IMPORT WIREGUARD .CONF                                         */}
      {/* ===================================================================== */}
      {showImportConfModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]">
          <form
            onSubmit={handleImportConfSubmit}
            className="w-full max-w-lg rounded-xl border border-[#DCE0E8] bg-white p-6 shadow-xl dark:border-[#2A303D] dark:bg-[#1A1E28]"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-[#14171F] dark:text-[#F4F6FA]">
                Import WireGuard .conf Profile
              </h3>
              <button
                type="button"
                onClick={() => setShowImportConfModal(false)}
                className="text-[#7A8291] hover:text-[#14171F] dark:hover:text-white"
              >
                <X className="h-4.5 w-4.5" />
              </button>
            </div>
            <div className="mt-4 space-y-3.5">
              <div className="flex items-end gap-2">
                <div className="flex-1">
                  <label className="block text-xs font-medium text-[#5A6270] dark:text-[#9AA3B2]">
                    Profile Name
                  </label>
                  <input
                    type="text"
                    value={importConfName}
                    onChange={(e) => setImportConfName(e.target.value)}
                    placeholder="WireGuard · Self-Hosted VPS"
                    className="mt-1 w-full rounded-lg border border-[#D4D9E3] bg-white px-3 py-2 text-sm text-[#14171F] dark:border-[#323846] dark:bg-[#14171F] dark:text-[#EEF0F4]"
                  />
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".conf,.txt"
                  onChange={handleConfFileSelected}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4D9E3] px-3 py-2 text-xs font-medium text-[#14171F] hover:bg-[#F3F5F8] dark:border-[#323846] dark:text-[#EEF0F4] dark:hover:bg-[#222733] whitespace-nowrap"
                >
                  <Upload className="h-3.5 w-3.5" />
                  Load File
                </button>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#5A6270] dark:text-[#9AA3B2]">
                  Paste WireGuard Configuration
                </label>
                <textarea
                  rows={8}
                  required
                  value={importConfText}
                  onChange={(e) => {
                    setImportConfText(e.target.value);
                    setImportError(null);
                  }}
                  placeholder={`[Interface]\nPrivateKey = ...\nAddress = 10.200.45.5/32\nDNS = 1.1.1.1\n\n[Peer]\nPublicKey = ...\nEndpoint = vpn.example.org:51820\nAllowedIPs = 0.0.0.0/0, ::/0`}
                  className="mt-1 w-full rounded-lg border border-[#D4D9E3] bg-white px-3 py-2 font-mono text-xs text-[#14171F] dark:border-[#323846] dark:bg-[#14171F] dark:text-[#EEF0F4]"
                />
              </div>
              {importError && (
                <p className="text-xs font-medium text-[#DC2626] dark:text-[#F87171]">
                  {importError}
                </p>
              )}
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowImportConfModal(false)}
                className="rounded-lg border border-[#D4D9E3] px-4 py-2 text-xs font-medium text-[#14171F] dark:border-[#323846] dark:text-[#EEF0F4]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-[var(--waynet-accent)] px-4 py-2 text-xs font-medium text-white hover:opacity-90"
              >
                Import Tunnel
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL: ADD CLIENT VPN TUNNEL                                          */}
      {/* ===================================================================== */}
      {showAddVpnModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]">
          <form
            onSubmit={handleCreateVpn}
            className="w-full max-w-md rounded-xl border border-[#DCE0E8] bg-white p-6 shadow-xl dark:border-[#2A303D] dark:bg-[#1A1E28]"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-[#14171F] dark:text-[#F4F6FA]">
                Add Client VPN Tunnel
              </h3>
              <button
                type="button"
                onClick={() => setShowAddVpnModal(false)}
                className="text-[#7A8291] hover:text-[#14171F] dark:hover:text-white"
              >
                <X className="h-4.5 w-4.5" />
              </button>
            </div>
            <div className="mt-4 space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-[#5A6270] dark:text-[#9AA3B2]">
                  Connection Name
                </label>
                <input
                  type="text"
                  required
                  value={vpnName}
                  onChange={(e) => setVpnName(e.target.value)}
                  placeholder="WireGuard · Tokyo Node"
                  className="mt-1 w-full rounded-lg border border-[#D4D9E3] bg-white px-3 py-2 text-sm text-[#14171F] dark:border-[#323846] dark:bg-[#14171F] dark:text-[#EEF0F4]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#5A6270] dark:text-[#9AA3B2]">
                  Protocol
                </label>
                <select
                  value={vpnProtocol}
                  onChange={(e) =>
                    setVpnProtocol(e.target.value as 'WireGuard' | 'OpenVPN' | 'IKEv2')
                  }
                  className="mt-1 w-full rounded-lg border border-[#D4D9E3] bg-white px-3 py-2 text-sm text-[#14171F] dark:border-[#323846] dark:bg-[#14171F] dark:text-[#EEF0F4]"
                >
                  <option value="WireGuard">WireGuard (Kernel 7.3.1 native)</option>
                  <option value="OpenVPN">OpenVPN (nm-openvpn)</option>
                  <option value="IKEv2">IKEv2 / IPsec (strongSwan)</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#5A6270] dark:text-[#9AA3B2]">
                    Server Endpoint
                  </label>
                  <input
                    type="text"
                    required
                    value={vpnEndpoint}
                    onChange={(e) => setVpnEndpoint(e.target.value)}
                    placeholder="vpn.example.org:51820"
                    className="mt-1 w-full rounded-lg border border-[#D4D9E3] bg-white px-3 py-2 font-mono text-xs text-[#14171F] dark:border-[#323846] dark:bg-[#14171F] dark:text-[#EEF0F4]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#5A6270] dark:text-[#9AA3B2]">
                    Local Tunnel IP
                  </label>
                  <input
                    type="text"
                    value={vpnTunnelIp}
                    onChange={(e) => setVpnTunnelIp(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#D4D9E3] bg-white px-3 py-2 font-mono text-xs text-[#14171F] dark:border-[#323846] dark:bg-[#14171F] dark:text-[#EEF0F4]"
                  />
                </div>
              </div>
              {vpnProtocol === 'WireGuard' && (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-[#5A6270] dark:text-[#9AA3B2]">
                      Client Curve25519 Keypair
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const kp = generateWireGuardKeypair();
                        setVpnPrivKey(kp.privateKey);
                        setVpnPubKey(kp.publicKey);
                      }}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[var(--waynet-accent)] hover:underline"
                    >
                      <KeyRound className="h-3 w-3" />
                      Generate Keypair
                    </button>
                  </div>
                  {vpnPubKey && (
                    <input
                      type="text"
                      readOnly
                      value={`Public: ${vpnPubKey}`}
                      className="w-full rounded-lg border border-[#D4D9E3] bg-[#F8F9FB] px-3 py-1.5 font-mono text-[11px] text-[#4E5664] dark:border-[#323846] dark:bg-[#14171F] dark:text-[#9AA3B2]"
                    />
                  )}
                  <input
                    type="text"
                    value={vpnPeerPubKey}
                    onChange={(e) => setVpnPeerPubKey(e.target.value)}
                    placeholder="Remote Server Public Key (Base64)"
                    className="w-full rounded-lg border border-[#D4D9E3] bg-white px-3 py-2 font-mono text-xs text-[#14171F] dark:border-[#323846] dark:bg-[#14171F] dark:text-[#EEF0F4]"
                  />
                </div>
              )}
              <label className="flex items-center gap-2 text-xs text-[#3C4351] dark:text-[#CBD2DE]">
                <input
                  type="checkbox"
                  checked={vpnKillSwitch}
                  onChange={(e) => setVpnKillSwitch(e.target.checked)}
                  className="h-4 w-4 rounded accent-[var(--waynet-accent)]"
                />
                Enable Kill Switch (nftables drop outside tunnel)
              </label>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddVpnModal(false)}
                className="rounded-lg border border-[#D4D9E3] px-4 py-2 text-xs font-medium text-[#14171F] dark:border-[#323846] dark:text-[#EEF0F4]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-[var(--waynet-accent)] px-4 py-2 text-xs font-medium text-white hover:opacity-90"
              >
                Save Tunnel
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
