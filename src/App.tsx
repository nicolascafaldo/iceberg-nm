import { useEffect, useState } from 'react';
import {
  LayoutGrid,
  Wifi,
  Cable,
  Bookmark,
  Radio,
  Shield,
  BarChart3,
  Stethoscope,
  Settings,
  Menu,
  X,
} from 'lucide-react';
import type {
  AppearanceSettings,
  AskToJoinMode,
  AutoJoinHotspotMode,
  EapMethod,
  EthernetAdapter,
  GlobalRandomMacMode,
  NavSection,
  NetworkState,
  SecurityType,
  ThroughputPoint,
  WifiNetwork,
} from './types/network';
import { INITIAL_NETWORK_STATE } from './data/initialNetworkState';
import { generateLocallyAdministeredMac } from './utils/macUtils';
import {
  generateTorCircuit,
  generateV3OnionAddress,
  generateWireGuardKeypair,
} from './utils/wireguardCrypto';
import { OverviewView } from './components/views/OverviewView';
import { WifiView } from './components/views/WifiView';
import { EthernetView } from './components/views/EthernetView';
import { KnownNetworksView } from './components/views/KnownNetworksView';
import { HotspotView } from './components/views/HotspotView';
import { VpnProxyView } from './components/views/VpnProxyView';
import { DataUsageView } from './components/views/DataUsageView';
import { DiagnosticsView } from './components/views/DiagnosticsView';
import { SettingsView } from './components/views/SettingsView';
import { NetworkInspectorModal } from './components/views/NetworkInspectorModal';

const STORAGE_KEY = 'waynet_fedora45_state_v2';
const APPEARANCE_KEY = 'waynet_appearance_v2';
const STATIC_FALLBACK_ACCENT = '#3584E4';

const DEFAULT_APPEARANCE: AppearanceSettings = {
  mode: 'compositor',
  preferCompositorTheme: true,
  portalSimulation: 'os-detect',
  compositorAccent: STATIC_FALLBACK_ACCENT,
  serverSideDecorations: true,
  vsyncEnabled: true,
};

const NAV_ITEMS: { id: NavSection; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'overview', label: 'Overview', icon: LayoutGrid },
  { id: 'wifi', label: 'Wi-Fi', icon: Wifi },
  { id: 'ethernet', label: 'Ethernet', icon: Cable },
  { id: 'known', label: 'Known Networks', icon: Bookmark },
  { id: 'hotspot', label: 'Mobile Hotspot', icon: Radio },
  { id: 'vpn', label: 'VPN & Tor', icon: Shield },
  { id: 'usage', label: 'Data Usage', icon: BarChart3 },
  { id: 'diagnostics', label: 'Diagnostics', icon: Stethoscope },
  { id: 'settings', label: 'Settings', icon: Settings },
];

function hydratePrivacyDefaults(base: NetworkState): NetworkState {
  let wgServer = {
    ...INITIAL_NETWORK_STATE.wireGuardServer,
    ...(base.wireGuardServer ?? {}),
  };
  if (!wgServer.privateKey || !wgServer.publicKey) {
    const srvKp = generateWireGuardKeypair();
    const peer1Kp = generateWireGuardKeypair();
    const peer2Kp = generateWireGuardKeypair();
    wgServer = {
      ...wgServer,
      privateKey: srvKp.privateKey,
      publicKey: srvKp.publicKey,
      peers:
        wgServer.peers && wgServer.peers.length > 0
          ? wgServer.peers
          : [
              {
                id: 'wg-peer-iphone',
                name: 'iPhone 17 Pro',
                deviceType: 'iOS',
                publicKey: peer1Kp.publicKey,
                privateKey: peer1Kp.privateKey,
                presharedKey: peer1Kp.presharedKey,
                tunnelIpV4: '10.200.45.2/32',
                tunnelIpV6: 'fd45:7767::2/128',
                fullTunnel: true,
                persistentKeepalive: 25,
                enabled: true,
                latestHandshake: '18 sec ago',
                rxMb: 284.4,
                txMb: 46.2,
              },
              {
                id: 'wg-peer-laptop',
                name: 'ThinkPad X13 (Fedora 45)',
                deviceType: 'Linux',
                publicKey: peer2Kp.publicKey,
                privateKey: peer2Kp.privateKey,
                presharedKey: peer2Kp.presharedKey,
                tunnelIpV4: '10.200.45.3/32',
                tunnelIpV6: 'fd45:7767::3/128',
                fullTunnel: false,
                persistentKeepalive: 25,
                enabled: true,
                latestHandshake: '3 min ago',
                rxMb: 112.8,
                txMb: 29.1,
              },
            ],
    };
  }

  let torCfg = {
    ...INITIAL_NETWORK_STATE.tor,
    ...(base.tor ?? {}),
  };
  if (!torCfg.onionHostname) {
    torCfg = { ...torCfg, onionHostname: generateV3OnionAddress() };
  }

  return {
    ...base,
    wireGuardServer: wgServer,
    tor: torCfg,
  };
}

function loadInitialState(): NetworkState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as NetworkState;
      if (parsed && parsed.hostInfo && Array.isArray(parsed.wifiNetworks)) {
        return hydratePrivacyDefaults(parsed);
      }
    }
  } catch {
    // Fallback to initial state
  }
  return hydratePrivacyDefaults(INITIAL_NETWORK_STATE);
}

function buildInitialThroughput(): ThroughputPoint[] {
  const pts: ThroughputPoint[] = [];
  for (let i = 24; i >= 0; i--) {
    pts.push({
      time: `-${i * 2}s`,
      rxMbps: Number((62 + Math.sin(i * 0.5) * 28 + Math.random() * 14).toFixed(1)),
      txMbps: Number((18 + Math.cos(i * 0.4) * 9 + Math.random() * 6).toFixed(1)),
    });
  }
  return pts;
}

export default function App() {
  const [state, setState] = useState<NetworkState>(loadInitialState);
  const [activeNav, setActiveNav] = useState<NavSection>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [appearance, setAppearance] = useState<AppearanceSettings>(() => {
    try {
      const raw = localStorage.getItem(APPEARANCE_KEY);
      if (raw) {
        return { ...DEFAULT_APPEARANCE, ...(JSON.parse(raw) as Partial<AppearanceSettings>) };
      }
    } catch {
      // fallback
    }
    return DEFAULT_APPEARANCE;
  });
  const [osPrefersDark, setOsPrefersDark] = useState<boolean>(() => {
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      return window.matchMedia('(prefers-color-scheme: dark)').matches;
    }
    return false;
  });
  const [scanning, setScanning] = useState(false);
  const [throughput, setThroughput] = useState<ThroughputPoint[]>(buildInitialThroughput);
  const [inspectorTarget, setInspectorTarget] = useState<
    { type: 'wifi'; id: string } | { type: 'ethernet'; id: string } | null
  >(null);
  const [toast, setToast] = useState<string | null>(null);

  // Listen for live desktop/compositor prefers-color-scheme changes
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => setOsPrefersDark(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Resolve theme: check compositor/desktop theme first if enabled & found, then fallback to static scheme
  const portalHasTheme = appearance.portalSimulation !== 'portal-none';
  const portalDark =
    appearance.portalSimulation === 'portal-dark'
      ? true
      : appearance.portalSimulation === 'portal-light'
      ? false
      : osPrefersDark;

  const usingCompositorTheme =
    appearance.preferCompositorTheme && portalHasTheme;

  const resolvedDark =
    appearance.mode === 'dark'
      ? true
      : appearance.mode === 'light'
      ? false
      : usingCompositorTheme
      ? portalDark
      : false; // Static fallback: Light scheme when no compositor theme is exposed

  const activeAccent = usingCompositorTheme
    ? appearance.compositorAccent
    : STATIC_FALLBACK_ACCENT;

  useEffect(() => {
    document.documentElement.classList.toggle('dark', resolvedDark);
    document.documentElement.style.setProperty('--waynet-accent', activeAccent);
    try {
      localStorage.setItem(APPEARANCE_KEY, JSON.stringify(appearance));
    } catch {
      // ignore
    }
  }, [resolvedDark, activeAccent, appearance]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // ignore
    }
  }, [state]);

  // Live /sys/class/net simulated throughput ticker tied to active adapters
  useEffect(() => {
    const id = window.setInterval(() => {
      setThroughput((prev) => {
        const activeEth = state.ethernetAdapters.find((a) => a.connected);
        const activeWifi =
          state.wifiEnabled && !state.airplaneMode
            ? state.wifiNetworks.find((n) => n.connected)
            : undefined;
        const online = Boolean(activeEth || activeWifi) && !state.airplaneMode;

        const baseRx = activeEth ? 118 : activeWifi ? 68 : 0;
        const baseTx = activeEth ? 34 : activeWifi ? 19 : 0;
        const rx = online ? Math.max(0.4, baseRx + (Math.random() - 0.46) * baseRx * 0.65) : 0;
        const tx = online ? Math.max(0.2, baseTx + (Math.random() - 0.46) * baseTx * 0.6) : 0;

        const nextPoint: ThroughputPoint = {
          time: 'now',
          rxMbps: Number(rx.toFixed(1)),
          txMbps: Number(tx.toFixed(1)),
        };
        return [...prev.slice(1), nextPoint];
      });
    }, 1500);
    return () => window.clearInterval(id);
  }, [state.airplaneMode, state.wifiEnabled, state.ethernetAdapters, state.wifiNetworks]);

  // Smooth Tor daemon bootstrap progression when tor.service starts
  useEffect(() => {
    if (!state.tor.enabled || state.tor.bootstrapPercent >= 100) return;
    const id = window.setInterval(() => {
      setState((prev) => {
        if (!prev.tor.enabled || prev.tor.bootstrapPercent >= 100) return prev;
        const nextPct = Math.min(100, prev.tor.bootstrapPercent + 25);
        return {
          ...prev,
          tor: { ...prev.tor, bootstrapPercent: nextPct },
        };
      });
    }, 320);
    return () => window.clearInterval(id);
  }, [state.tor.enabled, state.tor.bootstrapPercent]);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 2600);
  };

  const handleToggleTor = (enabled: boolean) => {
    setState((prev) => ({
      ...prev,
      tor: {
        ...prev.tor,
        enabled,
        bootstrapPercent: enabled ? 25 : 0,
      },
    }));
    showToast(
      enabled
        ? 'Starting tor.service via systemd sd-bus (ControlPort 9051)'
        : 'Stopped tor.service'
    );
  };

  const handleRotateTorCircuit = () => {
    setState((prev) => {
      const nextId = prev.tor.circuitId + 1;
      const hops = generateTorCircuit(prev.tor.exitCountry, nextId);
      return {
        ...prev,
        tor: {
          ...prev.tor,
          circuitId: nextId,
          hops,
        },
      };
    });
    showToast('Sent SIGNAL NEWNYM via Tor ControlPort · new 3-hop exit circuit established');
  };

  const handleToggleWifi = (enabled: boolean) => {
    setState((prev) => ({
      ...prev,
      wifiEnabled: enabled,
      airplaneMode: enabled ? false : prev.airplaneMode,
    }));
    showToast(enabled ? 'Wi-Fi radio enabled (wlp0s20f3)' : 'Wi-Fi radio disabled');
  };

  const handleToggleAirplane = (enabled: boolean) => {
    setState((prev) => ({
      ...prev,
      airplaneMode: enabled,
      wifiEnabled: enabled ? false : true,
      hotspot: enabled ? { ...prev.hotspot, enabled: false } : prev.hotspot,
    }));
    showToast(enabled ? 'Airplane Mode enabled · Radios blocked via rfkill' : 'Airplane Mode disabled');
  };

  const handleScanWifi = () => {
    setScanning(true);
    window.setTimeout(() => {
      setState((prev) => ({
        ...prev,
        wifiNetworks: prev.wifiNetworks.map((n) => {
          const jitter = Math.floor(Math.random() * 5) - 2;
          const nextDbm = Math.max(-88, Math.min(-34, n.signalDbm + jitter));
          const nextPct = Math.max(15, Math.min(100, Math.round((nextDbm + 100) * 1.65)));
          return { ...n, signalDbm: nextDbm, signalPercent: nextPct };
        }),
      }));
      setScanning(false);
      showToast('Wi-Fi scan completed across 2.4 / 5 / 6 GHz channels');
    }, 750);
  };

  const handleConnectWifi = (
    id: string,
    passphrase?: string,
    autoJoin?: boolean,
    eapIdentity?: string
  ) => {
    setState((prev) => {
      const target = prev.wifiNetworks.find((n) => n.id === id);
      if (!target) return prev;
      return {
        ...prev,
        wifiEnabled: true,
        airplaneMode: false,
        wifiNetworks: prev.wifiNetworks.map((n) => {
          if (n.id !== id) {
            return { ...n, connected: false };
          }
          return {
            ...n,
            connected: true,
            saved: true,
            passphrase: passphrase !== undefined ? passphrase : n.passphrase,
            autoJoin: autoJoin !== undefined ? autoJoin : n.autoJoin,
            eapIdentity: eapIdentity !== undefined ? eapIdentity : n.eapIdentity,
            lastConnected: 'Connected now',
            ipv4: {
              ...n.ipv4,
              address: n.ipv4.address || `192.168.${Math.floor(Math.random() * 40) + 10}.${Math.floor(Math.random() * 180) + 20}`,
              subnetMask: n.ipv4.subnetMask || '255.255.255.0',
              gateway: n.ipv4.gateway || '192.168.10.1',
              leaseObtained: 'Just now',
              leaseExpiresInSec: 86400,
            },
          };
        }),
      };
    });
    const name = state.wifiNetworks.find((n) => n.id === id)?.ssid;
    if (name) showToast(`Connected to ${name}`);
  };

  const handleDisconnectWifi = (id: string) => {
    setState((prev) => ({
      ...prev,
      wifiNetworks: prev.wifiNetworks.map((n) =>
        n.id === id ? { ...n, connected: false, lastConnected: 'Disconnected just now' } : n
      ),
    }));
    showToast('Disconnected from Wi-Fi network');
  };

  const handleForgetWifi = (id: string) => {
    const target = state.wifiNetworks.find((n) => n.id === id);
    setState((prev) => ({
      ...prev,
      wifiNetworks: prev.wifiNetworks.map((n) =>
        n.id === id
          ? {
              ...n,
              connected: false,
              saved: false,
              passphrase: '',
              autoJoin: false,
              lastConnected: 'Never',
            }
          : n
      ),
    }));
    if (target) showToast(`Forgot network profile "${target.ssid}"`);
  };

  const handleUpdateWifi = (updated: WifiNetwork) => {
    setState((prev) => ({
      ...prev,
      wifiNetworks: prev.wifiNetworks.map((n) => (n.id === updated.id ? updated : n)),
    }));
  };

  const handleAddHiddenNetwork = (payload: {
    ssid: string;
    security: SecurityType;
    passphrase: string;
    autoJoin: boolean;
    eapMethod?: EapMethod;
    eapIdentity?: string;
  }) => {
    const mac =
      state.globalRandomMac === 'off'
        ? state.hostInfo.wifiPermanentMac
        : generateLocallyAdministeredMac(payload.ssid);
    const created: WifiNetwork = {
      id: `wifi-custom-${Date.now()}`,
      uuid: crypto.randomUUID ? crypto.randomUUID() : `nm-${Date.now()}`,
      ssid: payload.ssid,
      bssid: generateLocallyAdministeredMac(payload.ssid + '-ap'),
      security: payload.security,
      protocol: 'Wi-Fi 6E (802.11ax)',
      band: '5 GHz',
      channel: 100,
      signalDbm: -52,
      signalPercent: 86,
      linkRxMbps: 1201,
      linkTxMbps: 960,
      connected: true,
      saved: true,
      hidden: true,
      isPersonalHotspot: false,
      captivePortal: false,
      passphrase: payload.passphrase,
      eapMethod: payload.eapMethod,
      eapIdentity: payload.eapIdentity,
      lastConnected: 'Connected now',
      priority: 90,
      autoJoin: payload.autoJoin,
      autoLogin: true,
      lowDataMode: false,
      limitIpTracking: true,
      privateMacMode: state.globalRandomMac === 'off' ? 'off' : state.globalRandomMac === 'daily' ? 'rotating' : 'fixed',
      effectiveMac: mac,
      networkProfile: 'public',
      ipv4: {
        method: 'automatic',
        address: `192.168.50.${Math.floor(Math.random() * 180) + 20}`,
        subnetMask: '255.255.255.0',
        gateway: '192.168.50.1',
        dhcpClientId: state.hostInfo.hostname,
        leaseObtained: 'Just now',
        leaseExpiresInSec: 86400,
      },
      ipv6: {
        method: 'automatic',
        address: '',
        prefixLength: 64,
        gateway: '',
        linkLocal: 'fe80::42:11ff:fe20:8c11',
        privacyTempAddresses: true,
      },
      dns: {
        automatic: true,
        servers: ['1.1.1.1'],
        searchDomains: [],
        encryption: 'dot-opportunistic',
      },
      proxy: {
        mode: 'off',
        pacUrl: '',
        httpHost: '',
        httpPort: 8080,
        authEnabled: false,
        username: '',
        bypassList: 'localhost, 127.0.0.1',
      },
    };

    setState((prev) => ({
      ...prev,
      wifiNetworks: [
        created,
        ...prev.wifiNetworks.map((n) => ({ ...n, connected: false })),
      ],
    }));
    showToast(`Joined hidden network "${payload.ssid}"`);
  };

  const handleUpdateGlobalPolicies = (patch: {
    askToJoin?: AskToJoinMode;
    autoJoinHotspot?: AutoJoinHotspotMode;
    globalRandomMac?: GlobalRandomMacMode;
  }) => {
    setState((prev) => ({ ...prev, ...patch }));
  };

  const handleUpdateEthernet = (updated: EthernetAdapter) => {
    setState((prev) => ({
      ...prev,
      ethernetAdapters: prev.ethernetAdapters.map((a) =>
        a.id === updated.id ? updated : a
      ),
    }));
  };

  const handleMoveKnownPriority = (id: string, direction: 'up' | 'down') => {
    setState((prev) => {
      const savedSorted = prev.wifiNetworks
        .filter((n) => n.saved)
        .sort((a, b) => b.priority - a.priority);
      const idx = savedSorted.findIndex((n) => n.id === id);
      const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
      if (idx < 0 || swapIdx < 0 || swapIdx >= savedSorted.length) return prev;

      const a = savedSorted[idx];
      const b = savedSorted[swapIdx];
      const aPrio = b.priority === a.priority ? a.priority + (direction === 'up' ? 10 : -10) : b.priority;
      const bPrio = a.priority;

      return {
        ...prev,
        wifiNetworks: prev.wifiNetworks.map((n) => {
          if (n.id === a.id) return { ...n, priority: aPrio };
          if (n.id === b.id) return { ...n, priority: bPrio };
          return n;
        }),
      };
    });
  };

  const inspectedWifi =
    inspectorTarget?.type === 'wifi'
      ? state.wifiNetworks.find((n) => n.id === inspectorTarget.id)
      : undefined;
  const inspectedEth =
    inspectorTarget?.type === 'ethernet'
      ? state.ethernetAdapters.find((a) => a.id === inspectorTarget.id)
      : undefined;

  return (
    <div className="flex min-h-screen bg-[#F5F6F8] text-[#14171F] dark:bg-[#111318] dark:text-[#EEF0F4]">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-[#E2E5EC] bg-white lg:flex dark:border-[#242934] dark:bg-[#161922]">
        <div className="flex h-15 items-center border-b border-[#EBEEF3] px-5 dark:border-[#242934]">
          <span className="font-display text-base font-bold tracking-tight text-[#14171F] dark:text-[#F4F6FA] whitespace-nowrap">
            WayNet
          </span>
        </div>

        <nav className="flex-1 space-y-0.5 overflow-y-auto px-3 py-4" aria-label="Network sections">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeNav === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveNav(item.id)}
                className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[var(--waynet-accent)]/12 text-[var(--waynet-accent)] dark:bg-[var(--waynet-accent)]/20'
                    : 'text-[#4E5664] hover:bg-[#F2F4F8] hover:text-[#14171F] dark:text-[#9AA3B2] dark:hover:bg-[#1E232E] dark:hover:text-[#F4F6FA]'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-[#EBEEF3] px-5 py-3.5 text-[11px] text-[#616977] dark:border-[#242934] dark:text-[#8E97A6]">
          <div className="font-medium text-[#14171F] dark:text-[#DCE2EC]">
            Fedora 44 / 45 · Wayland XDG
          </div>
          <div className="mt-0.5 font-mono tabular-nums">
            Linux {state.hostInfo.kernel.split('-')[0]} · C23 · OpenGL 4.6
          </div>
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 flex w-64 flex-col bg-white shadow-xl dark:bg-[#161922]">
            <div className="flex h-15 items-center justify-between border-b border-[#EBEEF3] px-5 dark:border-[#242934]">
              <span className="font-display text-base font-bold tracking-tight">WayNet</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation"
                className="text-[#616977]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 space-y-0.5 p-3">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeNav === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveNav(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium ${
                      active
                        ? 'bg-[var(--waynet-accent)]/12 text-[var(--waynet-accent)] dark:bg-[var(--waynet-accent)]/20'
                        : 'text-[#4E5664] dark:text-[#9AA3B2]'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Active View Viewport */}
        <main className="mx-auto w-full max-w-5xl flex-1 px-5 py-6 lg:px-8 lg:py-8">
          <div className="mb-4 flex items-center lg:hidden">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open menu"
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#DCE0E8] text-[#4E5664] hover:bg-[#EBEEF3] dark:border-[#2E3442] dark:text-[#9AA3B2] dark:hover:bg-[#242934]"
            >
              <Menu className="h-5 w-5" />
            </button>
          </div>

          {activeNav === 'overview' && (
            <OverviewView
              state={state}
              throughput={throughput}
              onNavigate={setActiveNav}
              onToggleAirplane={handleToggleAirplane}
              onToggleWifi={handleToggleWifi}
              onInspectWifi={(id) => setInspectorTarget({ type: 'wifi', id })}
              onInspectEthernet={(id) => setInspectorTarget({ type: 'ethernet', id })}
            />
          )}

          {activeNav === 'wifi' && (
            <WifiView
              state={state}
              onToggleWifi={handleToggleWifi}
              onScan={handleScanWifi}
              scanning={scanning}
              onConnect={handleConnectWifi}
              onDisconnect={handleDisconnectWifi}
              onInspect={(id) => setInspectorTarget({ type: 'wifi', id })}
              onAddHiddenNetwork={handleAddHiddenNetwork}
              onUpdateGlobalPolicies={handleUpdateGlobalPolicies}
            />
          )}

          {activeNav === 'ethernet' && (
            <EthernetView
              adapters={state.ethernetAdapters}
              onUpdateAdapter={handleUpdateEthernet}
              onInspectAdapter={(id) => setInspectorTarget({ type: 'ethernet', id })}
            />
          )}

          {activeNav === 'known' && (
            <KnownNetworksView
              networks={state.wifiNetworks}
              onToggleAutoJoin={(id, autoJoin) =>
                setState((prev) => ({
                  ...prev,
                  wifiNetworks: prev.wifiNetworks.map((n) =>
                    n.id === id ? { ...n, autoJoin } : n
                  ),
                }))
              }
              onMovePriority={handleMoveKnownPriority}
              onForget={handleForgetWifi}
              onInspect={(id) => setInspectorTarget({ type: 'wifi', id })}
            />
          )}

          {activeNav === 'hotspot' && (
            <HotspotView
              hotspot={state.hotspot}
              airplaneMode={state.airplaneMode}
              onUpdateHotspot={(hotspot) => setState((prev) => ({ ...prev, hotspot }))}
            />
          )}

          {activeNav === 'vpn' && (
            <VpnProxyView
              vpns={state.vpns}
              wireGuardServer={state.wireGuardServer}
              tor={state.tor}
              systemProxy={state.systemProxy}
              onToggleVpn={(id) =>
                setState((prev) => ({
                  ...prev,
                  vpns: prev.vpns.map((v) =>
                    v.id === id ? { ...v, connected: !v.connected } : { ...v, connected: false }
                  ),
                }))
              }
              onUpdateVpn={(updated) =>
                setState((prev) => ({
                  ...prev,
                  vpns: prev.vpns.map((v) => (v.id === updated.id ? updated : v)),
                }))
              }
              onAddVpn={(profile) =>
                setState((prev) => ({ ...prev, vpns: [profile, ...prev.vpns] }))
              }
              onDeleteVpn={(id) =>
                setState((prev) => ({
                  ...prev,
                  vpns: prev.vpns.filter((v) => v.id !== id),
                }))
              }
              onUpdateWireGuardServer={(wireGuardServer) =>
                setState((prev) => ({ ...prev, wireGuardServer }))
              }
              onUpdateTor={(tor) =>
                setState((prev) => {
                  const hops =
                    tor.exitCountry !== prev.tor.exitCountry
                      ? generateTorCircuit(tor.exitCountry, tor.circuitId)
                      : tor.hops;
                  return { ...prev, tor: { ...tor, hops } };
                })
              }
              onToggleTor={handleToggleTor}
              onRotateTorCircuit={handleRotateTorCircuit}
              onUpdateSystemProxy={(systemProxy) =>
                setState((prev) => ({ ...prev, systemProxy }))
              }
              onNotify={showToast}
            />
          )}

          {activeNav === 'usage' && (
            <DataUsageView
              usage={state.appUsage}
              dataLimit={state.dataLimit}
              onUpdateLimit={(dataLimit) => setState((prev) => ({ ...prev, dataLimit }))}
              onResetUsage={() => {
                setState((prev) => ({
                  ...prev,
                  appUsage: prev.appUsage.map((u) => ({
                    ...u,
                    wifiDownloadMb: 0,
                    wifiUploadMb: 0,
                    ethDownloadMb: 0,
                    ethUploadMb: 0,
                  })),
                }));
                showToast('30-day data usage counters cleared');
              }}
            />
          )}

          {activeNav === 'diagnostics' && (
            <DiagnosticsView
              state={state}
              onQuickFixRadios={() => {
                setState((prev) => ({
                  ...prev,
                  airplaneMode: false,
                  wifiEnabled: true,
                  ethernetAdapters: prev.ethernetAdapters.map((a, i) =>
                    i === 0 ? { ...a, enabled: true, cablePlugged: true, connected: true } : a
                  ),
                }));
              }}
              onFlushDns={() => {}}
              onRenewAllDhcp={() => {
                setState((prev) => ({
                  ...prev,
                  wifiNetworks: prev.wifiNetworks.map((n) =>
                    n.connected
                      ? { ...n, ipv4: { ...n.ipv4, leaseObtained: 'Just now', leaseExpiresInSec: 86400 } }
                      : n
                  ),
                  ethernetAdapters: prev.ethernetAdapters.map((a) =>
                    a.connected
                      ? { ...a, ipv4: { ...a.ipv4, leaseObtained: 'Just now', leaseExpiresInSec: 86400 } }
                      : a
                  ),
                }));
              }}
              onFullNetworkReset={() => {
                setState(hydratePrivacyDefaults(INITIAL_NETWORK_STATE));
                try {
                  localStorage.removeItem(STORAGE_KEY);
                } catch {
                  // ignore
                }
              }}
            />
          )}

          {activeNav === 'settings' && (
            <SettingsView
              appearance={appearance}
              osPrefersDark={osPrefersDark}
              resolvedDark={resolvedDark}
              usingCompositorTheme={usingCompositorTheme}
              activeAccent={activeAccent}
              onUpdateAppearance={(patch) =>
                setAppearance((prev) => ({ ...prev, ...patch }))
              }
            />
          )}
        </main>
      </div>

      {/* Unified Per-Network / Adapter Inspector Modal */}
      {inspectedWifi && (
        <NetworkInspectorModal
          mode="wifi"
          network={inspectedWifi}
          permanentMac={state.hostInfo.wifiPermanentMac}
          onUpdate={handleUpdateWifi}
          onForget={handleForgetWifi}
          onDisconnect={handleDisconnectWifi}
          onConnect={(id) => handleConnectWifi(id)}
          onClose={() => setInspectorTarget(null)}
        />
      )}

      {inspectedEth && (
        <NetworkInspectorModal
          mode="ethernet"
          adapter={inspectedEth}
          onUpdate={handleUpdateEthernet}
          onClose={() => setInspectorTarget(null)}
        />
      )}

      {/* Non-blocking Toast Feedback */}
      {toast && (
        <div
          role="status"
          className="fixed right-5 bottom-5 z-50 rounded-lg border border-[#2A303D] bg-[#14171F] px-4 py-2.5 text-xs font-medium text-white shadow-lg dark:border-[#3A4254] dark:bg-[#222733]"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
