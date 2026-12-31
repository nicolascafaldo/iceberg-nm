import makefileRaw from '../../native-c23/Makefile?raw';
import mesonBuildRaw from '../../native-c23/meson.build?raw';
import rpmSpecRaw from '../../native-c23/packaging/waynet.spec?raw';
import desktopEntryRaw from '../../native-c23/packaging/org.fedora.WayNet.desktop?raw';
import readmeRaw from '../../native-c23/README.md?raw';
import typesHeaderRaw from '../../native-c23/include/waynet_types.h?raw';
import wlHeaderRaw from '../../native-c23/include/waynet_wl.h?raw';
import glHeaderRaw from '../../native-c23/include/waynet_gl.h?raw';
import nmHeaderRaw from '../../native-c23/include/waynet_nm.h?raw';
import themeHeaderRaw from '../../native-c23/include/waynet_theme.h?raw';
import wgTorHeaderRaw from '../../native-c23/include/waynet_wg_tor.h?raw';
import appHeaderRaw from '../../native-c23/include/waynet_app.h?raw';
import mainCRaw from '../../native-c23/src/main.c?raw';
import waylandXdgCRaw from '../../native-c23/src/wayland_xdg.c?raw';
import glRendererCRaw from '../../native-c23/src/gl_renderer.c?raw';
import nmSdbusCRaw from '../../native-c23/src/nm_sdbus.c?raw';
import themePortalCRaw from '../../native-c23/src/theme_portal.c?raw';
import wgWrapperCRaw from '../../native-c23/src/wg_wrapper.c?raw';
import torWrapperCRaw from '../../native-c23/src/tor_wrapper.c?raw';
import qrWifiCRaw from '../../native-c23/src/qr_wifi.c?raw';
import uiAppCRaw from '../../native-c23/src/ui_app.c?raw';
import waynetCtlRaw from '../../native-c23/scripts/waynet-ctl?raw';

export interface NativeSourceFile {
  path: string;
  language: string;
  summary: string;
  content: string;
  executable?: boolean;
}

export const NATIVE_C23_FILES: NativeSourceFile[] = [
  {
    path: 'Makefile',
    language: 'Makefile',
    summary: 'GNU Makefile supporting make, sudo make, sudo make install (with Fedora 44/45 config paths & recovery manifest), uninstall, clean, check-deps, and rpm',
    content: makefileRaw,
  },
  {
    path: 'meson.build',
    language: 'Meson',
    summary: 'ISO C23 (-std=c23) build using wayland-scanner (xdg-shell, xdg-decoration), EGL, OpenGL, xkbcommon, FreeType2, sd-bus — zero GTK/Qt/MATE',
    content: mesonBuildRaw,
  },
  {
    path: 'packaging/waynet.spec',
    language: 'RPM Spec',
    summary: 'Fedora 44/45 RPM spec requiring kernel-core >= 6.14.0, wayland-protocols, Mesa EGL/GL, systemd-devel (sd-bus), qrencode, and waynet-ctl',
    content: rpmSpecRaw,
  },
  {
    path: 'packaging/org.fedora.WayNet.desktop',
    language: 'Desktop Entry',
    summary: 'XDG desktop launcher for native Wayland + OpenGL WayNet binary',
    content: desktopEntryRaw,
  },
  {
    path: 'scripts/waynet-ctl',
    language: 'Bash CLI',
    summary: 'Headless Fedora 44/45 recovery & config inspection CLI (paths, status, wg-up/down, tor-newnym, flush-firewall, emergency-restore)',
    content: waynetCtlRaw,
    executable: true,
  },
  {
    path: 'include/waynet_types.h',
    language: 'C23 Header',
    summary: 'C23 constexpr, fixed-width enums (: uint8_t), static_assert, and unified Windows + iOS profile structs',
    content: typesHeaderRaw,
  },
  {
    path: 'include/waynet_wl.h',
    language: 'C23 Header',
    summary: 'Raw wayland-client, xdg-shell, xdg-decoration, wayland-egl, EGL 1.5, and xkbcommon input structures',
    content: wlHeaderRaw,
  },
  {
    path: 'include/waynet_gl.h',
    language: 'C23 Header',
    summary: 'OpenGL 4.6 Core SDF UI renderer, FreeType2 glyph atlas, throughput graph, and QR GL texture declarations',
    content: glHeaderRaw,
  },
  {
    path: 'include/waynet_nm.h',
    language: 'C23 Header',
    summary: 'Direct systemd sd-bus NetworkManager D-Bus backend & Fedora 44/45 kernel telemetry API (zero GLib)',
    content: nmHeaderRaw,
  },
  {
    path: 'include/waynet_theme.h',
    language: 'C23 Header',
    summary: 'XDG Desktop Portal color-scheme and accent-color theme resolution with static fallback',
    content: themeHeaderRaw,
  },
  {
    path: 'include/waynet_wg_tor.h',
    language: 'C23 Header',
    summary: 'Full WireGuard [Interface]/[Peer] wrapper, Fedora 44/45 paths, and complete Tor torrc / ControlPort 9051 integration',
    content: wgTorHeaderRaw,
  },
  {
    path: 'include/waynet_app.h',
    language: 'C23 Header',
    summary: 'Immediate-mode OpenGL UI state and navigation controller',
    content: appHeaderRaw,
  },
  {
    path: 'src/main.c',
    language: 'C23 Source',
    summary: 'Toolkit-free Linux poll() event loop multiplexing wl_display_get_fd, sd_bus_get_fd, and timerfd',
    content: mainCRaw,
  },
  {
    path: 'src/wayland_xdg.c',
    language: 'C23 Source',
    summary: 'Raw Wayland registry, xdg_wm_base/xdg_toplevel, EGL 1.5 OpenGL 4.6 Core context, wl_pointer, and xkbcommon keyboard',
    content: waylandXdgCRaw,
  },
  {
    path: 'src/gl_renderer.c',
    language: 'C23 Source',
    summary: 'GLSL #version 460 core SDF rounded-rect + hairline border + FreeType2 atlas + immediate-mode OpenGL widgets',
    content: glRendererCRaw,
  },
  {
    path: 'src/nm_sdbus.c',
    language: 'C23 Source',
    summary: 'Direct sd-bus IPC to org.freedesktop.NetworkManager (Wi-Fi scan/connect, Private MAC, firewalld zones, DoT, Ethernet, Hotspot, sysfs)',
    content: nmSdbusCRaw,
  },
  {
    path: 'src/theme_portal.c',
    language: 'C23 Source',
    summary: 'Live XDG Desktop Portal org.freedesktop.appearance reader over sd-bus with WayNet static fallback',
    content: themePortalCRaw,
  },
  {
    path: 'src/wg_wrapper.c',
    language: 'C23 Source',
    summary: 'Pure ISO C23 RFC 7748 Curve25519 keygen, full WireGuard .conf & atomic Fedora config writers, nftables/sysctl, and NM sd-bus activation',
    content: wgWrapperCRaw,
  },
  {
    path: 'src/tor_wrapper.c',
    language: 'C23 Source',
    summary: 'systemd sd-bus tor.service lifecycle, ControlPort 9051 cookie auth & NEWNYM, full torrc.d drop-in writer, bridges, and Onion Services',
    content: torWrapperCRaw,
  },
  {
    path: 'src/qr_wifi.c',
    language: 'C23 Source',
    summary: 'Wi-Fi & WireGuard peer .conf QR encoder uploaded directly to OpenGL GL_RGBA8 textures via libqrencode',
    content: qrWifiCRaw,
  },
  {
    path: 'src/ui_app.c',
    language: 'C23 Source',
    summary: 'Immediate-mode OpenGL GUI rendering Overview, Wi-Fi, Ethernet, Hotspot QR, Self-Hosted WireGuard + Tor, and Diagnostics',
    content: uiAppCRaw,
  },
  {
    path: 'README.md',
    language: 'Markdown',
    summary: 'Fedora 44/45 dnf5 dependencies (zero GTK/Qt/MATE), GNU Make & Meson build commands, exact file paths, and waynet-ctl recovery guide',
    content: readmeRaw,
  },
];

function writeAscii(buf: Uint8Array, offset: number, str: string, maxLen: number): void {
  const bytes = new TextEncoder().encode(str);
  const len = Math.min(bytes.length, maxLen);
  for (let i = 0; i < len; i++) {
    buf[offset + i] = bytes[i];
  }
}

function writeOctal(buf: Uint8Array, offset: number, value: number, width: number): void {
  const oct = value.toString(8).padStart(width - 1, '0');
  writeAscii(buf, offset, oct, width - 1);
  buf[offset + width - 1] = 0;
}

/**
 * Generates a standard POSIX USTAR .tar archive in memory containing the full
 * toolkit-free WayNet C23 + Wayland XDG-Shell + OpenGL 4.6 + sd-bus source tree.
 */
export function buildC23ProjectTar(): Blob {
  const encoder = new TextEncoder();
  const blocks: Uint8Array<ArrayBuffer>[] = [];
  const mtime = Math.floor(Date.now() / 1000);

  for (const file of NATIVE_C23_FILES) {
    const fullName = `waynet-c23-fedora/${file.path}`;
    const contentBytes = encoder.encode(file.content);
    const header = new Uint8Array(512);

    writeAscii(header, 0, fullName, 100);
    writeOctal(header, 100, file.executable ? 0o755 : 0o644, 8);
    writeOctal(header, 108, 0, 8);
    writeOctal(header, 116, 0, 8);
    writeOctal(header, 124, contentBytes.length, 12);
    writeOctal(header, 136, mtime, 12);

    for (let i = 148; i < 156; i++) header[i] = 32;

    header[156] = 48; // '0' regular file
    writeAscii(header, 257, 'ustar', 6);
    writeAscii(header, 263, '00', 2);
    writeAscii(header, 265, 'fedora', 32);
    writeAscii(header, 297, 'fedora', 32);

    let checksum = 0;
    for (let i = 0; i < 512; i++) checksum += header[i];
    const chkStr = checksum.toString(8).padStart(6, '0');
    writeAscii(header, 148, chkStr, 6);
    header[154] = 0;
    header[155] = 32;

    blocks.push(header);

    const paddedLen = Math.ceil(contentBytes.length / 512) * 512;
    const body = new Uint8Array(paddedLen);
    body.set(contentBytes);
    blocks.push(body);
  }

  blocks.push(new Uint8Array(1024));
  return new Blob(blocks, { type: 'application/x-tar' });
}

export function triggerC23TarDownload(): void {
  const blob = buildC23ProjectTar();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'waynet-c23-fedora45.tar';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
