#ifndef ICEBERG_NM_TYPES_H
#define ICEBERG_NM_TYPES_H

#include <stdckdint.h>
#include <stddef.h>
#include <stdint.h>

/* ISO C23 compile-time constants */
constexpr size_t ICEBERG_NM_MAX_SSID_LEN      = 33U;
constexpr size_t ICEBERG_NM_MAX_IFACE_LEN     = 32U;
constexpr size_t ICEBERG_NM_MAX_UUID_LEN      = 40U;
constexpr size_t ICEBERG_NM_MAX_ADDR_LEN      = 64U;
constexpr size_t ICEBERG_NM_MAX_DNS_SERVERS   = 6U;
constexpr size_t ICEBERG_NM_MAX_DOMAINS       = 8U;
constexpr size_t ICEBERG_NM_MAX_NETWORKS      = 128U;
constexpr size_t ICEBERG_NM_MAX_ADAPTERS      = 16U;

/* Supported targets: Fedora 44 (kernel >= 6.14.0) and Fedora 45 (kernel >= 7.3.1) */
constexpr uint32_t ICEBERG_NM_KERNEL_REQ_MAJOR     = 6U;
constexpr uint32_t ICEBERG_NM_KERNEL_REQ_MINOR     = 14U;
constexpr uint32_t ICEBERG_NM_KERNEL_REQ_PATCH     = 0U;
constexpr uint32_t ICEBERG_NM_KERNEL_F45_MAJOR     = 7U;
constexpr uint32_t ICEBERG_NM_KERNEL_F45_MINOR     = 3U;
constexpr uint32_t ICEBERG_NM_KERNEL_F45_PATCH     = 1U;

/* C23 fixed-underlying-type enumerations */
enum iceberg_nm_security_type : uint8_t {
    ICEBERG_NM_SEC_OPEN = 0,
    ICEBERG_NM_SEC_WEP,
    ICEBERG_NM_SEC_WPA2_PSK,
    ICEBERG_NM_SEC_WPA3_SAE,
    ICEBERG_NM_SEC_WPA2_EAP,
    ICEBERG_NM_SEC_WPA3_EAP_192,
};

enum iceberg_nm_wifi_band : uint8_t {
    ICEBERG_NM_BAND_2_4GHZ = 0,
    ICEBERG_NM_BAND_5GHZ,
    ICEBERG_NM_BAND_6GHZ,
    ICEBERG_NM_BAND_MLO, /* Wi-Fi 7 Multi-Link Operation (Kernel 7.3.1+ mac80211) */
};

/* iOS Private Wi-Fi Address + Windows Random Hardware Addresses */
enum iceberg_nm_mac_mode : uint8_t {
    ICEBERG_NM_MAC_OFF = 0,      /* Permanent hardware MAC */
    ICEBERG_NM_MAC_FIXED,        /* Stable per-SSID locally administered MAC */
    ICEBERG_NM_MAC_ROTATING,     /* Rotating / daily randomized MAC */
    ICEBERG_NM_MAC_CUSTOM,       /* Explicit cloned MAC (Ethernet / advanced) */
};

/* Windows Network Profile Type (mapped to firewalld zone via libnm) */
enum iceberg_nm_firewall_profile : uint8_t {
    ICEBERG_NM_PROFILE_PUBLIC = 0,  /* firewalld zone: "public" */
    ICEBERG_NM_PROFILE_PRIVATE,     /* firewalld zone: "home" */
};

/* iOS Ask to Join Networks */
enum iceberg_nm_ask_join_mode : uint8_t {
    ICEBERG_NM_ASK_JOIN_OFF = 0,
    ICEBERG_NM_ASK_JOIN_NOTIFY,
    ICEBERG_NM_ASK_JOIN_ASK,
};

/* iOS Auto-Join Hotspot */
enum iceberg_nm_hotspot_join_mode : uint8_t {
    ICEBERG_NM_HOTSPOT_NEVER = 0,
    ICEBERG_NM_HOTSPOT_ASK,
    ICEBERG_NM_HOTSPOT_AUTO,
};

enum iceberg_nm_ip_method : uint8_t {
    ICEBERG_NM_IP_AUTO_DHCP = 0,
    ICEBERG_NM_IP_MANUAL,
    ICEBERG_NM_IP_BOOTP,
    ICEBERG_NM_IP_LINK_LOCAL,
    ICEBERG_NM_IP_DISABLED,
};

enum iceberg_nm_dns_encryption : uint8_t {
    ICEBERG_NM_DNS_ENC_OFF = 0,
    ICEBERG_NM_DNS_ENC_DOT_OPPORTUNISTIC,
    ICEBERG_NM_DNS_ENC_DOT_STRICT,
    ICEBERG_NM_DNS_ENC_DOH,
};

enum iceberg_nm_proxy_mode : uint8_t {
    ICEBERG_NM_PROXY_OFF = 0,
    ICEBERG_NM_PROXY_MANUAL,
    ICEBERG_NM_PROXY_AUTO_PAC,
};

enum iceberg_nm_wol_mode : uint8_t {
    ICEBERG_NM_WOL_DISABLED = 0,
    ICEBERG_NM_WOL_MAGIC,
    ICEBERG_NM_WOL_PHY_MAGIC,
};

enum iceberg_nm_eap_method : uint8_t {
    ICEBERG_NM_EAP_NONE = 0,
    ICEBERG_NM_EAP_PEAP,
    ICEBERG_NM_EAP_TLS,
    ICEBERG_NM_EAP_TTLS,
    ICEBERG_NM_EAP_PWD,
};

typedef struct iceberg_nm_ipv4_cfg {
    enum iceberg_nm_ip_method method;
    char address[ICEBERG_NM_MAX_ADDR_LEN];
    char netmask[ICEBERG_NM_MAX_ADDR_LEN];
    char gateway[ICEBERG_NM_MAX_ADDR_LEN];
    char dhcp_client_id[64];
    uint32_t lease_seconds_remaining;
} iceberg_nm_ipv4_cfg_t;

typedef struct iceberg_nm_ipv6_cfg {
    enum iceberg_nm_ip_method method;
    char address[ICEBERG_NM_MAX_ADDR_LEN];
    uint8_t prefix_len;
    char gateway[ICEBERG_NM_MAX_ADDR_LEN];
    char link_local[ICEBERG_NM_MAX_ADDR_LEN];
    bool privacy_temp_addr; /* iOS Limit IP Address Tracking (RFC 8981) */
} iceberg_nm_ipv6_cfg_t;

typedef struct iceberg_nm_dns_cfg {
    bool automatic;
    enum iceberg_nm_dns_encryption encryption;
    size_t server_count;
    char servers[ICEBERG_NM_MAX_DNS_SERVERS][ICEBERG_NM_MAX_ADDR_LEN];
    size_t domain_count;
    char search_domains[ICEBERG_NM_MAX_DOMAINS][64];
} iceberg_nm_dns_cfg_t;

typedef struct iceberg_nm_proxy_cfg {
    enum iceberg_nm_proxy_mode mode;
    char pac_url[256];
    char http_host[128];
    uint16_t http_port;
    bool auth_enabled;
    char username[64];
    char bypass_list[256];
} iceberg_nm_proxy_cfg_t;

typedef struct iceberg_nm_ethernet_hw_cfg {
    bool auto_negotiate;
    uint32_t speed_mbps;      /* 100, 1000, 2500, 10000 */
    bool full_duplex;
    uint32_t mtu;             /* 1500 default, up to 9000 jumbo */
    enum iceberg_nm_wol_mode wol;
    uint16_t vlan_id;         /* 0 = untagged, 1..4094 = 802.1Q */
    enum iceberg_nm_eap_method wired_8021x;
    char custom_mac[18];
} iceberg_nm_ethernet_hw_cfg_t;

typedef struct iceberg_nm_connection_profile {
    char uuid[ICEBERG_NM_MAX_UUID_LEN];
    char name[128];
    char iface[ICEBERG_NM_MAX_IFACE_LEN];
    bool is_wifi;
    bool is_active;
    bool is_saved;

    /* Wi-Fi specific metadata */
    char ssid[ICEBERG_NM_MAX_SSID_LEN];
    char bssid[18];
    enum iceberg_nm_security_type security;
    enum iceberg_nm_wifi_band band;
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
    enum iceberg_nm_mac_mode mac_mode;         /* iOS Private Wi-Fi Address / Windows Random HW */
    enum iceberg_nm_firewall_profile profile;  /* Windows Public / Private network profile */
    uint64_t data_limit_bytes;             /* Windows Metered monthly cap (0 = none) */

    iceberg_nm_ipv4_cfg_t ipv4;
    iceberg_nm_ipv6_cfg_t ipv6;
    iceberg_nm_dns_cfg_t dns;
    iceberg_nm_proxy_cfg_t proxy;
    iceberg_nm_ethernet_hw_cfg_t eth_hw;
} iceberg_nm_connection_profile_t;

typedef struct iceberg_nm_throughput_sample {
    uint64_t rx_bytes_total;
    uint64_t tx_bytes_total;
    double rx_mbps;
    double tx_mbps;
    uint64_t timestamp_ns;
} iceberg_nm_throughput_sample_t;

typedef struct iceberg_nm_hotspot_cfg {
    bool enabled;
    char ssid[ICEBERG_NM_MAX_SSID_LEN];
    char passphrase[64];
    char source_iface[ICEBERG_NM_MAX_IFACE_LEN];
    char ap_iface[ICEBERG_NM_MAX_IFACE_LEN];
    enum iceberg_nm_wifi_band band;
    bool power_saving;
    bool max_compatibility; /* iOS Maximize Compatibility (2.4 GHz fallback) */
} iceberg_nm_hotspot_cfg_t;

typedef struct iceberg_nm_kernel_info {
    uint32_t major;
    uint32_t minor;
    uint32_t patch;
    char release_str[128];
    bool meets_minimum;  /* Fedora 44+ (>= 6.14.0) */
    bool meets_f45_mlo;  /* Fedora 45+ (>= 7.3.1 Wi-Fi 7 MLO) */
} iceberg_nm_kernel_info_t;

/* C23 single-argument static_assert */
static_assert(sizeof(enum iceberg_nm_security_type) == 1U);
static_assert(sizeof(enum iceberg_nm_mac_mode) == 1U);
static_assert(sizeof(enum iceberg_nm_firewall_profile) == 1U);

#endif /* ICEBERG_NM_TYPES_H */
