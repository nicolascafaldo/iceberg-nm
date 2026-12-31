#include "iceberg_nm_nm.h"

#include <errno.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/utsname.h>
#include <time.h>

static const char NM_SERVICE[]        = "org.freedesktop.NetworkManager";
static const char NM_PATH[]           = "/org/freedesktop/NetworkManager";
static const char NM_IFACE[]          = "org.freedesktop.NetworkManager";
static const char NM_DEV_IFACE[]      = "org.freedesktop.NetworkManager.Device";
static const char NM_WIFI_IFACE[]     = "org.freedesktop.NetworkManager.Device.Wireless";
static const char NM_ETH_IFACE[]      = "org.freedesktop.NetworkManager.Device.Wired";
static const char NM_AP_IFACE[]       = "org.freedesktop.NetworkManager.AccessPoint";
static const char NM_SETTINGS_PATH[]  = "/org/freedesktop/NetworkManager/Settings";
static const char NM_SETTINGS_IFACE[] = "org.freedesktop.NetworkManager.Settings";
static const char NM_CONN_IFACE[]     = "org.freedesktop.NetworkManager.Settings.Connection";

static uint64_t monotonic_time_ns(void) {
    struct timespec ts = {0};
    clock_gettime(CLOCK_MONOTONIC, &ts);
    uint64_t sec_ns = 0U;
    uint64_t total = 0U;
    if (ckd_mul(&sec_ns, (uint64_t)ts.tv_sec, 1'000'000'000ULL) ||
        ckd_add(&total, sec_ns, (uint64_t)ts.tv_nsec)) {
        return 0U;
    }
    return total;
}

bool iceberg_nm_check_kernel_version(iceberg_nm_kernel_info_t *out_info) {
    if (out_info == nullptr) {
        return false;
    }
    *out_info = (iceberg_nm_kernel_info_t){0};

    struct utsname uts = {0};
    if (uname(&uts) != 0) {
        return false;
    }
    snprintf(out_info->release_str, sizeof(out_info->release_str), "%s", uts.release);

    unsigned int maj = 0U, min = 0U, pat = 0U;
    if (sscanf(uts.release, "%u.%u.%u", &maj, &min, &pat) < 2) {
        return false;
    }
    out_info->major = maj;
    out_info->minor = min;
    out_info->patch = pat;

    const uint64_t ver_cur = ((uint64_t)maj << 32) | ((uint64_t)min << 16) | (uint64_t)pat;
    const uint64_t ver_f44 = ((uint64_t)ICEBERG_NM_KERNEL_REQ_MAJOR << 32) |
                             ((uint64_t)ICEBERG_NM_KERNEL_REQ_MINOR << 16) |
                             (uint64_t)ICEBERG_NM_KERNEL_REQ_PATCH;
    const uint64_t ver_f45 = ((uint64_t)ICEBERG_NM_KERNEL_F45_MAJOR << 32) |
                             ((uint64_t)ICEBERG_NM_KERNEL_F45_MINOR << 16) |
                             (uint64_t)ICEBERG_NM_KERNEL_F45_PATCH;
    bool ok_f44 = ver_cur >= ver_f44;
    bool ok_f45 = ver_cur >= ver_f45;
    out_info->meets_minimum = ok_f44;
    out_info->meets_f45_mlo = ok_f45;
    return ok_f44;
}

static int on_nm_signal(
    [[maybe_unused]] sd_bus_message *m,
    void *userdata,
    [[maybe_unused]] sd_bus_error *ret_error
) {
    auto ctx = (iceberg_nm_nm_ctx_t *)userdata;
    if (ctx != nullptr) {
        ctx->dirty = true;
    }
    return 0;
}

iceberg_nm_nm_ctx_t *iceberg_nm_nm_create(void) {
    auto ctx = (iceberg_nm_nm_ctx_t *)calloc(1U, sizeof(iceberg_nm_nm_ctx_t));
    if (ctx == nullptr) {
        return nullptr;
    }

    (void)iceberg_nm_check_kernel_version(&ctx->kernel);
    ctx->ask_to_join = ICEBERG_NM_ASK_JOIN_NOTIFY;
    ctx->auto_join_hotspot = ICEBERG_NM_HOTSPOT_ASK;
    ctx->global_random_mac = ICEBERG_NM_MAC_FIXED;
    snprintf(ctx->hotspot.ssid, sizeof(ctx->hotspot.ssid), "Fedora45-iceberg-nm");
    snprintf(ctx->hotspot.passphrase, sizeof(ctx->hotspot.passphrase), "iceberg-nm-731-AP");
    snprintf(ctx->hotspot.ap_iface, sizeof(ctx->hotspot.ap_iface), "wlp0s20f3");
    ctx->hotspot.band = ICEBERG_NM_BAND_5GHZ;

    int r = sd_bus_open_system(&ctx->bus);
    if (r < 0) {
        fprintf(stderr, "iceberg-nm: sd_bus_open_system failed: %s\n", strerror(-r));
        free(ctx);
        return nullptr;
    }

    /* Subscribe to live NetworkManager StateChanged & PropertiesChanged signals */
    sd_bus_match_signal(
        ctx->bus, nullptr, NM_SERVICE, NM_PATH,
        "org.freedesktop.DBus.Properties", "PropertiesChanged",
        on_nm_signal, ctx
    );

    (void)iceberg_nm_nm_refresh(ctx);
    return ctx;
}

void iceberg_nm_nm_destroy(iceberg_nm_nm_ctx_t *ctx) {
    if (ctx == nullptr) {
        return;
    }
    if (ctx->bus != nullptr) {
        sd_bus_unref(ctx->bus);
    }
    free(ctx);
}

int iceberg_nm_nm_get_fd(const iceberg_nm_nm_ctx_t *ctx) {
    return (ctx != nullptr && ctx->bus != nullptr) ? sd_bus_get_fd(ctx->bus) : -1;
}

void iceberg_nm_nm_process_bus(iceberg_nm_nm_ctx_t *ctx) {
    if (ctx == nullptr || ctx->bus == nullptr) {
        return;
    }
    while (sd_bus_process(ctx->bus, nullptr) > 0) {
        /* Drain queued D-Bus signals */
    }
    if (ctx->dirty) {
        (void)iceberg_nm_nm_refresh(ctx);
        ctx->dirty = false;
    }
}

static void inspect_wifi_device(iceberg_nm_nm_ctx_t *ctx, const char *dev_path, const char *iface) {
    sd_bus_message *reply = nullptr;
    sd_bus_error err = SD_BUS_ERROR_NULL;

    char *active_ap = nullptr;
    (void)sd_bus_get_property_string(
        ctx->bus, NM_SERVICE, dev_path, NM_WIFI_IFACE, "ActiveAccessPoint", &err, &active_ap
    );
    sd_bus_error_free(&err);

    int r = sd_bus_call_method(
        ctx->bus, NM_SERVICE, dev_path, NM_WIFI_IFACE,
        "GetAllAccessPoints", &err, &reply, ""
    );
    sd_bus_error_free(&err);
    if (r < 0 || reply == nullptr) {
        free(active_ap);
        return;
    }

    if (sd_bus_message_enter_container(reply, 'a', "o") >= 0) {
        const char *ap_path = nullptr;
        while (sd_bus_message_read_basic(reply, 'o', &ap_path) > 0 &&
               ctx->wifi_count < ICEBERG_NM_MAX_NETWORKS) {
            sd_bus_message *ssid_msg = nullptr;
            if (sd_bus_get_property(
                    ctx->bus, NM_SERVICE, ap_path, NM_AP_IFACE, "Ssid", &err, &ssid_msg, "ay"
                ) < 0) {
                sd_bus_error_free(&err);
                continue;
            }
            const void *ssid_ptr = nullptr;
            size_t ssid_len = 0U;
            if (sd_bus_message_read_array(ssid_msg, 'y', &ssid_ptr, &ssid_len) < 0 ||
                ssid_len == 0U || ssid_len >= ICEBERG_NM_MAX_SSID_LEN) {
                sd_bus_message_unref(ssid_msg);
                continue;
            }

            iceberg_nm_connection_profile_t *p = &ctx->wifi_networks[ctx->wifi_count];
            *p = (iceberg_nm_connection_profile_t){0};
            p->is_wifi = true;
            p->is_active = (active_ap != nullptr && strcmp(active_ap, ap_path) == 0);
            snprintf(p->iface, sizeof(p->iface), "%s", iface);
            memcpy(p->ssid, ssid_ptr, ssid_len);
            p->ssid[ssid_len] = '\0';
            const size_t name_len = (ssid_len < sizeof(p->name) - 1U) ? ssid_len : (sizeof(p->name) - 1U);
            memcpy(p->name, ssid_ptr, name_len);
            p->name[name_len] = '\0';
            sd_bus_message_unref(ssid_msg);

            uint8_t strength = 0U;
            uint32_t freq = 0U;
            uint32_t max_br = 0U;
            uint32_t rsn_flags = 0U;
            uint32_t wpa_flags = 0U;
            (void)sd_bus_get_property_trivial(ctx->bus, NM_SERVICE, ap_path, NM_AP_IFACE, "Strength", nullptr, 'y', &strength);
            (void)sd_bus_get_property_trivial(ctx->bus, NM_SERVICE, ap_path, NM_AP_IFACE, "Frequency", nullptr, 'u', &freq);
            (void)sd_bus_get_property_trivial(ctx->bus, NM_SERVICE, ap_path, NM_AP_IFACE, "MaxBitrate", nullptr, 'u', &max_br);
            (void)sd_bus_get_property_trivial(ctx->bus, NM_SERVICE, ap_path, NM_AP_IFACE, "RsnFlags", nullptr, 'u', &rsn_flags);
            (void)sd_bus_get_property_trivial(ctx->bus, NM_SERVICE, ap_path, NM_AP_IFACE, "WpaFlags", nullptr, 'u', &wpa_flags);

            p->signal_percent = strength;
            p->signal_dbm = (int8_t)(-100 + (int32_t)(strength / 2U));
            p->link_rx_mbps = max_br / 1000U;
            p->link_tx_mbps = p->link_rx_mbps;
            p->band = (freq >= 5925U) ? ICEBERG_NM_BAND_6GHZ : (freq >= 4900U) ? ICEBERG_NM_BAND_5GHZ : ICEBERG_NM_BAND_2_4GHZ;
            p->security = ((rsn_flags & 0x400U) != 0U) ? ICEBERG_NM_SEC_WPA3_SAE
                        : ((rsn_flags & 0x200U) != 0U) ? ICEBERG_NM_SEC_WPA2_EAP
                        : (rsn_flags != 0U || wpa_flags != 0U) ? ICEBERG_NM_SEC_WPA2_PSK
                                                               : ICEBERG_NM_SEC_OPEN;
            p->auto_join = true;
            p->mac_mode = ctx->global_random_mac;
            p->profile = ICEBERG_NM_PROFILE_PUBLIC;

            ++ctx->wifi_count;
        }
        sd_bus_message_exit_container(reply);
    }

    sd_bus_message_unref(reply);
    free(active_ap);
}

static void inspect_eth_device(iceberg_nm_nm_ctx_t *ctx, const char *dev_path, const char *iface) {
    if (ctx->eth_count >= ICEBERG_NM_MAX_ADAPTERS) {
        return;
    }
    iceberg_nm_connection_profile_t *p = &ctx->ethernet_adapters[ctx->eth_count];
    *p = (iceberg_nm_connection_profile_t){0};
    p->is_wifi = false;
    snprintf(p->iface, sizeof(p->iface), "%s", iface);
    snprintf(p->name, sizeof(p->name), "Ethernet (%s)", iface);

    uint32_t state = 0U;
    uint32_t speed = 0U;
    uint32_t mtu = 1500U;
    (void)sd_bus_get_property_trivial(ctx->bus, NM_SERVICE, dev_path, NM_DEV_IFACE, "State", nullptr, 'u', &state);
    (void)sd_bus_get_property_trivial(ctx->bus, NM_SERVICE, dev_path, NM_ETH_IFACE, "Speed", nullptr, 'u', &speed);
    (void)sd_bus_get_property_trivial(ctx->bus, NM_SERVICE, dev_path, NM_DEV_IFACE, "Mtu", nullptr, 'u', &mtu);

    p->is_active = (state == 100U); /* NM_DEVICE_STATE_ACTIVATED = 100 */
    p->eth_hw.auto_negotiate = true;
    p->eth_hw.speed_mbps = speed;
    p->eth_hw.full_duplex = true;
    p->eth_hw.mtu = mtu;
    p->eth_hw.wol = ICEBERG_NM_WOL_MAGIC;

    char *hw_addr = nullptr;
    if (sd_bus_get_property_string(ctx->bus, NM_SERVICE, dev_path, NM_ETH_IFACE, "HwAddress", nullptr, &hw_addr) >= 0 &&
        hw_addr != nullptr) {
        snprintf(p->eth_hw.custom_mac, sizeof(p->eth_hw.custom_mac), "%s", hw_addr);
        free(hw_addr);
    }

    ++ctx->eth_count;
}

bool iceberg_nm_nm_refresh(iceberg_nm_nm_ctx_t *ctx) {
    if (ctx == nullptr || ctx->bus == nullptr) {
        return false;
    }

    int wifi_en = 0;
    int wwan_en = 0;
    (void)sd_bus_get_property_trivial(ctx->bus, NM_SERVICE, NM_PATH, NM_IFACE, "WirelessEnabled", nullptr, 'b', &wifi_en);
    (void)sd_bus_get_property_trivial(ctx->bus, NM_SERVICE, NM_PATH, NM_IFACE, "WwanEnabled", nullptr, 'b', &wwan_en);
    ctx->wifi_enabled = (wifi_en != 0);
    ctx->airplane_mode = (!ctx->wifi_enabled && wwan_en == 0);

    ctx->wifi_count = 0U;
    ctx->eth_count = 0U;

    sd_bus_message *reply = nullptr;
    if (sd_bus_call_method(ctx->bus, NM_SERVICE, NM_PATH, NM_IFACE, "GetDevices", nullptr, &reply, "") < 0) {
        return false;
    }

    if (sd_bus_message_enter_container(reply, 'a', "o") >= 0) {
        const char *dev_path = nullptr;
        while (sd_bus_message_read_basic(reply, 'o', &dev_path) > 0) {
            uint32_t dev_type = 0U;
            char *iface = nullptr;
            (void)sd_bus_get_property_trivial(ctx->bus, NM_SERVICE, dev_path, NM_DEV_IFACE, "DeviceType", nullptr, 'u', &dev_type);
            (void)sd_bus_get_property_string(ctx->bus, NM_SERVICE, dev_path, NM_DEV_IFACE, "Interface", nullptr, &iface);
            if (iface == nullptr) {
                continue;
            }
            if (dev_type == 2U) { /* NM_DEVICE_TYPE_WIFI */
                inspect_wifi_device(ctx, dev_path, iface);
            } else if (dev_type == 1U) { /* NM_DEVICE_TYPE_ETHERNET */
                inspect_eth_device(ctx, dev_path, iface);
            }
            free(iface);
        }
        sd_bus_message_exit_container(reply);
    }

    sd_bus_message_unref(reply);
    return true;
}

bool iceberg_nm_nm_set_wifi_enabled(iceberg_nm_nm_ctx_t *ctx, bool enabled) {
    if (ctx == nullptr || ctx->bus == nullptr) {
        return false;
    }
    int val = enabled ? 1 : 0;
    int r = sd_bus_set_property(ctx->bus, NM_SERVICE, NM_PATH, NM_IFACE, "WirelessEnabled", nullptr, "b", val);
    if (r >= 0) {
        ctx->wifi_enabled = enabled;
        if (enabled) ctx->airplane_mode = false;
        return true;
    }
    return false;
}

bool iceberg_nm_nm_set_airplane_mode(iceberg_nm_nm_ctx_t *ctx, bool enabled) {
    if (ctx == nullptr || ctx->bus == nullptr) {
        return false;
    }
    int radio = enabled ? 0 : 1;
    (void)sd_bus_set_property(ctx->bus, NM_SERVICE, NM_PATH, NM_IFACE, "WirelessEnabled", nullptr, "b", radio);
    (void)sd_bus_set_property(ctx->bus, NM_SERVICE, NM_PATH, NM_IFACE, "WwanEnabled", nullptr, "b", radio);
    ctx->airplane_mode = enabled;
    ctx->wifi_enabled = !enabled;
    return true;
}

bool iceberg_nm_nm_request_wifi_scan(iceberg_nm_nm_ctx_t *ctx) {
    if (ctx == nullptr || ctx->bus == nullptr) {
        return false;
    }
    sd_bus_message *reply = nullptr;
    if (sd_bus_call_method(ctx->bus, NM_SERVICE, NM_PATH, NM_IFACE, "GetDevices", nullptr, &reply, "") < 0) {
        return false;
    }
    if (sd_bus_message_enter_container(reply, 'a', "o") >= 0) {
        const char *dev_path = nullptr;
        while (sd_bus_message_read_basic(reply, 'o', &dev_path) > 0) {
            uint32_t dev_type = 0U;
            (void)sd_bus_get_property_trivial(ctx->bus, NM_SERVICE, dev_path, NM_DEV_IFACE, "DeviceType", nullptr, 'u', &dev_type);
            if (dev_type == 2U) {
                sd_bus_message *scan_call = nullptr;
                if (sd_bus_message_new_method_call(ctx->bus, &scan_call, NM_SERVICE, dev_path, NM_WIFI_IFACE, "RequestScan") >= 0) {
                    sd_bus_message_open_container(scan_call, 'a', "{sv}");
                    sd_bus_message_close_container(scan_call);
                    (void)sd_bus_call(ctx->bus, scan_call, 0U, nullptr, nullptr);
                    sd_bus_message_unref(scan_call);
                }
            }
        }
        sd_bus_message_exit_container(reply);
    }
    sd_bus_message_unref(reply);
    return true;
}

bool iceberg_nm_nm_connect_wifi(
    iceberg_nm_nm_ctx_t *ctx,
    const char *ssid,
    const char *passphrase,
    enum iceberg_nm_security_type security,
    bool hidden,
    bool auto_join
) {
    if (ctx == nullptr || ctx->bus == nullptr || ssid == nullptr) {
        return false;
    }

    sd_bus_message *m = nullptr;
    if (sd_bus_message_new_method_call(
            ctx->bus, &m, NM_SERVICE, NM_PATH, NM_IFACE, "AddAndActivateConnection"
        ) < 0) {
        return false;
    }

    /* Outer a{sa{sv}} connection dictionary */
    sd_bus_message_open_container(m, 'a', "{sa{sv}}");

    /* Section 1: "connection" */
    sd_bus_message_open_container(m, 'e', "sa{sv}");
    sd_bus_message_append(m, "s", "connection");
    sd_bus_message_open_container(m, 'a', "{sv}");
    sd_bus_message_append(m, "{sv}", "id", "s", ssid);
    sd_bus_message_append(m, "{sv}", "type", "s", "802-11-wireless");
    sd_bus_message_append(m, "{sv}", "autoconnect", "b", auto_join ? 1 : 0);
    sd_bus_message_append(m, "{sv}", "zone", "s", "public");
    sd_bus_message_close_container(m);
    sd_bus_message_close_container(m);

    /* Section 2: "802-11-wireless" (including Private Wi-Fi Address MAC mode) */
    sd_bus_message_open_container(m, 'e', "sa{sv}");
    sd_bus_message_append(m, "s", "802-11-wireless");
    sd_bus_message_open_container(m, 'a', "{sv}");
    sd_bus_message_open_container(m, 'e', "sv");
    sd_bus_message_append(m, "s", "ssid");
    sd_bus_message_open_container(m, 'v', "ay");
    sd_bus_message_append_array(m, 'y', ssid, strlen(ssid));
    sd_bus_message_close_container(m);
    sd_bus_message_close_container(m);
    sd_bus_message_append(m, "{sv}", "mode", "s", "infrastructure");
    sd_bus_message_append(m, "{sv}", "hidden", "b", hidden ? 1 : 0);
    const char *mac_policy = (ctx->global_random_mac == ICEBERG_NM_MAC_ROTATING) ? "random"
                           : (ctx->global_random_mac == ICEBERG_NM_MAC_FIXED)    ? "stable"
                                                                             : "permanent";
    sd_bus_message_append(m, "{sv}", "cloned-mac-address", "s", mac_policy);
    sd_bus_message_close_container(m);
    sd_bus_message_close_container(m);

    /* Section 3: "802-11-wireless-security" */
    if (security != ICEBERG_NM_SEC_OPEN && passphrase != nullptr) {
        sd_bus_message_open_container(m, 'e', "sa{sv}");
        sd_bus_message_append(m, "s", "802-11-wireless-security");
        sd_bus_message_open_container(m, 'a', "{sv}");
        const char *key_mgmt = (security == ICEBERG_NM_SEC_WPA3_SAE) ? "sae" : "wpa-psk";
        sd_bus_message_append(m, "{sv}", "key-mgmt", "s", key_mgmt);
        sd_bus_message_append(m, "{sv}", "psk", "s", passphrase);
        sd_bus_message_close_container(m);
        sd_bus_message_close_container(m);
    }

    sd_bus_message_close_container(m);
    /* Device path & specific object ("/" = auto-select wireless device) */
    sd_bus_message_append(m, "oo", "/", "/");

    int r = sd_bus_call(ctx->bus, m, 0U, nullptr, nullptr);
    sd_bus_message_unref(m);
    return r >= 0;
}

bool iceberg_nm_nm_commit_profile(iceberg_nm_nm_ctx_t *ctx, const iceberg_nm_connection_profile_t *profile) {
    if (ctx == nullptr || ctx->bus == nullptr || profile == nullptr || profile->uuid[0] == '\0') {
        return false;
    }

    sd_bus_message *reply = nullptr;
    if (sd_bus_call_method(
            ctx->bus, NM_SERVICE, NM_SETTINGS_PATH, NM_SETTINGS_IFACE,
            "GetConnectionByUuid", nullptr, &reply, "s", profile->uuid
        ) < 0) {
        return false;
    }

    const char *conn_path = nullptr;
    if (sd_bus_message_read_basic(reply, 'o', &conn_path) < 0) {
        sd_bus_message_unref(reply);
        return false;
    }

    sd_bus_message *upd = nullptr;
    if (sd_bus_message_new_method_call(
            ctx->bus, &upd, NM_SERVICE, conn_path, NM_CONN_IFACE, "Update"
        ) < 0) {
        sd_bus_message_unref(reply);
        return false;
    }

    const char *zone = (profile->profile == ICEBERG_NM_PROFILE_PRIVATE) ? "home" : "public";
    int32_t metered = profile->low_data_mode ? 1 : 2; /* NM_METERED_YES=1, NO=2 */
    int32_t dot = (profile->limit_ip_tracking || profile->dns.encryption == ICEBERG_NM_DNS_ENC_DOT_STRICT) ? 2 : 0;

    sd_bus_message_open_container(upd, 'a', "{sa{sv}}");

    /* Connection policies (Auto-Join, Metered/Low Data, firewalld zone, DoT) */
    sd_bus_message_open_container(upd, 'e', "sa{sv}");
    sd_bus_message_append(upd, "s", "connection");
    sd_bus_message_open_container(upd, 'a', "{sv}");
    sd_bus_message_append(upd, "{sv}", "id", "s", profile->name);
    sd_bus_message_append(upd, "{sv}", "uuid", "s", profile->uuid);
    sd_bus_message_append(upd, "{sv}", "autoconnect", "b", profile->auto_join ? 1 : 0);
    sd_bus_message_append(upd, "{sv}", "autoconnect-priority", "i", profile->autoconnect_priority);
    sd_bus_message_append(upd, "{sv}", "metered", "i", metered);
    sd_bus_message_append(upd, "{sv}", "zone", "s", zone);
    sd_bus_message_append(upd, "{sv}", "dns-over-tls", "i", dot);
    sd_bus_message_close_container(upd);
    sd_bus_message_close_container(upd);

    /* IPv6 RFC 8981 Temporary Privacy Extensions (iOS Limit IP Address Tracking) */
    sd_bus_message_open_container(upd, 'e', "sa{sv}");
    sd_bus_message_append(upd, "s", "ipv6");
    sd_bus_message_open_container(upd, 'a', "{sv}");
    sd_bus_message_append(upd, "{sv}", "ip6-privacy", "i", profile->limit_ip_tracking ? 2 : 0);
    sd_bus_message_close_container(upd);
    sd_bus_message_close_container(upd);

    sd_bus_message_close_container(upd);

    int r = sd_bus_call(ctx->bus, upd, 0U, nullptr, nullptr);
    sd_bus_message_unref(upd);
    sd_bus_message_unref(reply);
    return r >= 0;
}

bool iceberg_nm_nm_forget_connection(iceberg_nm_nm_ctx_t *ctx, const char *uuid) {
    if (ctx == nullptr || ctx->bus == nullptr || uuid == nullptr) {
        return false;
    }
    sd_bus_message *reply = nullptr;
    if (sd_bus_call_method(
            ctx->bus, NM_SERVICE, NM_SETTINGS_PATH, NM_SETTINGS_IFACE,
            "GetConnectionByUuid", nullptr, &reply, "s", uuid
        ) < 0) {
        return false;
    }
    const char *conn_path = nullptr;
    int r = -1;
    if (sd_bus_message_read_basic(reply, 'o', &conn_path) >= 0) {
        r = sd_bus_call_method(ctx->bus, NM_SERVICE, conn_path, NM_CONN_IFACE, "Delete", nullptr, nullptr, "");
    }
    sd_bus_message_unref(reply);
    return r >= 0;
}

bool iceberg_nm_nm_renew_dhcp_lease(iceberg_nm_nm_ctx_t *ctx, const char *iface) {
    if (ctx == nullptr || ctx->bus == nullptr || iface == nullptr) {
        return false;
    }
    sd_bus_message *reply = nullptr;
    if (sd_bus_call_method(
            ctx->bus, NM_SERVICE, NM_PATH, NM_IFACE,
            "GetDeviceByIpIface", nullptr, &reply, "s", iface
        ) < 0) {
        return false;
    }
    const char *dev_path = nullptr;
    int r = -1;
    if (sd_bus_message_read_basic(reply, 'o', &dev_path) >= 0) {
        sd_bus_message *call = nullptr;
        if (sd_bus_message_new_method_call(ctx->bus, &call, NM_SERVICE, dev_path, NM_DEV_IFACE, "Reapply") >= 0) {
            sd_bus_message_open_container(call, 'a', "{sa{sv}}");
            sd_bus_message_close_container(call);
            sd_bus_message_append(call, "tu", (uint64_t)0U, (uint32_t)0U);
            r = sd_bus_call(ctx->bus, call, 0U, nullptr, nullptr);
            sd_bus_message_unref(call);
        }
    }
    sd_bus_message_unref(reply);
    return r >= 0;
}

bool iceberg_nm_nm_toggle_hotspot(iceberg_nm_nm_ctx_t *ctx, const iceberg_nm_hotspot_cfg_t *cfg) {
    if (ctx == nullptr || ctx->bus == nullptr || cfg == nullptr) {
        return false;
    }
    if (!cfg->enabled) {
        return iceberg_nm_nm_forget_connection(ctx, "iceberg-nm-hotspot-ap");
    }

    sd_bus_message *m = nullptr;
    if (sd_bus_message_new_method_call(
            ctx->bus, &m, NM_SERVICE, NM_PATH, NM_IFACE, "AddAndActivateConnection"
        ) < 0) {
        return false;
    }

    sd_bus_message_open_container(m, 'a', "{sa{sv}}");

    sd_bus_message_open_container(m, 'e', "sa{sv}");
    sd_bus_message_append(m, "s", "connection");
    sd_bus_message_open_container(m, 'a', "{sv}");
    sd_bus_message_append(m, "{sv}", "id", "s", "iceberg-nm-Hotspot");
    sd_bus_message_append(m, "{sv}", "type", "s", "802-11-wireless");
    sd_bus_message_append(m, "{sv}", "autoconnect", "b", 0);
    sd_bus_message_close_container(m);
    sd_bus_message_close_container(m);

    sd_bus_message_open_container(m, 'e', "sa{sv}");
    sd_bus_message_append(m, "s", "802-11-wireless");
    sd_bus_message_open_container(m, 'a', "{sv}");
    sd_bus_message_open_container(m, 'e', "sv");
    sd_bus_message_append(m, "s", "ssid");
    sd_bus_message_open_container(m, 'v', "ay");
    sd_bus_message_append_array(m, 'y', cfg->ssid, strlen(cfg->ssid));
    sd_bus_message_close_container(m);
    sd_bus_message_close_container(m);
    sd_bus_message_append(m, "{sv}", "mode", "s", "ap");
    sd_bus_message_append(m, "{sv}", "band", "s", cfg->max_compatibility ? "bg" : "a");
    sd_bus_message_close_container(m);
    sd_bus_message_close_container(m);

    sd_bus_message_open_container(m, 'e', "sa{sv}");
    sd_bus_message_append(m, "s", "ipv4");
    sd_bus_message_open_container(m, 'a', "{sv}");
    sd_bus_message_append(m, "{sv}", "method", "s", "shared");
    sd_bus_message_close_container(m);
    sd_bus_message_close_container(m);

    sd_bus_message_close_container(m);
    sd_bus_message_append(m, "oo", "/", "/");

    int r = sd_bus_call(ctx->bus, m, 0U, nullptr, nullptr);
    sd_bus_message_unref(m);
    return r >= 0;
}

static bool read_sysfs_u64(const char *path, uint64_t *out_val) {
    FILE *fp = fopen(path, "r");
    if (fp == nullptr) {
        return false;
    }
    unsigned long long v = 0ULL;
    bool ok = (fscanf(fp, "%llu", &v) == 1);
    fclose(fp);
    if (ok) {
        *out_val = (uint64_t)v;
    }
    return ok;
}

bool iceberg_nm_read_iface_throughput(
    const char *iface,
    const iceberg_nm_throughput_sample_t *prev,
    iceberg_nm_throughput_sample_t *out_curr
) {
    if (iface == nullptr || out_curr == nullptr) {
        return false;
    }
    char rx_path[128];
    char tx_path[128];
    snprintf(rx_path, sizeof(rx_path), "/sys/class/net/%s/statistics/rx_bytes", iface);
    snprintf(tx_path, sizeof(tx_path), "/sys/class/net/%s/statistics/tx_bytes", iface);

    uint64_t rx_bytes = 0U, tx_bytes = 0U;
    if (!read_sysfs_u64(rx_path, &rx_bytes) || !read_sysfs_u64(tx_path, &tx_bytes)) {
        return false;
    }

    uint64_t now_ns = monotonic_time_ns();
    out_curr->rx_bytes_total = rx_bytes;
    out_curr->tx_bytes_total = tx_bytes;
    out_curr->timestamp_ns = now_ns;
    out_curr->rx_mbps = 0.0;
    out_curr->tx_mbps = 0.0;

    if (prev != nullptr && now_ns > prev->timestamp_ns) {
        uint64_t dt_ns = 0U, drx = 0U, dtx = 0U;
        if (!ckd_sub(&dt_ns, now_ns, prev->timestamp_ns) &&
            !ckd_sub(&drx, rx_bytes, prev->rx_bytes_total) &&
            !ckd_sub(&dtx, tx_bytes, prev->tx_bytes_total) &&
            dt_ns > 0U) {
            double dt_sec = (double)dt_ns / 1e9;
            out_curr->rx_mbps = ((double)drx * 8.0) / (dt_sec * 1e6);
            out_curr->tx_mbps = ((double)dtx * 8.0) / (dt_sec * 1e6);
        }
    }
    return true;
}
