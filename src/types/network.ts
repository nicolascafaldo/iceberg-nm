export type NavSection =
  | 'overview'
  | 'wifi'
  | 'ethernet'
  | 'known'
  | 'hotspot'
  | 'vpn'
  | 'usage'
  | 'diagnostics'
  | 'settings';

export type ThemeMode = 'compositor' | 'light' | 'dark';
export type PortalSimulationMode = 'os-detect' | 'portal-dark' | 'portal-light' | 'portal-none';

export interface AppearanceSettings {
  mode: ThemeMode;
  preferCompositorTheme: boolean;
  portalSimulation: PortalSimulationMode;
  compositorAccent: string;
  serverSideDecorations: boolean;
  vsyncEnabled: boolean;
}

export type SecurityType =
  | 'Open'
  | 'WEP'
  | 'WPA2-Personal'
  | 'WPA3-Personal'
  | 'WPA2-Enterprise'
  | 'WPA3-Enterprise';

export type WifiBand = '2.4 GHz' | '5 GHz' | '6 GHz' | '6 GHz + 5 GHz (MLO)';
export type WifiProtocol = 'Wi-Fi 7 (802.11be)' | 'Wi-Fi 6E (802.11ax)' | 'Wi-Fi 6 (802.11ax)' | 'Wi-Fi 5 (802.11ac)' | 'Wi-Fi 4 (802.11n)';

export type PrivateMacMode = 'off' | 'fixed' | 'rotating';
export type NetworkProfileType = 'public' | 'private';
export type AskToJoinMode = 'off' | 'notify' | 'ask';
export type AutoJoinHotspotMode = 'never' | 'ask' | 'automatic';
export type GlobalRandomMacMode = 'off' | 'on' | 'daily';

export type IPv4Method = 'automatic' | 'manual' | 'bootp';
export type IPv6Method = 'automatic' | 'manual' | 'link-local' | 'disabled';
export type DnsEncryption = 'off' | 'doh' | 'dot-opportunistic' | 'dot-strict';
export type ProxyMode = 'off' | 'manual' | 'auto';
export type WolMode = 'disabled' | 'magic' | 'phy-magic';
export type EapMethod = 'none' | 'peap' | 'eap-tls' | 'ttls';

export interface IPv4Config {
  method: IPv4Method;
  address: string;
  subnetMask: string;
  gateway: string;
  dhcpClientId: string;
  leaseObtained: string;
  leaseExpiresInSec: number;
}

export interface IPv6Config {
  method: IPv6Method;
  address: string;
  prefixLength: number;
  gateway: string;
  linkLocal: string;
  privacyTempAddresses: boolean;
}

export interface DnsConfig {
  automatic: boolean;
  servers: string[];
  searchDomains: string[];
  encryption: DnsEncryption;
}

export interface ProxyConfig {
  mode: ProxyMode;
  pacUrl: string;
  httpHost: string;
  httpPort: number;
  authEnabled: boolean;
  username: string;
  bypassList: string;
}

export interface WifiNetwork {
  id: string;
  uuid: string;
  ssid: string;
  bssid: string;
  security: SecurityType;
  protocol: WifiProtocol;
  band: WifiBand;
  channel: number;
  signalDbm: number; // -30 to -90
  signalPercent: number; // 0 to 100
  linkRxMbps: number;
  linkTxMbps: number;
  connected: boolean;
  saved: boolean;
  hidden: boolean;
  isPersonalHotspot: boolean;
  captivePortal: boolean;
  passphrase: string;
  eapIdentity?: string;
  eapMethod?: EapMethod;
  lastConnected: string;
  priority: number;

  // Unified iOS + Windows policies
  autoJoin: boolean;
  autoLogin: boolean;
  lowDataMode: boolean; // synced with Windows Metered Connection
  limitIpTracking: boolean;
  privateMacMode: PrivateMacMode;
  effectiveMac: string;
  networkProfile: NetworkProfileType;

  ipv4: IPv4Config;
  ipv6: IPv6Config;
  dns: DnsConfig;
  proxy: ProxyConfig;
}

export interface EthernetAdapter {
  id: string;
  uuid: string;
  iface: string;
  displayName: string;
  manufacturer: string;
  driver: string;
  firmwareVersion: string;
  permanentMac: string;
  effectiveMac: string;
  macCloneMode: 'permanent' | 'random' | 'custom';
  customMac: string;
  enabled: boolean;
  cablePlugged: boolean;
  connected: boolean;

  // Link & Hardware controls
  autoNegotiate: boolean;
  speedMbps: 100 | 1000 | 2500 | 10000;
  fullDuplex: boolean;
  mtu: number;
  wolMode: WolMode;
  vlanEnabled: boolean;
  vlanId: number;
  wired8021x: EapMethod;

  // Unified iOS + Windows policies
  networkProfile: NetworkProfileType;
  lowDataMode: boolean;
  limitIpTracking: boolean;
  autoJoin: boolean;

  ipv4: IPv4Config;
  ipv6: IPv6Config;
  dns: DnsConfig;
  proxy: ProxyConfig;
}

export interface HotspotClient {
  id: string;
  hostname: string;
  ipAddress: string;
  macAddress: string;
  connectedSince: string;
  rxMb: number;
  txMb: number;
}

export interface HotspotConfig {
  enabled: boolean;
  ssid: string;
  passphrase: string;
  shareFrom: 'enp4s0' | 'wlp0s20f3';
  band: '2.4 GHz' | '5 GHz' | '6 GHz';
  powerSaving: boolean;
  maxCompatibility: boolean;
  clients: HotspotClient[];
}

export interface VpnProfile {
  id: string;
  name: string;
  protocol: 'WireGuard' | 'OpenVPN' | 'IKEv2';
  endpoint: string;
  connected: boolean;
  autoConnect: boolean;
  killSwitch: boolean;
  allowOnMetered: boolean;
  allowOnRoaming: boolean;
  splitTunnel: boolean;
  tunnelIp: string;
  tunnelIpV6?: string;
  dnsServer: string;
  connectedSeconds: number;
  // Complete WireGuard client [Interface] + [Peer] options
  iface?: string;
  privateKey?: string;
  publicKey?: string;
  peerPublicKey?: string;
  presharedKey?: string;
  allowedIps?: string;
  mtu?: number;
  listenPort?: number;
  table?: string;
  fwmark?: string;
  saveConfig?: boolean;
  peerRoutes?: boolean;
  firewallZone?: string;
  preUp?: string;
  postUp?: string;
  preDown?: string;
  postDown?: string;
  persistentKeepalive?: number;
  latestHandshake?: string;
  rxMb?: number;
  txMb?: number;
}

export interface WireGuardPeer {
  id: string;
  name: string;
  deviceType: 'Linux' | 'iOS' | 'Android' | 'Windows' | 'Router';
  publicKey: string;
  privateKey: string;
  presharedKey: string;
  tunnelIpV4: string;
  tunnelIpV6: string;
  fullTunnel: boolean;
  customAllowedIps?: string;
  endpoint?: string;
  persistentKeepalive: number;
  enabled: boolean;
  latestHandshake: string;
  rxMb: number;
  txMb: number;
}

export interface WireGuardServerConfig {
  enabled: boolean;
  name: string;
  iface: string;
  listenPort: number;
  publicEndpoint: string;
  subnetV4: string;
  subnetV6: string;
  dnsServers: string;
  mtu: number;
  table: string;
  fwmark: string;
  saveConfig: boolean;
  peerRoutes: boolean;
  firewallZone: string;
  preUp: string;
  postUp: string;
  preDown: string;
  postDown: string;
  upstreamIface: 'enp4s0' | 'wlp0s20f3';
  enableNatMasquerade: boolean;
  enableIpForward: boolean;
  killSwitch: boolean;
  autoStartOnBoot: boolean;
  routeClientsViaTor: boolean;
  privateKey: string;
  publicKey: string;
  peers: WireGuardPeer[];
}

export type TorMode =
  | 'socks5'
  | 'transparent'
  | 'onion-over-vpn'
  | 'vpn-over-tor';

export type TorBridgeType =
  | 'none'
  | 'obfs4'
  | 'snowflake'
  | 'webtunnel'
  | 'meek-azure';

export type TorExitCountry = 'auto' | 'CH' | 'DE' | 'NL' | 'IS' | 'SE';
export type TorSafeLoggingMode = '1' | '0' | 'relay';

export interface TorHop {
  role: 'Guard' | 'Middle' | 'Exit';
  nickname: string;
  countryCode: string;
  countryName: string;
  ip: string;
  fingerprint: string;
  latencyMs: number;
}

export interface TorConfig {
  enabled: boolean;
  bootstrapPercent: number;
  mode: TorMode;
  // Ports & ControlPort authentication
  socksPort: number;
  httpTunnelPort: number;
  dnsPort: number;
  transPort: number;
  controlPort: number;
  cookieAuth: boolean;
  cookieGroupReadable: boolean;
  // SocksPort stream isolation flags
  isolateClientAddr: boolean;
  isolateSocksAuth: boolean;
  isolateClientProtocol: boolean;
  isolateDestPort: boolean;
  isolateDestAddr: boolean;
  // DNS & VirtualAddrNetwork
  dnsOverTor: boolean;
  automapHostsOnResolve: boolean;
  virtualAddrV4: string;
  virtualAddrV6: string;
  // Node selection & path policy
  entryNodes: string;
  exitCountry: TorExitCountry;
  customExitNodes: string;
  excludeNodes: string;
  excludeExitNodes: string;
  strictExitNodes: boolean;
  // Guard & circuit tuning
  useEntryGuards: boolean;
  numEntryGuards: number;
  maxCircuitDirtiness: number;
  newCircuitPeriod: number;
  circuitBuildTimeout: number;
  enforceDistinctSubnets: boolean;
  // Firewall, IPv6, bandwidth, logging
  fascistFirewall: boolean;
  reachableAddresses: string;
  clientOnly: boolean;
  clientUseIpv4: boolean;
  clientUseIpv6: boolean;
  ipv6Exit: boolean;
  bandwidthRate: string;
  bandwidthBurst: string;
  safeLogging: TorSafeLoggingMode;
  // Bridges & upstream proxies
  bridgeType: TorBridgeType;
  customBridges: string;
  upstreamHttpsProxy: string;
  upstreamSocks5Proxy: string;
  // Self-hosted v3 Onion Service
  onionServiceEnabled: boolean;
  onionHostname: string;
  onionVirtualPort: number;
  onionTargetPort: number;
  onionMaxStreams: number;
  onionIntroDoSDefense: boolean;
  // Arbitrary extra torrc directives
  extraTorrc: string;
  circuitId: number;
  hops: [TorHop, TorHop, TorHop];
}

export interface SystemProxyConfig {
  autoDetect: boolean;
  usePacScript: boolean;
  pacUrl: string;
  manualEnabled: boolean;
  httpHost: string;
  httpPort: number;
  socksHost: string;
  socksPort: number;
  bypassLocal: boolean;
  bypassList: string;
}

export interface AppUsageEntry {
  id: string;
  appName: string;
  binary: string;
  category: 'Browser' | 'System' | 'Development' | 'Media' | 'Gaming';
  wifiDownloadMb: number;
  wifiUploadMb: number;
  ethDownloadMb: number;
  ethUploadMb: number;
}

export interface DataLimitConfig {
  enabled: boolean;
  limitGb: number;
  resetDay: number;
  limitType: 'monthly' | 'one-time';
  warnAtPercent: number;
}

export interface ThroughputPoint {
  time: string;
  rxMbps: number;
  txMbps: number;
}

export interface NetworkState {
  hostInfo: {
    hostname: string;
    distro: string;
    kernel: string;
    nmVersion: string;
    compositor: string;
    wifiHardware: string;
    wifiIface: string;
    wifiDriver: string;
    wifiPermanentMac: string;
  };
  wifiEnabled: boolean;
  airplaneMode: boolean;
  askToJoin: AskToJoinMode;
  autoJoinHotspot: AutoJoinHotspotMode;
  globalRandomMac: GlobalRandomMacMode;

  wifiNetworks: WifiNetwork[];
  ethernetAdapters: EthernetAdapter[];
  hotspot: HotspotConfig;
  vpns: VpnProfile[];
  wireGuardServer: WireGuardServerConfig;
  tor: TorConfig;
  systemProxy: SystemProxyConfig;
  dataLimit: DataLimitConfig;
  appUsage: AppUsageEntry[];
}
