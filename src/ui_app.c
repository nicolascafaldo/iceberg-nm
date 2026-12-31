#include "iceberg_nm_app.h"

#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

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
    const iceberg_nm_input_state_t *in = &win->input;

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

        constexpr float content_h = 1090.0f;
        float max_scroll = fmaxf(0.0f, content_h - h + 40.0f);
        if (in->scroll_delta_y != 0.0) {
            ui->vpn_scroll_y += (float)in->scroll_delta_y * 2.5f;
            if (ui->vpn_scroll_y < 0.0f) ui->vpn_scroll_y = 0.0f;
            if (ui->vpn_scroll_y > max_scroll) ui->vpn_scroll_y = max_scroll;
        }

        float y = 20.0f - ui->vpn_scroll_y;
        float inner_w = cw - 40.0f;
        float col_gap = 16.0f;
        float col_w = (inner_w - col_gap) * 0.5f;

        /* Status / Help Banner */
        iceberg_nm_rect_t banner = {cx, y, cw, 38.0f};
        iceberg_nm_gl_draw_rounded_rect(gl, banner, 8.0f, pal->accent_soft, pal->border, 1.0f);
        iceberg_nm_gl_draw_text(gl, banner.x + 14.0f, banner.y + 11.0f, 0.76f, pal->text, ui->status_toast);
        y += 50.0f;

        /* ---------------- Card 1: Self-Hosted WireGuard Server ---------------- */
        iceberg_nm_rect_t wg_card = {cx, y, cw, 575.0f};
        iceberg_nm_gl_draw_rounded_rect(gl, wg_card, 12.0f, pal->surface, pal->border, 1.0f);

        float wx = wg_card.x + 20.0f;
        float wx2 = wx + col_w + col_gap;
        float wy = wg_card.y + 18.0f;

        iceberg_nm_gl_draw_text(gl, wx, wy, 1.0f, pal->text, "WireGuard VPN Server (Pre-Configured)");
        bool wg_on = srv->active;
        iceberg_nm_gl_draw_text(gl, wg_card.x + wg_card.w - 134.0f, wy + 3.0f, 0.80f, wg_on ? pal->green : pal->muted, wg_on ? "Active" : "Stopped");
        if (iceberg_nm_gl_toggle(gl, in, wg_card.x + wg_card.w - 64.0f, wy - 2.0f, &wg_on)) {
            if (wg_on) {
                if (iceberg_nm_wg_nm_apply_and_up(nm->bus, srv)) {
                    snprintf(ui->status_toast, sizeof(ui->status_toast), "WireGuard server '%s' started via NetworkManager.", srv->iface);
                } else {
                    snprintf(ui->status_toast, sizeof(ui->status_toast), "Failed to start WireGuard (check permissions / wg-tools).");
                }
            } else {
                (void)iceberg_nm_wg_nm_down(nm->bus, srv);
                snprintf(ui->status_toast, sizeof(ui->status_toast), "WireGuard server '%s' stopped.", srv->iface);
            }
        }
        wy += 26.0f;
        iceberg_nm_gl_draw_text(gl, wx, wy, 0.74f, pal->muted,
            "Host a private VPN on this PC. Safe defaults are pre-filled; click any box to edit (scroll for Tor).");
        wy += 28.0f;

        /* Row 1: Interface Name | VPN Subnet */
        iceberg_nm_gl_draw_text(gl, wx, wy, 0.78f, pal->text, "Interface Name (auto)");
        iceberg_nm_gl_draw_text(gl, wx2, wy, 0.78f, pal->text, "VPN Subnet IPv4 (auto)");
        wy += 18.0f;
        (void)iceberg_nm_gl_text_input(gl, in, (iceberg_nm_rect_t){wx, wy, col_w, 30.0f}, 101, &ui->focused_field, srv->iface, sizeof(srv->iface), "wg0", false);
        (void)iceberg_nm_gl_text_input(gl, in, (iceberg_nm_rect_t){wx2, wy, col_w, 30.0f}, 102, &ui->focused_field, srv->address_v4, sizeof(srv->address_v4), "10.200.45.1/24", false);
        wy += 34.0f;
        iceberg_nm_gl_draw_text(gl, wx, wy, 0.68f, pal->muted, "Virtual WireGuard device created on Linux");
        iceberg_nm_gl_draw_text(gl, wx2, wy, 0.68f, pal->muted, "Private LAN subnet assigned to VPN peers");
        wy += 22.0f;

        /* Row 2: Listen Port | Upstream Interface */
        iceberg_nm_gl_draw_text(gl, wx, wy, 0.78f, pal->text, "UDP Listen Port (auto)");
        iceberg_nm_gl_draw_text(gl, wx2, wy, 0.78f, pal->text, "Internet / NAT Interface (auto-detected)");
        wy += 18.0f;
        if (iceberg_nm_gl_text_input(gl, in, (iceberg_nm_rect_t){wx, wy, col_w, 30.0f}, 103, &ui->focused_field, ui->wg_port_buf, sizeof(ui->wg_port_buf), "51820", true)) {
            srv->listen_port = parse_port_u16(ui->wg_port_buf, 51820U);
        }
        (void)iceberg_nm_gl_text_input(gl, in, (iceberg_nm_rect_t){wx2, wy, col_w, 30.0f}, 104, &ui->focused_field, srv->upstream_iface, sizeof(srv->upstream_iface), "wlp0s20u13", false);
        wy += 34.0f;
        iceberg_nm_gl_draw_text(gl, wx, wy, 0.68f, pal->muted, "Forward this UDP port on your router");
        iceberg_nm_gl_draw_text(gl, wx2, wy, 0.68f, pal->muted, "Active Wi-Fi/Ethernet sharing internet to peers");
        wy += 22.0f;

        /* Row 3: Public Endpoint (blank by default) | Client DNS */
        iceberg_nm_gl_draw_text(gl, wx, wy, 0.78f, srv->public_endpoint[0] == '\0' ? pal->accent : pal->text,
            "Public Endpoint (required for remote peers)");
        iceberg_nm_gl_draw_text(gl, wx2, wy, 0.78f, pal->text, "Client DNS Servers (auto)");
        wy += 18.0f;
        (void)iceberg_nm_gl_text_input(gl, in, (iceberg_nm_rect_t){wx, wy, col_w, 30.0f}, 105, &ui->focused_field,
            srv->public_endpoint, sizeof(srv->public_endpoint), "your.public.ip:51820 (blank)", false);
        (void)iceberg_nm_gl_text_input(gl, in, (iceberg_nm_rect_t){wx2, wy, col_w, 30.0f}, 106, &ui->focused_field,
            srv->dns, sizeof(srv->dns), "1.1.1.1, 9.9.9.9", false);
        wy += 34.0f;
        iceberg_nm_gl_draw_text(gl, wx, wy, 0.68f, pal->muted, "Left blank: enter your WAN IP or DDNS:port");
        iceberg_nm_gl_draw_text(gl, wx2, wy, 0.68f, pal->muted, "DNS servers pushed to connected phones/laptops");
        wy += 26.0f;

        /* Quick Toggles with clear explanations */
        iceberg_nm_gl_draw_text(gl, wx, wy, 0.80f, pal->text, "NAT Masquerade & IP Forwarding");
        iceberg_nm_gl_draw_text(gl, wx, wy + 17.0f, 0.68f, pal->muted, "Allows VPN peers to reach the internet through this PC");
        bool nat_on = srv->enable_nat_masquerade;
        if (iceberg_nm_gl_toggle(gl, in, wg_card.x + wg_card.w - 64.0f, wy + 4.0f, &nat_on)) {
            srv->enable_nat_masquerade = nat_on;
            srv->enable_ip_forward = nat_on;
        }
        wy += 40.0f;

        iceberg_nm_gl_draw_text(gl, wx, wy, 0.80f, pal->text, "Firewall Kill-Switch (nftables)");
        iceberg_nm_gl_draw_text(gl, wx, wy + 17.0f, 0.68f, pal->muted, "Blocks non-VPN traffic if tunnel drops (reset: sudo iceberg-nm-ctl flush-firewall)");
        (void)iceberg_nm_gl_toggle(gl, in, wg_card.x + wg_card.w - 64.0f, wy + 4.0f, &srv->kill_switch);
        wy += 40.0f;

        iceberg_nm_gl_draw_text(gl, wx, wy, 0.80f, pal->text, "Route WireGuard Clients Through Tor");
        iceberg_nm_gl_draw_text(gl, wx, wy + 17.0f, 0.68f, pal->muted, "Forwards connected VPN devices over Tor TransPort & DNSPort");
        (void)iceberg_nm_gl_toggle(gl, in, wg_card.x + wg_card.w - 64.0f, wy + 4.0f, &srv->route_clients_via_tor);
        wy += 44.0f;

        /* Bottom section: Keys & Actions on left, QR code on right */
        float qr_size = 132.0f;
        float left_w = inner_w - qr_size - 24.0f;
        float btn_w = (left_w - 10.0f) * 0.5f;

        char key_info[128] = {0};
        snprintf(key_info, sizeof(key_info), "Auto Key (Curve25519): %.28s...  |  Peers: %zu", srv->keys.public_key, srv->peer_count);
        iceberg_nm_gl_draw_text(gl, wx, wy, 0.72f, pal->muted, key_info);
        wy += 24.0f;

        if (iceberg_nm_gl_button(gl, in, (iceberg_nm_rect_t){wx, wy, btn_w, 34.0f}, "Add Peer + QR", true)) {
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
                        ? "Added %s QR (note: Public Endpoint is blank; fill it in & add peer for remote scan)."
                        : "Added %s and refreshed WireGuard QR code.",
                    pname);
            }
        }
        if (iceberg_nm_gl_button(gl, in, (iceberg_nm_rect_t){wx + btn_w + 10.0f, wy, btn_w, 34.0f}, "Write Fedora Configs", false)) {
            if (iceberg_nm_wg_write_system_configs(srv, tor)) {
                snprintf(ui->status_toast, sizeof(ui->status_toast), "Wrote /etc/wireguard/%s.conf, nftables, and sysctl configs.", srv->iface);
            } else {
                snprintf(ui->status_toast, sizeof(ui->status_toast), "Write failed (run with root/sudo or check /etc/wireguard permissions).");
            }
        }
        wy += 42.0f;

        if (iceberg_nm_gl_button(gl, in, (iceberg_nm_rect_t){wx, wy, btn_w, 34.0f}, "Rotate Server Keys", false)) {
            (void)iceberg_nm_wg_generate_keypair(&srv->keys, false);
            snprintf(ui->status_toast, sizeof(ui->status_toast), "Generated fresh Curve25519 WireGuard server keypair.");
        }
        if (iceberg_nm_gl_button(gl, in, (iceberg_nm_rect_t){wx + btn_w + 10.0f, wy, btn_w, 34.0f}, "Reset WG Defaults", false)) {
            iceberg_nm_wg_init_default_server(srv, detect_active_upstream(nm));
            sync_privacy_text_buffers(ui);
            snprintf(ui->status_toast, sizeof(ui->status_toast), "Reset WireGuard server fields to auto-detected defaults.");
        }

        if (ui->wg_peer_qr_tex != 0U) {
            float qx = wg_card.x + wg_card.w - qr_size - 24.0f;
            float qy = wg_card.y + wg_card.h - qr_size - 32.0f;
            iceberg_nm_gl_draw_rounded_rect(
                gl,
                (iceberg_nm_rect_t){qx - 6.0f, qy - 6.0f, qr_size + 12.0f, qr_size + 12.0f},
                8.0f,
                (iceberg_nm_color_t){1.0f, 1.0f, 1.0f, 1.0f},
                pal->border,
                1.0f
            );
            iceberg_nm_gl_draw_texture(gl, ui->wg_peer_qr_tex, (iceberg_nm_rect_t){qx, qy, qr_size, qr_size});
            iceberg_nm_gl_draw_text(gl, qx + 6.0f, qy + qr_size + 10.0f, 0.70f, pal->muted, "Scan Peer .conf QR");
        }

        y += wg_card.h + 20.0f;

        /* ---------------- Card 2: Tor Anonymity & Onion Routing ---------------- */
        iceberg_nm_rect_t tor_card = {cx, y, cw, 425.0f};
        iceberg_nm_gl_draw_rounded_rect(gl, tor_card, 12.0f, pal->surface, pal->border, 1.0f);

        float tx = tor_card.x + 20.0f;
        float tx2 = tx + col_w + col_gap;
        float ty = tor_card.y + 18.0f;

        iceberg_nm_gl_draw_text(gl, tx, ty, 1.0f, pal->text, "Tor Anonymity & Onion Routing (Pre-Configured)");
        bool tor_on = tor->enabled;
        char tor_badge[32] = {0};
        if (tor_on) {
            snprintf(tor_badge, sizeof(tor_badge), "Running (%u%%)", (unsigned)tor->bootstrap_percent);
        } else {
            snprintf(tor_badge, sizeof(tor_badge), "Stopped");
        }
        iceberg_nm_gl_draw_text(gl, tor_card.x + tor_card.w - 165.0f, ty + 3.0f, 0.78f, tor_on ? pal->green : pal->muted, tor_badge);
        if (iceberg_nm_gl_toggle(gl, in, tor_card.x + tor_card.w - 64.0f, ty - 2.0f, &tor_on)) {
            if (tor_on) {
                if (iceberg_nm_tor_start(nm->bus, tor)) {
                    snprintf(ui->status_toast, sizeof(ui->status_toast), "Started tor.service (SOCKS5 on 127.0.0.1:%u).", (unsigned)tor->socks_port);
                } else {
                    snprintf(ui->status_toast, sizeof(ui->status_toast), "Failed to start tor.service (is tor installed?).");
                }
            } else {
                (void)iceberg_nm_tor_stop(nm->bus, tor);
                snprintf(ui->status_toast, sizeof(ui->status_toast), "Stopped tor.service.");
            }
        }
        ty += 26.0f;
        iceberg_nm_gl_draw_text(gl, tx, ty, 0.74f, pal->muted,
            "Ports are pre-set for Fedora tor.service. Leave Exit Country & Bridges blank for automatic routing.");
        ty += 28.0f;

        /* Routing Mode selector */
        iceberg_nm_gl_draw_text(gl, tx, ty + 6.0f, 0.80f, pal->text, "Routing Mode:");
        if (iceberg_nm_gl_button(gl, in, (iceberg_nm_rect_t){tx + 115.0f, ty, 130.0f, 30.0f}, "SOCKS5 Proxy", tor->mode == ICEBERG_NM_TOR_SOCKS5)) {
            tor->mode = ICEBERG_NM_TOR_SOCKS5;
        }
        if (iceberg_nm_gl_button(gl, in, (iceberg_nm_rect_t){tx + 255.0f, ty, 130.0f, 30.0f}, "Transparent", tor->mode == ICEBERG_NM_TOR_TRANSPARENT)) {
            tor->mode = ICEBERG_NM_TOR_TRANSPARENT;
        }
        ty += 36.0f;
        iceberg_nm_gl_draw_text(gl, tx, ty, 0.70f, pal->muted,
            tor->mode == ICEBERG_NM_TOR_SOCKS5
                ? "SOCKS5 (recommended): apps connect via socks5h://127.0.0.1:9050 without altering system routes."
                : "Transparent: routes traffic via Tor TransPort (9040) + DNSPort (9053) using nftables.");
        ty += 24.0f;

        /* Row 1: SOCKS5 Port | DNS Port */
        iceberg_nm_gl_draw_text(gl, tx, ty, 0.78f, pal->text, "SOCKS5 Proxy Port (auto)");
        iceberg_nm_gl_draw_text(gl, tx2, ty, 0.78f, pal->text, "Tor DNS Port (auto)");
        ty += 18.0f;
        if (iceberg_nm_gl_text_input(gl, in, (iceberg_nm_rect_t){tx, ty, col_w, 30.0f}, 201, &ui->focused_field, ui->tor_socks_buf, sizeof(ui->tor_socks_buf), "9050", true)) {
            tor->socks_port = parse_port_u16(ui->tor_socks_buf, 9050U);
        }
        if (iceberg_nm_gl_text_input(gl, in, (iceberg_nm_rect_t){tx2, ty, col_w, 30.0f}, 202, &ui->focused_field, ui->tor_dns_buf, sizeof(ui->tor_dns_buf), "9053", true)) {
            tor->dns_port = parse_port_u16(ui->tor_dns_buf, 9053U);
        }
        ty += 34.0f;
        iceberg_nm_gl_draw_text(gl, tx, ty, 0.68f, pal->muted, "Local proxy port for browsers & CLI apps");
        iceberg_nm_gl_draw_text(gl, tx2, ty, 0.68f, pal->muted, "Local DNS resolver port inside Tor");
        ty += 22.0f;

        /* Row 2: Exit Country (optional blank) | Bridge Line (optional blank) */
        iceberg_nm_gl_draw_text(gl, tx, ty, 0.78f, pal->text, "Exit Country (optional, blank = auto)");
        iceberg_nm_gl_draw_text(gl, tx2, ty, 0.78f, pal->text, "Bridge Line (optional, blank = direct)");
        ty += 18.0f;
        (void)iceberg_nm_gl_text_input(gl, in, (iceberg_nm_rect_t){tx, ty, col_w, 30.0f}, 203, &ui->focused_field,
            tor->exit_nodes, sizeof(tor->exit_nodes), "e.g. {ch},{is},{de} (auto if blank)", false);
        if (iceberg_nm_gl_text_input(gl, in, (iceberg_nm_rect_t){tx2, ty, col_w, 30.0f}, 204, &ui->focused_field,
                tor->custom_bridges, sizeof(tor->custom_bridges), "obfs4 ... (direct if blank)", false)) {
            tor->bridge_type = (tor->custom_bridges[0] != '\0') ? ICEBERG_NM_BRIDGE_OBFS4 : ICEBERG_NM_BRIDGE_NONE;
        }
        ty += 34.0f;
        iceberg_nm_gl_draw_text(gl, tx, ty, 0.68f, pal->muted, "Leave blank for best automatic global exit relay");
        iceberg_nm_gl_draw_text(gl, tx2, ty, 0.68f, pal->muted, "Paste an obfs4 bridge only if ISP blocks Tor");
        ty += 26.0f;

        /* DNS over Tor toggle */
        iceberg_nm_gl_draw_text(gl, tx, ty, 0.80f, pal->text, "DNS over Tor (Prevent DNS Leaks)");
        iceberg_nm_gl_draw_text(gl, tx, ty + 17.0f, 0.68f, pal->muted, "Resolves hostnames through Tor DNSPort instead of your ISP");
        (void)iceberg_nm_gl_toggle(gl, in, tor_card.x + tor_card.w - 64.0f, ty + 4.0f, &tor->dns_over_tor);
        ty += 44.0f;

        /* Circuit summary + Action Buttons */
        char circuit_str[224] = {0};
        snprintf(
            circuit_str, sizeof(circuit_str),
            "Circuit #%u: Host -> %s (%s) -> %s (%s) -> %s (%s)",
            (unsigned)tor->circuit_id,
            tor->hops[0].nickname, tor->hops[0].country_code,
            tor->hops[1].nickname, tor->hops[1].country_code,
            tor->hops[2].nickname, tor->hops[2].country_code
        );
        iceberg_nm_gl_draw_text(gl, tx, ty, 0.74f, pal->muted, circuit_str);
        ty += 24.0f;

        float tbtn_w = (inner_w - 20.0f) / 3.0f;
        if (iceberg_nm_gl_button(gl, in, (iceberg_nm_rect_t){tx, ty, tbtn_w, 34.0f}, "New Circuit (NEWNYM)", true)) {
            if (iceberg_nm_tor_newnym(tor)) {
                snprintf(ui->status_toast, sizeof(ui->status_toast), "Requested fresh Tor circuit via ControlPort %u.", (unsigned)tor->control_port);
            } else {
                snprintf(ui->status_toast, sizeof(ui->status_toast), "NEWNYM sent (start Tor first for live circuit rotation).");
            }
        }
        if (iceberg_nm_gl_button(gl, in, (iceberg_nm_rect_t){tx + tbtn_w + 10.0f, ty, tbtn_w, 34.0f}, "Write torrc.d", false)) {
            bool ok = iceberg_nm_tor_write_system_config(tor);
            snprintf(ui->status_toast, sizeof(ui->status_toast),
                ok ? "Wrote /etc/tor/torrc.d/99-iceberg-nm.conf."
                   : "Failed to write /etc/tor/torrc.d/99-iceberg-nm.conf (needs root/sudo).");
        }
        if (iceberg_nm_gl_button(gl, in, (iceberg_nm_rect_t){tx + (tbtn_w + 10.0f) * 2.0f, ty, tbtn_w, 34.0f}, "Reset Tor Defaults", false)) {
            iceberg_nm_tor_init(tor);
            sync_privacy_text_buffers(ui);
            snprintf(ui->status_toast, sizeof(ui->status_toast), "Reset Tor settings to Fedora defaults (SOCKS5 9050, DNS 9053).");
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
}
