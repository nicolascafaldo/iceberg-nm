#ifndef WAYNET_APP_H
#define WAYNET_APP_H

#include "waynet_gl.h"
#include "waynet_nm.h"
#include "waynet_theme.h"
#include "waynet_wg_tor.h"
#include "waynet_wl.h"

constexpr size_t WAYNET_GRAPH_SAMPLES = 32U;

enum waynet_tab : uint8_t {
    WAYNET_TAB_OVERVIEW = 0,
    WAYNET_TAB_WIFI,
    WAYNET_TAB_ETHERNET,
    WAYNET_TAB_HOTSPOT,
    WAYNET_TAB_VPN_TOR,
    WAYNET_TAB_DIAGNOSTICS,
    WAYNET_TAB_SETTINGS,
};

typedef struct waynet_ui_state {
    enum waynet_tab active_tab;
    int32_t selected_wifi_idx; /* -1 = none */
    bool inspector_open;

    GLuint hotspot_qr_tex;
    GLuint wg_peer_qr_tex;
    waynet_privacy_ctx_t privacy;
    waynet_throughput_sample_t prev_sample;
    float rx_history[WAYNET_GRAPH_SAMPLES];
    float tx_history[WAYNET_GRAPH_SAMPLES];
} waynet_ui_state_t;

void waynet_ui_init(waynet_ui_state_t *ui, const waynet_nm_ctx_t *nm);
void waynet_ui_sample_telemetry(waynet_ui_state_t *ui, const waynet_nm_ctx_t *nm);
void waynet_ui_render_frame(
    waynet_ui_state_t *ui,
    waynet_wl_window_t *win,
    waynet_gl_ctx_t *gl,
    waynet_nm_ctx_t *nm,
    waynet_theme_ctx_t *theme
);
void waynet_ui_shutdown(waynet_ui_state_t *ui);

#endif /* WAYNET_APP_H */
