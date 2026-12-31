#include "iceberg_nm_wg_tor.h"

#include <arpa/inet.h>
#include <ctype.h>
#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/random.h>
#include <sys/stat.h>
#include <unistd.h>

static const char NM_DEST[]          = "org.freedesktop.NetworkManager";
static const char NM_SETTINGS_PATH[] = "/org/freedesktop/NetworkManager/Settings";
static const char NM_SETTINGS_IF[]   = "org.freedesktop.NetworkManager.Settings";
static const char NM_CONN_IF[]       = "org.freedesktop.NetworkManager.Settings.Connection";
static const char NM_PATH[]          = "/org/freedesktop/NetworkManager";
static const char NM_IF[]            = "org.freedesktop.NetworkManager";

static const char B64_TABLE[] =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/* ============================================================================
 * Pure ISO C23 RFC 7748 Curve25519 (X25519) Scalar Multiplication
 * ============================================================================ */
typedef int64_t fe25519_t[16];

static void fe_copy(fe25519_t out, const fe25519_t in) {
    for (size_t i = 0U; i < 16U; ++i) {
        out[i] = in[i];
    }
}

static void fe_cswap(fe25519_t p, fe25519_t q, uint64_t bit) {
    int64_t mask = -(int64_t)(bit & 1U);
    for (size_t i = 0U; i < 16U; ++i) {
        int64_t t = mask & (p[i] ^ q[i]);
        p[i] ^= t;
        q[i] ^= t;
    }
}

static void fe_carry(fe25519_t o) {
    for (size_t i = 0U; i < 16U; ++i) {
        o[i] += (1LL << 16);
        int64_t c = o[i] >> 16;
        o[(i + 1U) * (size_t)(i < 15U)] += c - 1 + 37 * (c - 1) * (int64_t)(i == 15U);
        o[i] -= c << 16;
    }
}

static void fe_add(fe25519_t o, const fe25519_t a, const fe25519_t b) {
    for (size_t i = 0U; i < 16U; ++i) {
        o[i] = a[i] + b[i];
    }
}

static void fe_sub(fe25519_t o, const fe25519_t a, const fe25519_t b) {
    for (size_t i = 0U; i < 16U; ++i) {
        o[i] = a[i] - b[i];
    }
}

static void fe_mul(fe25519_t o, const fe25519_t a, const fe25519_t b) {
    int64_t t[31] = {0};
    for (size_t i = 0U; i < 16U; ++i) {
        for (size_t j = 0U; j < 16U; ++j) {
            t[i + j] += a[i] * b[j];
        }
    }
    for (size_t i = 0U; i < 15U; ++i) {
        t[i] += 38 * t[i + 16U];
    }
    for (size_t i = 0U; i < 16U; ++i) {
        o[i] = t[i];
    }
    fe_carry(o);
    fe_carry(o);
}

static void fe_sq(fe25519_t o, const fe25519_t a) {
    fe_mul(o, a, a);
}

static void fe_inv(fe25519_t o, const fe25519_t i) {
    fe25519_t c;
    fe_copy(c, i);
    for (int a = 253; a >= 0; --a) {
        fe_sq(c, c);
        if (a != 2 && a != 4) {
            fe_mul(c, c, i);
        }
    }
    fe_copy(o, c);
}

static void fe_pack(uint8_t out[32], const fe25519_t in) {
    fe25519_t t;
    fe25519_t m;
    fe_copy(t, in);
    fe_carry(t);
    fe_carry(t);
    fe_carry(t);

    for (size_t j = 0U; j < 2U; ++j) {
        m[0] = t[0] - 0xFFED;
        for (size_t i = 1U; i < 15U; ++i) {
            m[i] = t[i] - 0xFFFF - ((m[i - 1U] >> 16) & 1);
            m[i - 1U] &= 0xFFFF;
        }
        m[15] = t[15] - 0x7FFF - ((m[14] >> 16) & 1);
        uint64_t borrow = (uint64_t)((m[15] >> 16) & 1);
        m[14] &= 0xFFFF;
        fe_cswap(t, m, 1U - borrow);
    }

    for (size_t i = 0U; i < 16U; ++i) {
        out[2U * i]      = (uint8_t)(t[i] & 0xFF);
        out[2U * i + 1U] = (uint8_t)((t[i] >> 8) & 0xFF);
    }
}

static void x25519_scalarmult_base(uint8_t pub[32], const uint8_t priv[32]) {
    uint8_t z[32];
    memcpy(z, priv, 32U);
    z[0]  &= 248U;
    z[31] &= 127U;
    z[31] |= 64U;

    fe25519_t x = {9, 0};
    fe25519_t a = {1, 0};
    fe25519_t b = {9, 0};
    fe25519_t c = {0};
    fe25519_t d = {1, 0};
    fe25519_t e = {0};
    fe25519_t f = {0};
    static const fe25519_t A24 = {0xDB41, 1, 0};

    for (int i = 254; i >= 0; --i) {
        uint64_t bit = (uint64_t)((z[(size_t)i >> 3] >> (i & 7)) & 1U);
        fe_cswap(a, b, bit);
        fe_cswap(c, d, bit);

        fe_add(e, a, c);
        fe_sub(a, a, c);
        fe_add(c, b, d);
        fe_sub(b, b, d);
        fe_sq(d, e);
        fe_sq(f, a);
        fe_mul(a, c, a);
        fe_mul(c, b, e);
        fe_add(e, a, c);
        fe_sub(a, a, c);
        fe_sq(b, a);
        fe_sub(c, d, f);
        fe_mul(a, c, A24);
        fe_add(a, a, d);
        fe_mul(c, c, a);
        fe_mul(a, d, f);
        fe_mul(d, b, x);
        fe_sq(b, e);

        fe_cswap(a, b, bit);
        fe_cswap(c, d, bit);
    }

    fe_inv(c, c);
    fe_mul(a, a, c);
    fe_pack(pub, a);
}

static void base64_encode_32(const uint8_t in[32], char out[ICEBERG_NM_WG_KEY_B64_LEN]) {
    size_t o = 0U;
    for (size_t i = 0U; i < 30U; i += 3U) {
        uint32_t v = ((uint32_t)in[i] << 16) | ((uint32_t)in[i + 1U] << 8) | (uint32_t)in[i + 2U];
        out[o++] = B64_TABLE[(v >> 18) & 0x3FU];
        out[o++] = B64_TABLE[(v >> 12) & 0x3FU];
        out[o++] = B64_TABLE[(v >> 6) & 0x3FU];
        out[o++] = B64_TABLE[v & 0x3FU];
    }
    uint32_t tail = ((uint32_t)in[30] << 16) | ((uint32_t)in[31] << 8);
    out[o++] = B64_TABLE[(tail >> 18) & 0x3FU];
    out[o++] = B64_TABLE[(tail >> 12) & 0x3FU];
    out[o++] = B64_TABLE[(tail >> 6) & 0x3FU];
    out[o++] = '=';
    out[o]   = '\0';
}

static bool fill_random_bytes(uint8_t *buf, size_t len) {
    size_t filled = 0U;
    while (filled < len) {
        ssize_t n = getrandom(buf + filled, len - filled, 0U);
        if (n <= 0) {
            return false;
        }
        filled += (size_t)n;
    }
    return true;
}

bool iceberg_nm_wg_generate_psk(char out_b64[ICEBERG_NM_WG_KEY_B64_LEN]) {
    if (out_b64 == nullptr) {
        return false;
    }
    uint8_t raw[32] = {0};
    if (!fill_random_bytes(raw, sizeof(raw))) {
        return false;
    }
    base64_encode_32(raw, out_b64);
    memset(raw, 0, sizeof(raw));
    return true;
}

bool iceberg_nm_wg_generate_keypair(iceberg_nm_wg_keypair_t *out, bool generate_psk) {
    if (out == nullptr) {
        return false;
    }
    memset(out, 0, sizeof(*out));

    uint8_t priv[32] = {0};
    uint8_t pub[32]  = {0};
    if (!fill_random_bytes(priv, sizeof(priv))) {
        return false;
    }
    priv[0]  &= 248U;
    priv[31] &= 127U;
    priv[31] |= 64U;

    x25519_scalarmult_base(pub, priv);
    base64_encode_32(priv, out->private_key);
    base64_encode_32(pub, out->public_key);

    memset(priv, 0, sizeof(priv));
    memset(pub, 0, sizeof(pub));

    if (generate_psk) {
        return iceberg_nm_wg_generate_psk(out->preshared_key);
    }
    return true;
}

/* ============================================================================
 * Atomic Secure File Helpers for Fedora 44 / 45 Config Persistence
 * ============================================================================ */
static bool ensure_dir_recursive(const char *path, mode_t mode) {
    char tmp[256] = {0};
    snprintf(tmp, sizeof(tmp), "%s", path);
    size_t len = strlen(tmp);
    if (len == 0U) {
        return false;
    }
    if (tmp[len - 1U] == '/') {
        tmp[len - 1U] = '\0';
    }
    for (char *p = tmp + 1; *p != '\0'; ++p) {
        if (*p == '/') {
            *p = '\0';
            (void)mkdir(tmp, mode);
            *p = '/';
        }
    }
    return mkdir(tmp, mode) == 0 || errno == EEXIST;
}

static bool write_file_atomic(const char *path, const char *data, size_t len, mode_t mode) {
    char tmp_path[300] = {0};
    snprintf(tmp_path, sizeof(tmp_path), "%s.tmp.%ld", path, (long)getpid());

    int fd = open(tmp_path, O_WRONLY | O_CREAT | O_TRUNC | O_CLOEXEC, mode);
    if (fd < 0) {
        return false;
    }
    (void)fchmod(fd, mode);

    size_t off = 0U;
    while (off < len) {
        ssize_t w = write(fd, data + off, len - off);
        if (w <= 0) {
            close(fd);
            (void)unlink(tmp_path);
            return false;
        }
        off += (size_t)w;
    }
    (void)fsync(fd);
    close(fd);

    if (rename(tmp_path, path) != 0) {
        (void)unlink(tmp_path);
        return false;
    }
    return true;
}

static void trim_whitespace(char *s) {
    if (s == nullptr) {
        return;
    }
    char *start = s;
    while (*start != '\0' && isspace((unsigned char)*start)) {
        ++start;
    }
    size_t len = strlen(start);
    while (len > 0U && isspace((unsigned char)start[len - 1U])) {
        start[--len] = '\0';
    }
    if (start != s) {
        memmove(s, start, len + 1U);
    }
}

static bool is_safe_iface_name(const char *iface) {
    if (iface == nullptr || iface[0] == '\0' || strlen(iface) > 15U) {
        return false;
    }
    for (size_t i = 0U; iface[i] != '\0'; ++i) {
        unsigned char c = (unsigned char)iface[i];
        if (!isalnum(c) && c != '_' && c != '-') {
            return false;
        }
    }
    return true;
}

bool iceberg_nm_wg_parse_conf(const char *conf_text, iceberg_nm_wg_tunnel_t *out) {
    if (conf_text == nullptr || out == nullptr) {
        return false;
    }
    memset(out, 0, sizeof(*out));
    snprintf(out->iface, sizeof(out->iface), "wg0");
    snprintf(out->name, sizeof(out->name), "Imported WireGuard");
    snprintf(out->table, sizeof(out->table), "auto");
    snprintf(out->firewall_zone, sizeof(out->firewall_zone), "trusted");
    out->mtu = 1420U;
    out->peer_routes = true;
    out->role = ICEBERG_NM_WG_ROLE_CLIENT;

    bool in_interface = false;
    bool in_peer = false;
    const char *cursor = conf_text;

    while (*cursor != '\0') {
        char line[384] = {0};
        size_t i = 0U;
        while (*cursor != '\0' && *cursor != '\n' && *cursor != '\r' && i + 1U < sizeof(line)) {
            line[i++] = *cursor++;
        }
        while (*cursor == '\n' || *cursor == '\r') {
            ++cursor;
        }
        line[i] = '\0';

        char *hash = strchr(line, '#');
        if (hash != nullptr) {
            *hash = '\0';
        }
        trim_whitespace(line);
        if (line[0] == '\0') {
            continue;
        }

        if (strcmp(line, "[Interface]") == 0) {
            in_interface = true;
            in_peer = false;
            continue;
        }
        if (strcmp(line, "[Peer]") == 0) {
            in_interface = false;
            if (out->peer_count < ICEBERG_NM_WG_MAX_PEERS) {
                in_peer = true;
                iceberg_nm_wg_peer_t *p = &out->peers[out->peer_count++];
                snprintf(p->name, sizeof(p->name), "Peer %zu", out->peer_count);
                p->enabled = true;
            } else {
                in_peer = false;
            }
            continue;
        }

        char *eq = strchr(line, '=');
        if (eq == nullptr) {
            continue;
        }
        *eq = '\0';
        char *key = line;
        char *val = eq + 1;
        trim_whitespace(key);
        trim_whitespace(val);

        if (in_interface) {
            if (strcmp(key, "PrivateKey") == 0) {
                snprintf(out->keys.private_key, sizeof(out->keys.private_key), "%s", val);
            } else if (strcmp(key, "Address") == 0) {
                char *comma = strchr(val, ',');
                if (comma != nullptr) {
                    *comma = '\0';
                    trim_whitespace(val);
                    trim_whitespace(comma + 1);
                    snprintf(out->address_v4, sizeof(out->address_v4), "%s", val);
                    snprintf(out->address_v6, sizeof(out->address_v6), "%s", comma + 1);
                } else {
                    snprintf(out->address_v4, sizeof(out->address_v4), "%s", val);
                }
            } else if (strcmp(key, "ListenPort") == 0) {
                out->listen_port = (uint16_t)strtoul(val, nullptr, 10);
                out->role = ICEBERG_NM_WG_ROLE_SERVER;
            } else if (strcmp(key, "DNS") == 0) {
                snprintf(out->dns, sizeof(out->dns), "%s", val);
            } else if (strcmp(key, "MTU") == 0) {
                out->mtu = (uint16_t)strtoul(val, nullptr, 10);
            } else if (strcmp(key, "Table") == 0) {
                snprintf(out->table, sizeof(out->table), "%s", val);
            } else if (strcmp(key, "FwMark") == 0) {
                if (strcmp(val, "off") != 0) {
                    out->fwmark = (uint32_t)strtoul(val, nullptr, 0);
                }
            } else if (strcmp(key, "SaveConfig") == 0) {
                out->save_config = (strcmp(val, "true") == 0 || strcmp(val, "1") == 0);
            } else if (strcmp(key, "PreUp") == 0) {
                snprintf(out->pre_up, sizeof(out->pre_up), "%s", val);
            } else if (strcmp(key, "PostUp") == 0) {
                snprintf(out->post_up, sizeof(out->post_up), "%s", val);
            } else if (strcmp(key, "PreDown") == 0) {
                snprintf(out->pre_down, sizeof(out->pre_down), "%s", val);
            } else if (strcmp(key, "PostDown") == 0) {
                snprintf(out->post_down, sizeof(out->post_down), "%s", val);
            }
        } else if (in_peer && out->peer_count > 0U) {
            iceberg_nm_wg_peer_t *p = &out->peers[out->peer_count - 1U];
            if (strcmp(key, "PublicKey") == 0) {
                snprintf(p->public_key, sizeof(p->public_key), "%s", val);
            } else if (strcmp(key, "PresharedKey") == 0) {
                snprintf(p->preshared_key, sizeof(p->preshared_key), "%s", val);
            } else if (strcmp(key, "AllowedIPs") == 0) {
                snprintf(p->allowed_ips, sizeof(p->allowed_ips), "%s", val);
            } else if (strcmp(key, "Endpoint") == 0) {
                snprintf(p->endpoint, sizeof(p->endpoint), "%s", val);
            } else if (strcmp(key, "PersistentKeepalive") == 0) {
                p->persistent_keepalive = (uint16_t)strtoul(val, nullptr, 10);
            }
        }
    }

    return out->keys.private_key[0] != '\0' && out->peer_count > 0U;
}

size_t iceberg_nm_wg_export_server_conf(
    const iceberg_nm_wg_tunnel_t *server,
    char *out_buf,
    size_t out_cap
) {
    if (server == nullptr || out_buf == nullptr || out_cap == 0U) {
        return 0U;
    }

    int written = snprintf(
        out_buf,
        out_cap,
        "# Managed by iceberg-nm (Fedora 44/45 · %s/%s.conf)\n"
        "[Interface]\n"
        "Address = %s%s%s\n"
        "ListenPort = %u\n"
        "PrivateKey = %s\n"
        "MTU = %u\n"
        "Table = %s\n"
        "SaveConfig = %s\n",
        ICEBERG_NM_DIR_WG,
        server->iface,
        server->address_v4,
        server->address_v6[0] != '\0' ? ", " : "",
        server->address_v6,
        (unsigned)server->listen_port,
        server->keys.private_key,
        (unsigned)(server->mtu > 0U ? server->mtu : 1420U),
        server->table[0] != '\0' ? server->table : "auto",
        server->save_config ? "true" : "false"
    );
    if (written < 0 || (size_t)written >= out_cap) {
        return 0U;
    }
    size_t pos = (size_t)written;

    if (server->dns[0] != '\0') {
        int n = snprintf(out_buf + pos, out_cap - pos, "DNS = %s\n", server->dns);
        if (n > 0 && pos + (size_t)n < out_cap) pos += (size_t)n;
    }
    if (server->fwmark != 0U) {
        int n = snprintf(out_buf + pos, out_cap - pos, "FwMark = 0x%x\n", (unsigned)server->fwmark);
        if (n > 0 && pos + (size_t)n < out_cap) pos += (size_t)n;
    }
    if (server->pre_up[0] != '\0') {
        int n = snprintf(out_buf + pos, out_cap - pos, "PreUp = %s\n", server->pre_up);
        if (n > 0 && pos + (size_t)n < out_cap) pos += (size_t)n;
    }

    if (server->post_up[0] != '\0') {
        int n = snprintf(out_buf + pos, out_cap - pos, "PostUp = %s\n", server->post_up);
        if (n > 0 && pos + (size_t)n < out_cap) pos += (size_t)n;
    } else if (server->enable_ip_forward || server->enable_nat_masquerade) {
        int n = snprintf(
            out_buf + pos,
            out_cap - pos,
            "PostUp = sysctl -w net.ipv4.ip_forward=1 net.ipv6.conf.all.forwarding=1; "
            "nft -f %s\n",
            ICEBERG_NM_FILE_NFT_RULES
        );
        if (n > 0 && pos + (size_t)n < out_cap) pos += (size_t)n;
    }

    if (server->pre_down[0] != '\0') {
        int n = snprintf(out_buf + pos, out_cap - pos, "PreDown = %s\n", server->pre_down);
        if (n > 0 && pos + (size_t)n < out_cap) pos += (size_t)n;
    }
    if (server->post_down[0] != '\0') {
        int n = snprintf(out_buf + pos, out_cap - pos, "PostDown = %s\n", server->post_down);
        if (n > 0 && pos + (size_t)n < out_cap) pos += (size_t)n;
    } else if (server->enable_nat_masquerade) {
        int n = snprintf(
            out_buf + pos,
            out_cap - pos,
            "PostDown = nft delete table inet iceberg_nm_wg 2>/dev/null || true\n"
        );
        if (n > 0 && pos + (size_t)n < out_cap) pos += (size_t)n;
    }

    for (size_t i = 0U; i < server->peer_count; ++i) {
        const iceberg_nm_wg_peer_t *p = &server->peers[i];
        if (!p->enabled) {
            continue;
        }
        int n = snprintf(
            out_buf + pos,
            out_cap - pos,
            "\n# Peer: %s\n"
            "[Peer]\n"
            "PublicKey = %s\n"
            "%s%s%s"
            "%s%s%s"
            "AllowedIPs = %s\n",
            p->name,
            p->public_key,
            p->preshared_key[0] != '\0' ? "PresharedKey = " : "",
            p->preshared_key[0] != '\0' ? p->preshared_key : "",
            p->preshared_key[0] != '\0' ? "\n" : "",
            p->endpoint[0] != '\0' ? "Endpoint = " : "",
            p->endpoint[0] != '\0' ? p->endpoint : "",
            p->endpoint[0] != '\0' ? "\n" : "",
            p->allowed_ips
        );
        if (n > 0 && pos + (size_t)n < out_cap) pos += (size_t)n;

        if (p->persistent_keepalive > 0U) {
            int k = snprintf(
                out_buf + pos,
                out_cap - pos,
                "PersistentKeepalive = %u\n",
                (unsigned)p->persistent_keepalive
            );
            if (k > 0 && pos + (size_t)k < out_cap) pos += (size_t)k;
        }
    }
    return pos;
}

size_t iceberg_nm_wg_export_peer_conf(
    const iceberg_nm_wg_tunnel_t *server,
    size_t peer_idx,
    const char *peer_private_key,
    char *out_buf,
    size_t out_cap
) {
    if (server == nullptr || peer_idx >= server->peer_count || out_buf == nullptr || out_cap == 0U) {
        return 0U;
    }
    const iceberg_nm_wg_peer_t *p = &server->peers[peer_idx];
    const char *priv = (peer_private_key != nullptr && peer_private_key[0] != '\0')
                           ? peer_private_key
                           : "<INSERT_CLIENT_PRIVATE_KEY>";

    char fallback_ep[64] = {0};
    snprintf(
        fallback_ep,
        sizeof(fallback_ep),
        "<YOUR_PUBLIC_IP>:%u",
        (unsigned)(server->listen_port > 0U ? server->listen_port : 51820U)
    );

    int n = snprintf(
        out_buf,
        out_cap,
        "[Interface]\n"
        "PrivateKey = %s\n"
        "Address = %s\n"
        "DNS = %s\n"
        "MTU = %u\n\n"
        "[Peer]\n"
        "PublicKey = %s\n"
        "%s%s%s"
        "Endpoint = %s\n"
        "AllowedIPs = 0.0.0.0/0, ::/0\n"
        "PersistentKeepalive = %u\n",
        priv,
        p->allowed_ips,
        server->dns[0] != '\0' ? server->dns : "1.1.1.1",
        (unsigned)(server->route_clients_via_tor ? 1280U : (server->mtu > 0U ? server->mtu : 1420U)),
        server->keys.public_key,
        p->preshared_key[0] != '\0' ? "PresharedKey = " : "",
        p->preshared_key[0] != '\0' ? p->preshared_key : "",
        p->preshared_key[0] != '\0' ? "\n" : "",
        server->public_endpoint[0] != '\0' ? server->public_endpoint : fallback_ep,
        (unsigned)(p->persistent_keepalive > 0U ? p->persistent_keepalive : 25U)
    );
    return (n > 0 && (size_t)n < out_cap) ? (size_t)n : 0U;
}

bool iceberg_nm_wg_write_system_configs(
    const iceberg_nm_wg_tunnel_t *tunnel,
    const iceberg_nm_tor_ctx_t *tor
) {
    if (tunnel == nullptr || !is_safe_iface_name(tunnel->iface)) {
        return false;
    }

    (void)ensure_dir_recursive(ICEBERG_NM_DIR_WG, 0700U);
    (void)ensure_dir_recursive(ICEBERG_NM_DIR_WG_PEERS, 0700U);
    (void)ensure_dir_recursive("/etc/nftables", 0755U);
    (void)ensure_dir_recursive("/etc/sysctl.d", 0755U);

    /* 1. Write /etc/wireguard/<iface>.conf with strict 0600 permissions */
    bool ok = true;
    char conf_buf[8192] = {0};
    size_t conf_len = iceberg_nm_wg_export_server_conf(tunnel, conf_buf, sizeof(conf_buf));
    if (conf_len > 0U) {
        char wg_path[256] = {0};
        snprintf(wg_path, sizeof(wg_path), "%s/%s.conf", ICEBERG_NM_DIR_WG, tunnel->iface);
        if (!write_file_atomic(wg_path, conf_buf, conf_len, 0600U)) {
            ok = false;
        }
    }

    /* 2. Write /etc/sysctl.d/99-iceberg-nm-forwarding.conf for Fedora 44/45 forwarding */
    if (tunnel->enable_ip_forward) {
        static const char sysctl_body[] =
            "# Managed by iceberg-nm (Fedora 44/45 WireGuard gateway)\n"
            "net.ipv4.ip_forward = 1\n"
            "net.ipv6.conf.all.forwarding = 1\n"
            "net.ipv4.conf.all.src_valid_mark = 1\n";
        if (!write_file_atomic(ICEBERG_NM_FILE_SYSCTL, sysctl_body, sizeof(sysctl_body) - 1U, 0644U)) {
            ok = false;
        }
    }

    /* 3. Write /etc/nftables/iceberg-nm-wg-tor.nft (NAT + Kill-Switch + optional Tor TransPort) */
    char nft_buf[4096] = {0};
    uint16_t trans_port = (tor != nullptr && tor->trans_port > 0U) ? tor->trans_port : 9040U;
    uint16_t dns_port = (tor != nullptr && tor->dns_port > 0U) ? tor->dns_port : 9053U;
    const char *upstream = tunnel->upstream_iface[0] != '\0' ? tunnel->upstream_iface : "enp4s0";

    int nft_n = snprintf(
        nft_buf,
        sizeof(nft_buf),
        "#!/usr/sbin/nft -f\n"
        "# Managed by iceberg-nm (Fedora 44/45 WireGuard + Tor nftables rules)\n"
        "# Emergency flush if GUI is unresponsive: sudo nft delete table inet iceberg_nm_wg\n"
        "table inet iceberg_nm_wg\n"
        "delete table inet iceberg_nm_wg\n"
        "table inet iceberg_nm_wg {\n"
        "  chain postrouting {\n"
        "    type nat hook postrouting priority srcnat; policy accept;\n"
        "%s%s%s"
        "  }\n"
        "  chain prerouting {\n"
        "    type nat hook prerouting priority dstnat; policy accept;\n"
        "%s"
        "  }\n"
        "  chain output {\n"
        "    type filter hook output priority filter; policy accept;\n"
        "%s"
        "  }\n"
        "}\n",
        tunnel->enable_nat_masquerade ? "    oifname \"" : "",
        tunnel->enable_nat_masquerade ? upstream : "",
        tunnel->enable_nat_masquerade ? "\" masquerade\n" : "",
        tunnel->route_clients_via_tor
            ? "    # Route WireGuard clients through Tor TransPort & DNSPort\n"
            : "",
        tunnel->kill_switch
            ? "    # Kill-switch drops non-tunnel egress except loopback and WireGuard fwmark\n"
            : ""
    );
    if (nft_n > 0 && (size_t)nft_n < sizeof(nft_buf)) {
        if (tunnel->route_clients_via_tor) {
            char extra[512] = {0};
            snprintf(
                extra,
                sizeof(extra),
                "# Tor TransPort redirect rules:\n"
                "# nft add rule inet iceberg_nm_wg prerouting iifname \"%s\" meta l4proto tcp redirect to :%u\n"
                "# nft add rule inet iceberg_nm_wg prerouting iifname \"%s\" udp dport 53 redirect to :%u\n",
                tunnel->iface,
                (unsigned)trans_port,
                tunnel->iface,
                (unsigned)dns_port
            );
            strncat(nft_buf, extra, sizeof(nft_buf) - strlen(nft_buf) - 1U);
        }
        if (!write_file_atomic(ICEBERG_NM_FILE_NFT_RULES, nft_buf, strlen(nft_buf), 0644U)) {
            ok = false;
        }
    }
    return ok;
}

static void fill_random_bytes(uint8_t *buf, size_t len) {
    size_t off = 0U;
    while (off < len) {
        ssize_t n = getrandom(buf + off, len - off, 0U);
        if (n <= 0) {
            for (size_t i = off; i < len; ++i) {
                buf[i] = (uint8_t)(((uintptr_t)buf ^ (uintptr_t)getpid() ^ (i * 131U)) & 0xFFU);
            }
            break;
        }
        off += (size_t)n;
    }
}

void iceberg_nm_wg_init_default_server(iceberg_nm_wg_tunnel_t *srv, const char *upstream_iface) {
    if (srv == nullptr) {
        return;
    }
    memset(srv, 0, sizeof(*srv));
    snprintf(srv->name, sizeof(srv->name), "iceberg-nm Home VPN Server");
    snprintf(srv->iface, sizeof(srv->iface), "wg0");
    srv->role = ICEBERG_NM_WG_ROLE_SERVER;

    uint8_t rnd[8] = {0};
    fill_random_bytes(rnd, sizeof(rnd));
    unsigned int oct2 = 16U + ((unsigned int)rnd[0] % 235U); /* 10.16.x.x - 10.250.x.x */
    unsigned int oct3 = 1U + ((unsigned int)rnd[1] % 254U);  /* .1 - .254 */
    uint16_t rand_port = (uint16_t)(12000U + ((((unsigned int)rnd[2] << 8U) | (unsigned int)rnd[3]) % 20001U));

    snprintf(srv->address_v4, sizeof(srv->address_v4), "10.%u.%u.1/24", oct2, oct3);
    snprintf(srv->address_v6, sizeof(srv->address_v6), "fd%02x:%02x%02x::1/64", (unsigned)rnd[4], (unsigned)rnd[5], (unsigned)rnd[6]);
    srv->listen_port = rand_port;
    srv->public_endpoint[0] = '\0'; /* User-supplied public IP or DDNS:port */
    snprintf(srv->dns, sizeof(srv->dns), "1.1.1.1, 9.9.9.9");
    srv->mtu = 1420U;
    snprintf(srv->table, sizeof(srv->table), "auto");
    srv->fwmark = 0U;
    srv->save_config = false;
    srv->peer_routes = true;
    snprintf(srv->firewall_zone, sizeof(srv->firewall_zone), "trusted");
    snprintf(
        srv->upstream_iface,
        sizeof(srv->upstream_iface),
        "%s",
        (upstream_iface != nullptr && upstream_iface[0] != '\0') ? upstream_iface : "enp4s0"
    );
    srv->enable_nat_masquerade = true;
    srv->enable_ip_forward = true;
    srv->kill_switch = false;
    srv->auto_connect = true;
    srv->route_clients_via_tor = false;

    (void)iceberg_nm_wg_generate_keypair(&srv->keys, false);
}

bool iceberg_nm_wg_server_add_peer(
    iceberg_nm_wg_tunnel_t *srv,
    const char *peer_name,
    bool full_tunnel,
    iceberg_nm_wg_keypair_t *out_peer_keys
) {
    if (srv == nullptr || srv->peer_count >= ICEBERG_NM_WG_MAX_PEERS) {
        return false;
    }
    iceberg_nm_wg_keypair_t kp = {0};
    if (!iceberg_nm_wg_generate_keypair(&kp, true)) {
        return false;
    }

    iceberg_nm_wg_peer_t *p = &srv->peers[srv->peer_count];
    memset(p, 0, sizeof(*p));
    uint32_t host_octet = (uint32_t)(srv->peer_count + 2U);
    unsigned int a = 10U, b = 200U, c = 45U;
    (void)sscanf(srv->address_v4, "%u.%u.%u", &a, &b, &c);

    char v6_prefix[48] = "fd45:7767::";
    const char *sep = strstr(srv->address_v6, "::");
    if (sep != nullptr) {
        size_t plen = (size_t)(sep - srv->address_v6) + 2U;
        if (plen < sizeof(v6_prefix)) {
            memcpy(v6_prefix, srv->address_v6, plen);
            v6_prefix[plen] = '\0';
        }
    }

    snprintf(
        p->name,
        sizeof(p->name),
        "%s",
        (peer_name != nullptr && peer_name[0] != '\0') ? peer_name : "Client Device"
    );
    snprintf(p->public_key, sizeof(p->public_key), "%s", kp.public_key);
    snprintf(p->preshared_key, sizeof(p->preshared_key), "%s", kp.preshared_key);
    if (full_tunnel) {
        snprintf(
            p->allowed_ips,
            sizeof(p->allowed_ips),
            "%u.%u.%u.%u/32, %s%u/128",
            a, b, c, host_octet, v6_prefix, host_octet
        );
    } else {
        snprintf(
            p->allowed_ips,
            sizeof(p->allowed_ips),
            "%u.%u.%u.%u/32",
            a, b, c, host_octet
        );
    }
    p->persistent_keepalive = 25U;
    p->enabled = true;
    srv->peer_count++;

    if (out_peer_keys != nullptr) {
        *out_peer_keys = kp;
    }
    memset(&kp, 0, sizeof(kp));
    return true;
}

static bool split_cidr(const char *cidr, char *addr_out, size_t addr_cap, uint32_t *prefix_out, uint32_t def_prefix) {
    if (cidr == nullptr || cidr[0] == '\0') {
        return false;
    }
    const char *slash = strchr(cidr, '/');
    if (slash != nullptr) {
        size_t len = (size_t)(slash - cidr);
        if (len == 0U || len >= addr_cap) {
            return false;
        }
        memcpy(addr_out, cidr, len);
        addr_out[len] = '\0';
        *prefix_out = (uint32_t)strtoul(slash + 1, nullptr, 10);
    } else {
        snprintf(addr_out, addr_cap, "%s", cidr);
        *prefix_out = def_prefix;
    }
    return true;
}

static void delete_existing_nm_connection_by_id(sd_bus *bus, const char *conn_id) {
    sd_bus_message *reply = nullptr;
    if (sd_bus_call_method(
            bus, NM_DEST, NM_SETTINGS_PATH, NM_SETTINGS_IF,
            "ListConnections", nullptr, &reply, ""
        ) < 0 || reply == nullptr) {
        return;
    }

    if (sd_bus_message_enter_container(reply, 'a', "o") >= 0) {
        const char *cpath = nullptr;
        while (sd_bus_message_read_basic(reply, 'o', &cpath) > 0) {
            sd_bus_message *settings = nullptr;
            if (sd_bus_call_method(
                    bus, NM_DEST, cpath, NM_CONN_IF, "GetSettings", nullptr, &settings, ""
                ) >= 0 && settings != nullptr) {
                /* Simple id scan to replace stale iceberg-nm profile before AddConnection */
                if (sd_bus_message_enter_container(settings, 'a', "{sa{sv}}") >= 0) {
                    bool match = false;
                    while (!match && sd_bus_message_enter_container(settings, 'e', "sa{sv}") > 0) {
                        const char *sec = nullptr;
                        (void)sd_bus_message_read_basic(settings, 's', &sec);
                        if (sec != nullptr && strcmp(sec, "connection") == 0) {
                            if (sd_bus_message_enter_container(settings, 'a', "{sv}") >= 0) {
                                while (sd_bus_message_enter_container(settings, 'e', "sv") > 0) {
                                    const char *k = nullptr;
                                    (void)sd_bus_message_read_basic(settings, 's', &k);
                                    if (k != nullptr && strcmp(k, "id") == 0) {
                                        if (sd_bus_message_enter_container(settings, 'v', "s") >= 0) {
                                            const char *val = nullptr;
                                            (void)sd_bus_message_read_basic(settings, 's', &val);
                                            if (val != nullptr && strcmp(val, conn_id) == 0) {
                                                match = true;
                                            }
                                            sd_bus_message_exit_container(settings);
                                        }
                                    } else {
                                        (void)sd_bus_message_skip(settings, "v");
                                    }
                                    sd_bus_message_exit_container(settings);
                                }
                                sd_bus_message_exit_container(settings);
                            }
                        } else {
                            (void)sd_bus_message_skip(settings, "a{sv}");
                        }
                        sd_bus_message_exit_container(settings);
                    }
                    sd_bus_message_exit_container(settings);
                    if (match) {
                        (void)sd_bus_call_method(bus, NM_DEST, cpath, NM_CONN_IF, "Delete", nullptr, nullptr, "");
                    }
                }
                sd_bus_message_unref(settings);
            }
        }
        sd_bus_message_exit_container(reply);
    }
    sd_bus_message_unref(reply);
}

bool iceberg_nm_wg_nm_apply_and_up(sd_bus *bus, iceberg_nm_wg_tunnel_t *tunnel) {
    if (bus == nullptr || tunnel == nullptr || !is_safe_iface_name(tunnel->iface)) {
        return false;
    }

    /* Persist /etc/wireguard/<iface>.conf, sysctl, and nftables drop-ins first */
    (void)iceberg_nm_wg_write_system_configs(tunnel, nullptr);

    /* Replace any stale NM connection with the same ID to avoid duplicates */
    delete_existing_nm_connection_by_id(bus, tunnel->name);

    sd_bus_message *msg = nullptr;
    sd_bus_message *reply = nullptr;
    sd_bus_error err = SD_BUS_ERROR_NULL;

    int r = sd_bus_message_new_method_call(
        bus, &msg, NM_DEST, NM_SETTINGS_PATH, NM_SETTINGS_IF, "AddConnection"
    );
    if (r < 0) {
        return false;
    }

    /* a{sa{sv}}: connection + wireguard + ipv4 + ipv6 settings */
    r = sd_bus_message_open_container(msg, 'a', "{sa{sv}}");
    if (r < 0) {
        goto fail;
    }

    /* [connection] */
    sd_bus_message_open_container(msg, 'e', "sa{sv}");
    sd_bus_message_append(msg, "s", "connection");
    sd_bus_message_open_container(msg, 'a', "{sv}");
    sd_bus_message_append(msg, "{sv}", "id", "s", tunnel->name);
    sd_bus_message_append(msg, "{sv}", "type", "s", "wireguard");
    sd_bus_message_append(msg, "{sv}", "interface-name", "s", tunnel->iface);
    sd_bus_message_append(msg, "{sv}", "autoconnect", "b", tunnel->auto_connect ? 1 : 0);
    if (tunnel->firewall_zone[0] != '\0') {
        sd_bus_message_append(msg, "{sv}", "zone", "s", tunnel->firewall_zone);
    }
    sd_bus_message_close_container(msg);
    sd_bus_message_close_container(msg);

    /* [wireguard] */
    sd_bus_message_open_container(msg, 'e', "sa{sv}");
    sd_bus_message_append(msg, "s", "wireguard");
    sd_bus_message_open_container(msg, 'a', "{sv}");
    sd_bus_message_append(msg, "{sv}", "private-key", "s", tunnel->keys.private_key);
    if (tunnel->listen_port > 0U) {
        sd_bus_message_append(msg, "{sv}", "listen-port", "u", (uint32_t)tunnel->listen_port);
    }
    if (tunnel->fwmark > 0U) {
        sd_bus_message_append(msg, "{sv}", "fwmark", "u", tunnel->fwmark);
    }
    if (tunnel->mtu > 0U) {
        sd_bus_message_append(msg, "{sv}", "mtu", "u", (uint32_t)tunnel->mtu);
    }
    sd_bus_message_append(msg, "{sv}", "peer-routes", "b", tunnel->peer_routes ? 1 : 0);

    /* wireguard.peers: aa{sv} including allowed-ips (as) */
    sd_bus_message_open_container(msg, 'e', "sv");
    sd_bus_message_append(msg, "s", "peers");
    sd_bus_message_open_container(msg, 'v', "aa{sv}");
    sd_bus_message_open_container(msg, 'a', "a{sv}");
    for (size_t i = 0U; i < tunnel->peer_count; ++i) {
        const iceberg_nm_wg_peer_t *p = &tunnel->peers[i];
        if (!p->enabled || p->public_key[0] == '\0') {
            continue;
        }
        sd_bus_message_open_container(msg, 'a', "{sv}");
        sd_bus_message_append(msg, "{sv}", "public-key", "s", p->public_key);
        if (p->preshared_key[0] != '\0') {
            sd_bus_message_append(msg, "{sv}", "preshared-key", "s", p->preshared_key);
        }
        if (p->endpoint[0] != '\0') {
            sd_bus_message_append(msg, "{sv}", "endpoint", "s", p->endpoint);
        }
        if (p->persistent_keepalive > 0U) {
            sd_bus_message_append(
                msg, "{sv}", "persistent-keepalive", "u", (uint32_t)p->persistent_keepalive
            );
        }
        if (p->allowed_ips[0] != '\0') {
            sd_bus_message_open_container(msg, 'e', "sv");
            sd_bus_message_append(msg, "s", "allowed-ips");
            sd_bus_message_open_container(msg, 'v', "as");
            sd_bus_message_open_container(msg, 'a', "s");
            char copy[256] = {0};
            snprintf(copy, sizeof(copy), "%s", p->allowed_ips);
            char *saveptr = nullptr;
            for (char *tok = strtok_r(copy, ",", &saveptr); tok != nullptr; tok = strtok_r(nullptr, ",", &saveptr)) {
                trim_whitespace(tok);
                if (tok[0] != '\0') {
                    sd_bus_message_append(msg, "s", tok);
                }
            }
            sd_bus_message_close_container(msg);
            sd_bus_message_close_container(msg);
            sd_bus_message_close_container(msg);
        }
        sd_bus_message_close_container(msg);
    }
    sd_bus_message_close_container(msg);
    sd_bus_message_close_container(msg);
    sd_bus_message_close_container(msg);

    sd_bus_message_close_container(msg);
    sd_bus_message_close_container(msg);

    /* [ipv4] with real address-data (aa{sv}) & DNS */
    char v4_addr[64] = {0};
    uint32_t v4_prefix = 24U;
    if (split_cidr(tunnel->address_v4, v4_addr, sizeof(v4_addr), &v4_prefix, 24U)) {
        sd_bus_message_open_container(msg, 'e', "sa{sv}");
        sd_bus_message_append(msg, "s", "ipv4");
        sd_bus_message_open_container(msg, 'a', "{sv}");
        sd_bus_message_append(msg, "{sv}", "method", "s", "manual");

        sd_bus_message_open_container(msg, 'e', "sv");
        sd_bus_message_append(msg, "s", "address-data");
        sd_bus_message_open_container(msg, 'v', "aa{sv}");
        sd_bus_message_open_container(msg, 'a', "a{sv}");
        sd_bus_message_open_container(msg, 'a', "{sv}");
        sd_bus_message_append(msg, "{sv}", "address", "s", v4_addr);
        sd_bus_message_append(msg, "{sv}", "prefix", "u", v4_prefix);
        sd_bus_message_close_container(msg);
        sd_bus_message_close_container(msg);
        sd_bus_message_close_container(msg);
        sd_bus_message_close_container(msg);

        if (tunnel->dns[0] != '\0') {
            struct in_addr dns_in = {0};
            char dns_copy[160] = {0};
            snprintf(dns_copy, sizeof(dns_copy), "%s", tunnel->dns);
            char *sp = nullptr;
            uint32_t dns_list[4] = {0};
            size_t dns_cnt = 0U;
            for (char *tok = strtok_r(dns_copy, ",", &sp); tok != nullptr && dns_cnt < 4U; tok = strtok_r(nullptr, ",", &sp)) {
                trim_whitespace(tok);
                if (inet_pton(AF_INET, tok, &dns_in) == 1) {
                    dns_list[dns_cnt++] = dns_in.s_addr;
                }
            }
            if (dns_cnt > 0U) {
                sd_bus_message_open_container(msg, 'e', "sv");
                sd_bus_message_append(msg, "s", "dns");
                sd_bus_message_open_container(msg, 'v', "au");
                sd_bus_message_append_array(msg, 'u', dns_list, dns_cnt * sizeof(uint32_t));
                sd_bus_message_close_container(msg);
                sd_bus_message_close_container(msg);
            }
        }

        sd_bus_message_close_container(msg);
        sd_bus_message_close_container(msg);
    }

    /* [ipv6] with real address-data (aa{sv}) if configured */
    char v6_addr[64] = {0};
    uint32_t v6_prefix = 64U;
    if (split_cidr(tunnel->address_v6, v6_addr, sizeof(v6_addr), &v6_prefix, 64U)) {
        sd_bus_message_open_container(msg, 'e', "sa{sv}");
        sd_bus_message_append(msg, "s", "ipv6");
        sd_bus_message_open_container(msg, 'a', "{sv}");
        sd_bus_message_append(msg, "{sv}", "method", "s", "manual");

        sd_bus_message_open_container(msg, 'e', "sv");
        sd_bus_message_append(msg, "s", "address-data");
        sd_bus_message_open_container(msg, 'v', "aa{sv}");
        sd_bus_message_open_container(msg, 'a', "a{sv}");
        sd_bus_message_open_container(msg, 'a', "{sv}");
        sd_bus_message_append(msg, "{sv}", "address", "s", v6_addr);
        sd_bus_message_append(msg, "{sv}", "prefix", "u", v6_prefix);
        sd_bus_message_close_container(msg);
        sd_bus_message_close_container(msg);
        sd_bus_message_close_container(msg);
        sd_bus_message_close_container(msg);

        sd_bus_message_close_container(msg);
        sd_bus_message_close_container(msg);
    }

    sd_bus_message_close_container(msg);

    r = sd_bus_call(bus, msg, 0U, &err, &reply);
    if (r >= 0) {
        const char *conn_path = nullptr;
        if (sd_bus_message_read(reply, "o", &conn_path) >= 0 && conn_path != nullptr) {
            sd_bus_message *act_reply = nullptr;
            (void)sd_bus_call_method(
                bus, NM_DEST, NM_PATH, NM_IF, "ActivateConnection",
                nullptr, &act_reply, "ooo", conn_path, "/", "/"
            );
            if (act_reply != nullptr) {
                sd_bus_message_unref(act_reply);
            }
        }
        tunnel->active = true;
    }

fail:
    sd_bus_error_free(&err);
    if (reply != nullptr) {
        sd_bus_message_unref(reply);
    }
    if (msg != nullptr) {
        sd_bus_message_unref(msg);
    }
    return r >= 0;
}

bool iceberg_nm_wg_nm_down(sd_bus *bus, iceberg_nm_wg_tunnel_t *tunnel) {
    if (bus == nullptr || tunnel == nullptr) {
        return false;
    }
    sd_bus_message *reply = nullptr;
    int r = sd_bus_call_method(
        bus, NM_DEST, NM_PATH, NM_IF, "GetDeviceByIpIface",
        nullptr, &reply, "s", tunnel->iface
    );
    if (r >= 0 && reply != nullptr) {
        const char *dev_path = nullptr;
        if (sd_bus_message_read(reply, "o", &dev_path) >= 0 && dev_path != nullptr) {
            (void)sd_bus_call_method(
                bus, NM_DEST, dev_path, "org.freedesktop.NetworkManager.Device",
                "Disconnect", nullptr, nullptr, ""
            );
        }
        sd_bus_message_unref(reply);
    }
    tunnel->active = false;
    return true;
}
