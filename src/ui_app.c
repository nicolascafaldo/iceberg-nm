#include "iceberg_nm_app.h"

#include <fcntl.h>
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/wait.h>
#include <unistd.h>

static bool is_valid_iface(const char *s) {
    if (s == nullptr || s[0] == '\0') {
        return false;
    }
    size_t n = strlen(s);
    if (n > 15U) {
        return false;
    }
    for (size_t i = 0U; i < n; ++i) {
        unsigned char c = (unsigned char)s[i];
        bool ok = (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') ||
                  (c >= '0' && c <= '9') || c == '_' || c == '-' || c == '.';
        if (!ok) {
            return false;
        }
    }
    return true;
}

static bool sudo_run_argv_err(const char *password, char *const argv[], char *err_out, size_t err_cap) {
    if (err_out != nullptr && err_cap > 0U) {
        err_out[0] = '\0';
    }
    int pw_pipe[2] = {-1, -1};
    int err_pipe[2] = {-1, -1};
    if (pipe(pw_pipe) != 0) {
        return false;
    }
    if (pipe(err_pipe) != 0) {
        close(pw_pipe[0]);
        close(pw_pipe[1]);
        return false;
    }

    pid_t pid = fork();
    if (pid < 0) {
        close(pw_pipe[0]);
        close(pw_pipe[1]);
        close(err_pipe[0]);
        close(err_pipe[1]);
        return false;
    }
    if (pid == 0) {
        (void)dup2(pw_pipe[0], STDIN_FILENO);
        (void)dup2(err_pipe[1], STDERR_FILENO);
        close(pw_pipe[0]);
        close(pw_pipe[1]);
        close(err_pipe[0]);
        close(err_pipe[1]);
        int devnull = open("/dev/null", O_WRONLY);
        if (devnull >= 0) {
            (void)dup2(devnull, STDOUT_FILENO);
            close(devnull);
        }
        execvp("sudo", argv);
        _exit(127);
    }

    close(pw_pipe[0]);
    close(err_pipe[1]);
    if (password != nullptr && password[0] != '\0') {
        size_t len = strlen(password);
        ssize_t w1 = write(pw_pipe[1], password, len);
        ssize_t w2 = write(pw_pipe[1], "\n", 1U);
        (void)w1;
        (void)w2;
    }
    close(pw_pipe[1]);

    char raw_err[1024] = {0};
    size_t total = 0U;
    while (total + 1U < sizeof(raw_err)) {
        ssize_t n = read(err_pipe[0], raw_err + total, sizeof(raw_err) - 1U - total);
        if (n <= 0) {
            break;
        }
        total += (size_t)n;
    }
    close(err_pipe[0]);

    if (err_out != nullptr && err_cap > 0U && total > 0U) {
        /* Prefer the last [warn] line (Tor puts the real reason there) else the last non-empty line */
        char *last = raw_err;
        char *last_warn = nullptr;
        char *line_start = raw_err;
        for (char *p = raw_err; ; ++p) {
            if (*p == '\r' || *p == '\n' || *p == '\0') {
                bool end = (*p == '\0');
                *p = '\0';
                if (line_start[0] != '\0') {
                    last = line_start;
                    if (strstr(line_start, "[warn]") != nullptr) {
                        last_warn = line_start;
                    }
                }
                if (end) {
                    break;
                }
                line_start = p + 1;
            }
        }
        snprintf(err_out, err_cap, "%s", last_warn != nullptr ? last_warn : last);
    }

    int status = 0;
    while (waitpid(pid, &status, 0) < 0) {
        /* retry if interrupted */
    }
    return WIFEXITED(status) && WEXITSTATUS(status) == 0;
}

static bool sudo_run_argv(const char *password, char *const argv[]) {
    return sudo_run_argv_err(password, argv, nullptr, 0U);
}

static bool sudo_has_privileges(void) {
    if (geteuid() == 0U) {
        return true;
    }
    char *argv[] = {"sudo", "-n", "true", nullptr};
    return sudo_run_argv(nullptr, argv);
}

static bool write_secure_temp(char tmpl[64], const char *data, size_t len) {
    int fd = mkstemp(tmpl);
    if (fd < 0) {
        return false;
    }
    size_t written = 0U;
    while (written < len) {
        ssize_t n = write(fd, data + written, len - written);
        if (n <= 0) {
            close(fd);
            unlink(tmpl);
            return false;
        }
        written += (size_t)n;
    }
    close(fd);
    return true;
}

static bool sudo_install_wg_configs(const iceberg_nm_wg_tunnel_t *srv, const iceberg_nm_tor_ctx_t *tor) {
    if (srv == nullptr || !is_valid_iface(srv->iface)) {
        return false;
    }
    if (geteuid() == 0U) {
        return iceberg_nm_wg_write_system_configs(srv, tor);
    }

    char wg_buf[8192] = {0};
    size_t wg_len = iceberg_nm_wg_export_server_conf(srv, wg_buf, sizeof(wg_buf));
    if (wg_len == 0U) {
        return false;
    }

    static const char sysctl_body[] =
        "# Managed by iceberg-nm (Fedora 44/45 WireGuard gateway)\n"
        "net.ipv4.ip_forward = 1\n"
        "net.ipv6.conf.all.forwarding = 1\n"
        "net.ipv4.conf.all.src_valid_mark = 1\n";

    char nft_buf[4096] = {0};
    const char *upstream = srv->upstream_iface[0] != '\0' ? srv->upstream_iface : "enp4s0";
    int nft_n = snprintf(
        nft_buf,
        sizeof(nft_buf),
        "#!/usr/sbin/nft -f\n"
        "# Managed by iceberg-nm (Fedora 44/45 WireGuard + Tor nftables rules)\n"
        "table inet iceberg_nm_wg\n"
        "delete table inet iceberg_nm_wg\n"
        "table inet iceberg_nm_wg {\n"
        "  chain postrouting {\n"
        "    type nat hook postrouting priority srcnat; policy accept;\n"
        "%s%s%s"
        "  }\n"
        "  chain prerouting {\n"
        "    type nat hook prerouting priority dstnat; policy accept;\n"
        "  }\n"
        "  chain output {\n"
        "    type filter hook output priority filter; policy accept;\n"
        "  }\n"
        "}\n",
        srv->enable_nat_masquerade ? "    oifname \"" : "",
        srv->enable_nat_masquerade ? upstream : "",
        srv->enable_nat_masquerade ? "\" masquerade\n" : ""
    );
    if (nft_n <= 0 || (size_t)nft_n >= sizeof(nft_buf)) {
        return false;
    }

    char tmp_wg[64]     = "/tmp/iceberg-nm-wg-XXXXXX";
    char tmp_sysctl[64] = "/tmp/iceberg-nm-sys-XXXXXX";
    char tmp_nft[64]    = "/tmp/iceberg-nm-nft-XXXXXX";
    if (!write_secure_temp(tmp_wg, wg_buf, wg_len)) {
        return false;
    }
    if (!write_secure_temp(tmp_sysctl, sysctl_body, sizeof(sysctl_body) - 1U)) {
        unlink(tmp_wg);
        return false;
    }
    if (!write_secure_temp(tmp_nft, nft_buf, (size_t)nft_n)) {
        unlink(tmp_wg);
        unlink(tmp_sysctl);
        return false;
    }

    char wg_dest[128] = {0};
    snprintf(wg_dest, sizeof(wg_dest), "/etc/wireguard/%s.conf", srv->iface);

    static const char install_script[] =
        "set -e; "
        "install -dm700 /etc/wireguard /etc/iceberg-nm/wireguard/peers; "
        "install -dm755 /etc/nftables /etc/sysctl.d; "
        "install -m 0600 \"$1\" \"$2\"; "
        "install -m 0644 \"$3\" /etc/sysctl.d/99-iceberg-nm-forwarding.conf; "
        "install -m 0644 \"$4\" /etc/nftables/iceberg-nm-wg-tor.nft; "
        "sysctl -q -p /etc/sysctl.d/99-iceberg-nm-forwarding.conf || true";

    char *argv[] = {
        "sudo", "-n", "sh", "-c", (char *)install_script, "_",
        tmp_wg, wg_dest, tmp_sysctl, tmp_nft, nullptr
    };
    bool ok = sudo_run_argv(nullptr, argv);

    unlink(tmp_wg);
    unlink(tmp_sysctl);
    unlink(tmp_nft);
    return ok;
}

static bool sudo_install_tor_config(const iceberg_nm_tor_ctx_t *tor, char *err_out, size_t err_cap) {
    if (tor == nullptr) {
        return false;
    }

    char torrc_buf[8192] = {0};
    size_t len = iceberg_nm_tor_format_torrc(tor, torrc_buf, sizeof(torrc_buf));
    if (len == 0U) {
        return false;
    }

    char tmp_tor[64] = "/tmp/iceberg-nm-tor-XXXXXX";
    if (!write_secure_temp(tmp_tor, torrc_buf, len)) {
        return false;
    }

    char dns_port_s[16] = {0};
    char trans_port_s[16] = {0};
    char socks_port_s[16] = {0};
    snprintf(dns_port_s, sizeof(dns_port_s), "%u", (unsigned)(tor->dns_port > 0U ? tor->dns_port : 9053U));
    snprintf(trans_port_s, sizeof(trans_port_s), "%u", (unsigned)(tor->trans_port > 0U ? tor->trans_port : 9040U));
    snprintf(socks_port_s, sizeof(socks_port_s), "%u", (unsigned)(tor->socks_port > 0U ? tor->socks_port : 9050U));

    /*
     * Fedora-specific Tor setup:
     * 1. Install drop-in into /etc/tor/torrc.d/ and use directory %include (no *.conf glob).
     * 2. Ensure toranon owns /var/lib/tor and /run/tor (fixes Fedora Bugzilla #2252618).
     * 3. Allow custom DNSPort/TransPort/SocksPort in SELinux tor_port_t if semanage exists.
     * 4. Restore SELinux file contexts and verify config with Fedora's defaults-torrc.
     */
    char need_unreserved[4] = {0};
    snprintf(
        need_unreserved,
        sizeof(need_unreserved),
        "%d",
        (tor->dns_over_tor || tor->mode == ICEBERG_NM_TOR_TRANSPARENT || tor->socks_port != 9050U) ? 1 : 0
    );

    static const char install_script[] =
        "set -e; "
        "install -dm755 /etc/tor /etc/tor/torrc.d; "
        "install -m 0644 \"$1\" /etc/tor/torrc.d/99-iceberg-nm.conf; "
        "if [ -f /etc/tor/torrc ]; then "
        "  chmod 0644 /etc/tor/torrc || true; "
        "  sed -i -E 's|^([[:space:]]*%include[[:space:]]+/etc/tor/torrc\\.d)/\\*\\.conf[[:space:]]*$|\\1/|' /etc/tor/torrc; "
        "  if ! grep -Eq '^[[:space:]]*%include[[:space:]]+/etc/tor/torrc\\.d/?([[:space:]]|$)' /etc/tor/torrc; then "
        "    printf '\\n%%include /etc/tor/torrc.d/\\n' >> /etc/tor/torrc; "
        "  fi; "
        "else "
        "  printf '# Managed by iceberg-nm\\n%%include /etc/tor/torrc.d/\\n' > /etc/tor/torrc; "
        "  chmod 0644 /etc/tor/torrc; "
        "fi; "
        "if id -u toranon >/dev/null 2>&1; then "
        "  install -d -m 0750 -o toranon -g toranon /run/tor /var/lib/tor; "
        "  chown -R toranon:toranon /var/lib/tor /run/tor 2>/dev/null || true; "
        "fi; "
        "if [ \"$5\" = \"1\" ] && command -v setsebool >/dev/null 2>&1; then "
        "  setsebool -P tor_bind_all_unreserved_ports 1 2>/dev/null || true; "
        "fi; "
        "restorecon -RF /etc/tor /var/lib/tor /run/tor 2>/dev/null || true; "
        "VERIFY_CMD='/usr/bin/tor --runasdaemon 0 -f /etc/tor/torrc --verify-config'; "
        "if [ -f /usr/share/tor/defaults-torrc ]; then "
        "  VERIFY_CMD='/usr/bin/tor --runasdaemon 0 --defaults-torrc /usr/share/tor/defaults-torrc -f /etc/tor/torrc --verify-config'; "
        "fi; "
        "if ! $VERIFY_CMD >/dev/null 2>&1; then "
        "  if [ -f /etc/tor/torrc ] && [ ! -f /etc/tor/torrc.iceberg-nm.bak ]; then "
        "    cp -a /etc/tor/torrc /etc/tor/torrc.iceberg-nm.bak; "
        "  fi; "
        "  printf '# Previous torrc backed up to /etc/tor/torrc.iceberg-nm.bak\\n%%include /etc/tor/torrc.d/\\n' > /etc/tor/torrc; "
        "  chmod 0644 /etc/tor/torrc; "
        "  restorecon -F /etc/tor/torrc 2>/dev/null || true; "
        "  $VERIFY_CMD >&2; "
        "fi";

    char *argv[] = {
        "sudo", "-n", "sh", "-c", (char *)install_script, "_",
        tmp_tor, dns_port_s, trans_port_s, socks_port_s, need_unreserved, nullptr
    };
    bool ok = sudo_run_argv_err(nullptr, argv, err_out, err_cap);
    unlink(tmp_tor);
    return ok;
}

static bool execute_privileged_action(
    iceberg_nm_ui_state_t *ui,
    iceberg_nm_nm_ctx_t *nm,
    const char *password
) {
    (void)nm;
    if (geteuid() != 0U && password != nullptr && password[0] != '\0') {
        char *val_argv[] = {"sudo", "-S", "-p", "", "-v", nullptr};
        if (!sudo_run_argv(password, val_argv)) {
            snprintf(ui->sudo_error, sizeof(ui->sudo_error), "Authentication failed. Check your sudo password and try again.");
            return false;
        }
    }

    iceberg_nm_wg_tunnel_t *srv = &ui->privacy.self_hosted_server;
    iceberg_nm_tor_ctx_t *tor = &ui->privacy.tor;
    char cmd_err[128] = {0};

    switch (ui->sudo_action) {
        case ICEBERG_NM_SUDO_WG_WRITE: {
            if (sudo_install_wg_configs(srv, tor)) {
                snprintf(ui->status_toast, sizeof(ui->status_toast), "Wrote /etc/wireguard/%s.conf, nftables, and sysctl.", srv->iface);
            } else {
                snprintf(ui->status_toast, sizeof(ui->status_toast), "Failed to install WireGuard configs.");
            }
            break;
        }
        case ICEBERG_NM_SUDO_WG_START: {
            if (!is_valid_iface(srv->iface)) {
                snprintf(ui->status_toast, sizeof(ui->status_toast), "Invalid WireGuard interface name.");
                break;
            }
            (void)sudo_install_wg_configs(srv, tor);
            char wg_path[128] = {0};
            snprintf(wg_path, sizeof(wg_path), "/etc/wireguard/%s.conf", srv->iface);
            char *argv[] = {"sudo", "-n", "wg-quick", "up", wg_path, nullptr};
            if (sudo_run_argv_err(nullptr, argv, cmd_err, sizeof(cmd_err))) {
                srv->active = true;
                snprintf(ui->status_toast, sizeof(ui->status_toast), "WireGuard server '%s' started with sudo.", srv->iface);
            } else if (cmd_err[0] != '\0') {
                snprintf(ui->status_toast, sizeof(ui->status_toast), "wg-quick error: %.130s", cmd_err);
            } else {
                snprintf(ui->status_toast, sizeof(ui->status_toast), "Failed to bring up '%s' (check: sudo wg-quick up %s).", srv->iface, srv->iface);
            }
            break;
        }
        case ICEBERG_NM_SUDO_WG_STOP: {
            if (!is_valid_iface(srv->iface)) {
                break;
            }
            char wg_path[128] = {0};
            snprintf(wg_path, sizeof(wg_path), "/etc/wireguard/%s.conf", srv->iface);
            char *argv[] = {"sudo", "-n", "wg-quick", "down", wg_path, nullptr};
            (void)sudo_run_argv(nullptr, argv);
            srv->active = false;
            snprintf(ui->status_toast, sizeof(ui->status_toast), "WireGuard server '%s' stopped.", srv->iface);
            break;
        }
        case ICEBERG_NM_SUDO_TOR_WRITE: {
            if (sudo_install_tor_config(tor, cmd_err, sizeof(cmd_err))) {
                snprintf(ui->status_toast, sizeof(ui->status_toast), "Wrote & verified /etc/tor/torrc.d/99-iceberg-nm.conf.");
            } else if (cmd_err[0] != '\0') {
                snprintf(ui->status_toast, sizeof(ui->status_toast), "Tor config error: %.130s", cmd_err);
            } else {
                snprintf(ui->status_toast, sizeof(ui->status_toast), "Failed to write/verify /etc/tor/torrc.d/99-iceberg-nm.conf.");
            }
            break;
        }
        case ICEBERG_NM_SUDO_TOR_START: {
            if (!sudo_install_tor_config(tor, cmd_err, sizeof(cmd_err))) {
                if (cmd_err[0] != '\0') {
                    snprintf(ui->status_toast, sizeof(ui->status_toast), "Tor verify failed: %.130s", cmd_err);
                } else {
                    snprintf(ui->status_toast, sizeof(ui->status_toast), "Tor config verification failed (check: sudo tor --verify-config).");
                }
                break;
            }
            static const char start_script[] =
                "systemctl reset-failed tor.service 2>/dev/null || true; "
                "if ! systemctl restart tor.service 2>/dev/null; then "
                "  journalctl -u tor.service -n 15 --no-pager -o cat >&2; "
                "  exit 1; "
                "fi";
            char *argv[] = {"sudo", "-n", "sh", "-c", (char *)start_script, nullptr};
            if (sudo_run_argv_err(nullptr, argv, cmd_err, sizeof(cmd_err))) {
                tor->enabled = true;
                snprintf(ui->status_toast, sizeof(ui->status_toast), "Started tor.service (SOCKS5 127.0.0.1:%u).", (unsigned)tor->socks_port);
            } else if (cmd_err[0] != '\0') {
                snprintf(ui->status_toast, sizeof(ui->status_toast), "tor.service: %.135s", cmd_err);
            } else {
                snprintf(ui->status_toast, sizeof(ui->status_toast), "tor.service failed (run: journalctl -u tor -n 20).");
            }
            break;
        }
        case ICEBERG_NM_SUDO_TOR_STOP: {
            char *argv[] = {"sudo", "-n", "systemctl", "stop", "tor.service", nullptr};
            (void)sudo_run_argv(nullptr, argv);
            tor->enabled = false;
            tor->bootstrap_percent = 0U;
            snprintf(ui->status_toast, sizeof(ui->status_toast), "Stopped tor.service.");
            break;
        }
        case ICEBERG_NM_SUDO_NONE:
        default:
            break;
    }

    ui->sudo_action = ICEBERG_NM_SUDO_NONE;
    ui->sudo_modal_open = false;
    ui->sudo_error[0] = '\0';
    return true;
}

static void request_privileged_action(
    iceberg_nm_ui_state_t *ui,
    iceberg_nm_nm_ctx_t *nm,
    enum iceberg_nm_sudo_action action,
    const char *desc
) {
    ui->sudo_action = action;
    ui->sudo_error[0] = '\0';
    snprintf(ui->sudo_prompt_desc, sizeof(ui->sudo_prompt_desc), "%s", desc != nullptr ? desc : "Administrator privileges required.");

    if (sudo_has_privileges()) {
        (void)execute_privileged_action(ui, nm, nullptr);
        return;
    }

    explicit_bzero(ui->sudo_password, sizeof(ui->sudo_password));
    ui->sudo_modal_open = true;
    ui->focused_field = 900;
}

static const char *detect_active_upstream(const iceberg_nm_nm_ctx_t *nm) {
    if (nm == nullptr) {
        return "enp4s0";
    }
    for (size_t i = 0U; i < nm->eth_count; ++i) {
        if (nm->ethernet_adapters[i].is_active && nm->ethernet_adapters[i].iface[0] != '\0') {
            return nm->ethernet_adapters[i].iface;
        }
    }
    for (size_t i = 0U; i < nm->wifi_count; ++i) {
        if (nm->wifi_networks[i].is_active && nm->wifi_networks[i].iface[0] != '\0') {
            return nm->wifi_networks[i].iface;
        }
    }
    if (nm->eth_count > 0U && nm->ethernet_adapters[0].iface[0] != '\0') {
        return nm->ethernet_adapters[0].iface;
    }
    if (nm->wifi_count > 0U && nm->wifi_networks[0].iface[0] != '\0') {
        return nm->wifi_networks[0].iface;
    }
    return "enp4s0";
}

static void sync_privacy_text_buffers(iceberg_nm_ui_state_t *ui) {
    snprintf(ui->wg_port_buf, sizeof(ui->wg_port_buf), "%u", (unsigned)ui->privacy.self_hosted_server.listen_port);
    snprintf(ui->tor_socks_buf, sizeof(ui->tor_socks_buf), "%u", (unsigned)ui->privacy.tor.socks_port);
    snprintf(ui->tor_dns_buf, sizeof(ui->tor_dns_buf), "%u", (unsigned)ui->privacy.tor.dns_port);
}

static uint16_t parse_port_u16(const char *s, uint16_t fallback) {
    if (s == nullptr || s[0] == '\0') {
        return fallback;
    }
    unsigned long v = strtoul(s, nullptr, 10);
    if (v == 0UL || v > 65535UL) {
        return fallback;
    }
    return (uint16_t)v;
}

void iceberg_nm_ui_init(iceberg_nm_ui_state_t *ui, const iceberg_nm_nm_ctx_t *nm) {
    *ui = (iceberg_nm_ui_state_t){0};
    ui->active_tab = ICEBERG_NM_TAB_OVERVIEW;
    ui->selected_wifi_idx = -1;

    const char *upstream = detect_active_upstream(nm);
    iceberg_nm_wg_init_default_server(&ui->privacy.self_hosted_server, upstream);
    iceberg_nm_tor_init(&ui->privacy.tor);
    sync_privacy_text_buffers(ui);
    snprintf(
        ui->status_toast, sizeof(ui->status_toast),
        "Defaults pre-filled. Fill in Public Endpoint for remote WireGuard peers, or toggle Tor directly."
    );

    iceberg_nm_wg_keypair_t first_peer_keys = {0};
    if (iceberg_nm_wg_server_add_peer(&ui->privacy.self_hosted_server, "Phone Client", true, &first_peer_keys)) {
        char peer_conf[1024] = {0};
        if (iceberg_nm_wg_export_peer_conf(
                &ui->privacy.self_hosted_server,
                0U,
                first_peer_keys.private_key,
                peer_conf,
                sizeof(peer_conf)
            ) > 0U) {
            ui->wg_peer_qr_tex = iceberg_nm_qr_create_raw_gl_texture(peer_conf, 4);
        }
        memset(&first_peer_keys, 0, sizeof(first_peer_keys));
    }

    if (nm != nullptr) {
        ui->hotspot_qr_tex = iceberg_nm_qr_create_gl_texture(
            nm->hotspot.ssid,
            nm->hotspot.passphrase,
            ICEBERG_NM_SEC_WPA3_SAE,
            false,
            5
        );
    }
}

void iceberg_nm_ui_shutdown(iceberg_nm_ui_state_t *ui) {
    if (ui == nullptr) {
        return;
    }
    explicit_bzero(ui->sudo_password, sizeof(ui->sudo_password));
    if (ui->hotspot_qr_tex != 0U) {
        glDeleteTextures(1, &ui->hotspot_qr_tex);
        ui->hotspot_qr_tex = 0U;
    }
    if (ui->wg_peer_qr_tex != 0U) {
        glDeleteTextures(1, &ui->wg_peer_qr_tex);
        ui->wg_peer_qr_tex = 0U;
    }
}

void iceberg_nm_ui_sample_telemetry(iceberg_nm_ui_state_t *ui, const iceberg_nm_nm_ctx_t *nm) {
    if (ui == nullptr || nm == nullptr) {
        return;
    }
    if (ui->privacy.tor.enabled) {
        (void)iceberg_nm_tor_poll_bootstrap(&ui->privacy.tor);
    }

    const char *iface = detect_active_upstream(nm);
    if (iface == nullptr || iface[0] == '\0') {
        iface = "lo";
    }

    iceberg_nm_throughput_sample_t curr = {0};
    if (!iceberg_nm_read_iface_throughput(iface, &ui->prev_sample, &curr)) {
        return;
    }
    ui->prev_sample = curr;

    memmove(&ui->rx_history[0], &ui->rx_history[1], (ICEBERG_NM_GRAPH_SAMPLES - 1U) * sizeof(float));
    memmove(&ui->tx_history[0], &ui->tx_history[1], (ICEBERG_NM_GRAPH_SAMPLES - 1U) * sizeof(float));
    ui->rx_history[ICEBERG_NM_GRAPH_SAMPLES - 1U] = (float)curr.rx_mbps;
    ui->tx_history[ICEBERG_NM_GRAPH_SAMPLES - 1U] = (float)curr.tx_mbps;
}

static void render_sidebar(
    iceberg_nm_ui_state_t *ui,
    iceberg_nm_gl_ctx_t *gl,
    const iceberg_nm_input_state_t *in,
    const iceberg_nm_nm_ctx_t *nm,
    const iceberg_nm_palette_t *pal,
    float win_h
) {
    constexpr float sidebar_w = 240.0f;
    iceberg_nm_gl_draw_rounded_rect(gl, (iceberg_nm_rect_t){0, 0, sidebar_w, win_h}, 0.0f, pal->surface, pal->border, 1.0f);
    iceberg_nm_gl_draw_text(gl, 20.0f, 18.0f, 1.05f, pal->text, "iceberg-nm");

    static const char *const LABELS[7] = {
        "Overview",
        "Wi-Fi",
        "Ethernet",
        "Mobile Hotspot",
        "VPN & Tor",
        "Diagnostics",
        "Settings",
    };

    for (uint8_t i = 0U; i < 7U; ++i) {
        iceberg_nm_rect_t btn = {12.0f, 68.0f + (float)i * 42.0f, sidebar_w - 24.0f, 36.0f};
        bool active = (ui->active_tab == (enum iceberg_nm_tab)i);
        bool hover = iceberg_nm_gl_point_in_rect(in->pointer_x, in->pointer_y, btn);
        if (hover && in->mouse_pressed) {
            ui->active_tab = (enum iceberg_nm_tab)i;
            ui->inspector_open = false;
            ui->focused_field = 0;
        }
        if (active) {
            iceberg_nm_gl_draw_rounded_rect(gl, btn, 8.0f, pal->accent_soft, pal->accent_soft, 0.0f);
        } else if (hover) {
            iceberg_nm_color_t hover_bg = pal->is_dark
                ? (iceberg_nm_color_t){0.15f, 0.17f, 0.22f, 0.85f}
                : (iceberg_nm_color_t){0.92f, 0.94f, 0.97f, 0.85f};
            iceberg_nm_gl_draw_rounded_rect(gl, btn, 8.0f, hover_bg, hover_bg, 0.0f);
        }
        iceberg_nm_gl_draw_text(gl, btn.x + 14.0f, btn.y + 10.0f, 0.88f, active ? pal->accent : pal->text, LABELS[i]);
    }

    char footer[96] = {0};
    snprintf(footer, sizeof(footer), "Linux %u.%u.%u | OpenGL 4.6", nm->kernel.major, nm->kernel.minor, nm->kernel.patch);
    iceberg_nm_gl_draw_text(gl, 18.0f, win_h - 32.0f, 0.72f, pal->muted, footer);
}

void iceberg_nm_ui_render_frame(
    iceberg_nm_ui_state_t *ui,
    iceberg_nm_wl_window_t *win,
    iceberg_nm_gl_ctx_t *gl,
    iceberg_nm_nm_ctx_t *nm,
    iceberg_nm_theme_ctx_t *theme
) {
    const iceberg_nm_palette_t *pal = &theme->active;
    float w = (float)win->width;
    float h = (float)win->height;
    const iceberg_nm_input_state_t blocked_in = {0};
    const iceberg_nm_input_state_t *in = ui->sudo_modal_open ? &blocked_in : &win->input;

    iceberg_nm_gl_begin(gl, win->width, win->height, pal->canvas);
    iceberg_nm_gl_set_theme(
        gl,
        pal->is_dark,
        pal->canvas,
        pal->surface,
        pal->border,
        pal->text,
        pal->muted,
        pal->accent,
        pal->green
    );
    render_sidebar(ui, gl, in, nm, pal, h);

    float cx = 268.0f;
    float cw = w - cx - 28.0f;

    if (ui->active_tab == ICEBERG_NM_TAB_OVERVIEW) {
        iceberg_nm_rect_t card = {cx, 24.0f, cw, 270.0f};
        iceberg_nm_gl_draw_rounded_rect(gl, card, 12.0f, pal->surface, pal->border, 1.0f);
        iceberg_nm_gl_draw_text(gl, card.x + 20.0f, card.y + 20.0f, 1.0f, pal->text, "Active Network Status");

        char status_line[192] = {0};
        snprintf(
            status_line, sizeof(status_line),
            "Wi-Fi: %s  |  WG Server: %s  |  Tor: %s  |  Wi-Fi APs: %zu, Eth: %zu",
            nm->wifi_enabled ? "On" : "Off",
            ui->privacy.self_hosted_server.active ? "Active" : "Stopped",
            ui->privacy.tor.enabled ? "On" : "Off",
            nm->wifi_count, nm->eth_count
        );
        iceberg_nm_gl_draw_text(gl, card.x + 20.0f, card.y + 48.0f, 0.80f, pal->muted, status_line);

        iceberg_nm_gl_throughput_graph(
            gl,
            (iceberg_nm_rect_t){card.x + 20.0f, card.y + 84.0f, card.w - 40.0f, 160.0f},
            ui->rx_history,
            ui->tx_history,
            ICEBERG_NM_GRAPH_SAMPLES
        );

        iceberg_nm_rect_t qcard = {cx, 314.0f, cw, 118.0f};
        iceberg_nm_gl_draw_rounded_rect(gl, qcard, 12.0f, pal->surface, pal->border, 1.0f);
        iceberg_nm_gl_draw_text(gl, qcard.x + 20.0f, qcard.y + 22.0f, 0.9f, pal->text, "Master Wi-Fi Radio");
        bool wifi_en = nm->wifi_enabled;
        if (iceberg_nm_gl_toggle(gl, in, qcard.x + qcard.w - 64.0f, qcard.y + 18.0f, &wifi_en)) {
            (void)iceberg_nm_nm_set_wifi_enabled(nm, wifi_en);
        }

        iceberg_nm_gl_draw_text(gl, qcard.x + 20.0f, qcard.y + 72.0f, 0.9f, pal->text, "Airplane Mode (rfkill)");
        bool air = nm->airplane_mode;
        if (iceberg_nm_gl_toggle(gl, in, qcard.x + qcard.w - 64.0f, qcard.y + 68.0f, &air)) {
            (void)iceberg_nm_nm_set_airplane_mode(nm, air);
        }
    } else if (ui->active_tab == ICEBERG_NM_TAB_WIFI) {
        if (iceberg_nm_gl_button(gl, in, (iceberg_nm_rect_t){cx + cw - 110.0f, 16.0f, 110.0f, 32.0f}, "Scan APs", true)) {
            (void)iceberg_nm_nm_request_wifi_scan(nm);
            (void)iceberg_nm_nm_refresh(nm);
        }

        iceberg_nm_rect_t list_box = {cx, 64.0f, cw, h - 92.0f};
        iceberg_nm_gl_draw_rounded_rect(gl, list_box, 12.0f, pal->surface, pal->border, 1.0f);

        for (size_t i = 0U; i < nm->wifi_count && i < 10U; ++i) {
            const iceberg_nm_connection_profile_t *p = &nm->wifi_networks[i];
            float ry = list_box.y + 16.0f + (float)i * 58.0f;
            iceberg_nm_gl_draw_text(gl, list_box.x + 20.0f, ry, 0.92f, p->is_active ? pal->accent : pal->text, p->ssid);

            char meta[128] = {0};
            snprintf(
                meta, sizeof(meta),
                "%s | %s | %d dBm | %u Mbps",
                p->is_active ? "Connected" : "Available",
                p->band == ICEBERG_NM_BAND_6GHZ ? "6 GHz" : (p->band == ICEBERG_NM_BAND_5GHZ ? "5 GHz" : "2.4 GHz"),
                p->signal_dbm,
                p->link_rx_mbps
            );
            iceberg_nm_gl_draw_text(gl, list_box.x + 20.0f, ry + 22.0f, 0.76f, p->is_active ? pal->green : pal->muted, meta);
            iceberg_nm_gl_signal_bars(gl, list_box.x + list_box.w - 132.0f, ry + 10.0f, p->signal_percent, p->is_active);

            if (iceberg_nm_gl_button(gl, in, (iceberg_nm_rect_t){list_box.x + list_box.w - 94.0f, ry + 4.0f, 76.0f, 30.0f}, "Inspect", false)) {
                ui->selected_wifi_idx = (int32_t)i;
                ui->inspector_open = true;
            }
        }
    } else if (ui->active_tab == ICEBERG_NM_TAB_ETHERNET) {
        iceberg_nm_rect_t card = {cx, 24.0f, cw, 280.0f};
        iceberg_nm_gl_draw_rounded_rect(gl, card, 12.0f, pal->surface, pal->border, 1.0f);
        iceberg_nm_gl_draw_text(gl, card.x + 20.0f, card.y + 20.0f, 1.0f, pal->text, "Wired Ethernet Interfaces (sd-bus)");
        for (size_t i = 0U; i < nm->eth_count; ++i) {
            const iceberg_nm_connection_profile_t *e = &nm->ethernet_adapters[i];
            float ry = card.y + 62.0f + (float)i * 64.0f;
            iceberg_nm_gl_draw_text(gl, card.x + 20.0f, ry, 0.92f, pal->text, e->name);
            char info[160] = {0};
            snprintf(
                info, sizeof(info),
                "%s | %u Mbps Full Duplex | MTU %u | MAC %s",
                e->is_active ? "Connected" : "No carrier",
                e->eth_hw.speed_mbps, e->eth_hw.mtu, e->eth_hw.custom_mac
            );
            iceberg_nm_gl_draw_text(gl, card.x + 20.0f, ry + 22.0f, 0.76f, e->is_active ? pal->green : pal->muted, info);
            if (iceberg_nm_gl_button(gl, in, (iceberg_nm_rect_t){card.x + card.w - 130.0f, ry + 4.0f, 112.0f, 30.0f}, "Renew DHCP", false)) {
                (void)iceberg_nm_nm_renew_dhcp_lease(nm, e->iface);
            }
        }
    } else if (ui->active_tab == ICEBERG_NM_TAB_HOTSPOT) {
        iceberg_nm_rect_t card = {cx, 24.0f, cw, 250.0f};
        iceberg_nm_gl_draw_rounded_rect(gl, card, 12.0f, pal->surface, pal->border, 1.0f);
        iceberg_nm_gl_draw_text(gl, card.x + 20.0f, card.y + 20.0f, 1.0f, pal->text, "Mobile Hotspot (AP Mode + OpenGL QR)");
        iceberg_nm_gl_draw_text(gl, card.x + 20.0f, card.y + 52.0f, 0.82f, pal->muted, nm->hotspot.ssid);

        bool hs = nm->hotspot.enabled;
        if (iceberg_nm_gl_toggle(gl, in, card.x + 20.0f, card.y + 88.0f, &hs)) {
            nm->hotspot.enabled = hs;
            (void)iceberg_nm_nm_toggle_hotspot(nm, &nm->hotspot);
        }

        if (ui->hotspot_qr_tex != 0U) {
            iceberg_nm_gl_draw_texture(gl, ui->hotspot_qr_tex, (iceberg_nm_rect_t){card.x + card.w - 196.0f, card.y + 36.0f, 168.0f, 168.0f});
        }
    } else if (ui->active_tab == ICEBERG_NM_TAB_VPN_TOR) {
        iceberg_nm_wg_tunnel_t *srv = &ui->privacy.self_hosted_server;
        iceberg_nm_tor_ctx_t *tor = &ui->privacy.tor;

        const float content_h = (ui->vpn_subtab == 0U) ? 892.0f : 730.0f;
        float max_scroll = fmaxf(0.0f, content_h - h + 32.0f);
        if (in->scroll_delta_y != 0.0) {
            ui->vpn_scroll_y += (float)in->scroll_delta_y * 2.5f;
        }
        if (ui->vpn_scroll_y < 0.0f) ui->vpn_scroll_y = 0.0f;
        if (ui->vpn_scroll_y > max_scroll) ui->vpn_scroll_y = max_scroll;

        float y = 24.0f - ui->vpn_scroll_y;
        const float pad = 24.0f;
        const float inner_w = cw - pad * 2.0f;
        const float col_gap = 22.0f;
        const float col_w = (inner_w - col_gap) * 0.5f;
        const iceberg_nm_color_t div_col = pal->is_dark
            ? (iceberg_nm_color_t){0.17f, 0.20f, 0.26f, 0.9f}
            : (iceberg_nm_color_t){0.89f, 0.91f, 0.94f, 1.0f};

        /* Top Segmented Switcher: [ WireGuard VPN ]  [ Tor Network ] */
        iceberg_nm_rect_t seg_bar = {cx, y, 316.0f, 40.0f};
        iceberg_nm_gl_draw_rounded_rect(gl, seg_bar, 10.0f, pal->surface, pal->border, 1.0f);
        if (iceberg_nm_gl_button(gl, in, (iceberg_nm_rect_t){seg_bar.x + 4.0f, seg_bar.y + 4.0f, 152.0f, 32.0f}, "WireGuard VPN", ui->vpn_subtab == 0U)) {
            ui->vpn_subtab = 0U;
            ui->vpn_scroll_y = 0.0f;
            ui->focused_field = 0;
        }
        if (iceberg_nm_gl_button(gl, in, (iceberg_nm_rect_t){seg_bar.x + 160.0f, seg_bar.y + 4.0f, 152.0f, 32.0f}, "Tor Network", ui->vpn_subtab == 1U)) {
            ui->vpn_subtab = 1U;
            ui->vpn_scroll_y = 0.0f;
            ui->focused_field = 0;
        }

        char quick_state[96] = {0};
        snprintf(
            quick_state, sizeof(quick_state),
            "WG: %s   |   Tor: %s",
            srv->active ? "Active" : "Off",
            tor->enabled ? "Running" : "Off"
        );
        float qs_w = iceberg_nm_gl_measure_text(gl, 0.78f, quick_state);
        iceberg_nm_gl_draw_text(gl, cx + cw - qs_w - 4.0f, y + 12.0f, 0.78f, (srv->active || tor->enabled) ? pal->green : pal->muted, quick_state);
        y += 58.0f;

        if (ui->vpn_subtab == 0U) {
            /* ================ WIREGUARD CARD 1: Server Configuration ================ */
            iceberg_nm_rect_t c1 = {cx, y, cw, 356.0f};
            iceberg_nm_gl_draw_rounded_rect(gl, c1, 12.0f, pal->surface, pal->border, 1.0f);

            float x1 = c1.x + pad;
            float x2 = x1 + col_w + col_gap;
            float cy = c1.y + 22.0f;

            iceberg_nm_gl_draw_text(gl, x1, cy, 1.0f, pal->text, "WireGuard VPN Server");
            bool wg_on = srv->active;
            const char *wg_lbl = wg_on ? "Active" : "Stopped";
            float wgl_w = iceberg_nm_gl_measure_text(gl, 0.80f, wg_lbl);
            iceberg_nm_gl_draw_text(gl, c1.x + c1.w - pad - 56.0f - wgl_w, cy + 3.0f, 0.80f, wg_on ? pal->green : pal->muted, wg_lbl);
            if (iceberg_nm_gl_toggle(gl, in, c1.x + c1.w - pad - 44.0f, cy - 2.0f, &wg_on)) {
                if (wg_on) {
                    if (iceberg_nm_wg_nm_apply_and_up(nm->bus, srv)) {
                        snprintf(ui->status_toast, sizeof(ui->status_toast), "WireGuard server '%s' started via NetworkManager.", srv->iface);
                    } else {
                        request_privileged_action(ui, nm, ICEBERG_NM_SUDO_WG_START, "Install WireGuard config & bring up tunnel with sudo");
                    }
                } else {
                    if (iceberg_nm_wg_nm_down(nm->bus, srv)) {
                        snprintf(ui->status_toast, sizeof(ui->status_toast), "WireGuard server '%s' stopped.", srv->iface);
                    } else {
                        request_privileged_action(ui, nm, ICEBERG_NM_SUDO_WG_STOP, "Bring down WireGuard tunnel with sudo");
                    }
                }
            }
            cy += 26.0f;
            iceberg_nm_gl_draw_text(gl, x1, cy, 0.74f, pal->muted, "Safe defaults are pre-filled. Click any field to customize.");
            cy += 26.0f;
            iceberg_nm_gl_draw_rounded_rect(gl, (iceberg_nm_rect_t){x1, cy, inner_w, 1.0f}, 0.0f, div_col, div_col, 0.0f);
            cy += 18.0f;

            /* Row 1: Interface | VPN Subnet */
            iceberg_nm_gl_draw_text(gl, x1, cy, 0.78f, pal->text, "Interface");
            iceberg_nm_gl_draw_text(gl, x2, cy, 0.78f, pal->text, "VPN Subnet (Randomized)");
            cy += 20.0f;
            (void)iceberg_nm_gl_text_input(gl, in, (iceberg_nm_rect_t){x1, cy, col_w, 34.0f}, 101, &ui->focused_field, srv->iface, sizeof(srv->iface), "wg0", false);
            (void)iceberg_nm_gl_text_input(gl, in, (iceberg_nm_rect_t){x2, cy, col_w, 34.0f}, 102, &ui->focused_field, srv->address_v4, sizeof(srv->address_v4), "10.x.y.1/24", false);
            cy += 39.0f;
            iceberg_nm_gl_draw_text(gl, x1, cy, 0.68f, pal->muted, "Auto: virtual Linux device name");
            iceberg_nm_gl_draw_text(gl, x2, cy, 0.68f, pal->muted, "Random private /24 subnet");
            cy += 26.0f;

            /* Row 2: Listen Port | NAT Interface */
            iceberg_nm_gl_draw_text(gl, x1, cy, 0.78f, pal->text, "Listen Port (Randomized)");
            iceberg_nm_gl_draw_text(gl, x2, cy, 0.78f, pal->text, "Internet / NAT Interface");
            cy += 20.0f;
            if (iceberg_nm_gl_text_input(gl, in, (iceberg_nm_rect_t){x1, cy, col_w, 34.0f}, 103, &ui->focused_field, ui->wg_port_buf, sizeof(ui->wg_port_buf), "12000-32000", true)) {
                srv->listen_port = parse_port_u16(ui->wg_port_buf, srv->listen_port);
            }
            (void)iceberg_nm_gl_text_input(gl, in, (iceberg_nm_rect_t){x2, cy, col_w, 34.0f}, 104, &ui->focused_field, srv->upstream_iface, sizeof(srv->upstream_iface), "wlp0s20u13", false);
            cy += 39.0f;
            iceberg_nm_gl_draw_text(gl, x1, cy, 0.68f, pal->muted, "Non-default UDP port (forward on router)");
            iceberg_nm_gl_draw_text(gl, x2, cy, 0.68f, pal->muted, "Auto-detected active uplink");
            cy += 26.0f;

            /* Row 3: Public Endpoint (blank) | Client DNS */
            iceberg_nm_gl_draw_text(gl, x1, cy, 0.78f, srv->public_endpoint[0] == '\0' ? pal->accent : pal->text, "Public Endpoint (WAN IP:port)");
            iceberg_nm_gl_draw_text(gl, x2, cy, 0.78f, pal->text, "Client DNS");
            cy += 20.0f;
            (void)iceberg_nm_gl_text_input(gl, in, (iceberg_nm_rect_t){x1, cy, col_w, 34.0f}, 105, &ui->focused_field,
                srv->public_endpoint, sizeof(srv->public_endpoint), "Blank: enter IP or DDNS:port", false);
            (void)iceberg_nm_gl_text_input(gl, in, (iceberg_nm_rect_t){x2, cy, col_w, 34.0f}, 106, &ui->focused_field,
                srv->dns, sizeof(srv->dns), "1.1.1.1, 9.9.9.9", false);
            cy += 39.0f;
            iceberg_nm_gl_draw_text(gl, x1, cy, 0.68f, pal->muted, "Needed only for remote devices");
            iceberg_nm_gl_draw_text(gl, x2, cy, 0.68f, pal->muted, "Auto: DNS sent to VPN peers");

            y += c1.h + 20.0f;

            /* ================ WIREGUARD CARD 2: Routing & Firewall ================ */
            iceberg_nm_rect_t c2 = {cx, y, cw, 206.0f};
            iceberg_nm_gl_draw_rounded_rect(gl, c2, 12.0f, pal->surface, pal->border, 1.0f);

            float r2y = c2.y + 20.0f;
            iceberg_nm_gl_draw_text(gl, x1, r2y, 0.92f, pal->text, "Routing & Firewall");
            r2y += 32.0f;

            iceberg_nm_gl_draw_text(gl, x1, r2y, 0.82f, pal->text, "NAT Masquerade & IP Forwarding");
            iceberg_nm_gl_draw_text(gl, x1, r2y + 18.0f, 0.70f, pal->muted, "Share this PC's internet connection with connected VPN devices");
            bool nat_on = srv->enable_nat_masquerade;
            if (iceberg_nm_gl_toggle(gl, in, c2.x + c2.w - pad - 44.0f, r2y + 5.0f, &nat_on)) {
                srv->enable_nat_masquerade = nat_on;
                srv->enable_ip_forward = nat_on;
            }
            r2y += 46.0f;
            iceberg_nm_gl_draw_rounded_rect(gl, (iceberg_nm_rect_t){x1, r2y - 6.0f, inner_w, 1.0f}, 0.0f, div_col, div_col, 0.0f);

            iceberg_nm_gl_draw_text(gl, x1, r2y + 4.0f, 0.82f, pal->text, "Firewall Kill-Switch (nftables)");
            iceberg_nm_gl_draw_text(gl, x1, r2y + 22.0f, 0.70f, pal->muted, "Block non-VPN traffic if the tunnel drops");
            (void)iceberg_nm_gl_toggle(gl, in, c2.x + c2.w - pad - 44.0f, r2y + 9.0f, &srv->kill_switch);
            r2y += 50.0f;
            iceberg_nm_gl_draw_rounded_rect(gl, (iceberg_nm_rect_t){x1, r2y - 6.0f, inner_w, 1.0f}, 0.0f, div_col, div_col, 0.0f);

            iceberg_nm_gl_draw_text(gl, x1, r2y + 4.0f, 0.82f, pal->text, "Route VPN Clients Through Tor");
            iceberg_nm_gl_draw_text(gl, x1, r2y + 22.0f, 0.70f, pal->muted, "Forward WireGuard peer traffic over Tor TransPort & DNSPort");
            (void)iceberg_nm_gl_toggle(gl, in, c2.x + c2.w - pad - 44.0f, r2y + 9.0f, &srv->route_clients_via_tor);

            y += c2.h + 20.0f;

            /* ================ WIREGUARD CARD 3: Peers, Keys & QR ================ */
            iceberg_nm_rect_t c3 = {cx, y, cw, 196.0f};
            iceberg_nm_gl_draw_rounded_rect(gl, c3, 12.0f, pal->surface, pal->border, 1.0f);

            float qr_size = 132.0f;
            float left_w = inner_w - qr_size - 32.0f;
            float btn_w = (left_w - 12.0f) * 0.5f;
            float r3y = c3.y + 22.0f;

            iceberg_nm_gl_draw_text(gl, x1, r3y, 0.92f, pal->text, "Peers & Keys");
            r3y += 28.0f;
            char key_info[128] = {0};
            snprintf(key_info, sizeof(key_info), "Server Key: %.24s...  |  Peers: %zu", srv->keys.public_key, srv->peer_count);
            iceberg_nm_gl_draw_text(gl, x1, r3y, 0.74f, pal->muted, key_info);
            r3y += 28.0f;

            if (iceberg_nm_gl_button(gl, in, (iceberg_nm_rect_t){x1, r3y, btn_w, 36.0f}, "Add Peer + QR", true)) {
                iceberg_nm_wg_keypair_t kp = {0};
                char pname[48] = {0};
                snprintf(pname, sizeof(pname), "Client %zu", srv->peer_count + 1U);
                if (iceberg_nm_wg_server_add_peer(srv, pname, true, &kp)) {
                    char pconf[1024] = {0};
                    if (iceberg_nm_wg_export_peer_conf(srv, srv->peer_count - 1U, kp.private_key, pconf, sizeof(pconf)) > 0U) {
                        if (ui->wg_peer_qr_tex != 0U) {
                            glDeleteTextures(1, &ui->wg_peer_qr_tex);
                        }
                        ui->wg_peer_qr_tex = iceberg_nm_qr_create_raw_gl_texture(pconf, 4);
                    }
                    memset(&kp, 0, sizeof(kp));
                    snprintf(ui->status_toast, sizeof(ui->status_toast),
                        srv->public_endpoint[0] == '\0'
                            ? "Added %s QR (enter Public Endpoint first for remote devices)."
                            : "Added %s and refreshed WireGuard QR code.",
                        pname);
                }
            }
            if (iceberg_nm_gl_button(gl, in, (iceberg_nm_rect_t){x1 + btn_w + 12.0f, r3y, btn_w, 36.0f}, "Write Configs", false)) {
                request_privileged_action(ui, nm, ICEBERG_NM_SUDO_WG_WRITE, "Write /etc/wireguard, /etc/nftables, and /etc/sysctl.d configs");
            }
            r3y += 46.0f;

            if (iceberg_nm_gl_button(gl, in, (iceberg_nm_rect_t){x1, r3y, btn_w, 36.0f}, "Rotate Keys", false)) {
                (void)iceberg_nm_wg_generate_keypair(&srv->keys, false);
                snprintf(ui->status_toast, sizeof(ui->status_toast), "Generated fresh Curve25519 WireGuard server keypair.");
            }
            if (iceberg_nm_gl_button(gl, in, (iceberg_nm_rect_t){x1 + btn_w + 12.0f, r3y, btn_w, 36.0f}, "Randomize IP & Port", false)) {
                iceberg_nm_wg_init_default_server(srv, detect_active_upstream(nm));
                sync_privacy_text_buffers(ui);
                snprintf(ui->status_toast, sizeof(ui->status_toast), "Randomized WireGuard to %s on UDP %u.", srv->address_v4, (unsigned)srv->listen_port);
            }

            if (ui->wg_peer_qr_tex != 0U) {
                float qx = c3.x + c3.w - pad - qr_size - 6.0f;
                float qy = c3.y + 20.0f;
                iceberg_nm_gl_draw_rounded_rect(
                    gl,
                    (iceberg_nm_rect_t){qx - 6.0f, qy - 6.0f, qr_size + 12.0f, qr_size + 12.0f},
                    8.0f,
                    (iceberg_nm_color_t){1.0f, 1.0f, 1.0f, 1.0f},
                    pal->border,
                    1.0f
                );
                iceberg_nm_gl_draw_texture(gl, ui->wg_peer_qr_tex, (iceberg_nm_rect_t){qx, qy, qr_size, qr_size});
                iceberg_nm_gl_draw_text(gl, qx + 8.0f, qy + qr_size + 12.0f, 0.70f, pal->muted, "Scan Peer .conf QR");
            }

            y += c3.h + 18.0f;
        } else {
            /* ================ TOR CARD 1: Daemon & Routing Mode ================ */
            iceberg_nm_rect_t t1 = {cx, y, cw, 178.0f};
            iceberg_nm_gl_draw_rounded_rect(gl, t1, 12.0f, pal->surface, pal->border, 1.0f);

            float x1 = t1.x + pad;
            float x2 = x1 + col_w + col_gap;
            float ty = t1.y + 22.0f;

            iceberg_nm_gl_draw_text(gl, x1, ty, 1.0f, pal->text, "Tor Anonymity Network");
            bool tor_on = tor->enabled;
            char tor_badge[32] = {0};
            if (tor_on) {
                snprintf(tor_badge, sizeof(tor_badge), "Running (%u%%)", (unsigned)tor->bootstrap_percent);
            } else {
                snprintf(tor_badge, sizeof(tor_badge), "Stopped");
            }
            float tb_w = iceberg_nm_gl_measure_text(gl, 0.80f, tor_badge);
            iceberg_nm_gl_draw_text(gl, t1.x + t1.w - pad - 56.0f - tb_w, ty + 3.0f, 0.80f, tor_on ? pal->green : pal->muted, tor_badge);
            if (iceberg_nm_gl_toggle(gl, in, t1.x + t1.w - pad - 44.0f, ty - 2.0f, &tor_on)) {
                if (tor_on) {
                    if (iceberg_nm_tor_start(nm->bus, tor)) {
                        snprintf(ui->status_toast, sizeof(ui->status_toast), "Started tor.service (SOCKS5 127.0.0.1:%u).", (unsigned)tor->socks_port);
                    } else {
                        request_privileged_action(ui, nm, ICEBERG_NM_SUDO_TOR_START, "Install torrc.d config & start tor.service with sudo");
                    }
                } else {
                    if (iceberg_nm_tor_stop(nm->bus, tor)) {
                        snprintf(ui->status_toast, sizeof(ui->status_toast), "Stopped tor.service.");
                    } else {
                        request_privileged_action(ui, nm, ICEBERG_NM_SUDO_TOR_STOP, "Stop tor.service with sudo");
                    }
                }
            }
            ty += 26.0f;
            iceberg_nm_gl_draw_text(gl, x1, ty, 0.74f, pal->muted, "Pre-configured for Fedora tor.service. Toggle on to start routing.");
            ty += 26.0f;
            iceberg_nm_gl_draw_rounded_rect(gl, (iceberg_nm_rect_t){x1, ty, inner_w, 1.0f}, 0.0f, div_col, div_col, 0.0f);
            ty += 18.0f;

            iceberg_nm_gl_draw_text(gl, x1, ty + 7.0f, 0.82f, pal->text, "Routing Mode");
            if (iceberg_nm_gl_button(gl, in, (iceberg_nm_rect_t){x1 + 124.0f, ty, 138.0f, 34.0f}, "SOCKS5 Proxy", tor->mode == ICEBERG_NM_TOR_SOCKS5)) {
                tor->mode = ICEBERG_NM_TOR_SOCKS5;
            }
            if (iceberg_nm_gl_button(gl, in, (iceberg_nm_rect_t){x1 + 274.0f, ty, 138.0f, 34.0f}, "Transparent", tor->mode == ICEBERG_NM_TOR_TRANSPARENT)) {
                tor->mode = ICEBERG_NM_TOR_TRANSPARENT;
            }
            ty += 42.0f;
            iceberg_nm_gl_draw_text(gl, x1, ty, 0.72f, pal->muted,
                tor->mode == ICEBERG_NM_TOR_SOCKS5
                    ? "SOCKS5 (recommended): point apps to socks5h://127.0.0.1:9050."
                    : "Transparent: routes traffic via TransPort (9040) + DNSPort (9053).");

            y += t1.h + 20.0f;

            /* ================ TOR CARD 2: Ports, Exit & Bridges ================ */
            iceberg_nm_rect_t t2 = {cx, y, cw, 298.0f};
            iceberg_nm_gl_draw_rounded_rect(gl, t2, 12.0f, pal->surface, pal->border, 1.0f);

            float t2y = t2.y + 22.0f;
            iceberg_nm_gl_draw_text(gl, x1, t2y, 0.92f, pal->text, "Ports & Optional Overrides");
            t2y += 32.0f;

            /* Row 1: SOCKS5 Port | DNS Port */
            iceberg_nm_gl_draw_text(gl, x1, t2y, 0.78f, pal->text, "SOCKS5 Proxy Port");
            iceberg_nm_gl_draw_text(gl, x2, t2y, 0.78f, pal->text, "Tor DNS Port");
            t2y += 20.0f;
            if (iceberg_nm_gl_text_input(gl, in, (iceberg_nm_rect_t){x1, t2y, col_w, 34.0f}, 201, &ui->focused_field, ui->tor_socks_buf, sizeof(ui->tor_socks_buf), "9050", true)) {
                tor->socks_port = parse_port_u16(ui->tor_socks_buf, 9050U);
            }
            if (iceberg_nm_gl_text_input(gl, in, (iceberg_nm_rect_t){x2, t2y, col_w, 34.0f}, 202, &ui->focused_field, ui->tor_dns_buf, sizeof(ui->tor_dns_buf), "9053", true)) {
                tor->dns_port = parse_port_u16(ui->tor_dns_buf, 9053U);
            }
            t2y += 39.0f;
            iceberg_nm_gl_draw_text(gl, x1, t2y, 0.68f, pal->muted, "Auto: 9050 for local apps");
            iceberg_nm_gl_draw_text(gl, x2, t2y, 0.68f, pal->muted, "Auto: 9053 for Tor DNS");
            t2y += 26.0f;

            /* Row 2: Exit Country | Bridge Line */
            iceberg_nm_gl_draw_text(gl, x1, t2y, 0.78f, pal->text, "Exit Country (optional)");
            iceberg_nm_gl_draw_text(gl, x2, t2y, 0.78f, pal->text, "Bridge Line (optional)");
            t2y += 20.0f;
            (void)iceberg_nm_gl_text_input(gl, in, (iceberg_nm_rect_t){x1, t2y, col_w, 34.0f}, 203, &ui->focused_field,
                tor->exit_nodes, sizeof(tor->exit_nodes), "Blank = auto (e.g. {ch},{is})", false);
            if (iceberg_nm_gl_text_input(gl, in, (iceberg_nm_rect_t){x2, t2y, col_w, 34.0f}, 204, &ui->focused_field,
                    tor->custom_bridges, sizeof(tor->custom_bridges), "Blank = direct (obfs4 ...)", false)) {
                tor->bridge_type = (tor->custom_bridges[0] != '\0') ? ICEBERG_NM_BRIDGE_OBFS4 : ICEBERG_NM_BRIDGE_NONE;
            }
            t2y += 39.0f;
            iceberg_nm_gl_draw_text(gl, x1, t2y, 0.68f, pal->muted, "Leave blank for best global exit");
            iceberg_nm_gl_draw_text(gl, x2, t2y, 0.68f, pal->muted, "Only needed if ISP blocks Tor");
            t2y += 28.0f;

            iceberg_nm_gl_draw_rounded_rect(gl, (iceberg_nm_rect_t){x1, t2y, inner_w, 1.0f}, 0.0f, div_col, div_col, 0.0f);
            t2y += 16.0f;

            iceberg_nm_gl_draw_text(gl, x1, t2y, 0.82f, pal->text, "DNS over Tor (Prevent DNS Leaks)");
            iceberg_nm_gl_draw_text(gl, x1, t2y + 18.0f, 0.70f, pal->muted, "Resolve hostnames inside Tor instead of your ISP");
            (void)iceberg_nm_gl_toggle(gl, in, t2.x + t2.w - pad - 44.0f, t2y + 5.0f, &tor->dns_over_tor);

            y += t2.h + 20.0f;

            /* ================ TOR CARD 3: Active Circuit & Actions ================ */
            iceberg_nm_rect_t t3 = {cx, y, cw, 134.0f};
            iceberg_nm_gl_draw_rounded_rect(gl, t3, 12.0f, pal->surface, pal->border, 1.0f);

            float t3y = t3.y + 20.0f;
            iceberg_nm_gl_draw_text(gl, x1, t3y, 0.92f, pal->text, "Circuit & Controls");
            t3y += 28.0f;

            char circuit_str[224] = {0};
            snprintf(
                circuit_str, sizeof(circuit_str),
                "Circuit #%u: Host -> %s (%s) -> %s (%s) -> %s (%s)",
                (unsigned)tor->circuit_id,
                tor->hops[0].nickname, tor->hops[0].country_code,
                tor->hops[1].nickname, tor->hops[1].country_code,
                tor->hops[2].nickname, tor->hops[2].country_code
            );
            iceberg_nm_gl_draw_text(gl, x1, t3y, 0.76f, pal->muted, circuit_str);
            t3y += 30.0f;

            float tbtn_w = (inner_w - 24.0f) / 3.0f;
            if (iceberg_nm_gl_button(gl, in, (iceberg_nm_rect_t){x1, t3y, tbtn_w, 36.0f}, "New Circuit", true)) {
                if (iceberg_nm_tor_newnym(tor)) {
                    snprintf(ui->status_toast, sizeof(ui->status_toast), "Requested fresh Tor circuit via ControlPort %u.", (unsigned)tor->control_port);
                } else {
                    snprintf(ui->status_toast, sizeof(ui->status_toast), "NEWNYM sent (start Tor first for live rotation).");
                }
            }
            if (iceberg_nm_gl_button(gl, in, (iceberg_nm_rect_t){x1 + tbtn_w + 12.0f, t3y, tbtn_w, 36.0f}, "Write torrc.d", false)) {
                request_privileged_action(ui, nm, ICEBERG_NM_SUDO_TOR_WRITE, "Write /etc/tor/torrc.d/99-iceberg-nm.conf with sudo");
            }
            if (iceberg_nm_gl_button(gl, in, (iceberg_nm_rect_t){x1 + (tbtn_w + 12.0f) * 2.0f, t3y, tbtn_w, 36.0f}, "Reset Defaults", false)) {
                iceberg_nm_tor_init(tor);
                sync_privacy_text_buffers(ui);
                snprintf(ui->status_toast, sizeof(ui->status_toast), "Reset Tor settings to Fedora defaults.");
            }

            y += t3.h + 18.0f;
        }

        /* Compact Status Footer */
        if (ui->status_toast[0] != '\0') {
            iceberg_nm_rect_t toast = {cx, y, cw, 36.0f};
            iceberg_nm_gl_draw_rounded_rect(gl, toast, 8.0f, pal->accent_soft, pal->border, 1.0f);
            iceberg_nm_gl_draw_text(gl, toast.x + 14.0f, toast.y + 10.0f, 0.74f, pal->text, ui->status_toast);
        }
    } else if (ui->active_tab == ICEBERG_NM_TAB_DIAGNOSTICS) {
        iceberg_nm_rect_t card = {cx, 24.0f, cw, 220.0f};
        iceberg_nm_gl_draw_rounded_rect(gl, card, 12.0f, pal->surface, pal->border, 1.0f);
        iceberg_nm_gl_draw_text(gl, card.x + 20.0f, card.y + 20.0f, 1.0f, pal->text, "Fedora 44 / 45 Kernel & NetworkManager Diagnostics");
        char kline[192] = {0};
        const char *kstatus = nm->kernel.meets_f45_mlo ? "PASS Fedora 45+ (>= 7.3.1 Wi-Fi 7 MLO)"
                            : nm->kernel.meets_minimum ? "PASS Fedora 44+ (>= 6.14.0)"
                                                       : "WARN < 6.14.0";
        snprintf(kline, sizeof(kline), "Kernel: %s (%s)", nm->kernel.release_str, kstatus);
        iceberg_nm_gl_draw_text(gl, card.x + 20.0f, card.y + 56.0f, 0.84f, nm->kernel.meets_minimum ? pal->green : pal->muted, kline);
        iceberg_nm_gl_draw_text(gl, card.x + 20.0f, card.y + 86.0f, 0.84f, pal->text, "IPC: systemd sd-bus -> org.freedesktop.NetworkManager (Zero GTK / Zero Qt)");
        iceberg_nm_gl_draw_text(gl, card.x + 20.0f, card.y + 116.0f, 0.78f, pal->muted, "Recovery CLI: iceberg-nm-ctl paths  |  sudo iceberg-nm-ctl emergency-restore");
    } else if (ui->active_tab == ICEBERG_NM_TAB_SETTINGS) {
        iceberg_nm_rect_t card = {cx, 24.0f, cw, 260.0f};
        iceberg_nm_gl_draw_rounded_rect(gl, card, 12.0f, pal->surface, pal->border, 1.0f);
        iceberg_nm_gl_draw_text(gl, card.x + 20.0f, card.y + 20.0f, 1.0f, pal->text, "Appearance & Compositor Theme");

        char tstatus[160] = {0};
        snprintf(
            tstatus, sizeof(tstatus),
            "Active source: %s  |  Portal scheme: %s",
            pal->from_compositor ? "Desktop / Compositor Theme (XDG Portal)" : "iceberg-nm Static Color Scheme",
            theme->portal_scheme_found ? (theme->portal_color_scheme == 1U ? "Dark" : "Light") : "Not set"
        );
        iceberg_nm_gl_draw_text(gl, card.x + 20.0f, card.y + 52.0f, 0.80f, pal->muted, tstatus);

        iceberg_nm_gl_draw_text(gl, card.x + 20.0f, card.y + 96.0f, 0.88f, pal->text, "Prefer Desktop / Compositor Theme");
        bool pref = theme->prefer_compositor_theme;
        if (iceberg_nm_gl_toggle(gl, in, card.x + card.w - 64.0f, card.y + 92.0f, &pref)) {
            theme->prefer_compositor_theme = pref;
            iceberg_nm_theme_resolve(theme);
        }

        iceberg_nm_gl_draw_text(gl, card.x + 20.0f, card.y + 150.0f, 0.88f, pal->text, "Theme Mode");
        if (iceberg_nm_gl_button(gl, in, (iceberg_nm_rect_t){card.x + 20.0f, card.y + 184.0f, 128.0f, 34.0f}, "Compositor", theme->mode == ICEBERG_NM_THEME_COMPOSITOR)) {
            theme->mode = ICEBERG_NM_THEME_COMPOSITOR;
            iceberg_nm_theme_resolve(theme);
        }
        if (iceberg_nm_gl_button(gl, in, (iceberg_nm_rect_t){card.x + 158.0f, card.y + 184.0f, 96.0f, 34.0f}, "Light", theme->mode == ICEBERG_NM_THEME_LIGHT)) {
            theme->mode = ICEBERG_NM_THEME_LIGHT;
            iceberg_nm_theme_resolve(theme);
        }
        if (iceberg_nm_gl_button(gl, in, (iceberg_nm_rect_t){card.x + 264.0f, card.y + 184.0f, 96.0f, 34.0f}, "Dark", theme->mode == ICEBERG_NM_THEME_DARK)) {
            theme->mode = ICEBERG_NM_THEME_DARK;
            iceberg_nm_theme_resolve(theme);
        }
    }

    /* ---------------- Sudo Privilege Elevation Pop-Up Modal ---------------- */
    if (ui->sudo_modal_open) {
        const iceberg_nm_input_state_t *min = &win->input;
        iceberg_nm_gl_draw_rounded_rect(
            gl,
            (iceberg_nm_rect_t){0.0f, 0.0f, w, h},
            0.0f,
            (iceberg_nm_color_t){0.0f, 0.0f, 0.0f, 0.62f},
            (iceberg_nm_color_t){0.0f, 0.0f, 0.0f, 0.0f},
            0.0f
        );

        float mw = fminf(460.0f, w - 48.0f);
        float mh = ui->sudo_error[0] != '\0' ? 248.0f : 224.0f;
        float mx = (w - mw) * 0.5f;
        float my = (h - mh) * 0.5f;
        iceberg_nm_rect_t modal = {mx, my, mw, mh};

        iceberg_nm_gl_draw_rounded_rect(gl, modal, 14.0f, pal->surface, pal->accent, 1.5f);

        float px = mx + 24.0f;
        float pw = mw - 48.0f;
        float py = my + 22.0f;

        iceberg_nm_gl_draw_text(gl, px, py, 1.0f, pal->text, "Administrator Privileges Required");
        py += 28.0f;
        iceberg_nm_gl_draw_text(gl, px, py, 0.76f, pal->muted, ui->sudo_prompt_desc);
        py += 30.0f;

        iceberg_nm_gl_draw_text(gl, px, py, 0.78f, pal->text, "sudo password");
        py += 20.0f;
        bool enter_submit = iceberg_nm_gl_password_input(
            gl, min, (iceberg_nm_rect_t){px, py, pw, 36.0f},
            900, &ui->focused_field, ui->sudo_password, sizeof(ui->sudo_password),
            "Enter your Linux user password"
        );
        py += 44.0f;

        if (ui->sudo_error[0] != '\0') {
            iceberg_nm_gl_draw_text(
                gl, px, py, 0.74f,
                (iceberg_nm_color_t){0.95f, 0.36f, 0.36f, 1.0f},
                ui->sudo_error
            );
            py += 24.0f;
        }

        float b_w = 122.0f;
        bool cancel_clicked = min->key_escape || iceberg_nm_gl_button(
            gl, min, (iceberg_nm_rect_t){mx + mw - 24.0f - b_w * 2.0f - 10.0f, py + 4.0f, b_w, 36.0f},
            "Cancel", false
        );
        bool auth_clicked = enter_submit || iceberg_nm_gl_button(
            gl, min, (iceberg_nm_rect_t){mx + mw - 24.0f - b_w, py + 4.0f, b_w, 36.0f},
            "Authenticate", true
        );

        if (cancel_clicked) {
            explicit_bzero(ui->sudo_password, sizeof(ui->sudo_password));
            ui->sudo_modal_open = false;
            ui->sudo_action = ICEBERG_NM_SUDO_NONE;
            ui->sudo_error[0] = '\0';
            ui->focused_field = 0;
        } else if (auth_clicked) {
            bool ok = execute_privileged_action(ui, nm, ui->sudo_password);
            explicit_bzero(ui->sudo_password, sizeof(ui->sudo_password));
            if (ok) {
                ui->focused_field = 0;
            }
        }
    }
}
