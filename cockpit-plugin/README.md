# iceberg-nm Cockpit Plugin (Fedora Server)

Zero-build-step Fedora Server Cockpit web console plugin providing full feature parity with the native `iceberg-nm` desktop app — no Node.js, npm, or compiler required on the server.

## Install on Fedora Server 44 / 45

```bash
sudo dnf5 install -y cockpit NetworkManager wireguard-tools tor nftables qrencode
sudo systemctl enable --now cockpit.socket
sudo make install-cockpit
```

Then open `https://<server-ip>:9090` in your browser, click **Turn on administrative access** in Cockpit's top bar, and select **iceberg-nm** in the left navigation menu.

## Per-User Dev Install (Live Reload, No Root Required)

```bash
mkdir -p ~/.local/share/cockpit
ln -sfn "$(pwd)/cockpit-plugin" ~/.local/share/cockpit/iceberg_nm
```

## Uninstall

```bash
sudo make uninstall-cockpit
```

## Features Included
- **Overview**: Live `/proc/net/dev` throughput graph (`RX / TX / Peak Mbps`), Master Wi-Fi radio & Airplane Mode (`rfkill`) toggles.
- **Wi-Fi & Ethernet**: Live `nmcli` AP scanning, signal bars, connect/disconnect, wired link info, and DHCP lease renewal.
- **Mobile Hotspot**: WPA2/WPA3 AP management with server-rendered SVG QR codes (`qrencode`).
- **WireGuard VPN Server**: Pre-filled defaults (`wg0`, `10.200.45.1/24`, `51820`, auto-detected uplink, blank Public Endpoint), Curve25519 key generation via `wg`, peer creation with QR code + `.conf` download, NAT/kill-switch/Tor-routing toggles, and atomic `/etc/wireguard`, `sysctl`, and `nftables` config installation via Cockpit's superuser bridge.
- **Tor Anonymity Network**: `SOCKS5 Proxy` and `Transparent` modes, automatic Fedora SELinux (`tor_bind_all_unreserved_ports` + `restorecon`), `toranon` directory ownership, `%include /etc/tor/torrc.d/` directory syntax, auto-backup of conflicting `/etc/tor/torrc`, ControlPort `9051` `NEWNYM` circuit rotation, and live `journalctl` error reporting.
- **Diagnostics & Recovery**: One-click nftables kill-switch flush and emergency network restore.
