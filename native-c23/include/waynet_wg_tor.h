#ifndef WAYNET_WG_TOR_H
#define WAYNET_WG_TOR_H

#include "waynet_types.h"
#include <systemd/sd-bus.h>

/* ISO C23 compile-time WireGuard & Tor limits */
constexpr size_t WAYNET_WG_KEY_B64_LEN  = 45U; /* 44 base64 chars + NUL */
constexpr size_t WAYNET_WG_MAX_PEERS    = 32U;
constexpr size_t WAYNET_WG_MAX_TUNNELS  = 16U;
constexpr size_t WAYNET_TOR_MAX_HOPS    = 3U;

/* Canonical Fedora 44 / 45 configuration & recovery filesystem paths */
static const char WAYNET_DIR_ETC[]           = "/etc/waynet";
static const char WAYNET_DIR_WG[]            = "/etc/wireguard";
static const char WAYNET_DIR_WG_PEERS[]      = "/etc/waynet/wireguard/peers";
static const char WAYNET_DIR_NM_CONNS[]      = "/etc/NetworkManager/system-connections";
static const char WAYNET_DIR_TORRC_D[]       = "/etc/tor/torrc.d";
static const char WAYNET_FILE_TORRC_MAIN[]   = "/etc/tor/torrc";
static const char WAYNET_FILE_TORRC_DROPIN[] = "/etc/tor/torrc.d/99-waynet.conf";
static const char WAYNET_FILE_NFT_RULES[]    = "/etc/nftables/waynet-wg-tor.nft";
static const char WAYNET_FILE_SYSCTL[]       = "/etc/sysctl.d/99-waynet-forwarding.conf";
static const char WAYNET_DIR_TOR_ONION[]     = "/var/lib/tor/waynet_onion";

enum waynet_wg_role : uint8_t {
    WAYNET_WG_ROLE_CLIENT = 0,
    WAYNET_WG_ROLE_SERVER,
};

enum waynet_tor_mode : uint8_t {
    WAYNET_TOR_OFF = 0,
    WAYNET_TOR_SOCKS5,          /* 127.0.0.1:9050 SOCKS5 + optional DNSPort 9053 */
    WAYNET_TOR_TRANSPARENT,     /* System-wide nftables redirect -> TransPort 9040 */
    WAYNET_TOR_ONION_OVER_VPN,  /* Host -> WireGuard Tunnel -> Tor Network */
    WAYNET_TOR_VPN_OVER_TOR,    /* Host -> Tor Network -> WireGuard Endpoint */
};

enum waynet_tor_bridge_type : uint8_t {
    WAYNET_BRIDGE_NONE = 0,
    WAYNET_BRIDGE_OBFS4,
    WAYNET_BRIDGE_SNOWFLAKE,
    WAYNET_BRIDGE_WEBTUNNEL,
    WAYNET_BRIDGE_MEEK_AZURE,
};

enum waynet_tor_safe_logging : uint8_t {
    WAYNET_TOR_SAFELOG_ON = 0,    /* SafeLogging 1 */
    WAYNET_TOR_SAFELOG_SCRUB,     /* SafeLogging scrub */
    WAYNET_TOR_SAFELOG_OFF,       /* SafeLogging 0 */
};

typedef struct waynet_wg_keypair {
    char private_key[WAYNET_WG_KEY_B64_LEN];
    char public_key[WAYNET_WG_KEY_B64_LEN];
    char preshared_key[WAYNET_WG_KEY_B64_LEN];
} waynet_wg_keypair_t;

typedef struct waynet_wg_peer {
    char name[64];
    char public_key[WAYNET_WG_KEY_B64_LEN];
    char preshared_key[WAYNET_WG_KEY_B64_LEN];
    char allowed_ips[256];
    char endpoint[128];
    uint16_t persistent_keepalive;
    uint64_t latest_handshake_unix;
    uint64_t rx_bytes;
    uint64_t tx_bytes;
    bool enabled;
} waynet_wg_peer_t;

typedef struct waynet_wg_tunnel {
    char name[64];
    char iface[WAYNET_MAX_IFACE_LEN];
    enum waynet_wg_role role;
    bool active;

    /* Complete WireGuard [Interface] options */
    char address_v4[WAYNET_MAX_ADDR_LEN];
    char address_v6[WAYNET_MAX_ADDR_LEN];
    uint16_t listen_port;
    char public_endpoint[128];
    char dns[160];
    uint16_t mtu;
    char table[32];            /* "auto", "off", or routing table number e.g. "51820" */
    uint32_t fwmark;           /* 0 = off, else e.g. 0xca6c */
    bool save_config;          /* SaveConfig = true/false */
    bool peer_routes;          /* NetworkManager wireguard.peer-routes */
    char firewall_zone[32];    /* Fedora firewalld zone: "trusted", "home", "public" */
    char pre_up[256];
    char post_up[256];
    char pre_down[256];
    char post_down[256];

    /* Self-hosted gateway & privacy options */
    char upstream_iface[WAYNET_MAX_IFACE_LEN];
    bool enable_nat_masquerade;
    bool enable_ip_forward;
    bool kill_switch;
    bool auto_connect;
    bool route_clients_via_tor;

    waynet_wg_keypair_t keys;
    size_t peer_count;
    waynet_wg_peer_t peers[WAYNET_WG_MAX_PEERS];
} waynet_wg_tunnel_t;

typedef struct waynet_tor_hop {
    char role[16];
    char nickname[48];
    char country_code[8];
    char ip[WAYNET_MAX_ADDR_LEN];
    char fingerprint[48];
    uint16_t latency_ms;
} waynet_tor_hop_t;

typedef struct waynet_tor_ctx {
    bool enabled;
    uint8_t bootstrap_percent;
    enum waynet_tor_mode mode;

    /* Listeners & Ports */
    uint16_t socks_port;         /* default 9050 */
    uint16_t http_tunnel_port;   /* 0 = off, or e.g. 8118 */
    uint16_t dns_port;           /* default 9053 */
    uint16_t trans_port;         /* default 9040 */
    uint16_t control_port;       /* default 9051 */
    bool cookie_auth;
    bool cookie_group_readable;

    /* Stream Isolation flags on SocksPort */
    bool isolate_client_addr;
    bool isolate_socks_auth;
    bool isolate_client_protocol;
    bool isolate_dest_port;
    bool isolate_dest_addr;

    /* DNS & Virtual Addressing */
    bool dns_over_tor;
    bool automap_hosts_on_resolve;
    char virtual_addr_v4[32];    /* default 10.192.0.0/10 */
    char virtual_addr_v6[40];    /* default [FE80::]/10 */

    /* Circuit & Relay Policies */
    char entry_nodes[128];
    char exit_nodes[128];
    char exclude_nodes[128];
    char exclude_exit_nodes[128];
    bool strict_nodes;
    bool use_entry_guards;
    uint8_t num_entry_guards;    /* default 1..3 */
    uint32_t max_circuit_dirtiness; /* seconds, default 600 */
    uint32_t new_circuit_period;    /* seconds, default 30 */
    uint32_t circuit_build_timeout; /* seconds, default 60 */
    bool enforce_distinct_subnets;

    /* Firewall, IPv6, Bandwidth & Logging */
    bool fascist_firewall;
    char reachable_addresses[128];
    bool client_only;
    bool client_use_ipv4;
    bool client_use_ipv6;
    bool ipv6_exit;
    char bandwidth_rate[32];     /* empty = unlimited, e.g. "5 MB" */
    char bandwidth_burst[32];    /* empty = unlimited, e.g. "10 MB" */
    enum waynet_tor_safe_logging safe_logging;

    /* Bridges & Upstream Proxy */
    enum waynet_tor_bridge_type bridge_type;
    char custom_bridges[512];
    char upstream_https_proxy[128];
    char upstream_socks5_proxy[128];

    /* Self-hosted v3 .onion Hidden Service */
    bool onion_service_enabled;
    char onion_hostname[72];
    uint16_t onion_virtual_port;
    uint16_t onion_target_port;
    uint16_t onion_max_streams;
    bool onion_intro_dos_defense;

    /* Raw user custom torrc directives */
    char extra_torrc[512];

    uint32_t circuit_id;
    waynet_tor_hop_t hops[WAYNET_TOR_MAX_HOPS];
} waynet_tor_ctx_t;

typedef struct waynet_privacy_ctx {
    size_t wg_count;
    waynet_wg_tunnel_t wg_tunnels[WAYNET_WG_MAX_TUNNELS];
    waynet_wg_tunnel_t self_hosted_server;
    waynet_tor_ctx_t tor;
} waynet_privacy_ctx_t;

/* Pure ISO C23 RFC 7748 Curve25519 (X25519) + Base64 key generation (getrandom) */
[[nodiscard]] bool waynet_wg_generate_keypair(waynet_wg_keypair_t *out, bool generate_psk);
[[nodiscard]] bool waynet_wg_generate_psk(char out_b64[WAYNET_WG_KEY_B64_LEN]);

/* WireGuard .conf import / export & disk persistence (Fedora 44 / 45) */
[[nodiscard]] bool waynet_wg_parse_conf(const char *conf_text, waynet_wg_tunnel_t *out);
[[nodiscard]] size_t waynet_wg_export_server_conf(
    const waynet_wg_tunnel_t *server,
    char *out_buf,
    size_t out_cap
);
[[nodiscard]] size_t waynet_wg_export_peer_conf(
    const waynet_wg_tunnel_t *server,
    size_t peer_idx,
    const char *peer_private_key,
    char *out_buf,
    size_t out_cap
);
[[nodiscard]] bool waynet_wg_write_system_configs(
    const waynet_wg_tunnel_t *tunnel,
    const waynet_tor_ctx_t *tor
);

/* WireGuard self-hosted peer provisioning & NetworkManager sd-bus control */
void waynet_wg_init_default_server(waynet_wg_tunnel_t *srv, const char *upstream_iface);
[[nodiscard]] bool waynet_wg_server_add_peer(
    waynet_wg_tunnel_t *srv,
    const char *peer_name,
    bool full_tunnel,
    waynet_wg_keypair_t *out_peer_keys
);
[[nodiscard]] bool waynet_wg_nm_apply_and_up(sd_bus *bus, waynet_wg_tunnel_t *tunnel);
[[nodiscard]] bool waynet_wg_nm_down(sd_bus *bus, waynet_wg_tunnel_t *tunnel);

/* Tor wrapper: Fedora 44/45 /etc/tor/torrc.d/99-waynet.conf + systemd1 sd-bus + ControlPort cookie auth */
void waynet_tor_init(waynet_tor_ctx_t *tor);
[[nodiscard]] size_t waynet_tor_format_torrc(
    const waynet_tor_ctx_t *tor,
    char *out_buf,
    size_t out_cap
);
[[nodiscard]] bool waynet_tor_write_system_config(const waynet_tor_ctx_t *tor);
[[nodiscard]] bool waynet_tor_start(sd_bus *bus, waynet_tor_ctx_t *tor);
[[nodiscard]] bool waynet_tor_stop(sd_bus *bus, waynet_tor_ctx_t *tor);
[[nodiscard]] bool waynet_tor_newnym(waynet_tor_ctx_t *tor);
[[nodiscard]] bool waynet_tor_poll_bootstrap(waynet_tor_ctx_t *tor);

static_assert(sizeof(enum waynet_wg_role) == 1U);
static_assert(sizeof(enum waynet_tor_mode) == 1U);
static_assert(sizeof(enum waynet_tor_bridge_type) == 1U);
static_assert(sizeof(enum waynet_tor_safe_logging) == 1U);

#endif /* WAYNET_WG_TOR_H */
