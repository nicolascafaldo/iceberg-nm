#ifndef ICEBERG_NM_NM_H
#define ICEBERG_NM_NM_H

#include "iceberg_nm_types.h"
#include <systemd/sd-bus.h>

/* Direct D-Bus org.freedesktop.NetworkManager context via sd-bus (zero GLib/GTK/Qt) */
typedef struct iceberg_nm_nm_ctx {
    sd_bus *bus;
    iceberg_nm_kernel_info_t kernel;

    bool wifi_enabled;
    bool airplane_mode;
    enum iceberg_nm_ask_join_mode ask_to_join;
    enum iceberg_nm_hotspot_join_mode auto_join_hotspot;
    enum iceberg_nm_mac_mode global_random_mac;

    size_t wifi_count;
    iceberg_nm_connection_profile_t wifi_networks[ICEBERG_NM_MAX_NETWORKS];

    size_t eth_count;
    iceberg_nm_connection_profile_t ethernet_adapters[ICEBERG_NM_MAX_ADAPTERS];

    iceberg_nm_hotspot_cfg_t hotspot;
    bool dirty;
} iceberg_nm_nm_ctx_t;

[[nodiscard]] bool iceberg_nm_check_kernel_version(iceberg_nm_kernel_info_t *out_info);

[[nodiscard]] iceberg_nm_nm_ctx_t *iceberg_nm_nm_create(void);
void iceberg_nm_nm_destroy(iceberg_nm_nm_ctx_t *ctx);

[[nodiscard]] int iceberg_nm_nm_get_fd(const iceberg_nm_nm_ctx_t *ctx);
void iceberg_nm_nm_process_bus(iceberg_nm_nm_ctx_t *ctx);

/* Direct D-Bus org.freedesktop.NetworkManager operations */
bool iceberg_nm_nm_refresh(iceberg_nm_nm_ctx_t *ctx);
bool iceberg_nm_nm_set_wifi_enabled(iceberg_nm_nm_ctx_t *ctx, bool enabled);
bool iceberg_nm_nm_set_airplane_mode(iceberg_nm_nm_ctx_t *ctx, bool enabled);
bool iceberg_nm_nm_request_wifi_scan(iceberg_nm_nm_ctx_t *ctx);

bool iceberg_nm_nm_connect_wifi(
    iceberg_nm_nm_ctx_t *ctx,
    const char *ssid,
    const char *passphrase,
    enum iceberg_nm_security_type security,
    bool hidden,
    bool auto_join
);

bool iceberg_nm_nm_commit_profile(
    iceberg_nm_nm_ctx_t *ctx,
    const iceberg_nm_connection_profile_t *profile
);

bool iceberg_nm_nm_forget_connection(iceberg_nm_nm_ctx_t *ctx, const char *uuid);
bool iceberg_nm_nm_renew_dhcp_lease(iceberg_nm_nm_ctx_t *ctx, const char *iface);
bool iceberg_nm_nm_toggle_hotspot(iceberg_nm_nm_ctx_t *ctx, const iceberg_nm_hotspot_cfg_t *cfg);

/* Live kernel /sys/class/net throughput telemetry with C23 checked arithmetic */
[[nodiscard]] bool iceberg_nm_read_iface_throughput(
    const char *iface,
    const iceberg_nm_throughput_sample_t *prev,
    iceberg_nm_throughput_sample_t *out_curr
);

#endif /* ICEBERG_NM_NM_H */
