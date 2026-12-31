#ifndef WAYNET_NM_H
#define WAYNET_NM_H

#include "waynet_types.h"
#include <systemd/sd-bus.h>

/* Direct D-Bus org.freedesktop.NetworkManager context via sd-bus (zero GLib/GTK/Qt) */
typedef struct waynet_nm_ctx {
    sd_bus *bus;
    waynet_kernel_info_t kernel;

    bool wifi_enabled;
    bool airplane_mode;
    enum waynet_ask_join_mode ask_to_join;
    enum waynet_hotspot_join_mode auto_join_hotspot;
    enum waynet_mac_mode global_random_mac;

    size_t wifi_count;
    waynet_connection_profile_t wifi_networks[WAYNET_MAX_NETWORKS];

    size_t eth_count;
    waynet_connection_profile_t ethernet_adapters[WAYNET_MAX_ADAPTERS];

    waynet_hotspot_cfg_t hotspot;
    bool dirty;
} waynet_nm_ctx_t;

[[nodiscard]] bool waynet_check_kernel_version(waynet_kernel_info_t *out_info);

[[nodiscard]] waynet_nm_ctx_t *waynet_nm_create(void);
void waynet_nm_destroy(waynet_nm_ctx_t *ctx);

[[nodiscard]] int waynet_nm_get_fd(const waynet_nm_ctx_t *ctx);
void waynet_nm_process_bus(waynet_nm_ctx_t *ctx);

/* Direct D-Bus org.freedesktop.NetworkManager operations */
bool waynet_nm_refresh(waynet_nm_ctx_t *ctx);
bool waynet_nm_set_wifi_enabled(waynet_nm_ctx_t *ctx, bool enabled);
bool waynet_nm_set_airplane_mode(waynet_nm_ctx_t *ctx, bool enabled);
bool waynet_nm_request_wifi_scan(waynet_nm_ctx_t *ctx);

bool waynet_nm_connect_wifi(
    waynet_nm_ctx_t *ctx,
    const char *ssid,
    const char *passphrase,
    enum waynet_security_type security,
    bool hidden,
    bool auto_join
);

bool waynet_nm_commit_profile(
    waynet_nm_ctx_t *ctx,
    const waynet_connection_profile_t *profile
);

bool waynet_nm_forget_connection(waynet_nm_ctx_t *ctx, const char *uuid);
bool waynet_nm_renew_dhcp_lease(waynet_nm_ctx_t *ctx, const char *iface);
bool waynet_nm_toggle_hotspot(waynet_nm_ctx_t *ctx, const waynet_hotspot_cfg_t *cfg);

/* Live kernel /sys/class/net throughput telemetry with C23 checked arithmetic */
[[nodiscard]] bool waynet_read_iface_throughput(
    const char *iface,
    const waynet_throughput_sample_t *prev,
    waynet_throughput_sample_t *out_curr
);

#endif /* WAYNET_NM_H */
