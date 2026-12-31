#ifndef ICEBERG_NM_THEME_H
#define ICEBERG_NM_THEME_H

#include "iceberg_nm_gl.h"
#include <systemd/sd-bus.h>

enum iceberg_nm_theme_mode : uint8_t {
    ICEBERG_NM_THEME_COMPOSITOR = 0, /* Query XDG Desktop Portal first, then fallback to static */
    ICEBERG_NM_THEME_LIGHT,
    ICEBERG_NM_THEME_DARK,
};

typedef struct iceberg_nm_palette {
    iceberg_nm_color_t canvas;
    iceberg_nm_color_t surface;
    iceberg_nm_color_t border;
    iceberg_nm_color_t text;
    iceberg_nm_color_t muted;
    iceberg_nm_color_t accent;
    iceberg_nm_color_t accent_soft;
    iceberg_nm_color_t green;
    bool is_dark;
    bool from_compositor;
} iceberg_nm_palette_t;

typedef struct iceberg_nm_theme_ctx {
    sd_bus *user_bus;
    enum iceberg_nm_theme_mode mode;
    bool prefer_compositor_theme;

    /* Values discovered from org.freedesktop.portal.Settings */
    bool portal_scheme_found;
    uint32_t portal_color_scheme; /* 0 = none, 1 = dark, 2 = light */
    bool portal_accent_found;
    iceberg_nm_color_t portal_accent;

    iceberg_nm_palette_t active;
    bool dirty;
} iceberg_nm_theme_ctx_t;

[[nodiscard]] iceberg_nm_theme_ctx_t *iceberg_nm_theme_create(void);
void iceberg_nm_theme_destroy(iceberg_nm_theme_ctx_t *ctx);

[[nodiscard]] int iceberg_nm_theme_get_fd(const iceberg_nm_theme_ctx_t *ctx);
void iceberg_nm_theme_process_bus(iceberg_nm_theme_ctx_t *ctx);

void iceberg_nm_theme_query_portal(iceberg_nm_theme_ctx_t *ctx);
void iceberg_nm_theme_resolve(iceberg_nm_theme_ctx_t *ctx);

#endif /* ICEBERG_NM_THEME_H */
