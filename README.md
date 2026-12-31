# iceberg-nm — Toolkit-Free C23 Wayland + XDG-Shell + OpenGL Network Manager

iceberg-nm is a native **ISO C23** (`-std=c23`) graphical network manager for **Fedora 44 (kernel >= 6.14)** and **Fedora 45 (kernel >= 7.3.1+ with Wi-Fi 7 MLO)** built with **zero GTK, zero Qt, zero MATE, and zero GLib**.

Every pixel, window surface, keyboard event, and D-Bus call is handled directly through low-level Linux and Wayland primitives:
- **Windowing**: `wayland-client` + `xdg-shell` + `xdg-decoration-unstable-v1` (generated via `wayland-scanner`)
- **Graphics**: `wayland-egl` + **EGL 1.5** + **OpenGL 4.6 Core** (GLSL `#version 460 core` SDF rounded-rect & glyph batch renderer) + **FreeType2**
- **Input & Clipboard**: `wl_pointer`, `wl_keyboard` + `libxkbcommon`, `wl_data_device_manager`
- **NetworkManager Backend**: Direct D-Bus IPC to `org.freedesktop.NetworkManager` via **`libsystemd` (`sd-bus`)**
- **WireGuard & Tor**: Full RFC 7748 Curve25519 keygen, complete `[Interface]`/`[Peer]` `.conf` + NetworkManager `sd-bus` provisioning, `nftables` NAT/kill-switch, `sysctl` IP forwarding, and full Tor `torrc.d` + ControlPort 9051 cookie authentication
- **Headless Recovery CLI**: `iceberg-nm-ctl` installed alongside `iceberg-nm` for TTY/SSH access if the GUI is ever unresponsive

## Install Dependencies on Fedora 44 / Fedora 45

```bash
sudo dnf5 install gcc make pkgconf-pkg-config meson ninja-build \
  wayland-devel wayland-protocols-devel \
  mesa-libEGL-devel mesa-libGL-devel \
  libxkbcommon-devel freetype-devel \
  systemd-devel qrencode-devel \
  wireguard-tools tor nftables
```

## Build & Install (GNU Make)

```bash
make -j$(nproc)
sudo make install
iceberg-nm
```

`sudo make install` creates all required system configuration directories and prints a full manifest of installed files, config paths, and headless recovery commands.

To uninstall or clean:

```bash
sudo make uninstall
make clean
```

You can also override `PREFIX` or `DESTDIR` (for example `sudo make PREFIX=/usr install`).

## Fedora 44 / 45 Configuration Paths & Headless Recovery

If the Wayland GUI is ever unresponsive (or if a kill-switch blocks connectivity), switch to a terminal or TTY (`Ctrl+Alt+F3`) and use `iceberg-nm-ctl` or edit the standard Fedora files directly:

| Component | Fedora 44 / 45 Path | Notes |
| :--- | :--- | :--- |
| GUI Binary | `/usr/local/bin/iceberg-nm` | Pure Wayland + OpenGL binary |
| Recovery CLI | `/usr/local/bin/iceberg-nm-ctl` | Headless inspection, toggle, and emergency reset |
| WireGuard Server / Client | `/etc/wireguard/<iface>.conf` | Mode `0600`, standard `wg-quick` & `wg` format |
| WireGuard Peer Exports | `/etc/iceberg-nm/wireguard/peers/<peer>.conf` | Mode `0600`, ready for mobile QR / remote import |
| NetworkManager Keyfiles | `/etc/NetworkManager/system-connections/<iface>.nmconnection` | Provisioned via `sd-bus` |
| Tor Drop-in Config | `/etc/tor/torrc.d/99-iceberg-nm.conf` | Included from `/etc/tor/torrc` (`%include /etc/tor/torrc.d/*.conf`) |
| Tor Control Auth Cookie | `/run/tor/control.authcookie` | Read automatically for ControlPort `9051` auth |
| nftables NAT / Kill-Switch | `/etc/nftables/iceberg-nm-wg-tor.nft` | Isolated `inet iceberg_nm_wg` table |
| Kernel IP Forwarding | `/etc/sysctl.d/99-iceberg-nm-forwarding.conf` | `net.ipv4.ip_forward = 1`, `net.ipv6.conf.all.forwarding = 1` |

Common recovery commands:

```bash
iceberg-nm-ctl paths                     # Print every path and whether it exists
sudo iceberg-nm-ctl status               # Inspect NM WireGuard, wg show, Tor, nftables
sudo iceberg-nm-ctl wg-down wg0          # Bring down a WireGuard tunnel
sudo iceberg-nm-ctl flush-firewall       # Clear iceberg-nm nftables kill-switch/NAT table
sudo iceberg-nm-ctl emergency-restore    # Full headless reset (stop WG/Tor, flush KS, restart NM)
```

## Build & Run (Meson / Ninja)

```bash
meson setup build --buildtype=release
ninja -C build
./build/iceberg-nm
```

## Build Fedora 44 / 45 RPM

```bash
make rpm
```
