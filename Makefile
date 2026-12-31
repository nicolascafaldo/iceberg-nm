# iceberg-nm — Pure ISO C23 Wayland (xdg-shell) + OpenGL 4.6 + sd-bus Makefile
# Supports: make, sudo make, sudo make install, sudo make uninstall, make clean, make check-deps, make run

APP_NAME        := iceberg-nm
VERSION         := 1.0.0

ifeq ($(origin CC),default)
CC := gcc
endif
PKG_CONFIG      ?= pkg-config
WAYLAND_SCANNER ?= wayland-scanner
INSTALL         ?= install

PREFIX          ?= /usr/local
BINDIR          ?= $(PREFIX)/bin
DATADIR         ?= $(PREFIX)/share
DESTDIR         ?=

BUILD_DIR       := build
PROTO_DIR       := $(BUILD_DIR)/protocols
OBJ_DIR         := $(BUILD_DIR)/obj
DEPS_STAMP      := $(BUILD_DIR)/.deps-ok
TARGET          := $(BUILD_DIR)/$(APP_NAME)

PKGS := wayland-client wayland-egl wayland-protocols egl gl xkbcommon freetype2 libsystemd libqrencode

# Lazily evaluated so clean/uninstall/check-deps work without dev packages installed
PKG_CFLAGS       = $(shell $(PKG_CONFIG) --cflags $(PKGS) 2>/dev/null)
PKG_LIBS         = $(shell $(PKG_CONFIG) --libs $(PKGS) 2>/dev/null)
WL_PROTO_DIR     = $(shell $(PKG_CONFIG) --variable=pkgdatadir wayland-protocols 2>/dev/null)

XDG_SHELL_XML    = $(WL_PROTO_DIR)/stable/xdg-shell/xdg-shell.xml
XDG_DECO_XML     = $(WL_PROTO_DIR)/unstable/xdg-decoration/xdg-decoration-unstable-v1.xml

PROTO_HDRS := \
	$(PROTO_DIR)/xdg-shell-client-protocol.h \
	$(PROTO_DIR)/xdg-decoration-client-protocol.h

PROTO_SRCS := \
	$(PROTO_DIR)/xdg-shell-protocol.c \
	$(PROTO_DIR)/xdg-decoration-protocol.c

SRCS := \
	src/main.c \
	src/wayland_xdg.c \
	src/gl_renderer.c \
	src/nm_sdbus.c \
	src/theme_portal.c \
	src/wg_wrapper.c \
	src/tor_wrapper.c \
	src/qr_wifi.c \
	src/ui_app.c

OBJS := \
	$(patsubst src/%.c,$(OBJ_DIR)/%.o,$(SRCS)) \
	$(patsubst $(PROTO_DIR)/%.c,$(OBJ_DIR)/%.o,$(PROTO_SRCS))

DEPS := $(OBJS:.o=.d)

BASE_CFLAGS := \
	-std=c23 \
	-O2 \
	-fPIE \
	-Wall \
	-Wextra \
	-Wpedantic \
	-MMD \
	-MP \
	-D_GNU_SOURCE \
	-DGL_GLEXT_PROTOTYPES \
	-DICEBERG_NM_MIN_KERNEL_MAJOR=6 \
	-DICEBERG_NM_MIN_KERNEL_MINOR=14 \
	-DICEBERG_NM_MIN_KERNEL_PATCH=0 \
	-Iinclude \
	-I$(PROTO_DIR)

override CFLAGS := $(BASE_CFLAGS) $(CFLAGS)
override LDFLAGS := -pie $(LDFLAGS)

SYSCONFDIR      ?= /etc

define CHECK_DEPS_CMD
	@command -v $(CC) >/dev/null 2>&1 || { echo "Error: compiler '$(CC)' not found. Install gcc >= 15."; exit 1; }
	@command -v $(PKG_CONFIG) >/dev/null 2>&1 || { echo "Error: pkg-config not found. Run: sudo dnf5 install pkgconf-pkg-config"; exit 1; }
	@command -v $(WAYLAND_SCANNER) >/dev/null 2>&1 || { echo "Error: wayland-scanner not found. Run: sudo dnf5 install wayland-devel"; exit 1; }
	@if ! $(PKG_CONFIG) --exists $(PKGS); then \
		echo "Error: missing Fedora 44/45 development packages for iceberg-nm."; \
		echo "Install them with:"; \
		echo "  sudo dnf5 install gcc make pkgconf-pkg-config wayland-devel wayland-protocols-devel mesa-libEGL-devel mesa-libGL-devel libxkbcommon-devel freetype-devel systemd-devel qrencode-devel wireguard-tools tor nftables"; \
		exit 1; \
	fi
	@if [ ! -f "$(XDG_SHELL_XML)" ] || [ ! -f "$(XDG_DECO_XML)" ]; then \
		echo "Error: wayland-protocols XML definitions not found under '$(WL_PROTO_DIR)'."; \
		echo "Run: sudo dnf5 install wayland-protocols-devel"; \
		exit 1; \
	fi
	@echo "int main(void){return 0;}" | $(CC) -std=c23 -x c - -o /dev/null 2>/dev/null || { \
		echo "Error: $(CC) does not support ISO C23 (-std=c23). Fedora 44/45 ship GCC 15+."; \
		exit 1; \
	}
endef

.PHONY: all check-deps install uninstall install-cockpit uninstall-cockpit clean distclean run rpm

all: $(TARGET)

check-deps:
	$(CHECK_DEPS_CMD)
	@echo "All C23, Wayland, OpenGL, and sd-bus build dependencies are satisfied."

$(BUILD_DIR) $(PROTO_DIR) $(OBJ_DIR):
	@mkdir -p $@

$(DEPS_STAMP): | $(BUILD_DIR)
	$(CHECK_DEPS_CMD)
	@touch $@

$(PROTO_DIR)/xdg-shell-client-protocol.h: | $(PROTO_DIR) $(DEPS_STAMP)
	$(WAYLAND_SCANNER) client-header "$(XDG_SHELL_XML)" "$@"

$(PROTO_DIR)/xdg-shell-protocol.c: | $(PROTO_DIR) $(DEPS_STAMP)
	$(WAYLAND_SCANNER) private-code "$(XDG_SHELL_XML)" "$@"

$(PROTO_DIR)/xdg-decoration-client-protocol.h: | $(PROTO_DIR) $(DEPS_STAMP)
	$(WAYLAND_SCANNER) client-header "$(XDG_DECO_XML)" "$@"

$(PROTO_DIR)/xdg-decoration-protocol.c: | $(PROTO_DIR) $(DEPS_STAMP)
	$(WAYLAND_SCANNER) private-code "$(XDG_DECO_XML)" "$@"

$(OBJ_DIR)/%.o: src/%.c $(PROTO_HDRS) | $(OBJ_DIR) $(DEPS_STAMP)
	$(CC) $(CFLAGS) $(PKG_CFLAGS) -c $< -o $@

$(OBJ_DIR)/%.o: $(PROTO_DIR)/%.c $(PROTO_HDRS) | $(OBJ_DIR) $(DEPS_STAMP)
	$(CC) -std=c23 -O2 -fPIE -I$(PROTO_DIR) $(PKG_CFLAGS) -c $< -o $@

$(TARGET): $(OBJS)
	$(CC) $(LDFLAGS) $(OBJS) $(PKG_LIBS) -lm -o $@
	@echo "Built $(TARGET) successfully (C23 + Wayland xdg-shell + OpenGL 4.6 + sd-bus)."

install: all
	$(INSTALL) -Dm755 "$(TARGET)" "$(DESTDIR)$(BINDIR)/$(APP_NAME)"
	$(INSTALL) -Dm755 "scripts/iceberg-nm-ctl" "$(DESTDIR)$(BINDIR)/iceberg-nm-ctl"
	$(INSTALL) -Dm644 "packaging/org.fedora.iceberg-nm.desktop" "$(DESTDIR)$(DATADIR)/applications/org.fedora.iceberg-nm.desktop"
	$(INSTALL) -dm755 "$(DESTDIR)$(SYSCONFDIR)/iceberg-nm"
	$(INSTALL) -dm700 "$(DESTDIR)$(SYSCONFDIR)/wireguard"
	$(INSTALL) -dm700 "$(DESTDIR)$(SYSCONFDIR)/iceberg-nm/wireguard/peers"
	$(INSTALL) -dm755 "$(DESTDIR)$(SYSCONFDIR)/tor/torrc.d"
	$(INSTALL) -dm755 "$(DESTDIR)$(SYSCONFDIR)/nftables"
	$(INSTALL) -dm755 "$(DESTDIR)$(SYSCONFDIR)/sysctl.d"
	@if [ -z "$(DESTDIR)" ] && [ -f "$(SYSCONFDIR)/tor/torrc" ]; then \
		sed -i -E 's|^([[:space:]]*%include[[:space:]]+/etc/tor/torrc\.d)/\*\.conf[[:space:]]*$$|\1/|' "$(SYSCONFDIR)/tor/torrc"; \
		if ! grep -Eq '^[[:space:]]*%include[[:space:]]+/etc/tor/torrc\.d/?([[:space:]]|$$)' "$(SYSCONFDIR)/tor/torrc"; then \
			printf '\n# Added by iceberg-nm installer for Fedora 44/45 Tor drop-in configs\n%%include /etc/tor/torrc.d/\n' >> "$(SYSCONFDIR)/tor/torrc"; \
		fi; \
	fi
	@if [ -z "$(DESTDIR)" ] && command -v update-desktop-database >/dev/null 2>&1; then \
		update-desktop-database -q "$(DATADIR)/applications" || true; \
	fi
	@echo ""
	@echo "========================================================================="
	@echo " iceberg-nm $(VERSION) Installed Successfully (Fedora 44 / Fedora 45)"
	@echo "========================================================================="
	@echo " Installed Files:"
	@echo "   GUI Binary          : $(DESTDIR)$(BINDIR)/$(APP_NAME)"
	@echo "   Recovery CLI        : $(DESTDIR)$(BINDIR)/iceberg-nm-ctl"
	@echo "   Desktop Launcher    : $(DESTDIR)$(DATADIR)/applications/org.fedora.iceberg-nm.desktop"
	@echo ""
	@echo " Prepared System Directories & Runtime Config Locations:"
	@echo "   iceberg-nm Config Root  : $(DESTDIR)$(SYSCONFDIR)/iceberg-nm"
	@echo "   WireGuard Configs   : $(DESTDIR)$(SYSCONFDIR)/wireguard/<iface>.conf (mode 0600)"
	@echo "   WireGuard Peer Conf : $(DESTDIR)$(SYSCONFDIR)/iceberg-nm/wireguard/peers/<peer>.conf (mode 0600)"
	@echo "   NetworkManager Keys : /etc/NetworkManager/system-connections/<iface>.nmconnection"
	@echo "   Tor Drop-in Config  : $(DESTDIR)$(SYSCONFDIR)/tor/torrc.d/99-iceberg-nm.conf"
	@echo "   Tor Main Config     : $(DESTDIR)$(SYSCONFDIR)/tor/torrc (includes /etc/tor/torrc.d/)"
	@echo "   nftables NAT / KS   : $(DESTDIR)$(SYSCONFDIR)/nftables/iceberg-nm-wg-tor.nft"
	@echo "   sysctl Forwarding   : $(DESTDIR)$(SYSCONFDIR)/sysctl.d/99-iceberg-nm-forwarding.conf"
	@echo ""
	@echo " Headless CLI Access & Recovery (if the GUI is ever unresponsive):"
	@echo "   Show all file paths : iceberg-nm-ctl paths"
	@echo "   Live tunnel status  : sudo iceberg-nm-ctl status"
	@echo "   Toggle WireGuard    : sudo iceberg-nm-ctl wg-up wg0  |  sudo iceberg-nm-ctl wg-down wg0"
	@echo "   Toggle Tor / NEWNYM : sudo iceberg-nm-ctl tor-start  |  sudo iceberg-nm-ctl tor-newnym"
	@echo "   Clear kill-switch   : sudo iceberg-nm-ctl flush-firewall"
	@echo "   Emergency reset     : sudo iceberg-nm-ctl emergency-restore"
	@echo "   Manual NM / nft CLI : sudo nmcli connection show  |  sudo nft list table inet iceberg_nm_wg"
	@echo "========================================================================="
	@echo ""

uninstall:
	rm -f "$(DESTDIR)$(BINDIR)/$(APP_NAME)"
	rm -f "$(DESTDIR)$(BINDIR)/iceberg-nm-ctl"
	rm -f "$(DESTDIR)$(DATADIR)/applications/org.fedora.iceberg-nm.desktop"
	@if [ -z "$(DESTDIR)" ] && command -v update-desktop-database >/dev/null 2>&1; then \
		update-desktop-database -q "$(DATADIR)/applications" || true; \
	fi
	@echo "Uninstalled $(APP_NAME) and iceberg-nm-ctl from $(DESTDIR)$(PREFIX)."
	@echo "User configuration files were preserved at:"
	@echo "  $(DESTDIR)$(SYSCONFDIR)/wireguard/"
	@echo "  $(DESTDIR)$(SYSCONFDIR)/iceberg-nm/"
	@echo "  $(DESTDIR)$(SYSCONFDIR)/tor/torrc.d/99-iceberg-nm.conf"
	@echo "  $(DESTDIR)$(SYSCONFDIR)/nftables/iceberg-nm-wg-tor.nft"
	@echo "  $(DESTDIR)$(SYSCONFDIR)/sysctl.d/99-iceberg-nm-forwarding.conf"

COCKPIT_DIR     ?= /usr/share/cockpit/iceberg_nm

install-cockpit:
	$(INSTALL) -dm755 "$(DESTDIR)$(COCKPIT_DIR)"
	$(INSTALL) -Dm644 "cockpit-plugin/manifest.json" "$(DESTDIR)$(COCKPIT_DIR)/manifest.json"
	$(INSTALL) -Dm644 "cockpit-plugin/index.html" "$(DESTDIR)$(COCKPIT_DIR)/index.html"
	$(INSTALL) -Dm644 "cockpit-plugin/iceberg-nm.css" "$(DESTDIR)$(COCKPIT_DIR)/iceberg-nm.css"
	$(INSTALL) -Dm644 "cockpit-plugin/iceberg-nm.js" "$(DESTDIR)$(COCKPIT_DIR)/iceberg-nm.js"
	$(INSTALL) -Dm755 "scripts/iceberg-nm-ctl" "$(DESTDIR)$(BINDIR)/iceberg-nm-ctl"
	@echo ""
	@echo "========================================================================="
	@echo " iceberg-nm Cockpit Plugin Installed Successfully (Fedora Server)"
	@echo "========================================================================="
	@echo "   Plugin Path  : $(DESTDIR)$(COCKPIT_DIR)"
	@echo "   Recovery CLI : $(DESTDIR)$(BINDIR)/iceberg-nm-ctl"
	@echo "   Open Cockpit : https://<server-ip>:9090 -> iceberg-nm"
	@echo "========================================================================="
	@echo ""

uninstall-cockpit:
	rm -rf "$(DESTDIR)$(COCKPIT_DIR)"
	@echo "Uninstalled iceberg-nm Cockpit plugin from $(DESTDIR)$(COCKPIT_DIR)."

run: all
	./$(TARGET)

clean:
	rm -rf "$(BUILD_DIR)"

distclean: clean

rpm:
	mkdir -p ~/rpmbuild/SOURCES
	tar --transform "s,^,$(APP_NAME)-$(VERSION)/," -cJf ~/rpmbuild/SOURCES/$(APP_NAME)-$(VERSION).tar.xz \
		Makefile meson.build README.md include src scripts packaging cockpit-plugin
	rpmbuild -ba packaging/iceberg-nm.spec

-include $(DEPS)
