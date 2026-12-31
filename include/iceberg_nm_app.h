#ifndef ICEBERG_NM_APP_H
#define ICEBERG_NM_APP_H

#include "iceberg_nm_gl.h"
#include "iceberg_nm_nm.h"
#include "iceberg_nm_theme.h"
#include "iceberg_nm_wg_tor.h"
#include "iceberg_nm_wl.h"

constexpr size_t ICEBERG_NM_GRAPH_SAMPLES = 32U;

enum iceberg_nm_tab : uint8_t {
    ICEBERG_NM_TAB_OVERVIEW = 0,
    ICEBERG_NM_TAB_WIFI,
    ICEBERG_NM_TAB_ETHERNET,
    ICEBERG_NM_TAB_HOTSPOT,
    ICEBERG_NM_TAB_VPN_TOR,
    ICEBERG_NM_TAB_DIAGNOSTICS,
    ICEBERG_NM_TAB_SETTINGS,
};

enum iceberg_nm_sudo_action : uint8_t {
    ICEBERG_NM_SUDO_NONE = 0,
    ICEBERG_NM_SUDO_WG_WRITE,
    ICEBERG_NM_SUDO_WG_START,
    ICEBERG_NM_SUDO_WG_STOP,
    ICEBERG_NM_SUDO_TOR_WRITE,
    ICEBERG_NM_SUDO_TOR_START,
    ICEBERG_NM_SUDO_TOR_STOP,
};

typedef struct iceberg_nm_ui_state {
    enum iceberg_nm_tab active_tab;
    int32_t selected_wifi_idx; /* -1 = none */
    bool inspector_open;
    int32_t focused_field;     /* 0 = none */
    uint8_t vpn_subtab;        /* 0 = WireGuard, 1 = Tor */
    float vpn_scroll_y;

    char wg_port_buf[16];
    char tor_socks_buf[16];
    char tor_dns_buf[16];
    char status_toast[160];

    /* In-app sudo privilege elevation modal */
    bool sudo_modal_open;
    enum iceberg_nm_sudo_action sudo_action;
    char sudo_prompt_desc[160];
    char sudo_password[128];
    char sudo_error[160];

    GLuint hotspot_qr_tex;
    GLuint wg_peer_qr_tex;
    iceberg_nm_privacy_ctx_t privacy;
    iceberg_nm_throughput_sample_t prev_sample;
    float rx_history[ICEBERG_NM_GRAPH_SAMPLES];
    float tx_history[ICEBERG_NM_GRAPH_SAMPLES];
} iceberg_nm_ui_state_t;

void iceberg_nm_ui_init(iceberg_nm_ui_state_t *ui, const iceberg_nm_nm_ctx_t *nm);
void iceberg_nm_ui_sample_telemetry(iceberg_nm_ui_state_t *ui, const iceberg_nm_nm_ctx_t *nm);
void iceberg_nm_ui_render_frame(
    iceberg_nm_ui_state_t *ui,
    iceberg_nm_wl_window_t *win,
    iceberg_nm_gl_ctx_t *gl,
    iceberg_nm_nm_ctx_t *nm,
    iceberg_nm_theme_ctx_t *theme
);
void iceberg_nm_ui_shutdown(iceberg_nm_ui_state_t *ui);

#endif /* ICEBERG_NM_APP_H */
