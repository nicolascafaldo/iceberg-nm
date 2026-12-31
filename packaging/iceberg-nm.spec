Name:           iceberg-nm
Version:        1.0.0
Release:        1%{?dist}
Summary:        Toolkit-free C23 Wayland + XDG-Shell + OpenGL GUI Network Manager

License:        MIT
URL:            https://fedoraproject.org/wiki/Networking/iceberg-nm
Source0:        %{name}-%{version}.tar.xz

# Pure Wayland + XDG + EGL/OpenGL + sd-bus toolchain (zero GTK, Qt, or MATE)
BuildRequires:  gcc >= 15.0
BuildRequires:  meson >= 1.5.0
BuildRequires:  ninja-build
BuildRequires:  wayland-devel >= 1.23
BuildRequires:  wayland-protocols-devel >= 1.38
BuildRequires:  mesa-libEGL-devel
BuildRequires:  mesa-libGL-devel
BuildRequires:  libxkbcommon-devel >= 1.7
BuildRequires:  freetype-devel
BuildRequires:  systemd-devel >= 256
BuildRequires:  qrencode-devel >= 4.1
BuildRequires:  desktop-file-utils

# Runtime requirements: Fedora 44 (kernel >= 6.14.0) and Fedora 45 (kernel >= 7.3.1+)
Requires:       kernel-core >= 6.14.0
Requires:       NetworkManager >= 1.50
Requires:       NetworkManager-wifi >= 1.50
Requires:       firewalld
Requires:       wayland-libs-client >= 1.23
Requires:       wayland-libs-egl
Requires:       mesa-libEGL
Requires:       mesa-libGL
Requires:       libxkbcommon >= 1.7
Requires:       freetype
Requires:       systemd-libs >= 256
Requires:       qrencode-libs >= 4.1
Recommends:     wireguard-tools
Recommends:     tor
Recommends:     nftables

%description
iceberg-nm is a toolkit-free ISO C23 graphical network manager built directly on
Wayland (xdg-shell, xdg-decoration), EGL, OpenGL 4.6 Core, xkbcommon, FreeType2,
and systemd sd-bus talking directly to org.freedesktop.NetworkManager on
Fedora 44 and Fedora 45. It requires no GTK, Qt, MATE, or GLib and provides
full Windows Network & Internet and iOS Wi-Fi/Network feature parity, a full
WireGuard self-hosted VPN wrapper, Tor anonymity integration, and the iceberg-nm-ctl
headless recovery CLI.

%prep
%autosetup

%build
%meson
%meson_build

%install
%meson_install
install -dm755 %{buildroot}%{_sysconfdir}/iceberg-nm
install -dm700 %{buildroot}%{_sysconfdir}/wireguard
install -dm700 %{buildroot}%{_sysconfdir}/iceberg-nm/wireguard/peers
install -dm755 %{buildroot}%{_sysconfdir}/tor/torrc.d
install -dm755 %{buildroot}%{_sysconfdir}/nftables
install -dm755 %{buildroot}%{_sysconfdir}/sysctl.d
desktop-file-validate %{buildroot}%{_datadir}/applications/org.fedora.iceberg-nm.desktop

%files
%license LICENSE
%doc README.md
%{_bindir}/iceberg-nm
%{_bindir}/iceberg-nm-ctl
%{_datadir}/applications/org.fedora.iceberg-nm.desktop
%dir %{_sysconfdir}/iceberg-nm
%dir %attr(0700,root,root) %{_sysconfdir}/wireguard
%dir %attr(0700,root,root) %{_sysconfdir}/iceberg-nm/wireguard/peers
%dir %{_sysconfdir}/tor/torrc.d
%dir %{_sysconfdir}/nftables
%dir %{_sysconfdir}/sysctl.d

%changelog
* Wed Dec 30 2026 Fedora Networking Maintainers <networking@fedoraproject.org> - 1.0.0-1
- Rebuilt with pure Wayland xdg-shell + EGL/OpenGL 4.6 + sd-bus for Fedora 44/45 with full WireGuard, Tor, and iceberg-nm-ctl recovery CLI
