import type {
  TorConfig,
  TorHop,
  WireGuardPeer,
  WireGuardServerConfig,
} from '../types/network';

/**
 * Pure RFC 7748 Curve25519 (X25519) scalar multiplication over GF(2^255 - 19)
 * using BigInt so generated WireGuard private/public keys are cryptographically
 * valid WireGuard keys directly usable with `wg` / NetworkManager / WireGuard apps.
 */
const P = (1n << 255n) - 19n;
const A24 = 121665n;

function modP(n: bigint): bigint {
  const r = n % P;
  return r >= 0n ? r : r + P;
}

function modPow(base: bigint, exp: bigint): bigint {
  let result = 1n;
  let b = modP(base);
  let e = exp;
  while (e > 0n) {
    if ((e & 1n) === 1n) {
      result = (result * b) % P;
    }
    b = (b * b) % P;
    e >>= 1n;
  }
  return result;
}

function bytesToBigIntLE(bytes: Uint8Array): bigint {
  let v = 0n;
  for (let i = bytes.length - 1; i >= 0; i--) {
    v = (v << 8n) | BigInt(bytes[i]);
  }
  return v;
}

function bigIntToBytesLE(v: bigint): Uint8Array {
  const out = new Uint8Array(32);
  let cur = modP(v);
  for (let i = 0; i < 32; i++) {
    out[i] = Number(cur & 0xffn);
    cur >>= 8n;
  }
  return out;
}

function x25519BasePoint(scalarBytes: Uint8Array): Uint8Array {
  const kBytes = new Uint8Array(scalarBytes);
  kBytes[0] &= 248;
  kBytes[31] &= 127;
  kBytes[31] |= 64;
  const k = bytesToBigIntLE(kBytes);

  const u = 9n;
  let x1 = u;
  let x2 = 1n;
  let z2 = 0n;
  let x3 = u;
  let z3 = 1n;
  let swap = 0n;

  for (let t = 254n; t >= 0n; t--) {
    const kt = (k >> t) & 1n;
    swap ^= kt;
    if (swap === 1n) {
      [x2, x3] = [x3, x2];
      [z2, z3] = [z3, z2];
    }
    swap = kt;

    const A = modP(x2 + z2);
    const AA = modP(A * A);
    const B = modP(x2 - z2);
    const BB = modP(B * B);
    const E = modP(AA - BB);
    const C = modP(x3 + z3);
    const D = modP(x3 - z3);
    const DA = modP(D * A);
    const CB = modP(C * B);
    x3 = modP((DA + CB) * (DA + CB));
    z3 = modP(x1 * modP((DA - CB) * (DA - CB)));
    x2 = modP(AA * BB);
    z2 = modP(E * (AA + A24 * E));
  }

  if (swap === 1n) {
    [x2, x3] = [x3, x2];
    [z2, z3] = [z3, z2];
  }

  const invZ2 = modPow(z2, P - 2n);
  return bigIntToBytesLE(modP(x2 * invZ2));
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function randomBytes32(): Uint8Array {
  const buf = new Uint8Array(32);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(buf);
  } else {
    for (let i = 0; i < 32; i++) buf[i] = Math.floor(Math.random() * 256);
  }
  return buf;
}

export function generateWireGuardKeypair(): {
  privateKey: string;
  publicKey: string;
  presharedKey: string;
} {
  const priv = randomBytes32();
  priv[0] &= 248;
  priv[31] &= 127;
  priv[31] |= 64;
  const pub = x25519BasePoint(priv);
  const psk = randomBytes32();
  return {
    privateKey: bytesToBase64(priv),
    publicKey: bytesToBase64(pub),
    presharedKey: bytesToBase64(psk),
  };
}

export function generateV3OnionAddress(): string {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz234567';
  const rand = new Uint8Array(56);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(rand);
  } else {
    for (let i = 0; i < 56; i++) rand[i] = Math.floor(Math.random() * 256);
  }
  let host = '';
  for (let i = 0; i < 56; i++) {
    host += alphabet[rand[i] % alphabet.length];
  }
  return `${host}.onion`;
}

export function allocateNextPeerIp(server: WireGuardServerConfig): {
  ipv4: string;
  ipv6: string;
} {
  const baseV4Match = server.subnetV4.match(/^(\d+\.\d+\.\d+)\./);
  const prefixV4 = baseV4Match ? baseV4Match[1] : '10.200.45';
  const baseV6Prefix = server.subnetV6.split('::')[0] || 'fd45:7767';

  const usedOctets = new Set<number>([1]);
  for (const p of server.peers) {
    const m = p.tunnelIpV4.match(/\.(\d+)(?:\/|$)/);
    if (m) usedOctets.add(Number(m[1]));
  }
  let next = 2;
  while (usedOctets.has(next) && next < 254) next++;

  return {
    ipv4: `${prefixV4}.${next}/32`,
    ipv6: `${baseV6Prefix}::${next}/128`,
  };
}

export function buildWireGuardServerConf(server: WireGuardServerConfig): string {
  const lines: string[] = [
    `# WayNet Self-Hosted WireGuard Server (${server.iface})`,
    '# Fedora 44/45: /etc/wireguard/' + server.iface + '.conf (mode 0600)',
    '[Interface]',
    `Address = ${server.subnetV4}${server.subnetV6 ? `, ${server.subnetV6}` : ''}`,
    `ListenPort = ${server.listenPort}`,
    `PrivateKey = ${server.privateKey}`,
  ];

  if (server.dnsServers.trim()) lines.push(`DNS = ${server.dnsServers.trim()}`);
  if (server.mtu > 0) lines.push(`MTU = ${server.mtu}`);
  if (server.table.trim() && server.table.trim() !== 'auto') {
    lines.push(`Table = ${server.table.trim()}`);
  }
  if (server.fwmark.trim() && server.fwmark.trim() !== 'off') {
    lines.push(`FwMark = ${server.fwmark.trim()}`);
  }
  if (server.saveConfig) {
    lines.push('SaveConfig = true');
  }
  if (server.preUp.trim()) lines.push(`PreUp = ${server.preUp.trim()}`);

  if (server.postUp.trim()) {
    lines.push(`PostUp = ${server.postUp.trim()}`);
  } else if (server.enableIpForward || server.enableNatMasquerade || server.routeClientsViaTor || server.killSwitch) {
    lines.push('PostUp = sysctl -p /etc/sysctl.d/99-waynet-forwarding.conf; nft -f /etc/nftables/waynet-wg-tor.nft');
  }

  if (server.preDown.trim()) lines.push(`PreDown = ${server.preDown.trim()}`);
  if (server.postDown.trim()) {
    lines.push(`PostDown = ${server.postDown.trim()}`);
  } else if (server.enableNatMasquerade || server.routeClientsViaTor || server.killSwitch) {
    lines.push('PostDown = nft delete table inet waynet_wg 2>/dev/null || true');
  }

  for (const peer of server.peers) {
    if (!peer.enabled) continue;
    lines.push('');
    lines.push(`# Peer: ${peer.name}`);
    lines.push('[Peer]');
    lines.push(`PublicKey = ${peer.publicKey}`);
    if (peer.presharedKey) {
      lines.push(`PresharedKey = ${peer.presharedKey}`);
    }
    const peerAllowed =
      peer.customAllowedIps?.trim() ||
      `${peer.tunnelIpV4}${peer.tunnelIpV6 ? `, ${peer.tunnelIpV6}` : ''}`;
    lines.push(`AllowedIPs = ${peerAllowed}`);
    if (peer.endpoint?.trim()) {
      lines.push(`Endpoint = ${peer.endpoint.trim()}`);
    }
    if (peer.persistentKeepalive > 0) {
      lines.push(`PersistentKeepalive = ${peer.persistentKeepalive}`);
    }
  }

  return lines.join('\n') + '\n';
}

export function buildNftablesScript(server: WireGuardServerConfig, tor: TorConfig): string {
  const lines: string[] = [
    '# Managed by WayNet (Fedora 44/45: /etc/nftables/waynet-wg-tor.nft)',
    '# Safe isolated table — flush anytime with: sudo waynet-ctl flush-firewall',
    'table inet waynet_wg',
    'delete table inet waynet_wg',
    'table inet waynet_wg {',
  ];

  if (server.enableNatMasquerade) {
    lines.push('  chain postrouting {');
    lines.push('    type nat hook postrouting priority srcnat; policy accept;');
    lines.push(`    oifname "${server.upstreamIface}" masquerade`);
    lines.push('  }');
  }

  if (server.routeClientsViaTor) {
    lines.push('  chain prerouting {');
    lines.push('    type nat hook prerouting priority dstnat; policy accept;');
    lines.push(`    iifname "${server.iface}" meta l4proto tcp tcp dport != ${server.listenPort} redirect to :${tor.transPort}`);
    lines.push(`    iifname "${server.iface}" udp dport 53 redirect to :${tor.dnsPort}`);
    lines.push('  }');
  }

  if (server.killSwitch) {
    const fwmark = server.fwmark.trim() && server.fwmark.trim() !== 'off' ? server.fwmark.trim() : '0xca6c';
    lines.push('  chain output_killswitch {');
    lines.push('    type filter hook output priority filter; policy accept;');
    lines.push(`    oifname != "${server.iface}" oifname != "lo" meta mark != ${fwmark} udp dport != ${server.listenPort} drop`);
    lines.push('  }');
  }

  lines.push('}');
  return lines.join('\n') + '\n';
}

export function buildNmKeyfilePreview(server: WireGuardServerConfig): string {
  const lines: string[] = [
    `# Fedora 44/45 NetworkManager keyfile (/etc/NetworkManager/system-connections/${server.iface}.nmconnection)`,
    '[connection]',
    `id=${server.iface}`,
    'type=wireguard',
    `interface-name=${server.iface}`,
    `autoconnect=${server.autoStartOnBoot ? 'true' : 'false'}`,
    `zone=${server.firewallZone || 'trusted'}`,
    '',
    '[wireguard]',
    `private-key=${server.privateKey}`,
    `listen-port=${server.listenPort}`,
    ...(server.fwmark.trim() && server.fwmark.trim() !== 'off' ? [`fwmark=${server.fwmark.trim()}`] : []),
    `mtu=${server.mtu}`,
    `peer-routes=${server.peerRoutes ? 'true' : 'false'}`,
    '',
    '[ipv4]',
    'method=manual',
    `address1=${server.subnetV4}`,
    ...(server.dnsServers.trim() ? [`dns=${server.dnsServers.split(',').map((s) => s.trim()).filter(Boolean).join(';')};`] : []),
    '',
    '[ipv6]',
    server.subnetV6.trim() ? 'method=manual' : 'method=disabled',
    ...(server.subnetV6.trim() ? [`address1=${server.subnetV6}`] : []),
  ];

  for (const peer of server.peers) {
    if (!peer.enabled) continue;
    const peerAllowed =
      peer.customAllowedIps?.trim() ||
      `${peer.tunnelIpV4}${peer.tunnelIpV6 ? `;${peer.tunnelIpV6}` : ''}`;
    lines.push('');
    lines.push(`[wireguard-peer.${peer.publicKey}]`);
    if (peer.presharedKey) lines.push(`preshared-key=${peer.presharedKey}`);
    lines.push(`allowed-ips=${peerAllowed.replace(/,\s*/g, ';')};`);
    if (peer.endpoint?.trim()) lines.push(`endpoint=${peer.endpoint.trim()}`);
    if (peer.persistentKeepalive > 0) lines.push(`persistent-keepalive=${peer.persistentKeepalive}`);
  }

  return lines.join('\n') + '\n';
}

export function buildWireGuardPeerConf(
  server: WireGuardServerConfig,
  peer: WireGuardPeer
): string {
  const allowedIps =
    peer.customAllowedIps?.trim()
      ? peer.customAllowedIps.trim()
      : peer.fullTunnel
      ? '0.0.0.0/0, ::/0'
      : `${server.subnetV4.replace(/\.\d+\//, '.0/')}${server.subnetV6 ? `, ${server.subnetV6.split('::')[0]}::/64` : ''}`;

  const lines: string[] = [
    '[Interface]',
    `PrivateKey = ${peer.privateKey}`,
    `Address = ${peer.tunnelIpV4}${peer.tunnelIpV6 ? `, ${peer.tunnelIpV6}` : ''}`,
    `DNS = ${server.dnsServers}`,
    `MTU = ${server.routeClientsViaTor ? Math.min(server.mtu, 1280) : server.mtu}`,
    '',
    '[Peer]',
    `PublicKey = ${server.publicKey}`,
  ];
  if (peer.presharedKey) {
    lines.push(`PresharedKey = ${peer.presharedKey}`);
  }
  lines.push(`Endpoint = ${peer.endpoint?.trim() || server.publicEndpoint}`);
  lines.push(`AllowedIPs = ${allowedIps}`);
  if (peer.persistentKeepalive > 0) {
    lines.push(`PersistentKeepalive = ${peer.persistentKeepalive}`);
  }

  return lines.join('\n') + '\n';
}

export interface ParsedWireGuardConf {
  name: string;
  privateKey: string;
  address: string;
  addressV6?: string;
  dns: string;
  mtu: number;
  table: string;
  fwmark: string;
  saveConfig: boolean;
  preUp: string;
  postUp: string;
  preDown: string;
  postDown: string;
  endpoint: string;
  peerPublicKey: string;
  presharedKey: string;
  allowedIps: string;
  persistentKeepalive: number;
  listenPort?: number;
}

export function parseWireGuardConf(raw: string, fallbackName = 'Imported WireGuard'): ParsedWireGuardConf | null {
  let section: 'none' | 'interface' | 'peer' = 'none';
  const result: ParsedWireGuardConf = {
    name: fallbackName,
    privateKey: '',
    address: '10.200.45.10/32',
    dns: '1.1.1.1',
    mtu: 1420,
    table: 'auto',
    fwmark: '',
    saveConfig: false,
    preUp: '',
    postUp: '',
    preDown: '',
    postDown: '',
    endpoint: '',
    peerPublicKey: '',
    presharedKey: '',
    allowedIps: '0.0.0.0/0, ::/0',
    persistentKeepalive: 25,
  };

  for (const rawLine of raw.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, '').trim();
    if (!line) continue;
    if (line === '[Interface]') {
      section = 'interface';
      continue;
    }
    if (line === '[Peer]') {
      section = 'peer';
      continue;
    }
    const eqIdx = line.indexOf('=');
    if (eqIdx < 0) continue;
    const key = line.slice(0, eqIdx).trim().toLowerCase();
    const val = line.slice(eqIdx + 1).trim();

    if (section === 'interface') {
      if (key === 'privatekey') result.privateKey = val;
      else if (key === 'address') {
        const parts = val.split(',').map((s) => s.trim()).filter(Boolean);
        if (parts[0]) result.address = parts[0];
        if (parts[1]) result.addressV6 = parts[1];
      }
      else if (key === 'dns') result.dns = val;
      else if (key === 'mtu') result.mtu = Number(val) || 1420;
      else if (key === 'listenport') result.listenPort = Number(val) || 51820;
      else if (key === 'table') result.table = val;
      else if (key === 'fwmark') result.fwmark = val;
      else if (key === 'saveconfig') result.saveConfig = val.toLowerCase() === 'true' || val === '1';
      else if (key === 'preup') result.preUp = val;
      else if (key === 'postup') result.postUp = val;
      else if (key === 'predown') result.preDown = val;
      else if (key === 'postdown') result.postDown = val;
    } else if (section === 'peer') {
      if (key === 'publickey') result.peerPublicKey = val;
      else if (key === 'presharedkey') result.presharedKey = val;
      else if (key === 'endpoint') result.endpoint = val;
      else if (key === 'allowedips') result.allowedIps = val;
      else if (key === 'persistentkeepalive') result.persistentKeepalive = Number(val) || 25;
    }
  }

  if (!result.privateKey && !result.endpoint && !result.peerPublicKey) {
    return null;
  }
  return result;
}

export function buildTorrcDropIn(tor: TorConfig): string {
  const isoFlags: string[] = [];
  if (tor.isolateClientAddr) isoFlags.push('IsolateClientAddr');
  if (tor.isolateSocksAuth) isoFlags.push('IsolateSOCKSAuth');
  if (tor.isolateClientProtocol) isoFlags.push('IsolateClientProtocol');
  if (tor.isolateDestPort) isoFlags.push('IsolateDestPort');
  if (tor.isolateDestAddr) isoFlags.push('IsolateDestAddr');

  const lines: string[] = [
    '# Managed by WayNet (Fedora 44/45 · /etc/tor/torrc.d/99-waynet.conf)',
    '# Included from /etc/tor/torrc via: %include /etc/tor/torrc.d/*.conf',
    `SocksPort 127.0.0.1:${tor.socksPort}${isoFlags.length > 0 ? ` ${isoFlags.join(' ')}` : ''}`,
    `ControlPort 127.0.0.1:${tor.controlPort}`,
    `CookieAuthentication ${tor.cookieAuth ? 1 : 0}`,
  ];

  if (tor.cookieAuth) {
    lines.push(`CookieAuthFileGroupReadable ${tor.cookieGroupReadable ? 1 : 0}`);
  }
  if (tor.httpTunnelPort > 0) {
    lines.push(`HTTPTunnelPort 127.0.0.1:${tor.httpTunnelPort}`);
  }

  if (tor.dnsOverTor || tor.mode === 'transparent' || tor.mode === 'onion-over-vpn') {
    lines.push(`DNSPort 127.0.0.1:${tor.dnsPort}`);
    lines.push(`AutomapHostsOnResolve ${tor.automapHostsOnResolve ? 1 : 0}`);
    if (tor.virtualAddrV4.trim()) lines.push(`VirtualAddrNetworkIPv4 ${tor.virtualAddrV4.trim()}`);
    if (tor.virtualAddrV6.trim()) lines.push(`VirtualAddrNetworkIPv6 ${tor.virtualAddrV6.trim()}`);
  }

  if (tor.mode === 'transparent' || tor.mode === 'onion-over-vpn') {
    lines.push(`TransPort 127.0.0.1:${tor.transPort} IsolateClientAddr IsolateDestAddr`);
  }

  // Node selection & path constraints
  if (tor.entryNodes.trim()) {
    lines.push(`EntryNodes ${tor.entryNodes.trim()}`);
  }
  const effectiveExitNodes =
    tor.customExitNodes.trim() ||
    (tor.exitCountry !== 'auto' ? `{${tor.exitCountry.toLowerCase()}}` : '');
  if (effectiveExitNodes) {
    lines.push(`ExitNodes ${effectiveExitNodes}`);
  }
  if (tor.excludeNodes.trim()) {
    lines.push(`ExcludeNodes ${tor.excludeNodes.trim()}`);
  }
  if (tor.excludeExitNodes.trim()) {
    lines.push(`ExcludeExitNodes ${tor.excludeExitNodes.trim()}`);
  }
  if (tor.strictExitNodes) {
    lines.push('StrictNodes 1');
  }

  // Guard & circuit tuning
  lines.push(`UseEntryGuards ${tor.useEntryGuards ? 1 : 0}`);
  if (tor.useEntryGuards && tor.numEntryGuards > 0) {
    lines.push(`NumEntryGuards ${tor.numEntryGuards}`);
  }
  if (tor.maxCircuitDirtiness > 0) {
    lines.push(`MaxCircuitDirtiness ${tor.maxCircuitDirtiness}`);
  }
  if (tor.newCircuitPeriod > 0) {
    lines.push(`NewCircuitPeriod ${tor.newCircuitPeriod}`);
  }
  if (tor.circuitBuildTimeout > 0) {
    lines.push(`CircuitBuildTimeout ${tor.circuitBuildTimeout}`);
  }
  lines.push(`EnforceDistinctSubnets ${tor.enforceDistinctSubnets ? 1 : 0}`);

  // Client, IPv4/IPv6, firewall, bandwidth, logging
  lines.push(`ClientOnly ${tor.clientOnly ? 1 : 0}`);
  lines.push(`ClientUseIPv4 ${tor.clientUseIpv4 ? 1 : 0}`);
  lines.push(`ClientUseIPv6 ${tor.clientUseIpv6 ? 1 : 0}`);
  if (tor.ipv6Exit) {
    lines.push('IPv6Exit 1');
  }
  if (tor.fascistFirewall) {
    lines.push('FascistFirewall 1');
    if (tor.reachableAddresses.trim()) {
      lines.push(`ReachableAddresses ${tor.reachableAddresses.trim()}`);
    }
  }
  if (tor.bandwidthRate.trim()) {
    lines.push(`BandwidthRate ${tor.bandwidthRate.trim()}`);
  }
  if (tor.bandwidthBurst.trim()) {
    lines.push(`BandwidthBurst ${tor.bandwidthBurst.trim()}`);
  }
  lines.push(`SafeLogging ${tor.safeLogging}`);

  // Upstream proxy
  if (tor.upstreamHttpsProxy.trim()) {
    lines.push(`HTTPSProxy ${tor.upstreamHttpsProxy.trim()}`);
  }
  if (tor.upstreamSocks5Proxy.trim()) {
    lines.push(`Socks5Proxy ${tor.upstreamSocks5Proxy.trim()}`);
  }

  // Pluggable transport bridges
  if (tor.bridgeType !== 'none') {
    const execMap: Record<Exclude<TorConfig['bridgeType'], 'none'>, [string, string]> = {
      obfs4: ['obfs4', '/usr/bin/lyrebird'],
      snowflake: ['snowflake', '/usr/bin/snowflake-client'],
      webtunnel: ['webtunnel', '/usr/bin/webtunnel-client'],
      'meek-azure': ['meek_lite', '/usr/bin/lyrebird'],
    };
    const [transport, bin] = execMap[tor.bridgeType];
    lines.push('UseBridges 1');
    lines.push(`ClientTransportPlugin ${transport} exec ${bin}`);
    if (tor.customBridges.trim()) {
      for (const b of tor.customBridges.trim().split('\n')) {
        const clean = b.trim();
        if (clean) lines.push(clean.startsWith('Bridge ') ? clean : `Bridge ${clean}`);
      }
    }
  }

  // Self-hosted v3 Onion Service
  if (tor.onionServiceEnabled) {
    lines.push('HiddenServiceDir /var/lib/tor/waynet_onion/');
    lines.push('HiddenServiceVersion 3');
    lines.push(`HiddenServicePort ${tor.onionVirtualPort} 127.0.0.1:${tor.onionTargetPort}`);
    if (tor.onionMaxStreams > 0) {
      lines.push(`HiddenServiceMaxStreams ${tor.onionMaxStreams}`);
    }
    if (tor.onionIntroDoSDefense) {
      lines.push('HiddenServiceEnableIntroDoSDefense 1');
    }
  }

  if (tor.extraTorrc.trim()) {
    lines.push('');
    lines.push('# Custom user torrc directives');
    lines.push(tor.extraTorrc.trim());
  }

  return lines.join('\n') + '\n';
}

const GUARD_POOL: Omit<TorHop, 'role'>[] = [
  { nickname: 'ZurichGuard01', countryCode: 'CH', countryName: 'Switzerland', ip: '185.220.101.14', fingerprint: 'A4F9 12C0 E81B 40D2', latencyMs: 26 },
  { nickname: 'StockholmEntry', countryCode: 'SE', countryName: 'Sweden', ip: '193.11.114.43', fingerprint: '7C10 9B22 5E4A 881F', latencyMs: 31 },
  { nickname: 'AmsterdamGate', countryCode: 'NL', countryName: 'Netherlands', ip: '185.100.87.202', fingerprint: '3E88 41D9 2B70 6A12', latencyMs: 22 },
];

const MIDDLE_POOL: Omit<TorHop, 'role'>[] = [
  { nickname: 'FrankfurtRelay', countryCode: 'DE', countryName: 'Germany', ip: '195.176.3.20', fingerprint: 'B19D 83F1 004C 71E3', latencyMs: 39 },
  { nickname: 'ViennaTransit', countryCode: 'AT', countryName: 'Austria', ip: '193.189.100.197', fingerprint: '9A22 C401 7E19 D5B0', latencyMs: 44 },
  { nickname: 'HelsinkiNode', countryCode: 'FI', countryName: 'Finland', ip: '95.216.107.18', fingerprint: '5D40 2F88 1C6E 903A', latencyMs: 48 },
];

const EXIT_POOL: Omit<TorHop, 'role'>[] = [
  { nickname: 'ReykjavikExit', countryCode: 'IS', countryName: 'Iceland', ip: '94.142.241.194', fingerprint: 'F821 0C4E 3A11 9B70', latencyMs: 62 },
  { nickname: 'GenevaPrivacy', countryCode: 'CH', countryName: 'Switzerland', ip: '185.220.102.244', fingerprint: 'C044 7E91 8D3B 2210', latencyMs: 54 },
  { nickname: 'NurembergExit', countryCode: 'DE', countryName: 'Germany', ip: '176.10.99.200', fingerprint: '6A90 1B77 44E2 F109', latencyMs: 51 },
  { nickname: 'RotterdamOut', countryCode: 'NL', countryName: 'Netherlands', ip: '109.70.100.2', fingerprint: 'E210 55A4 9C08 77B1', latencyMs: 49 },
  { nickname: 'MalmoExit04', countryCode: 'SE', countryName: 'Sweden', ip: '192.42.116.178', fingerprint: '4F12 9D30 1E88 B442', latencyMs: 58 },
];

export function generateTorCircuit(
  exitCountry: TorConfig['exitCountry'],
  prevCircuitId: number
): [TorHop, TorHop, TorHop] {
  const guard = GUARD_POOL[(prevCircuitId + 1) % GUARD_POOL.length];
  const middle = MIDDLE_POOL[(prevCircuitId + 2) % MIDDLE_POOL.length];
  const matchingExits =
    exitCountry === 'auto'
      ? EXIT_POOL
      : EXIT_POOL.filter((e) => e.countryCode === exitCountry);
  const pool = matchingExits.length > 0 ? matchingExits : EXIT_POOL;
  const exit = pool[(prevCircuitId + 1) % pool.length];

  return [
    { role: 'Guard', ...guard },
    { role: 'Middle', ...middle },
    { role: 'Exit', ...exit },
  ];
}

export function triggerTextDownload(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
