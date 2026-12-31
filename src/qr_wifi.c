#include "iceberg_nm_gl.h"

#include <qrencode.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static void escape_wifi_field(const char *src, char *dst, size_t dst_cap) {
    size_t out = 0U;
    for (size_t i = 0U; src != nullptr && src[i] != '\0' && out + 2U < dst_cap; ++i) {
        char c = src[i];
        if (c == '\\' || c == ';' || c == ',' || c == ':' || c == '"') {
            dst[out++] = '\\';
        }
        dst[out++] = c;
    }
    dst[out] = '\0';
}

GLuint iceberg_nm_qr_create_raw_gl_texture(
    const char *payload,
    int32_t module_px
) {
    if (payload == nullptr || payload[0] == '\0' || module_px <= 0) {
        return 0U;
    }

    QRcode *qr = QRcode_encodeString(payload, 0, QR_ECLEVEL_M, QR_MODE_8, 1);
    if (qr == nullptr) {
        return 0U;
    }

    constexpr int32_t quiet_zone = 2;
    int32_t total_modules = qr->width + (quiet_zone * 2);
    int32_t img_size = total_modules * module_px;
    size_t stride = (size_t)img_size * 4U;
    size_t buf_len = stride * (size_t)img_size;

    uint8_t *rgba = (uint8_t *)malloc(buf_len);
    if (rgba == nullptr) {
        QRcode_free(qr);
        return 0U;
    }
    memset(rgba, 0xFF, buf_len);

    for (int32_t y = 0; y < qr->width; ++y) {
        for (int32_t x = 0; x < qr->width; ++x) {
            bool is_dark = (qr->data[(y * qr->width) + x] & 1U) != 0U;
            if (!is_dark) {
                continue;
            }
            int32_t px_y0 = (y + quiet_zone) * module_px;
            int32_t px_x0 = (x + quiet_zone) * module_px;
            for (int32_t dy = 0; dy < module_px; ++dy) {
                uint8_t *row = rgba + ((size_t)(px_y0 + dy) * stride);
                for (int32_t dx = 0; dx < module_px; ++dx) {
                    size_t off = (size_t)(px_x0 + dx) * 4U;
                    row[off + 0U] = 0x14U;
                    row[off + 1U] = 0x17U;
                    row[off + 2U] = 0x1FU;
                    row[off + 3U] = 0xFFU;
                }
            }
        }
    }

    QRcode_free(qr);

    GLuint tex = 0U;
    glGenTextures(1, &tex);
    glBindTexture(GL_TEXTURE_2D, tex);
    glPixelStorei(GL_UNPACK_ALIGNMENT, 4);
    glTexImage2D(
        GL_TEXTURE_2D, 0, GL_RGBA8, img_size, img_size, 0, GL_RGBA, GL_UNSIGNED_BYTE, rgba
    );
    glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, GL_NEAREST);
    glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MAG_FILTER, GL_NEAREST);

    free(rgba);
    return tex;
}

GLuint iceberg_nm_qr_create_gl_texture(
    const char *ssid,
    const char *passphrase,
    enum iceberg_nm_security_type security,
    bool hidden,
    int32_t module_px
) {
    if (ssid == nullptr || module_px <= 0) {
        return 0U;
    }

    char esc_ssid[128] = {0};
    char esc_pass[256] = {0};
    escape_wifi_field(ssid, esc_ssid, sizeof(esc_ssid));
    escape_wifi_field(passphrase != nullptr ? passphrase : "", esc_pass, sizeof(esc_pass));

    const char *auth_tag = "WPA";
    if (security == ICEBERG_NM_SEC_OPEN) {
        auth_tag = "nopass";
    } else if (security == ICEBERG_NM_SEC_WEP) {
        auth_tag = "WEP";
    }

    char payload[512] = {0};
    snprintf(
        payload,
        sizeof(payload),
        "WIFI:T:%s;S:%s;P:%s;H:%s;;",
        auth_tag,
        esc_ssid,
        esc_pass,
        hidden ? "true" : "false"
    );

    return iceberg_nm_qr_create_raw_gl_texture(payload, module_px);
}
