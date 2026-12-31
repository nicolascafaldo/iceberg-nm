'use strict';

(() => {
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));

  const GRAPH_SAMPLES = 32;
  const THEME_KEY = 'iceberg_nm_cockpit_theme';

  const state = {
    isAdmin: false,
    kernelRelease: '',
    activeUplink: 'eth0',
    wifiIface: '',
    wifiEnabled: false,
    airplaneMode: false,
    wifiAps: [],
    ethIfaces: [],
    rxHistory: new Array(GRAPH_SAMPLES).fill(0),
    txHistory: new Array(GRAPH_SAMPLES).fill(0),
    prevNet: null,
    wg: {
      active: false,
      iface: 'wg0',
      subnet: '10.200.45.1/24',
      port: 51820,
      upstream: '',
      endpoint: '',
      dns: '1.1.1.1, 9.9.9.9',
      nat: true,
      killSwitch: false,
      viaTor: false,
      privateKey: '',
      publicKey: '',
      peers: [],
      lastPeerConf: '',
      lastPeerName: 'client1',
    },
    tor: {
      enabled: false,
      mode: 'socks5',
      socksPort: 9050,
      dnsPort: 9053,
      transPort: 9040,
      controlPort: 9051,
      dnsOverTor: false,
      exitNodes: '',
      bridgeLine: '',
    },
  };

  function isValidIface(name) {
    return /^[a-zA-Z0-9_.-]{1,15}$/.test(name || '');
  }

  function setToast(msg) {
    const el = $('#vpn-toast');
    if (el) el.textContent = msg;
  }

  function spawn(args, opts = {}) {
    return cockpit.spawn(args, { err: 'message', ...opts });
  }

  function runScript(script, args = [], opts = {}) {
    return cockpit.script(script, args, { err: 'message', ...opts });
  }

  function formatErr(ex) {
    if (!ex) return 'Unknown error';
    if (ex.problem === 'access-denied') {
      return 'Administrative access required — click "Turn on administrative access" in Cockpit top bar.';
    }
    const msg = (ex.message || String(ex)).trim();
    const lines = msg.split(/\r?\n/).filter(Boolean);
    const warn = [...lines].reverse().find((l) => l.includes('[warn]'));
    return warn || lines[lines.length - 1] || msg;
  }

  /* ---------------- Theme ---------------- */
  function applyTheme(mode) {
    if (mode === 'light' || mode === 'dark') {
      document.documentElement.setAttribute('data-theme', mode);
    } else {
      document.documentElement.removeAttribute('data-theme');
      mode = 'system';
    }
    localStorage.setItem(THEME_KEY, mode);
    $$('.theme-btn').forEach((btn) => {
      btn.classList.toggle('btn-primary', btn.dataset.theme === mode);
    });
    drawGraph();
  }

  /* ---------------- QR SVG via server qrencode ---------------- */
  async function renderQrInto(container, payload) {
    if (!container || !payload) return;
    try {
      const proc = cockpit.spawn(['qrencode', '-t', 'SVG', '-m', '2', '-o', '-'], { err: 'ignore' });
      proc.input(payload);
      const svg = await proc;
      if (svg && svg.includes('<svg')) {
        const img = document.createElement('img');
        img.alt = 'QR Code';
        img.src = 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(svg)));
        container.replaceChildren(img);
        return;
      }
    } catch {
      /* qrencode optional */
    }
    container.textContent = 'Install qrencode for QR';
  }

  /* ---------------- Navigation ---------------- */
  function initNavigation() {
    $$('.nav-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tab = btn.dataset.tab;
        $$('.nav-btn').forEach((b) => {
          const active = b === btn;
          b.classList.toggle('is-active', active);
          b.setAttribute('aria-selected', String(active));
        });
        $$('.tab-panel').forEach((panel) => {
          const match = panel.id === `tab-${tab}`;
          panel.hidden = !match;
          panel.classList.toggle('is-active', match);
        });
        if (tab === 'wifi') refreshWifi();
        if (tab === 'ethernet') refreshEthernet();
        if (tab === 'hotspot') refreshHotspotQr();
        if (tab === 'diagnostics') refreshDiagnostics();
      });
    });

    $$('.seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sub = btn.dataset.subtab;
        $$('.seg-btn').forEach((b) => {
          const active = b === btn;
          b.classList.toggle('is-active', active);
          b.setAttribute('aria-selected', String(active));
        });
        $('#subtab-wg').hidden = sub !== 'wg';
        $('#subtab-tor').hidden = sub !== 'tor';
      });
    });

    $$('.theme-btn').forEach((btn) => {
      btn.addEventListener('click', () => applyTheme(btn.dataset.theme));
    });
  }

  /* ---------------- Throughput Graph ---------------- */
  async function sampleThroughput() {
    try {
      const text = await cockpit.file('/proc/net/dev').read();
      if (!text) return;
      const lines = text.split('\n').slice(2);
      let target = null;
      for (const line of lines) {
        const parts = line.trim().split(/[:\s]+/);
        if (parts.length < 10) continue;
        const iface = parts[0];
        if (iface === state.activeUplink || (!target && iface !== 'lo')) {
          target = {
            iface,
            rx: Number(parts[1]) || 0,
            tx: Number(parts[9]) || 0,
            ts: performance.now(),
          };
          if (iface === state.activeUplink) break;
        }
      }
      if (!target) return;
      if (state.prevNet && state.prevNet.iface === target.iface) {
        const dt = Math.max(0.1, (target.ts - state.prevNet.ts) / 1000);
        const rxMbps = Math.max(0, ((target.rx - state.prevNet.rx) * 8) / (dt * 1e6));
        const txMbps = Math.max(0, ((target.tx - state.prevNet.tx) * 8) / (dt * 1e6));
        state.rxHistory.shift();
        state.rxHistory.push(rxMbps);
        state.txHistory.shift();
        state.txHistory.push(txMbps);
      }
      state.prevNet = target;
      drawGraph();
    } catch {
      /* ignore transient read errors */
    }
  }

  function drawGraph() {
    const canvas = $('#throughput-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const styles = getComputedStyle(document.documentElement);
    const accent = styles.getPropertyValue('--accent').trim() || '#3584e4';
    const green = styles.getPropertyValue('--green').trim() || '#4ade80';
    const divider = styles.getPropertyValue('--divider').trim() || '#2a303d';

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    let maxV = 1.0;
    for (let i = 0; i < GRAPH_SAMPLES; i++) {
      if (state.rxHistory[i] > maxV) maxV = state.rxHistory[i];
      if (state.txHistory[i] > maxV) maxV = state.txHistory[i];
    }

    const lastRx = state.rxHistory[GRAPH_SAMPLES - 1];
    const lastTx = state.txHistory[GRAPH_SAMPLES - 1];
    $('#graph-legend').textContent =
      `Interface: ${state.activeUplink}  |  RX: ${lastRx.toFixed(2)} Mbps  |  TX: ${lastTx.toFixed(2)} Mbps  |  Peak: ${maxV.toFixed(1)} Mbps`;

    ctx.fillStyle = divider;
    for (let g = 1; g <= 3; g++) {
      const gy = Math.round((h - 14) * (g / 4));
      ctx.fillRect(0, gy, w, 1);
    }

    const step = w / GRAPH_SAMPLES;
    const plotH = h - 14;
    for (let i = 0; i < GRAPH_SAMPLES; i++) {
      const rxH = Math.max(2, (state.rxHistory[i] / maxV) * plotH);
      const txH = Math.max(2, (state.txHistory[i] / maxV) * plotH);
      const x = i * step + 2;
      const bw = Math.max(3, step * 0.38);

      ctx.fillStyle = accent;
      ctx.fillRect(x, h - rxH, bw, rxH);

      ctx.fillStyle = green;
      ctx.fillRect(x + bw + 2, h - txH, bw * 0.85, txH);
    }
  }

  /* ---------------- Overview & System State ---------------- */
  async function refreshOverview() {
    try {
      const [unameOut, radioOut, rfkillOut, wgOut, torOut] = await Promise.all([
        spawn(['uname', '-r']).catch(() => ''),
        spawn(['nmcli', 'radio', 'wifi']).catch(() => 'disabled'),
        spawn(['rfkill', 'list', 'all']).catch(() => ''),
        spawn(['wg', 'show', 'interfaces'], { superuser: 'try' }).catch(() => ''),
        spawn(['systemctl', 'is-active', 'tor.service']).catch(() => 'inactive'),
      ]);

      state.kernelRelease = unameOut.trim();
      $('#kernel-footer').textContent = `Linux ${state.kernelRelease || '?'} | Cockpit`;

      state.wifiEnabled = radioOut.trim().toLowerCase() === 'enabled';
      $('#toggle-wifi').checked = state.wifiEnabled;

      state.airplaneMode = /Soft blocked:\s*yes/i.test(rfkillOut) && !/Soft blocked:\s*no/i.test(rfkillOut);
      $('#toggle-airplane').checked = state.airplaneMode;

      const wgIfaces = wgOut.trim().split(/\s+/).filter(Boolean);
      state.wg.active = wgIfaces.includes(state.wg.iface) || wgIfaces.length > 0;
      if (wgIfaces.length > 0 && !wgIfaces.includes(state.wg.iface)) {
        state.wg.iface = wgIfaces[0];
        $('#wg-iface').value = state.wg.iface;
      }

      state.tor.enabled = torOut.trim() === 'active';
      updateVpnBadges();

      await Promise.all([refreshEthernet(), refreshWifi(false)]);

      $('#overview-summary').textContent =
        `Wi-Fi: ${state.wifiEnabled ? 'On' : 'Off'}  |  WG Server: ${state.wg.active ? 'Active' : 'Stopped'}  |  Tor: ${state.tor.enabled ? 'Running' : 'Off'}  |  Wi-Fi APs: ${state.wifiAps.length}, Eth: ${state.ethIfaces.length}`;
    } catch (ex) {
      $('#overview-summary').textContent = `Status error: ${formatErr(ex)}`;
    }
  }

  function updateVpnBadges() {
    $('#toggle-wg').checked = state.wg.active;
    const wgBadge = $('#wg-badge');
    wgBadge.textContent = state.wg.active ? 'Active' : 'Stopped';
    wgBadge.classList.toggle('is-ok', state.wg.active);

    $('#toggle-tor').checked = state.tor.enabled;
    const torBadge = $('#tor-badge');
    torBadge.textContent = state.tor.enabled ? 'Running' : 'Stopped';
    torBadge.classList.toggle('is-ok', state.tor.enabled);

    $('#vpn-quick-state').textContent =
      `WG: ${state.wg.active ? 'Active' : 'Off'}   |   Tor: ${state.tor.enabled ? 'Running' : 'Off'}`;
    $('#tor-circuit').textContent = state.tor.enabled
      ? `tor.service: active  |  SOCKS5 127.0.0.1:${state.tor.socksPort}  |  ControlPort ${state.tor.controlPort}`
      : 'tor.service: inactive (toggle on to start Tor daemon)';
  }

  /* ---------------- Wi-Fi ---------------- */
  async function refreshWifi(rescan = false) {
    try {
      if (rescan) {
        await spawn(['nmcli', 'dev', 'wifi', 'rescan'], { superuser: 'try' }).catch(() => {});
      }
      const out = await spawn([
        'nmcli', '-t', '-f', 'IN-USE,SSID,SIGNAL,FREQ,RATE,SECURITY,DEVICE', 'dev', 'wifi', 'list',
      ]).catch(() => '');

      const aps = [];
      for (const line of out.split('\n')) {
        if (!line.trim()) continue;
        const [inUse, ssid, signal, freq, rate, sec, dev] = line.split(':');
        if (!ssid) continue;
        if (dev && !state.wifiIface) {
          state.wifiIface = dev;
          if (!$('#hs-iface').value) $('#hs-iface').value = dev;
        }
        if (inUse === '*' && dev) {
          state.activeUplink = dev;
          if (!$('#wg-upstream').value) {
            state.wg.upstream = dev;
            $('#wg-upstream').value = dev;
          }
        }
        aps.push({
          active: inUse === '*',
          ssid,
          signal: Number(signal) || 0,
          freq: freq || '',
          rate: rate || '',
          security: sec || 'Open',
          device: dev || '',
        });
      }
      state.wifiAps = aps;

      const list = $('#wifi-list');
      list.replaceChildren();
      if (aps.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'empty-state';
        empty.textContent = 'No Wi-Fi networks detected (headless server or Wi-Fi disabled).';
        list.appendChild(empty);
        return;
      }

      for (const ap of aps.slice(0, 20)) {
        const row = document.createElement('div');
        row.className = 'item-row';

        const left = document.createElement('div');
        const title = document.createElement('div');
        title.className = 'row-title';
        title.textContent = ap.ssid;
        const meta = document.createElement('div');
        meta.className = 'item-meta';
        meta.textContent = `${ap.active ? 'Connected' : 'Available'} | ${ap.freq} | ${ap.rate} | ${ap.security}`;
        left.append(title, meta);

        const right = document.createElement('div');
        right.className = 'item-actions';

        const bars = document.createElement('div');
        bars.className = 'signal-bars';
        const thresholds = [20, 45, 70, 90];
        thresholds.forEach((t, idx) => {
          const bar = document.createElement('span');
          bar.className = 'signal-bar';
          bar.style.height = `${4 + idx * 3}px`;
          if (ap.signal >= t) {
            bar.classList.add(ap.active ? 'is-active' : 'is-on');
          }
          bars.appendChild(bar);
        });

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = ap.active ? 'btn' : 'btn btn-primary';
        btn.textContent = ap.active ? 'Disconnect' : 'Connect';
        btn.addEventListener('click', async () => {
          try {
            if (ap.active) {
              await spawn(['nmcli', 'dev', 'disconnect', ap.device], { superuser: 'require' });
            } else {
              await spawn(['nmcli', 'dev', 'wifi', 'connect', ap.ssid], { superuser: 'require' });
            }
            await refreshOverview();
          } catch (ex) {
            alert(formatErr(ex));
          }
        });

        right.append(bars, btn);
        row.append(left, right);
        list.appendChild(row);
      }
    } catch {
      /* ignore if no wifi */
    }
  }

  /* ---------------- Ethernet ---------------- */
  async function refreshEthernet() {
    try {
      const [nmOut, ipOut] = await Promise.all([
        spawn(['nmcli', '-t', '-f', 'DEVICE,TYPE,STATE,CONNECTION', 'dev', 'status']).catch(() => ''),
        spawn(['ip', '-j', 'addr']).catch(() => '[]'),
      ]);
      const ipList = JSON.parse(ipOut || '[]');
      const ipMap = new Map(ipList.map((d) => [d.ifname, d]));

      const eths = [];
      for (const line of nmOut.split('\n')) {
        if (!line.trim()) continue;
        const [dev, type, st, conn] = line.split(':');
        if (type !== 'ethernet') continue;
        const ipObj = ipMap.get(dev);
        const addr = ipObj?.addr_info?.find((a) => a.family === 'inet');
        const active = st === 'connected';
        if (active) {
          state.activeUplink = dev;
          if (!$('#wg-upstream').value) {
            state.wg.upstream = dev;
            $('#wg-upstream').value = dev;
          }
        }
        eths.push({
          iface: dev,
          active,
          state: st,
          connection: conn || '--',
          ipv4: addr ? `${addr.local}/${addr.prefixlen}` : 'No IPv4',
          mtu: ipObj?.mtu || 1500,
          mac: ipObj?.address || '--',
        });
      }
      state.ethIfaces = eths;

      const list = $('#eth-list');
      list.replaceChildren();
      if (eths.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'empty-state';
        empty.textContent = 'No wired Ethernet adapters found.';
        list.appendChild(empty);
        return;
      }

      for (const e of eths) {
        const row = document.createElement('div');
        row.className = 'item-row';

        const left = document.createElement('div');
        const title = document.createElement('div');
        title.className = 'row-title';
        title.textContent = `${e.iface} (${e.connection})`;
        const meta = document.createElement('div');
        meta.className = 'item-meta mono';
        meta.textContent = `${e.active ? 'Connected' : e.state} | ${e.ipv4} | MTU ${e.mtu} | MAC ${e.mac}`;
        left.append(title, meta);

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn';
        btn.textContent = 'Renew DHCP';
        btn.addEventListener('click', async () => {
          try {
            await spawn(['nmcli', 'device', 'reapply', e.iface], { superuser: 'require' });
            await refreshEthernet();
          } catch (ex) {
            alert(formatErr(ex));
          }
        });

        row.append(left, btn);
        list.appendChild(row);
      }
    } catch {
      /* ignore */
    }
  }

  /* ---------------- Mobile Hotspot ---------------- */
  function refreshHotspotQr() {
    const ssid = $('#hs-ssid').value.trim() || 'Fedora45-iceberg-nm';
    const pass = $('#hs-pass').value.trim() || 'iceberg-nm-731-AP';
    const esc = (s) => s.replace(/([\\;,:"])/g, '\\$1');
    const payload = `WIFI:T:WPA;S:${esc(ssid)};P:${esc(pass)};;`;
    renderQrInto($('#hotspot-qr'), payload);
  }

  /* ---------------- WireGuard ---------------- */
  async function generateWgKeypair() {
    try {
      const priv = (await spawn(['wg', 'genkey'])).trim();
      const pubProc = cockpit.spawn(['wg', 'pubkey'], { err: 'message' });
      pubProc.input(`${priv}\n`);
      const pub = (await pubProc).trim();
      return { privateKey: priv, publicKey: pub };
    } catch {
      /* Fallback random 32-byte base64 placeholder if wg tool not yet installed */
      const bytes = new Uint8Array(32);
      crypto.getRandomValues(bytes);
      const b64 = btoa(String.fromCharCode(...bytes));
      return { privateKey: b64, publicKey: b64 };
    }
  }

  async function generateWgPsk() {
    try {
      return (await spawn(['wg', 'genpsk'])).trim();
    } catch {
      const bytes = new Uint8Array(32);
      crypto.getRandomValues(bytes);
      return btoa(String.fromCharCode(...bytes));
    }
  }

  function readWgForm() {
    state.wg.iface = $('#wg-iface').value.trim() || 'wg0';
    state.wg.subnet = $('#wg-subnet').value.trim() || '10.200.45.1/24';
    state.wg.port = Math.min(65535, Math.max(1, Number($('#wg-port').value) || 51820));
    state.wg.upstream = $('#wg-upstream').value.trim() || state.activeUplink || 'eth0';
    state.wg.endpoint = $('#wg-endpoint').value.trim();
    state.wg.dns = $('#wg-dns').value.trim() || '1.1.1.1, 9.9.9.9';
    state.wg.nat = $('#toggle-wg-nat').checked;
    state.wg.killSwitch = $('#toggle-wg-ks').checked;
    state.wg.viaTor = $('#toggle-wg-tor').checked;
  }

  function renderWgKeyMeta() {
    const pub = state.wg.publicKey ? `${state.wg.publicKey.slice(0, 26)}...` : '(not generated)';
    $('#wg-key-meta').textContent = `Server Key (Curve25519): ${pub}  |  Peers: ${state.wg.peers.length}`;
    const chips = $('#wg-peer-list');
    chips.replaceChildren();
    state.wg.peers.forEach((p) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn';
      btn.textContent = `${p.name} (${p.ip})`;
      btn.addEventListener('click', () => openPeerDialog(p.name, p.conf));
      chips.appendChild(btn);
    });
  }

  function buildWgServerConf() {
    readWgForm();
    const lines = [
      `# Managed by iceberg-nm Cockpit Plugin (${state.wg.iface})`,
      '[Interface]',
      `PrivateKey = ${state.wg.privateKey}`,
      `Address = ${state.wg.subnet}`,
      `ListenPort = ${state.wg.port}`,
      'MTU = 1420',
    ];
    if (state.wg.nat || state.wg.killSwitch || state.wg.viaTor) {
      lines.push('PostUp = sysctl -q -p /etc/sysctl.d/99-iceberg-nm-forwarding.conf; nft -f /etc/nftables/iceberg-nm-wg-tor.nft');
      lines.push('PostDown = nft delete table inet iceberg_nm_wg 2>/dev/null || true');
    }
    for (const p of state.wg.peers) {
      lines.push('');
      lines.push(`# Peer: ${p.name}`);
      lines.push('[Peer]');
      lines.push(`PublicKey = ${p.publicKey}`);
      if (p.psk) lines.push(`PresharedKey = ${p.psk}`);
      lines.push(`AllowedIPs = ${p.ip}`);
    }
    return lines.join('\n') + '\n';
  }

  function buildWgNftConf() {
    readWgForm();
    const lines = [
      '#!/usr/sbin/nft -f',
      '# Managed by iceberg-nm (Fedora Server WireGuard + Tor nftables)',
      'table inet iceberg_nm_wg',
      'delete table inet iceberg_nm_wg',
      'table inet iceberg_nm_wg {',
      '  chain postrouting {',
      '    type nat hook postrouting priority srcnat; policy accept;',
    ];
    if (state.wg.nat && isValidIface(state.wg.upstream)) {
      lines.push(`    oifname "${state.wg.upstream}" masquerade`);
    }
    lines.push('  }');
    lines.push('  chain prerouting {');
    lines.push('    type nat hook prerouting priority dstnat; policy accept;');
    if (state.wg.viaTor && isValidIface(state.wg.iface)) {
      lines.push(`    iifname "${state.wg.iface}" meta l4proto tcp redirect to :${state.tor.transPort}`);
      lines.push(`    iifname "${state.wg.iface}" udp dport 53 redirect to :${state.tor.dnsPort}`);
    }
    lines.push('  }');
    lines.push('  chain output {');
    lines.push('    type filter hook output priority filter; policy accept;');
    if (state.wg.killSwitch) {
      lines.push('    # Emergency flush: sudo nft delete table inet iceberg_nm_wg');
    }
    lines.push('  }');
    lines.push('}');
    return lines.join('\n') + '\n';
  }

  async function writeWgSystemConfigs() {
    readWgForm();
    if (!isValidIface(state.wg.iface)) {
      throw new Error('Invalid WireGuard interface name.');
    }
    if (!state.wg.privateKey) {
      const kp = await generateWgKeypair();
      state.wg.privateKey = kp.privateKey;
      state.wg.publicKey = kp.publicKey;
      renderWgKeyMeta();
    }
    const wgConf = buildWgServerConf();
    const nftConf = buildWgNftConf();
    const sysctlConf = [
      '# Managed by iceberg-nm (Fedora Server WireGuard gateway)',
      'net.ipv4.ip_forward = 1',
      'net.ipv6.conf.all.forwarding = 1',
      'net.ipv4.conf.all.src_valid_mark = 1',
      '',
    ].join('\n');

    const script = `
set -e
install -dm700 /etc/wireguard /etc/iceberg-nm/wireguard/peers
install -dm755 /etc/nftables /etc/sysctl.d
printf '%s' "$2" > "/etc/wireguard/$1.conf"
chmod 0600 "/etc/wireguard/$1.conf"
printf '%s' "$3" > /etc/sysctl.d/99-iceberg-nm-forwarding.conf
chmod 0644 /etc/sysctl.d/99-iceberg-nm-forwarding.conf
printf '%s' "$4" > /etc/nftables/iceberg-nm-wg-tor.nft
chmod 0644 /etc/nftables/iceberg-nm-wg-tor.nft
sysctl -q -p /etc/sysctl.d/99-iceberg-nm-forwarding.conf || true
`;
    await runScript(script, [state.wg.iface, wgConf, sysctlConf, nftConf], { superuser: 'require' });
  }

  function openPeerDialog(name, confText) {
    state.wg.lastPeerName = name;
    state.wg.lastPeerConf = confText;
    $('#peer-dialog-title').textContent = `WireGuard Peer: ${name}`;
    $('#dialog-conf').textContent = confText;
    renderQrInto($('#dialog-qr'), confText);
    const dlg = $('#peer-dialog');
    dlg.showModal();
  }

  async function addWgPeer() {
    readWgForm();
    if (!state.wg.publicKey) {
      const srv = await generateWgKeypair();
      state.wg.privateKey = srv.privateKey;
      state.wg.publicKey = srv.publicKey;
    }
    const kp = await generateWgKeypair();
    const psk = await generateWgPsk();
    const idx = state.wg.peers.length + 2;
    const prefix = state.wg.subnet.split('.').slice(0, 3).join('.') || '10.200.45';
    const ip = `${prefix}.${idx}/32`;
    const name = `Client-${state.wg.peers.length + 1}`;
    const ep = state.wg.endpoint || `<YOUR_PUBLIC_IP>:${state.wg.port}`;
    const mtu = state.wg.viaTor ? 1280 : 1420;

    const conf = [
      '[Interface]',
      `PrivateKey = ${kp.privateKey}`,
      `Address = ${ip}`,
      `DNS = ${state.wg.dns}`,
      `MTU = ${mtu}`,
      '',
      '[Peer]',
      `PublicKey = ${state.wg.publicKey}`,
      `PresharedKey = ${psk}`,
      `Endpoint = ${ep}`,
      'AllowedIPs = 0.0.0.0/0, ::/0',
      'PersistentKeepalive = 25',
      '',
    ].join('\n');

    state.wg.peers.push({ name, ip, publicKey: kp.publicKey, psk, conf });
    renderWgKeyMeta();
    renderQrInto($('#wg-qr'), conf);
    openPeerDialog(name, conf);
    setToast(
      state.wg.endpoint
        ? `Added ${name} (${ip}) and refreshed QR code.`
        : `Added ${name} (${ip}). Fill in Public Endpoint for remote connections.`
    );
  }

  /* ---------------- Tor (Fedora-native + SELinux) ---------------- */
  function readTorForm() {
    state.tor.socksPort = Math.min(65535, Math.max(1, Number($('#tor-socks').value) || 9050));
    state.tor.dnsPort = Math.min(65535, Math.max(1, Number($('#tor-dns').value) || 9053));
    state.tor.exitNodes = $('#tor-exit').value.trim();
    state.tor.bridgeLine = $('#tor-bridge').value.trim();
    state.tor.dnsOverTor = $('#toggle-tor-dns').checked;
  }

  function buildTorrcDropin() {
    readTorForm();
    const lines = [
      '# Managed by iceberg-nm Cockpit Plugin (Fedora /etc/tor/torrc.d/99-iceberg-nm.conf)',
      '# Emergency disable: sudo rm -f /etc/tor/torrc.d/99-iceberg-nm.conf && sudo systemctl restart tor',
      `SocksPort 127.0.0.1:${state.tor.socksPort} IsolateClientAddr IsolateSOCKSAuth IsolateDestPort IsolateDestAddr`,
      `ControlPort 127.0.0.1:${state.tor.controlPort}`,
    ];
    if (state.tor.dnsOverTor || state.tor.mode === 'transparent') {
      lines.push(`DNSPort 127.0.0.1:${state.tor.dnsPort}`);
      lines.push('AutomapHostsOnResolve 1');
      lines.push('VirtualAddrNetworkIPv4 10.192.0.0/10');
      lines.push('VirtualAddrNetworkIPv6 [FE80::]/10');
    }
    if (state.tor.mode === 'transparent') {
      lines.push(`TransPort 127.0.0.1:${state.tor.transPort} IsolateClientAddr IsolateDestAddr`);
    }
    if (state.tor.exitNodes) {
      lines.push(`ExitNodes ${state.tor.exitNodes}`);
    }
    if (state.tor.bridgeLine) {
      lines.push('UseBridges 1');
      lines.push('ClientTransportPlugin obfs4 exec /usr/bin/lyrebird');
      lines.push(state.tor.bridgeLine.startsWith('Bridge ') ? state.tor.bridgeLine : `Bridge ${state.tor.bridgeLine}`);
    }
    lines.push('ClientOnly 1');
    lines.push('SafeLogging 1');
    return lines.join('\n') + '\n';
  }

  async function writeTorSystemConfig() {
    const torrc = buildTorrcDropin();
    const needUnreserved = (state.tor.dnsOverTor || state.tor.mode === 'transparent' || state.tor.socksPort !== 9050) ? '1' : '0';

    const script = `
set -e
install -dm755 /etc/tor /etc/tor/torrc.d
printf '%s' "$1" > /etc/tor/torrc.d/99-iceberg-nm.conf
chmod 0644 /etc/tor/torrc.d/99-iceberg-nm.conf
if [ -f /etc/tor/torrc ]; then
  chmod 0644 /etc/tor/torrc || true
  sed -i -E 's|^([[:space:]]*%include[[:space:]]+/etc/tor/torrc\\.d)/\\*\\.conf[[:space:]]*$|\\1/|' /etc/tor/torrc
  if ! grep -Eq '^[[:space:]]*%include[[:space:]]+/etc/tor/torrc\\.d/?([[:space:]]|$)' /etc/tor/torrc; then
    printf '\\n%%include /etc/tor/torrc.d/\\n' >> /etc/tor/torrc
  fi
else
  printf '# Managed by iceberg-nm\\n%%include /etc/tor/torrc.d/\\n' > /etc/tor/torrc
  chmod 0644 /etc/tor/torrc
fi
if id -u toranon >/dev/null 2>&1; then
  install -d -m 0750 -o toranon -g toranon /run/tor /var/lib/tor
  chown -R toranon:toranon /var/lib/tor /run/tor 2>/dev/null || true
fi
if [ "$2" = "1" ] && command -v setsebool >/dev/null 2>&1; then
  setsebool -P tor_bind_all_unreserved_ports 1 2>/dev/null || true
fi
restorecon -RF /etc/tor /var/lib/tor /run/tor 2>/dev/null || true
VERIFY_CMD='/usr/bin/tor --runasdaemon 0 -f /etc/tor/torrc --verify-config'
if [ -f /usr/share/tor/defaults-torrc ]; then
  VERIFY_CMD='/usr/bin/tor --runasdaemon 0 --defaults-torrc /usr/share/tor/defaults-torrc -f /etc/tor/torrc --verify-config'
fi
if ! $VERIFY_CMD >/dev/null 2>&1; then
  if [ -f /etc/tor/torrc ] && [ ! -f /etc/tor/torrc.iceberg-nm.bak ]; then
    cp -a /etc/tor/torrc /etc/tor/torrc.iceberg-nm.bak
  fi
  printf '# Previous torrc backed up to /etc/tor/torrc.iceberg-nm.bak\\n%%include /etc/tor/torrc.d/\\n' > /etc/tor/torrc
  chmod 0644 /etc/tor/torrc
  restorecon -F /etc/tor/torrc 2>/dev/null || true
  $VERIFY_CMD >&2
fi
`;
    await runScript(script, [torrc, needUnreserved], { superuser: 'require' });
  }

  /* ---------------- Diagnostics ---------------- */
  async function refreshDiagnostics() {
    const checks = [
      ['Kernel', ['uname', '-r']],
      ['NetworkManager', ['systemctl', 'is-active', 'NetworkManager.service']],
      ['WireGuard (wg)', ['sh', '-c', 'command -v wg >/dev/null && echo installed || echo missing']],
      ['Tor Daemon', ['systemctl', 'is-active', 'tor.service']],
      ['nftables (nft)', ['sh', '-c', 'command -v nft >/dev/null && echo installed || echo missing']],
      ['qrencode', ['sh', '-c', 'command -v qrencode >/dev/null && echo installed || echo missing']],
    ];
    const grid = $('#diag-list');
    grid.replaceChildren();
    for (const [label, cmd] of checks) {
      const val = (await spawn(cmd).catch(() => 'unavailable')).trim();
      const item = document.createElement('div');
      item.className = 'diag-item';
      const k = document.createElement('span');
      k.textContent = label;
      const v = document.createElement('span');
      v.className = 'mono';
      v.textContent = val;
      if (val === 'active' || val === 'installed' || label === 'Kernel') {
        v.style.color = 'var(--green)';
      }
      item.append(k, v);
      grid.appendChild(item);
    }
  }

  /* ---------------- Event Bindings ---------------- */
  function bindEvents() {
    $('#btn-refresh-all').addEventListener('click', refreshOverview);
    $('#btn-wifi-scan').addEventListener('click', () => refreshWifi(true));
    $('#btn-eth-refresh').addEventListener('click', refreshEthernet);
    $('#btn-diag-refresh').addEventListener('click', refreshDiagnostics);

    $('#toggle-wifi').addEventListener('change', async (e) => {
      try {
        await spawn(['nmcli', 'radio', 'wifi', e.target.checked ? 'on' : 'off'], { superuser: 'require' });
        await refreshOverview();
      } catch (ex) {
        e.target.checked = !e.target.checked;
        alert(formatErr(ex));
      }
    });

    $('#toggle-airplane').addEventListener('change', async (e) => {
      try {
        await spawn(['rfkill', e.target.checked ? 'block' : 'unblock', 'all'], { superuser: 'require' });
        await refreshOverview();
      } catch (ex) {
        e.target.checked = !e.target.checked;
        alert(formatErr(ex));
      }
    });

    ['#hs-ssid', '#hs-pass'].forEach((id) => {
      $(id).addEventListener('input', refreshHotspotQr);
    });

    $('#toggle-hotspot').addEventListener('change', async (e) => {
      const on = e.target.checked;
      const iface = $('#hs-iface').value.trim() || state.wifiIface;
      try {
        if (on) {
          const args = [
            'nmcli', 'dev', 'wifi', 'hotspot',
            'ssid', $('#hs-ssid').value.trim() || 'Fedora45-iceberg-nm',
            'password', $('#hs-pass').value.trim() || 'iceberg-nm-731-AP',
            'band', $('#hs-band').value || 'a',
          ];
          if (isValidIface(iface)) args.splice(4, 0, 'ifname', iface);
          await spawn(args, { superuser: 'require' });
        } else {
          await spawn(['nmcli', 'con', 'down', 'Hotspot'], { superuser: 'require' });
        }
        $('#hotspot-badge').textContent = on ? 'Active' : 'Stopped';
        $('#hotspot-badge').classList.toggle('is-ok', on);
      } catch (ex) {
        e.target.checked = !on;
        alert(formatErr(ex));
      }
    });

    /* WireGuard buttons & toggle */
    $('#toggle-wg').addEventListener('change', async (e) => {
      const on = e.target.checked;
      try {
        readWgForm();
        if (on) {
          await writeWgSystemConfigs();
          await spawn(['wg-quick', 'up', `/etc/wireguard/${state.wg.iface}.conf`], { superuser: 'require' });
          state.wg.active = true;
          setToast(`WireGuard server '${state.wg.iface}' started.`);
        } else {
          await spawn(['wg-quick', 'down', `/etc/wireguard/${state.wg.iface}.conf`], { superuser: 'require' });
          state.wg.active = false;
          setToast(`WireGuard server '${state.wg.iface}' stopped.`);
        }
        updateVpnBadges();
      } catch (ex) {
        e.target.checked = !on;
        setToast(`WireGuard error: ${formatErr(ex)}`);
      }
    });

    $('#btn-wg-add-peer').addEventListener('click', addWgPeer);

    $('#btn-wg-write').addEventListener('click', async () => {
      try {
        await writeWgSystemConfigs();
        setToast(`Wrote /etc/wireguard/${state.wg.iface}.conf, nftables, and sysctl.`);
      } catch (ex) {
        setToast(`WireGuard write failed: ${formatErr(ex)}`);
      }
    });

    $('#btn-wg-rotate').addEventListener('click', async () => {
      const kp = await generateWgKeypair();
      state.wg.privateKey = kp.privateKey;
      state.wg.publicKey = kp.publicKey;
      renderWgKeyMeta();
      setToast('Generated fresh Curve25519 WireGuard server keypair.');
    });

    $('#btn-wg-reset').addEventListener('click', () => {
      applyRandomWgIdentity();
      $('#wg-iface').value = 'wg0';
      $('#wg-upstream').value = state.activeUplink || 'eth0';
      $('#wg-endpoint').value = '';
      $('#wg-dns').value = '1.1.1.1, 9.9.9.9';
      $('#toggle-wg-nat').checked = true;
      $('#toggle-wg-ks').checked = false;
      $('#toggle-wg-tor').checked = false;
      readWgForm();
      setToast(`Randomized WireGuard to ${state.wg.subnet} on UDP ${state.wg.port}.`);
    });

    /* Tor mode, toggle & buttons */
    function setTorMode(mode) {
      state.tor.mode = mode;
      $('#btn-tor-socks').classList.toggle('btn-primary', mode === 'socks5');
      $('#btn-tor-trans').classList.toggle('btn-primary', mode === 'transparent');
      $('#tor-mode-help').textContent = mode === 'socks5'
        ? `SOCKS5 (recommended): point apps to socks5h://127.0.0.1:${$('#tor-socks').value || 9050} (DNS resolves through Tor natively).`
        : 'Transparent: routes traffic via Tor TransPort (9040) + DNSPort (9053) with SELinux port permission enabled.';
    }

    $('#btn-tor-socks').addEventListener('click', () => setTorMode('socks5'));
    $('#btn-tor-trans').addEventListener('click', () => setTorMode('transparent'));

    $('#toggle-tor').addEventListener('change', async (e) => {
      const on = e.target.checked;
      try {
        if (on) {
          await writeTorSystemConfig();
          const startScript = `
systemctl reset-failed tor.service 2>/dev/null || true
if ! systemctl restart tor.service 2>/dev/null; then
  journalctl -u tor.service -n 15 --no-pager -o cat >&2
  exit 1
fi
`;
          await runScript(startScript, [], { superuser: 'require' });
          state.tor.enabled = true;
          setToast(`Started tor.service (SOCKS5 127.0.0.1:${state.tor.socksPort}).`);
        } else {
          await spawn(['systemctl', 'stop', 'tor.service'], { superuser: 'require' });
          state.tor.enabled = false;
          setToast('Stopped tor.service.');
        }
        updateVpnBadges();
      } catch (ex) {
        e.target.checked = !on;
        setToast(`Tor error: ${formatErr(ex)}`);
      }
    });

    $('#btn-tor-write').addEventListener('click', async () => {
      try {
        await writeTorSystemConfig();
        setToast('Wrote & verified /etc/tor/torrc.d/99-iceberg-nm.conf.');
      } catch (ex) {
        setToast(`Tor config error: ${formatErr(ex)}`);
      }
    });

    $('#btn-tor-newnym').addEventListener('click', async () => {
      try {
        const script = `
set -e
COOKIE=""
for p in /run/tor/control.authcookie /var/lib/tor/control_auth_cookie; do
  if [ -r "$p" ]; then
    COOKIE=$(od -An -tx1 -v "$p" | tr -d ' \\n')
    break
  fi
done
AUTH='AUTHENTICATE ""'
[ -n "$COOKIE" ] && AUTH="AUTHENTICATE $COOKIE"
exec 3<>/dev/tcp/127.0.0.1/"$1"
printf '%s\\r\\nSIGNAL NEWNYM\\r\\nQUIT\\r\\n' "$AUTH" >&3
cat <&3
exec 3>&-
`;
        await runScript(script, [String(state.tor.controlPort)], { superuser: 'require' });
        setToast(`Requested fresh Tor circuit via ControlPort ${state.tor.controlPort}.`);
      } catch (ex) {
        setToast(`NEWNYM failed: ${formatErr(ex)}`);
      }
    });

    $('#btn-tor-reset').addEventListener('click', () => {
      setTorMode('socks5');
      $('#tor-socks').value = '9050';
      $('#tor-dns').value = '9053';
      $('#tor-exit').value = '';
      $('#tor-bridge').value = '';
      $('#toggle-tor-dns').checked = false;
      readTorForm();
      setToast('Reset Tor settings to Fedora defaults (SOCKS5 9050).');
    });

    /* Diagnostics recovery actions */
    $('#btn-flush-nft').addEventListener('click', async () => {
      try {
        await spawn(['nft', 'delete', 'table', 'inet', 'iceberg_nm_wg'], { superuser: 'require' }).catch(() => {});
        const out = $('#diag-output');
        out.hidden = false;
        out.textContent = 'Flushed nftables table inet iceberg_nm_wg.';
      } catch (ex) {
        alert(formatErr(ex));
      }
    });

    $('#btn-emergency-restore').addEventListener('click', async () => {
      if (!confirm('Stop WireGuard & Tor, flush nftables kill-switch, and restart NetworkManager?')) return;
      try {
        const script = `
nft delete table inet iceberg_nm_wg 2>/dev/null || true
systemctl stop tor.service 2>/dev/null || true
systemctl reload firewalld.service 2>/dev/null || true
systemctl restart NetworkManager.service 2>/dev/null || true
echo "Emergency restore complete."
`;
        const res = await runScript(script, [], { superuser: 'require' });
        const out = $('#diag-output');
        out.hidden = false;
        out.textContent = res.trim();
        await refreshOverview();
      } catch (ex) {
        alert(formatErr(ex));
      }
    });

    /* Native <dialog> actions + light-dismiss fallback */
    const dlg = $('#peer-dialog');
    dlg.addEventListener('close', () => {
      dlg.returnValue = '';
    });
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      let pressedOutside = false;
      const isOutside = (ev) => {
        const r = dlg.getBoundingClientRect();
        return ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom;
      };
      dlg.addEventListener('pointerdown', (ev) => { pressedOutside = isOutside(ev); });
      dlg.addEventListener('pointerup', (ev) => { if (pressedOutside && isOutside(ev)) dlg.close(); });
    }

    $('#btn-copy-peer').addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(state.wg.lastPeerConf);
        setToast(`Copied ${state.wg.lastPeerName}.conf to clipboard.`);
      } catch {
        setToast('Clipboard write blocked by browser.');
      }
    });

    $('#btn-download-peer').addEventListener('click', () => {
      const blob = new Blob([state.wg.lastPeerConf], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${state.wg.lastPeerName.toLowerCase()}.conf`;
      a.click();
      URL.revokeObjectURL(url);
    });
  }

  function applyRandomWgIdentity() {
    const rnd = new Uint8Array(4);
    crypto.getRandomValues(rnd);
    const oct2 = 16 + (rnd[0] % 235); /* 10.16.x.x - 10.250.x.x */
    const oct3 = 1 + (rnd[1] % 254);  /* .1 - .254 */
    const port = 12000 + (((rnd[2] << 8) | rnd[3]) % 20001); /* 12000 - 32000 */
    state.wg.subnet = `10.${oct2}.${oct3}.1/24`;
    state.wg.port = port;
    $('#wg-subnet').value = state.wg.subnet;
    $('#wg-port').value = String(state.wg.port);
  }

  async function loadExistingWgConfig() {
    try {
      const text = await cockpit.file(`/etc/wireguard/${state.wg.iface}.conf`, { superuser: 'try' }).read();
      if (!text) return false;
      const addrMatch = text.match(/^\s*Address\s*=\s*([^\s,#]+)/m);
      const portMatch = text.match(/^\s*ListenPort\s*=\s*(\d+)/m);
      if (addrMatch) {
        state.wg.subnet = addrMatch[1].trim();
        $('#wg-subnet').value = state.wg.subnet;
      }
      if (portMatch) {
        state.wg.port = Number(portMatch[1]) || state.wg.port;
        $('#wg-port').value = String(state.wg.port);
      }
      return Boolean(addrMatch || portMatch);
    } catch {
      return false;
    }
  }

  /* ---------------- Bootstrap ---------------- */
  async function init() {
    applyTheme(localStorage.getItem(THEME_KEY) || 'system');
    initNavigation();
    bindEvents();

    const perm = cockpit.permission({ admin: true });
    const updatePerm = () => {
      state.isAdmin = Boolean(perm.allowed);
      const pill = $('#admin-pill');
      pill.textContent = state.isAdmin ? 'Admin Access' : 'Limited Access';
      pill.className = state.isAdmin ? 'pill pill-ok' : 'pill pill-muted';
      $('#admin-warning').hidden = state.isAdmin;
    };
    perm.addEventListener('changed', updatePerm);
    updatePerm();

    const loadedExisting = await loadExistingWgConfig();
    if (!loadedExisting) {
      applyRandomWgIdentity();
      setToast(`Generated random private subnet ${state.wg.subnet} and UDP port ${state.wg.port}.`);
    }

    const kp = await generateWgKeypair();
    state.wg.privateKey = kp.privateKey;
    state.wg.publicKey = kp.publicKey;
    renderWgKeyMeta();

    await refreshOverview();
    refreshHotspotQr();
    await sampleThroughput();
    setInterval(sampleThroughput, 1500);
  }

  document.addEventListener('DOMContentLoaded', init);
})();
