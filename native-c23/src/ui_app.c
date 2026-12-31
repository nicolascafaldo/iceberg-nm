#include "waynet_app.h"

#include <stdio.h>
#include <string.h>

void waynet_ui_init(waynet_ui_state_t *ui, const waynet_nm_ctx_t *nm) {
    *ui = (waynet_ui_state_t){0};
    ui->active_tab = WAYNET_TAB_OVERVIEW;
    ui->selected_wifi_idx = -1;

    const char *upstream = (nm != nullptr && nm->eth_count > 0U) ? nm->ethernet_adapters[0].iface : "enp4s0";
    waynet_wg_init_default_server(&ui->privacy.self_hosted_server, upstream);
    waynet_tor_init(&ui->privacy.tor);

    waynet_wg_keypair_t first_peer_keys = {0};
    if (waynet_wg_server_add_peer(&ui->privacy.self_hosted_server, "Phone Client", true, &first_peer_keys)) {
        char peer_conf[1024] = {0};
        if (waynet_wg_export_peer_conf(
                &ui->privacy.self_hosted_server,
                0U,
                first_peer_keys.private_key,
                peer_conf,
                sizeof(peer_conf)
            ) > 0U) {
            ui->wg_peer_qr_tex = waynet_qr_create_raw_gl_texture(peer_conf, 4);
        }
        memset(&first_peer_keys, 0, sizeof(first_peer_keys));
    }

    if (nm != nullptr) {
        ui->hotspot_qr_tex = waynet_qr_create_gl_texture(
            nm->hotspot.ssid,
            nm->hotspot.passphrase,
            WAYNET_SEC_WPA3_SAE,
            false,
            5
        );
    }
}

void waynet_ui_shutdown(waynet_ui_state_t *ui) {
    if (ui == nullptr) {
        return;
    }
    if (ui->hotspot_qr_tex != 0U) {
        glDeleteTextures(1, &ui->hotspot_qr_tex);
        ui->hotspot_qr_tex = 0U;
    }
    if (ui->wg_peer_qr_tex != 0U) {
        glDeleteTextures(1, &ui->wg_peer_qr_tex);
        ui->wg_peer_qr_tex = 0U;
    }
}

void waynet_ui_sample_telemetry(waynet_ui_state_t *ui, const waynet_nm_ctx_t *nm) {
    if (ui == nullptr || nm == nullptr) {
        return;
    }
    if (ui->privacy.tor.enabled) {
        (void)waynet_tor_poll_bootstrap(&ui->privacy.tor);
    }

    const char *iface = (nm->eth_count > 0U && nm->ethernet_adapters[0].is_active)
                            ? nm->ethernet_adapters[0].iface
                            : (nm->wifi_count > 0U ? nm->wifi_networks[0].iface : "lo");

    waynet_throughput_sample_t curr = {0};
    if (!waynet_read_iface_throughput(iface, &ui->prev_sample, &curr)) {
        return;
    }
    ui->prev_sample = curr;

    memmove(&ui->rx_history[0], &ui->rx_history[1], (WAYNET_GRAPH_SAMPLES - 1U) * sizeof(float));
    memmove(&ui->tx_history[0], &ui->tx_history[1], (WAYNET_GRAPH_SAMPLES - 1U) * sizeof(float));
    ui->rx_history[WAYNET_GRAPH_SAMPLES - 1U] = (float)curr.rx_mbps;
    ui->tx_history[WAYNET_GRAPH_SAMPLES - 1U] = (float)curr.tx_mbps;
}

static void render_sidebar(
    waynet_ui_state_t *ui,
    waynet_gl_ctx_t *gl,
    const waynet_input_state_t *in,
    const waynet_nm_ctx_t *nm,
    const waynet_palette_t *pal,
    float win_h
) {
    constexpr float sidebar_w = 240.0f;
    waynet_gl_draw_rounded_rect(gl, (waynet_rect_t){0, 0, sidebar_w, win_h}, 0.0f, pal->surface, pal->border, 1.0f);
    waynet_gl_draw_text(gl, 20.0f, 18.0f, 1.05f, pal->text, "WayNet");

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
        waynet_rect_t btn = {12.0f, 68.0f + (float)i * 42.0f, sidebar_w - 24.0f, 36.0f};
        bool active = (ui->active_tab == (enum waynet_tab)i);
        bool hover = waynet_gl_point_in_rect(in->pointer_x, in->pointer_y, btn);
        if (hover && in->mouse_pressed) {
            ui->active_tab = (enum waynet_tab)i;
            ui->inspector_open = false;
        }
        if (active) {
            waynet_gl_draw_rounded_rect(gl, btn, 8.0f, pal->accent_soft, pal->accent_soft, 0.0f);
        }
        waynet_gl_draw_text(gl, btn.x + 14.0f, btn.y + 10.0f, 0.88f, active ? pal->accent : pal->text, LABELS[i]);
    }

    char footer[96] = {0};
    snprintf(footer, sizeof(footer), "Linux %u.%u.%u | OpenGL 4.6", nm->kernel.major, nm->kernel.minor, nm->kernel.patch);
    waynet_gl_draw_text(gl, 18.0f, win_h - 32.0f, 0.72f, pal->muted, footer);
}

void waynet_ui_render_frame(
    waynet_ui_state_t *ui,
    waynet_wl_window_t *win,
    waynet_gl_ctx_t *gl,
    waynet_nm_ctx_t *nm,
    waynet_theme_ctx_t *theme
) {
    const waynet_palette_t *pal = &theme->active;
    float w = (float)win->width;
    float h = (float)win->height;
    const waynet_input_state_t *in = &win->input;

    waynet_gl_begin(gl, win->width, win->height, pal->canvas);
    render_sidebar(ui, gl, in, nm, pal, h);

    float cx = 268.0f;
    float cw = w - cx - 28.0f;

    if (ui->active_tab == WAYNET_TAB_OVERVIEW) {
        waynet_rect_t card = {cx, 24.0f, cw, 270.0f};
        waynet_gl_draw_rounded_rect(gl, card, 12.0f, pal->surface, pal->border, 1.0f);
        waynet_gl_draw_text(gl, card.x + 20.0f, card.y + 20.0f, 1.0f, pal->text, "Active Network Status");

        char status_line[192] = {0};
        snprintf(
            status_line, sizeof(status_line),
            "Wi-Fi: %s  |  WG Server: %s  |  Tor: %s  |  Adapters: %zu Wi-Fi, %zu Eth",
            nm->wifi_enabled ? "On" : "Off",
            ui->privacy.self_hosted_server.active ? "Active" : "Stopped",
            ui->privacy.tor.enabled ? "On" : "Off",
            nm->wifi_count, nm->eth_count
        );
        waynet_gl_draw_text(gl, card.x + 20.0f, card.y + 48.0f, 0.80f, pal->muted, status_line);

        waynet_gl_throughput_graph(
            gl,
            (waynet_rect_t){card.x + 20.0f, card.y + 84.0f, card.w - 40.0f, 160.0f},
            ui->rx_history,
            ui->tx_history,
            WAYNET_GRAPH_SAMPLES
        );

        waynet_rect_t qcard = {cx, 314.0f, cw, 118.0f};
        waynet_gl_draw_rounded_rect(gl, qcard, 12.0f, pal->surface, pal->border, 1.0f);
        waynet_gl_draw_text(gl, qcard.x + 20.0f, qcard.y + 22.0f, 0.9f, pal->text, "Master Wi-Fi Radio");
        bool wifi_en = nm->wifi_enabled;
        if (waynet_gl_toggle(gl, in, qcard.x + qcard.w - 64.0f, qcard.y + 18.0f, &wifi_en)) {
            (void)waynet_nm_set_wifi_enabled(nm, wifi_en);
        }

        waynet_gl_draw_text(gl, qcard.x + 20.0f, qcard.y + 72.0f, 0.9f, pal->text, "Airplane Mode (rfkill)");
        bool air = nm->airplane_mode;
        if (waynet_gl_toggle(gl, in, qcard.x + qcard.w - 64.0f, qcard.y + 68.0f, &air)) {
            (void)waynet_nm_set_airplane_mode(nm, air);
        }
    } else if (ui->active_tab == WAYNET_TAB_WIFI) {
        if (waynet_gl_button(gl, in, (waynet_rect_t){cx + cw - 110.0f, 16.0f, 110.0f, 32.0f}, "Scan APs", true)) {
            (void)waynet_nm_request_wifi_scan(nm);
            (void)waynet_nm_refresh(nm);
        }

        waynet_rect_t list_box = {cx, 64.0f, cw, h - 92.0f};
        waynet_gl_draw_rounded_rect(gl, list_box, 12.0f, pal->surface, pal->border, 1.0f);

        for (size_t i = 0U; i < nm->wifi_count && i < 10U; ++i) {
            const waynet_connection_profile_t *p = &nm->wifi_networks[i];
            float ry = list_box.y + 16.0f + (float)i * 58.0f;
            waynet_gl_draw_text(gl, list_box.x + 20.0f, ry, 0.92f, p->is_active ? pal->accent : pal->text, p->ssid);

            char meta[128] = {0};
            snprintf(
                meta, sizeof(meta),
                "%s | %s | %d dBm | %u Mbps",
                p->is_active ? "Connected" : "Available",
                p->band == WAYNET_BAND_6GHZ ? "6 GHz" : (p->band == WAYNET_BAND_5GHZ ? "5 GHz" : "2.4 GHz"),
                p->signal_dbm,
                p->link_rx_mbps
            );
            waynet_gl_draw_text(gl, list_box.x + 20.0f, ry + 22.0f, 0.76f, p->is_active ? pal->green : pal->muted, meta);
            waynet_gl_signal_bars(gl, list_box.x + list_box.w - 132.0f, ry + 10.0f, p->signal_percent, p->is_active);

            if (waynet_gl_button(gl, in, (waynet_rect_t){list_box.x + list_box.w - 94.0f, ry + 4.0f, 76.0f, 30.0f}, "Inspect", false)) {
                ui->selected_wifi_idx = (int32_t)i;
                ui->inspector_open = true;
            }
        }
    } else if (ui->active_tab == WAYNET_TAB_ETHERNET) {
        waynet_rect_t card = {cx, 24.0f, cw, 280.0f};
        waynet_gl_draw_rounded_rect(gl, card, 12.0f, pal->surface, pal->border, 1.0f);
        waynet_gl_draw_text(gl, card.x + 20.0f, card.y + 20.0f, 1.0f, pal->text, "Wired Ethernet Interfaces (sd-bus)");
        for (size_t i = 0U; i < nm->eth_count; ++i) {
            const waynet_connection_profile_t *e = &nm->ethernet_adapters[i];
            float ry = card.y + 62.0f + (float)i * 64.0f;
            waynet_gl_draw_text(gl, card.x + 20.0f, ry, 0.92f, pal->text, e->name);
            char info[160] = {0};
            snprintf(
                info, sizeof(info),
                "%s | %u Mbps Full Duplex | MTU %u | MAC %s",
                e->is_active ? "Connected" : "No carrier",
                e->eth_hw.speed_mbps, e->eth_hw.mtu, e->eth_hw.custom_mac
            );
            waynet_gl_draw_text(gl, card.x + 20.0f, ry + 22.0f, 0.76f, e->is_active ? pal->green : pal->muted, info);
            if (waynet_gl_button(gl, in, (waynet_rect_t){card.x + card.w - 130.0f, ry + 4.0f, 112.0f, 30.0f}, "Renew DHCP", false)) {
                (void)waynet_nm_renew_dhcp_lease(nm, e->iface);
            }
        }
    } else if (ui->active_tab == WAYNET_TAB_HOTSPOT) {
        waynet_rect_t card = {cx, 24.0f, cw, 250.0f};
        waynet_gl_draw_rounded_rect(gl, card, 12.0f, pal->surface, pal->border, 1.0f);
        waynet_gl_draw_text(gl, card.x + 20.0f, card.y + 20.0f, 1.0f, pal->text, "Mobile Hotspot (AP Mode + OpenGL QR)");
        waynet_gl_draw_text(gl, card.x + 20.0f, card.y + 52.0f, 0.82f, pal->muted, nm->hotspot.ssid);

        bool hs = nm->hotspot.enabled;
        if (waynet_gl_toggle(gl, in, card.x + 20.0f, card.y + 88.0f, &hs)) {
            nm->hotspot.enabled = hs;
            (void)waynet_nm_toggle_hotspot(nm, &nm->hotspot);
        }

        if (ui->hotspot_qr_tex != 0U) {
            waynet_gl_draw_texture(gl, ui->hotspot_qr_tex, (waynet_rect_t){card.x + card.w - 196.0f, card.y + 36.0f, 168.0f, 168.0f});
        }
    } else if (ui->active_tab == WAYNET_TAB_VPN_TOR) {
        waynet_wg_tunnel_t *srv = &ui->privacy.self_hosted_server;
        waynet_tor_ctx_t *tor = &ui->privacy.tor;

        /* Self-Hosted WireGuard Server Card */
        waynet_rect_t wg_card = {cx, 24.0f, cw, 265.0f};
        waynet_gl_draw_rounded_rect(gl, wg_card, 12.0f, pal->surface, pal->border, 1.0f);
        waynet_gl_draw_text(gl, wg_card.x + 20.0f, wg_card.y + 20.0f, 1.0f, pal->text, "Self-Hosted WireGuard Server (NetworkManager sd-bus)");

        char wg_meta[192] = {0};
        snprintf(
            wg_meta, sizeof(wg_meta),
            "Interface %s | %s | Port %u | Peers: %zu | NAT via %s",
            srv->iface, srv->address_v4, (unsigned)srv->listen_port, srv->peer_count, srv->upstream_iface
        );
        waynet_gl_draw_text(gl, wg_card.x + 20.0f, wg_card.y + 48.0f, 0.78f, srv->active ? pal->green : pal->muted, wg_meta);

        char pub_line[96] = {0};
        snprintf(pub_line, sizeof(pub_line), "Server PubKey: %s", srv->keys.public_key);
        waynet_gl_draw_text(gl, wg_card.x + 20.0f, wg_card.y + 76.0f, 0.74f, pal->muted, pub_line);

        bool wg_on = srv->active;
        waynet_gl_draw_text(gl, wg_card.x + 20.0f, wg_card.y + 114.0f, 0.88f, pal->text, "Enable WireGuard Server");
        if (waynet_gl_toggle(gl, in, wg_card.x + 240.0f, wg_card.y + 110.0f, &wg_on)) {
            if (wg_on) {
                (void)waynet_wg_nm_apply_and_up(nm->bus, srv);
            } else {
                (void)waynet_wg_nm_down(nm->bus, srv);
            }
        }

        if (waynet_gl_button(gl, in, (waynet_rect_t){wg_card.x + 20.0f, wg_card.y + 158.0f, 136.0f, 34.0f}, "Add Peer + QR", true)) {
            waynet_wg_keypair_t kp = {0};
            char pname[48] = {0};
            snprintf(pname, sizeof(pname), "Client %zu", srv->peer_count + 1U);
            if (waynet_wg_server_add_peer(srv, pname, true, &kp)) {
                char pconf[1024] = {0};
                if (waynet_wg_export_peer_conf(srv, srv->peer_count - 1U, kp.private_key, pconf, sizeof(pconf)) > 0U) {
                    if (ui->wg_peer_qr_tex != 0U) {
                        glDeleteTextures(1, &ui->wg_peer_qr_tex);
                    }
                    ui->wg_peer_qr_tex = waynet_qr_create_raw_gl_texture(pconf, 4);
                }
                memset(&kp, 0, sizeof(kp));
            }
        }
        if (waynet_gl_button(gl, in, (waynet_rect_t){wg_card.x + 168.0f, wg_card.y + 158.0f, 152.0f, 34.0f}, "Rotate Server Keys", false)) {
            (void)waynet_wg_generate_keypair(&srv->keys, false);
        }
        if (waynet_gl_button(gl, in, (waynet_rect_t){wg_card.x + 332.0f, wg_card.y + 158.0f, 156.0f, 34.0f}, "Write Fedora Configs", false)) {
            (void)waynet_wg_write_system_configs(srv);
        }

        if (ui->wg_peer_qr_tex != 0U) {
            waynet_gl_draw_texture(gl, ui->wg_peer_qr_tex, (waynet_rect_t){wg_card.x + wg_card.w - 196.0f, wg_card.y + 42.0f, 168.0f, 168.0f});
            waynet_gl_draw_text(gl, wg_card.x + wg_card.w - 194.0f, wg_card.y + 218.0f, 0.72f, pal->muted, "Scan Peer .conf QR");
        }

        /* Tor Network Card */
        waynet_rect_t tor_card = {cx, 308.0f, cw, 220.0f};
        waynet_gl_draw_rounded_rect(gl, tor_card, 12.0f, pal->surface, pal->border, 1.0f);
        waynet_gl_draw_text(gl, tor_card.x + 20.0f, tor_card.y + 20.0f, 1.0f, pal->text, "Tor Anonymity & Onion Routing (systemd sd-bus + ControlPort 9051)");

        char tor_status[192] = {0};
        snprintf(
            tor_status, sizeof(tor_status),
            "Status: %s (%u%%) | SOCKS5 127.0.0.1:%u | DNSPort %u | Circuit #%u",
            tor->enabled ? "Running" : "Stopped",
            (unsigned)tor->bootstrap_percent,
            (unsigned)tor->socks_port,
            (unsigned)tor->dns_port,
            (unsigned)tor->circuit_id
        );
        waynet_gl_draw_text(gl, tor_card.x + 20.0f, tor_card.y + 50.0f, 0.78f, tor->enabled ? pal->green : pal->muted, tor_status);

        bool tor_on = tor->enabled;
        waynet_gl_draw_text(gl, tor_card.x + 20.0f, tor_card.y + 90.0f, 0.88f, pal->text, "Enable Tor Daemon (tor.service)");
        if (waynet_gl_toggle(gl, in, tor_card.x + tor_card.w - 64.0f, tor_card.y + 86.0f, &tor_on)) {
            if (tor_on) {
                (void)waynet_tor_start(nm->bus, tor);
            } else {
                (void)waynet_tor_stop(nm->bus, tor);
            }
        }

        char circuit_str[224] = {0};
        snprintf(
            circuit_str, sizeof(circuit_str),
            "Circuit: Host -> %s (%s) -> %s (%s) -> %s (%s)",
            tor->hops[0].nickname, tor->hops[0].country_code,
            tor->hops[1].nickname, tor->hops[1].country_code,
            tor->hops[2].nickname, tor->hops[2].country_code
        );
        waynet_gl_draw_text(gl, tor_card.x + 20.0f, tor_card.y + 132.0f, 0.78f, pal->text, circuit_str);

        if (waynet_gl_button(gl, in, (waynet_rect_t){tor_card.x + 20.0f, tor_card.y + 168.0f, 160.0f, 34.0f}, "New Circuit (NEWNYM)", true)) {
            (void)waynet_tor_newnym(tor);
        }
        if (waynet_gl_button(gl, in, (waynet_rect_t){tor_card.x + 192.0f, tor_card.y + 168.0f, 152.0f, 34.0f}, "Write torrc.d", false)) {
            (void)waynet_tor_write_system_config(tor);
        }
    } else if (ui->active_tab == WAYNET_TAB_DIAGNOSTICS) {
        waynet_rect_t card = {cx, 24.0f, cw, 220.0f};
        waynet_gl_draw_rounded_rect(gl, card, 12.0f, pal->surface, pal->border, 1.0f);
        waynet_gl_draw_text(gl, card.x + 20.0f, card.y + 20.0f, 1.0f, pal->text, "Fedora 44 / 45 Kernel & NetworkManager Diagnostics");
        char kline[192] = {0};
        const char *kstatus = nm->kernel.meets_f45_mlo ? "PASS Fedora 45+ (>= 7.3.1 Wi-Fi 7 MLO)"
                            : nm->kernel.meets_minimum ? "PASS Fedora 44+ (>= 6.14.0)"
                                                       : "WARN < 6.14.0";
        snprintf(kline, sizeof(kline), "Kernel: %s (%s)", nm->kernel.release_str, kstatus);
        waynet_gl_draw_text(gl, card.x + 20.0f, card.y + 56.0f, 0.84f, nm->kernel.meets_minimum ? pal->green : pal->muted, kline);
        waynet_gl_draw_text(gl, card.x + 20.0f, card.y + 86.0f, 0.84f, pal->text, "IPC: systemd sd-bus -> org.freedesktop.NetworkManager (Zero GTK / Zero Qt)");
        waynet_gl_draw_text(gl, card.x + 20.0f, card.y + 116.0f, 0.78f, pal->muted, "Recovery CLI: waynet-ctl paths  |  sudo waynet-ctl emergency-restore");
    } else if (ui->active_tab == WAYNET_TAB_SETTINGS) {
        waynet_rect_t card = {cx, 24.0f, cw, 260.0f};
        waynet_gl_draw_rounded_rect(gl, card, 12.0f, pal->surface, pal->border, 1.0f);
        waynet_gl_draw_text(gl, card.x + 20.0f, card.y + 20.0f, 1.0f, pal->text, "Appearance & Compositor Theme");

        char tstatus[160] = {0};
        snprintf(
            tstatus, sizeof(tstatus),
            "Active source: %s  |  Portal scheme: %s",
            pal->from_compositor ? "Desktop / Compositor Theme (XDG Portal)" : "WayNet Static Color Scheme",
            theme->portal_scheme_found ? (theme->portal_color_scheme == 1U ? "Dark" : "Light") : "Not set"
        );
        waynet_gl_draw_text(gl, card.x + 20.0f, card.y + 52.0f, 0.80f, pal->muted, tstatus);

        waynet_gl_draw_text(gl, card.x + 20.0f, card.y + 96.0f, 0.88f, pal->text, "Prefer Desktop / Compositor Theme");
        bool pref = theme->prefer_compositor_theme;
        if (waynet_gl_toggle(gl, in, card.x + card.w - 64.0f, card.y + 92.0f, &pref)) {
            theme->prefer_compositor_theme = pref;
            waynet_theme_resolve(theme);
        }

        waynet_gl_draw_text(gl, card.x + 20.0f, card.y + 150.0f, 0.88f, pal->text, "Theme Mode");
        if (waynet_gl_button(gl, in, (waynet_rect_t){card.x + 20.0f, card.y + 184.0f, 128.0f, 34.0f}, "Compositor", theme->mode == WAYNET_THEME_COMPOSITOR)) {
            theme->mode = WAYNET_THEME_COMPOSITOR;
            waynet_theme_resolve(theme);
        }
        if (waynet_gl_button(gl, in, (waynet_rect_t){card.x + 158.0f, card.y + 184.0f, 96.0f, 34.0f}, "Light", theme->mode == WAYNET_THEME_LIGHT)) {
            theme->mode = WAYNET_THEME_LIGHT;
            waynet_theme_resolve(theme);
        }
        if (waynet_gl_button(gl, in, (waynet_rect_t){card.x + 264.0f, card.y + 184.0f, 96.0f, 34.0f}, "Dark", theme->mode == WAYNET_THEME_DARK)) {
            theme->mode = WAYNET_THEME_DARK;
            waynet_theme_resolve(theme);
        }
    }
}
