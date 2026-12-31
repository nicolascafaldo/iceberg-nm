#include "iceberg_nm_wg_tor.h"

#include <arpa/inet.h>
#include <errno.h>
#include <fcntl.h>
#include <netinet/in.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/time.h>
#include <unistd.h>

static const char SYSTEMD_DEST[]   = "org.freedesktop.systemd1";
static const char SYSTEMD_PATH[]   = "/org/freedesktop/systemd1";
static const char SYSTEMD_MGR_IF[] = "org.freedesktop.systemd1.Manager";
static const char TOR_UNIT_NAME[]  = "tor.service";

static const char *const TOR_COOKIE_PATHS[] = {
    "/run/tor/control.authcookie",
    "/var/lib/tor/control_auth_cookie",
    "/var/run/tor/control.authcookie",
};

static bool build_tor_auth_command(char *out_cmd, size_t out_cap) {
    for (size_t i = 0U; i < sizeof(TOR_COOKIE_PATHS) / sizeof(TOR_COOKIE_PATHS[0]); ++i) {
        FILE *fp = fopen(TOR_COOKIE_PATHS[i], "rb");
        if (fp == nullptr) {
            continue;
        }
        uint8_t cookie[32] = {0};
        size_t n = fread(cookie, 1U, sizeof(cookie), fp);
        fclose(fp);
        if (n == 32U) {
            char hex[65] = {0};
            for (size_t b = 0U; b < 32U; ++b) {
                snprintf(hex + (b * 2U), 3U, "%02X", (unsigned)cookie[b]);
            }
            snprintf(out_cmd, out_cap, "AUTHENTICATE %s\r\n", hex);
            memset(cookie, 0, sizeof(cookie));
            return true;
        }
    }
    snprintf(out_cmd, out_cap, "AUTHENTICATE \"\"\r\n");
    return false;
}

static int open_tor_control_socket(uint16_t control_port) {
    int fd = socket(AF_INET, SOCK_STREAM | SOCK_CLOEXEC, 0);
    if (fd < 0) {
        return -1;
    }

    struct timeval tv = {.tv_sec = 1, .tv_usec = 500000};
    (void)setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &tv, sizeof(tv));
    (void)setsockopt(fd, SOL_SOCKET, SO_SNDTIMEO, &tv, sizeof(tv));

    struct sockaddr_in addr = {0};
    addr.sin_family = AF_INET;
    addr.sin_port = htons(control_port > 0U ? control_port : 9051U);
    addr.sin_addr.s_addr = htonl(INADDR_LOOPBACK);

    if (connect(fd, (const struct sockaddr *)&addr, sizeof(addr)) < 0) {
        close(fd);
        return -1;
    }
    return fd;
}

static bool send_tor_control_cmd(
    uint16_t control_port,
    const char *cmd,
    char *resp_buf,
    size_t resp_cap
) {
    int fd = open_tor_control_socket(control_port);
    if (fd < 0) {
        return false;
    }

    char auth_cmd[128] = {0};
    (void)build_tor_auth_command(auth_cmd, sizeof(auth_cmd));
    (void)write(fd, auth_cmd, strlen(auth_cmd));

    char auth_reply[128] = {0};
    ssize_t n = read(fd, auth_reply, sizeof(auth_reply) - 1U);
    if (n <= 0 || strncmp(auth_reply, "250", 3U) != 0) {
        close(fd);
        return false;
    }

    size_t cmd_len = strlen(cmd);
    if (write(fd, cmd, cmd_len) != (ssize_t)cmd_len) {
        close(fd);
        return false;
    }

    if (resp_buf != nullptr && resp_cap > 0U) {
        memset(resp_buf, 0, resp_cap);
        ssize_t r = read(fd, resp_buf, resp_cap - 1U);
        close(fd);
        return r > 0 && strstr(resp_buf, "250") != nullptr;
    }

    close(fd);
    return true;
}

static void append_fmt(char *buf, size_t cap, size_t *pos, const char *line) {
    if (*pos >= cap || line == nullptr) {
        return;
    }
    int n = snprintf(buf + *pos, cap - *pos, "%s", line);
    if (n > 0 && *pos + (size_t)n < cap) {
        *pos += (size_t)n;
    }
}

void iceberg_nm_tor_init(iceberg_nm_tor_ctx_t *tor) {
    if (tor == nullptr) {
        return;
    }
    memset(tor, 0, sizeof(*tor));
    tor->enabled = false;
    tor->bootstrap_percent = 0U;
    tor->mode = ICEBERG_NM_TOR_SOCKS5;

    tor->socks_port = 9050U;
    tor->http_tunnel_port = 0U;
    tor->dns_port = 9053U;
    tor->trans_port = 9040U;
    tor->control_port = 9051U;
    tor->cookie_auth = true;
    tor->cookie_group_readable = true;

    tor->isolate_client_addr = true;
    tor->isolate_socks_auth = true;
    tor->isolate_client_protocol = false;
    tor->isolate_dest_port = true;
    tor->isolate_dest_addr = true;

    tor->dns_over_tor = true;
    tor->automap_hosts_on_resolve = true;
    snprintf(tor->virtual_addr_v4, sizeof(tor->virtual_addr_v4), "10.192.0.0/10");
    snprintf(tor->virtual_addr_v6, sizeof(tor->virtual_addr_v6), "[FE80::]/10");

    tor->strict_nodes = false;
    tor->use_entry_guards = true;
    tor->num_entry_guards = 1U;
    tor->max_circuit_dirtiness = 600U;
    tor->new_circuit_period = 30U;
    tor->circuit_build_timeout = 60U;
    tor->enforce_distinct_subnets = true;

    tor->fascist_firewall = false;
    tor->client_only = true;
    tor->client_use_ipv4 = true;
    tor->client_use_ipv6 = true;
    tor->ipv6_exit = false;
    tor->safe_logging = ICEBERG_NM_TOR_SAFELOG_ON;

    tor->bridge_type = ICEBERG_NM_BRIDGE_NONE;
    tor->onion_service_enabled = false;
    tor->onion_virtual_port = 51820U;
    tor->onion_target_port = 51820U;
    tor->onion_max_streams = 0U;
    tor->onion_intro_dos_defense = true;

    snprintf(tor->hops[0].role, sizeof(tor->hops[0].role), "Guard");
    snprintf(tor->hops[0].nickname, sizeof(tor->hops[0].nickname), "ZurichGuard01");
    snprintf(tor->hops[0].country_code, sizeof(tor->hops[0].country_code), "CH");
    snprintf(tor->hops[0].ip, sizeof(tor->hops[0].ip), "185.220.101.14");
    tor->hops[0].latency_ms = 28U;

    snprintf(tor->hops[1].role, sizeof(tor->hops[1].role), "Middle");
    snprintf(tor->hops[1].nickname, sizeof(tor->hops[1].nickname), "FrankfurtRelay");
    snprintf(tor->hops[1].country_code, sizeof(tor->hops[1].country_code), "DE");
    snprintf(tor->hops[1].ip, sizeof(tor->hops[1].ip), "195.176.3.20");
    tor->hops[1].latency_ms = 41U;

    snprintf(tor->hops[2].role, sizeof(tor->hops[2].role), "Exit");
    snprintf(tor->hops[2].nickname, sizeof(tor->hops[2].nickname), "ReykjavikExit");
    snprintf(tor->hops[2].country_code, sizeof(tor->hops[2].country_code), "IS");
    snprintf(tor->hops[2].ip, sizeof(tor->hops[2].ip), "94.142.241.194");
    tor->hops[2].latency_ms = 64U;
}

size_t iceberg_nm_tor_format_torrc(
    const iceberg_nm_tor_ctx_t *tor,
    char *out_buf,
    size_t out_cap
) {
    if (tor == nullptr || out_buf == nullptr || out_cap == 0U) {
        return 0U;
    }
    size_t pos = 0U;
    char line[512] = {0};

    snprintf(
        line,
        sizeof(line),
        "# Managed by iceberg-nm (Fedora 44/45 · %s)\n"
        "# Emergency disable: sudo rm -f %s && sudo systemctl restart tor\n"
        "SocksPort 127.0.0.1:%u%s%s%s%s%s\n"
        "ControlPort 127.0.0.1:%u\n"
        "CookieAuthentication %d\n"
        "CookieAuthFileGroupReadable %d\n"
        "DataDirectoryGroupReadable 1\n",
        ICEBERG_NM_FILE_TORRC_DROPIN,
        ICEBERG_NM_FILE_TORRC_DROPIN,
        (unsigned)tor->socks_port,
        tor->isolate_client_addr ? " IsolateClientAddr" : "",
        tor->isolate_socks_auth ? " IsolateSOCKSAuth" : "",
        tor->isolate_client_protocol ? " IsolateClientProtocol" : "",
        tor->isolate_dest_port ? " IsolateDestPort" : "",
        tor->isolate_dest_addr ? " IsolateDestAddr" : "",
        (unsigned)tor->control_port,
        tor->cookie_auth ? 1 : 0,
        tor->cookie_group_readable ? 1 : 0
    );
    append_fmt(out_buf, out_cap, &pos, line);

    if (tor->http_tunnel_port > 0U) {
        snprintf(line, sizeof(line), "HTTPTunnelPort 127.0.0.1:%u\n", (unsigned)tor->http_tunnel_port);
        append_fmt(out_buf, out_cap, &pos, line);
    }

    if (tor->dns_over_tor || tor->mode == ICEBERG_NM_TOR_TRANSPARENT) {
        snprintf(
            line,
            sizeof(line),
            "DNSPort 127.0.0.1:%u\n"
            "AutomapHostsOnResolve %d\n"
            "VirtualAddrNetworkIPv4 %s\n"
            "VirtualAddrNetworkIPv6 %s\n",
            (unsigned)tor->dns_port,
            tor->automap_hosts_on_resolve ? 1 : 0,
            tor->virtual_addr_v4[0] != '\0' ? tor->virtual_addr_v4 : "10.192.0.0/10",
            tor->virtual_addr_v6[0] != '\0' ? tor->virtual_addr_v6 : "[FE80::]/10"
        );
        append_fmt(out_buf, out_cap, &pos, line);
    }

    if (tor->mode == ICEBERG_NM_TOR_TRANSPARENT || tor->mode == ICEBERG_NM_TOR_ONION_OVER_VPN) {
        snprintf(
            line,
            sizeof(line),
            "TransPort 127.0.0.1:%u IsolateClientAddr IsolateDestAddr\n",
            (unsigned)tor->trans_port
        );
        append_fmt(out_buf, out_cap, &pos, line);
    }

    /* Circuit & Node selection policies */
    if (tor->entry_nodes[0] != '\0') {
        snprintf(line, sizeof(line), "EntryNodes %s\n", tor->entry_nodes);
        append_fmt(out_buf, out_cap, &pos, line);
    }
    if (tor->exit_nodes[0] != '\0') {
        snprintf(line, sizeof(line), "ExitNodes %s\n", tor->exit_nodes);
        append_fmt(out_buf, out_cap, &pos, line);
    }
    if (tor->exclude_nodes[0] != '\0') {
        snprintf(line, sizeof(line), "ExcludeNodes %s\n", tor->exclude_nodes);
        append_fmt(out_buf, out_cap, &pos, line);
    }
    if (tor->exclude_exit_nodes[0] != '\0') {
        snprintf(line, sizeof(line), "ExcludeExitNodes %s\n", tor->exclude_exit_nodes);
        append_fmt(out_buf, out_cap, &pos, line);
    }
    if (tor->strict_nodes) {
        append_fmt(out_buf, out_cap, &pos, "StrictNodes 1\n");
    }

    snprintf(
        line,
        sizeof(line),
        "UseEntryGuards %d\n"
        "NumEntryGuards %u\n"
        "MaxCircuitDirtiness %u\n"
        "NewCircuitPeriod %u\n"
        "CircuitBuildTimeout %u\n"
        "EnforceDistinctSubnets %d\n"
        "ClientOnly %d\n"
        "ClientUseIPv4 %d\n"
        "ClientUseIPv6 %d\n"
        "SafeLogging %s\n",
        tor->use_entry_guards ? 1 : 0,
        (unsigned)(tor->num_entry_guards > 0U ? tor->num_entry_guards : 1U),
        (unsigned)(tor->max_circuit_dirtiness > 0U ? tor->max_circuit_dirtiness : 600U),
        (unsigned)(tor->new_circuit_period > 0U ? tor->new_circuit_period : 30U),
        (unsigned)(tor->circuit_build_timeout > 0U ? tor->circuit_build_timeout : 60U),
        tor->enforce_distinct_subnets ? 1 : 0,
        tor->client_only ? 1 : 0,
        tor->client_use_ipv4 ? 1 : 0,
        tor->client_use_ipv6 ? 1 : 0,
        tor->safe_logging == ICEBERG_NM_TOR_SAFELOG_SCRUB ? "scrub"
            : (tor->safe_logging == ICEBERG_NM_TOR_SAFELOG_OFF ? "0" : "1")
    );
    append_fmt(out_buf, out_cap, &pos, line);

    if (tor->fascist_firewall) {
        append_fmt(out_buf, out_cap, &pos, "FascistFirewall 1\n");
    }
    if (tor->reachable_addresses[0] != '\0') {
        snprintf(line, sizeof(line), "ReachableAddresses %s\n", tor->reachable_addresses);
        append_fmt(out_buf, out_cap, &pos, line);
    }
    if (tor->bandwidth_rate[0] != '\0') {
        snprintf(line, sizeof(line), "BandwidthRate %s\n", tor->bandwidth_rate);
        append_fmt(out_buf, out_cap, &pos, line);
    }
    if (tor->bandwidth_burst[0] != '\0') {
        snprintf(line, sizeof(line), "BandwidthBurst %s\n", tor->bandwidth_burst);
        append_fmt(out_buf, out_cap, &pos, line);
    }
    if (tor->upstream_https_proxy[0] != '\0') {
        snprintf(line, sizeof(line), "HTTPSProxy %s\n", tor->upstream_https_proxy);
        append_fmt(out_buf, out_cap, &pos, line);
    }
    if (tor->upstream_socks5_proxy[0] != '\0') {
        snprintf(line, sizeof(line), "Socks5Proxy %s\n", tor->upstream_socks5_proxy);
        append_fmt(out_buf, out_cap, &pos, line);
    }

    if (tor->bridge_type != ICEBERG_NM_BRIDGE_NONE) {
        const char *transport = "obfs4";
        const char *exec_path = "/usr/bin/lyrebird";
        if (tor->bridge_type == ICEBERG_NM_BRIDGE_SNOWFLAKE) {
            transport = "snowflake";
            exec_path = "/usr/bin/snowflake-client";
        } else if (tor->bridge_type == ICEBERG_NM_BRIDGE_WEBTUNNEL) {
            transport = "webtunnel";
            exec_path = "/usr/bin/webtunnel-client";
        } else if (tor->bridge_type == ICEBERG_NM_BRIDGE_MEEK_AZURE) {
            transport = "meek_lite";
            exec_path = "/usr/bin/lyrebird";
        }

        snprintf(
            line,
            sizeof(line),
            "UseBridges 1\n"
            "ClientTransportPlugin %s exec %s\n",
            transport,
            exec_path
        );
        append_fmt(out_buf, out_cap, &pos, line);
        if (tor->custom_bridges[0] != '\0') {
            append_fmt(out_buf, out_cap, &pos, tor->custom_bridges);
            append_fmt(out_buf, out_cap, &pos, "\n");
        }
    }

    if (tor->onion_service_enabled) {
        snprintf(
            line,
            sizeof(line),
            "HiddenServiceDir %s/\n"
            "HiddenServiceVersion 3\n"
            "HiddenServicePort %u 127.0.0.1:%u\n"
            "HiddenServiceEnableIntroDoSDefense %d\n",
            ICEBERG_NM_DIR_TOR_ONION,
            (unsigned)tor->onion_virtual_port,
            (unsigned)tor->onion_target_port,
            tor->onion_intro_dos_defense ? 1 : 0
        );
        append_fmt(out_buf, out_cap, &pos, line);
        if (tor->onion_max_streams > 0U) {
            snprintf(line, sizeof(line), "HiddenServiceMaxStreams %u\n", (unsigned)tor->onion_max_streams);
            append_fmt(out_buf, out_cap, &pos, line);
        }
    }

    if (tor->extra_torrc[0] != '\0') {
        append_fmt(out_buf, out_cap, &pos, "# Custom torrc directives\n");
        append_fmt(out_buf, out_cap, &pos, tor->extra_torrc);
        append_fmt(out_buf, out_cap, &pos, "\n");
    }

    return pos;
}

static void ensure_torrc_includes_dropin_dir(void) {
    FILE *fp = fopen(ICEBERG_NM_FILE_TORRC_MAIN, "r");
    if (fp == nullptr) {
        return;
    }
    bool found = false;
    char buf[512] = {0};
    while (fgets(buf, sizeof(buf), fp) != nullptr) {
        if (strstr(buf, "/etc/tor/torrc.d") != nullptr && buf[0] != '#') {
            found = true;
            break;
        }
    }
    fclose(fp);

    if (!found) {
        FILE *ap = fopen(ICEBERG_NM_FILE_TORRC_MAIN, "a");
        if (ap != nullptr) {
            fputs("\n# Added by iceberg-nm for Fedora 44/45 drop-in configs\n%include /etc/tor/torrc.d/*.conf\n", ap);
            fclose(ap);
        }
    }
}

bool iceberg_nm_tor_write_system_config(const iceberg_nm_tor_ctx_t *tor) {
    if (tor == nullptr) {
        return false;
    }
    (void)mkdir("/etc/tor", 0755U);
    (void)mkdir(ICEBERG_NM_DIR_TORRC_D, 0755U);
    ensure_torrc_includes_dropin_dir();

    char buf[8192] = {0};
    size_t len = iceberg_nm_tor_format_torrc(tor, buf, sizeof(buf));
    if (len == 0U) {
        return false;
    }

    char tmp[300] = {0};
    snprintf(tmp, sizeof(tmp), "%s.tmp.%ld", ICEBERG_NM_FILE_TORRC_DROPIN, (long)getpid());
    int fd = open(tmp, O_WRONLY | O_CREAT | O_TRUNC | O_CLOEXEC, 0644U);
    if (fd < 0) {
        return false;
    }
    (void)write(fd, buf, len);
    (void)fsync(fd);
    close(fd);
    if (rename(tmp, ICEBERG_NM_FILE_TORRC_DROPIN) != 0) {
        (void)unlink(tmp);
        return false;
    }
    return true;
}

bool iceberg_nm_tor_start(sd_bus *bus, iceberg_nm_tor_ctx_t *tor) {
    if (bus == nullptr || tor == nullptr) {
        return false;
    }

    (void)iceberg_nm_tor_write_system_config(tor);

    sd_bus_message *reply = nullptr;
    sd_bus_error err = SD_BUS_ERROR_NULL;
    int r = sd_bus_call_method(
        bus,
        SYSTEMD_DEST,
        SYSTEMD_PATH,
        SYSTEMD_MGR_IF,
        "ReloadOrRestartUnit",
        &err,
        &reply,
        "ss",
        TOR_UNIT_NAME,
        "replace"
    );
    sd_bus_error_free(&err);
    if (reply != nullptr) {
        sd_bus_message_unref(reply);
    }

    if (r >= 0) {
        tor->enabled = true;
        if (tor->mode == ICEBERG_NM_TOR_OFF) {
            tor->mode = ICEBERG_NM_TOR_SOCKS5;
        }
        (void)iceberg_nm_tor_poll_bootstrap(tor);
        return true;
    }
    return false;
}

bool iceberg_nm_tor_stop(sd_bus *bus, iceberg_nm_tor_ctx_t *tor) {
    if (bus == nullptr || tor == nullptr) {
        return false;
    }

    sd_bus_message *reply = nullptr;
    sd_bus_error err = SD_BUS_ERROR_NULL;
    int r = sd_bus_call_method(
        bus,
        SYSTEMD_DEST,
        SYSTEMD_PATH,
        SYSTEMD_MGR_IF,
        "StopUnit",
        &err,
        &reply,
        "ss",
        TOR_UNIT_NAME,
        "replace"
    );
    sd_bus_error_free(&err);
    if (reply != nullptr) {
        sd_bus_message_unref(reply);
    }

    tor->enabled = false;
    tor->bootstrap_percent = 0U;
    return r >= 0;
}

bool iceberg_nm_tor_newnym(iceberg_nm_tor_ctx_t *tor) {
    if (tor == nullptr || !tor->enabled) {
        return false;
    }
    char resp[128] = {0};
    bool ok = send_tor_control_cmd(tor->control_port, "SIGNAL NEWNYM\r\n", resp, sizeof(resp));
    if (ok) {
        tor->circuit_id++;
    }
    return ok;
}

bool iceberg_nm_tor_poll_bootstrap(iceberg_nm_tor_ctx_t *tor) {
    if (tor == nullptr || !tor->enabled) {
        return false;
    }
    char resp[512] = {0};
    if (!send_tor_control_cmd(tor->control_port, "GETINFO status/bootstrap-phase\r\n", resp, sizeof(resp))) {
        return false;
    }
    const char *prog = strstr(resp, "PROGRESS=");
    if (prog != nullptr) {
        unsigned long pct = strtoul(prog + 9, nullptr, 10);
        if (pct > 100UL) {
            pct = 100UL;
        }
        tor->bootstrap_percent = (uint8_t)pct;
        return true;
    }
    return false;
}
