#ifndef WAYNET_THEME_H
#define WAYNET_THEME_H

#include "waynet_gl.h"
#include <systemd/sd-bus.h>

enum waynet_theme_mode : uint8_t {
    WAYNET_THEME_COMPOSITOR = 0, /* Query XDG Desktop Portal first, then fallback to static */
    WAYNET_THEME_LIGHT,
    WAYNET_THEME_DARK,
};

typedef struct waynet_palette {
    waynet_color_t canvas;
    waynet_color_t surface;
    waynet_color_t border;
    waynet_color_t text;
    waynet_color_t muted;
    waynet_color_t accent;
    waynet_color_t accent_soft;
    waynet_color_t green;
    bool is_dark;
    bool from_compositor;
} waynet_palette_t;

typedef struct waynet_theme_ctx {
    sd_bus *user_bus;
    enum waynet_theme_mode mode;
    bool prefer_compositor_theme;

    /* Values discovered from org.freedesktop.portal.Settings */
    bool portal_scheme_found;
    uint32_t portal_color_scheme; /* 0 = none, 1 = dark, 2 = light */
    bool portal_accent_found;
    waynet_color_t portal_accent;

    waynet_palette_t active;
    bool dirty;
} waynet_theme_ctx_t;

[[nodiscard]] waynet_theme_ctx_t *waynet_theme_create(void);
void waynet_theme_destroy(waynet_theme_ctx_t *ctx);

[[nodiscard]] int waynet_theme_get_fd(const waynet_theme_ctx_t *ctx);
void waynet_theme_process_bus(waynet_theme_ctx_t *ctx);

void waynet_theme_query_portal(waynet_theme_ctx_t *ctx);
void waynet_theme_resolve(waynet_theme_ctx_t *ctx);

#endif /* WAYNET_THEME_H */
