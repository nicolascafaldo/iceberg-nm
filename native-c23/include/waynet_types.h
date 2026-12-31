#ifndef WAYNET_TYPES_H
#define WAYNET_TYPES_H

#include <stdckdint.h>
#include <stddef.h>
#include <stdint.h>

/* ISO C23 compile-time constants */
constexpr size_t WAYNET_MAX_SSID_LEN      = 33U;
constexpr size_t WAYNET_MAX_IFACE_LEN     = 32U;
constexpr size_t WAYNET_MAX_UUID_LEN      = 40U;
constexpr size_t WAYNET_MAX_ADDR_LEN      = 64U;
constexpr size_t WAYNET_MAX_DNS_SERVERS   = 6U;
constexpr size_t WAYNET_MAX_DOMAINS       = 8U;
constexpr size_t WAYNET_MAX_NETWORKS      = 128U;
constexpr size_t WAYNET_MAX_ADAPTERS      = 16U;

/* Supported targets: Fedora 44 (kernel >= 6.14.0) and Fedora 45 (kernel >= 7.3.1) */
constexpr uint32_t WAYNET_KERNEL_REQ_MAJOR     = 6U;
constexpr uint32_t WAYNET_KERNEL_REQ_MINOR     = 14U;
constexpr uint32_t WAYNET_KERNEL_REQ_PATCH     = 0U;
constexpr uint32_t WAYNET_KERNEL_F45_MAJOR     = 7U;
constexpr uint32_t WAYNET_KERNEL_F45_MINOR     = 3U;
constexpr uint32_t WAYNET_KERNEL_F45_PATCH     = 1U;

/* C23 fixed-underlying-type enumerations */
enum waynet_security_type : uint8_t {
    WAYNET_SEC_OPEN = 0,
    WAYNET_SEC_WEP,
    WAYNET_SEC_WPA2_PSK,
    WAYNET_SEC_WPA3_SAE,
    WAYNET_SEC_WPA2_EAP,
    WAYNET_SEC_WPA3_EAP_192,
};

enum waynet_wifi_band : uint8_t {
    WAYNET_BAND_2_4GHZ = 0,
    WAYNET_BAND_5GHZ,
    WAYNET_BAND_6GHZ,
    WAYNET_BAND_MLO, /* Wi-Fi 7 Multi-Link Operation (Kernel 7.3.1+ mac80211) */
};

/* iOS Private Wi-Fi Address + Windows Random Hardware Addresses */
enum waynet_mac_mode : uint8_t {
    WAYNET_MAC_OFF = 0,      /* Permanent hardware MAC */
    WAYNET_MAC_FIXED,        /* Stable per-SSID locally administered MAC */
    WAYNET_MAC_ROTATING,     /* Rotating / daily randomized MAC */
    WAYNET_MAC_CUSTOM,       /* Explicit cloned MAC (Ethernet / advanced) */
};

/* Windows Network Profile Type (mapped to firewalld zone via libnm) */
enum waynet_firewall_profile : uint8_t {
    WAYNET_PROFILE_PUBLIC = 0,  /* firewalld zone: "public" */
    WAYNET_PROFILE_PRIVATE,     /* firewalld zone: "home" */
};

/* iOS Ask to Join Networks */
enum waynet_ask_join_mode : uint8_t {
    WAYNET_ASK_JOIN_OFF = 0,
    WAYNET_ASK_JOIN_NOTIFY,
    WAYNET_ASK_JOIN_ASK,
};

/* iOS Auto-Join Hotspot */
enum waynet_hotspot_join_mode : uint8_t {
    WAYNET_HOTSPOT_NEVER = 0,
    WAYNET_HOTSPOT_ASK,
    WAYNET_HOTSPOT_AUTO,
};

enum waynet_ip_method : uint8_t {
    WAYNET_IP_AUTO_DHCP = 0,
    WAYNET_IP_MANUAL,
    WAYNET_IP_BOOTP,
    WAYNET_IP_LINK_LOCAL,
    WAYNET_IP_DISABLED,
};

enum waynet_dns_encryption : uint8_t {
    WAYNET_DNS_ENC_OFF = 0,
    WAYNET_DNS_ENC_DOT_OPPORTUNISTIC,
    WAYNET_DNS_ENC_DOT_STRICT,
    WAYNET_DNS_ENC_DOH,
};

enum waynet_proxy_mode : uint8_t {
    WAYNET_PROXY_OFF = 0,
    WAYNET_PROXY_MANUAL,
    WAYNET_PROXY_AUTO_PAC,
};

enum waynet_wol_mode : uint8_t {
    WAYNET_WOL_DISABLED = 0,
    WAYNET_WOL_MAGIC,
    WAYNET_WOL_PHY_MAGIC,
};

enum waynet_eap_method : uint8_t {
    WAYNET_EAP_NONE = 0,
    WAYNET_EAP_PEAP,
    WAYNET_EAP_TLS,
    WAYNET_EAP_TTLS,
    WAYNET_EAP_PWD,
};

typedef struct waynet_ipv4_cfg {
    enum waynet_ip_method method;
    char address[WAYNET_MAX_ADDR_LEN];
    char netmask[WAYNET_MAX_ADDR_LEN];
    char gateway[WAYNET_MAX_ADDR_LEN];
    char dhcp_client_id[64];
    uint32_t lease_seconds_remaining;
} waynet_ipv4_cfg_t;

typedef struct waynet_ipv6_cfg {
    enum waynet_ip_method method;
    char address[WAYNET_MAX_ADDR_LEN];
    uint8_t prefix_len;
    char gateway[WAYNET_MAX_ADDR_LEN];
    char link_local[WAYNET_MAX_ADDR_LEN];
    bool privacy_temp_addr; /* iOS Limit IP Address Tracking (RFC 8981) */
} waynet_ipv6_cfg_t;

typedef struct waynet_dns_cfg {
    bool automatic;
    enum waynet_dns_encryption encryption;
    size_t server_count;
    char servers[WAYNET_MAX_DNS_SERVERS][WAYNET_MAX_ADDR_LEN];
    size_t domain_count;
    char search_domains[WAYNET_MAX_DOMAINS][64];
} waynet_dns_cfg_t;

typedef struct waynet_proxy_cfg {
    enum waynet_proxy_mode mode;
    char pac_url[256];
    char http_host[128];
    uint16_t http_port;
    bool auth_enabled;
    char username[64];
    char bypass_list[256];
} waynet_proxy_cfg_t;

typedef struct waynet_ethernet_hw_cfg {
    bool auto_negotiate;
    uint32_t speed_mbps;      /* 100, 1000, 2500, 10000 */
    bool full_duplex;
    uint32_t mtu;             /* 1500 default, up to 9000 jumbo */
    enum waynet_wol_mode wol;
    uint16_t vlan_id;         /* 0 = untagged, 1..4094 = 802.1Q */
    enum waynet_eap_method wired_8021x;
    char custom_mac[18];
} waynet_ethernet_hw_cfg_t;

typedef struct waynet_connection_profile {
    char uuid[WAYNET_MAX_UUID_LEN];
    char name[128];
    char iface[WAYNET_MAX_IFACE_LEN];
    bool is_wifi;
    bool is_active;
    bool is_saved;

    /* Wi-Fi specific metadata */
    char ssid[WAYNET_MAX_SSID_LEN];
    char bssid[18];
    enum waynet_security_type security;
    enum waynet_wifi_band band;
    uint16_t channel;
    int8_t signal_dbm;
    uint8_t signal_percent;
    uint32_t link_rx_mbps;
    uint32_t link_tx_mbps;
    bool hidden_ssid;
    bool captive_portal_detected;

    /* Unified iOS + Windows Per-Network Policies */
    bool auto_join;                        /* iOS Auto-Join / Windows Connect automatically */
    int32_t autoconnect_priority;          /* Windows Known Network ordering */
    bool auto_login;                       /* iOS Auto-Login (Captive Portal) */
    bool low_data_mode;                    /* iOS Low Data Mode <-> Windows Metered */
    bool limit_ip_tracking;                /* iOS Limit IP Address Tracking */
    enum waynet_mac_mode mac_mode;         /* iOS Private Wi-Fi Address / Windows Random HW */
    enum waynet_firewall_profile profile;  /* Windows Public / Private network profile */
    uint64_t data_limit_bytes;             /* Windows Metered monthly cap (0 = none) */

    waynet_ipv4_cfg_t ipv4;
    waynet_ipv6_cfg_t ipv6;
    waynet_dns_cfg_t dns;
    waynet_proxy_cfg_t proxy;
    waynet_ethernet_hw_cfg_t eth_hw;
} waynet_connection_profile_t;

typedef struct waynet_throughput_sample {
    uint64_t rx_bytes_total;
    uint64_t tx_bytes_total;
    double rx_mbps;
    double tx_mbps;
    uint64_t timestamp_ns;
} waynet_throughput_sample_t;

typedef struct waynet_hotspot_cfg {
    bool enabled;
    char ssid[WAYNET_MAX_SSID_LEN];
    char passphrase[64];
    char source_iface[WAYNET_MAX_IFACE_LEN];
    char ap_iface[WAYNET_MAX_IFACE_LEN];
    enum waynet_wifi_band band;
    bool power_saving;
    bool max_compatibility; /* iOS Maximize Compatibility (2.4 GHz fallback) */
} waynet_hotspot_cfg_t;

typedef struct waynet_kernel_info {
    uint32_t major;
    uint32_t minor;
    uint32_t patch;
    char release_str[128];
    bool meets_minimum;  /* Fedora 44+ (>= 6.14.0) */
    bool meets_f45_mlo;  /* Fedora 45+ (>= 7.3.1 Wi-Fi 7 MLO) */
} waynet_kernel_info_t;

/* C23 single-argument static_assert */
static_assert(sizeof(enum waynet_security_type) == 1U);
static_assert(sizeof(enum waynet_mac_mode) == 1U);
static_assert(sizeof(enum waynet_firewall_profile) == 1U);

#endif /* WAYNET_TYPES_H */
