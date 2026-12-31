#include "iceberg_nm_theme.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static const char PORTAL_SERVICE[]  = "org.freedesktop.portal.Desktop";
static const char PORTAL_PATH[]     = "/org/freedesktop/portal/desktop";
static const char PORTAL_SETTINGS[] = "org.freedesktop.portal.Settings";
static const char APPEARANCE_NS[]   = "org.freedesktop.appearance";

/* Static fallback palettes used when no compositor/desktop theme is available */
static constexpr iceberg_nm_palette_t STATIC_LIGHT_PALETTE = {
    .canvas          = {0.961f, 0.965f, 0.973f, 1.0f},
    .surface         = {1.000f, 1.000f, 1.000f, 1.0f},
    .border          = {0.886f, 0.898f, 0.925f, 1.0f},
    .text            = {0.078f, 0.090f, 0.122f, 1.0f},
    .muted           = {0.380f, 0.412f, 0.467f, 1.0f},
    .accent          = {0.208f, 0.518f, 0.894f, 1.0f},
    .accent_soft     = {0.208f, 0.518f, 0.894f, 0.12f},
    .green           = {0.086f, 0.639f, 0.290f, 1.0f},
    .is_dark         = false,
    .from_compositor = false,
};

static constexpr iceberg_nm_palette_t STATIC_DARK_PALETTE = {
    .canvas          = {0.067f, 0.075f, 0.094f, 1.0f},
    .surface         = {0.102f, 0.118f, 0.157f, 1.0f},
    .border          = {0.149f, 0.169f, 0.212f, 1.0f},
    .text            = {0.933f, 0.941f, 0.957f, 1.0f},
    .muted           = {0.557f, 0.592f, 0.651f, 1.0f},
    .accent          = {0.208f, 0.518f, 0.894f, 1.0f},
    .accent_soft     = {0.208f, 0.518f, 0.894f, 0.18f},
    .green           = {0.290f, 0.871f, 0.502f, 1.0f},
    .is_dark         = true,
    .from_compositor = false,
};

static int on_portal_setting_changed(
    sd_bus_message *m,
    void *userdata,
    [[maybe_unused]] sd_bus_error *ret_error
) {
    auto ctx = (iceberg_nm_theme_ctx_t *)userdata;
    if (ctx == nullptr) {
        return 0;
    }
    const char *ns = nullptr;
    const char *key = nullptr;
    if (sd_bus_message_read(m, "ss", &ns, &key) >= 0 &&
        ns != nullptr && strcmp(ns, APPEARANCE_NS) == 0) {
        ctx->dirty = true;
    }
    return 0;
}

void iceberg_nm_theme_query_portal(iceberg_nm_theme_ctx_t *ctx) {
    if (ctx == nullptr || ctx->user_bus == nullptr) {
        return;
    }

    ctx->portal_scheme_found = false;
    ctx->portal_color_scheme = 0U;
    ctx->portal_accent_found = false;

    /* 1. Read org.freedesktop.appearance.color-scheme (0=none, 1=dark, 2=light) */
    sd_bus_message *reply = nullptr;
    if (sd_bus_call_method(
            ctx->user_bus, PORTAL_SERVICE, PORTAL_PATH, PORTAL_SETTINGS,
            "ReadOne", nullptr, &reply, "ss", APPEARANCE_NS, "color-scheme"
        ) >= 0 && reply != nullptr) {
        if (sd_bus_message_enter_container(reply, 'v', "u") >= 0) {
            uint32_t scheme = 0U;
            if (sd_bus_message_read_basic(reply, 'u', &scheme) > 0 && (scheme == 1U || scheme == 2U)) {
                ctx->portal_scheme_found = true;
                ctx->portal_color_scheme = scheme;
            }
            sd_bus_message_exit_container(reply);
        }
        sd_bus_message_unref(reply);
    }

    /* 2. Read org.freedesktop.appearance.accent-color ((ddd) RGB in [0.0, 1.0]) */
    reply = nullptr;
    if (sd_bus_call_method(
            ctx->user_bus, PORTAL_SERVICE, PORTAL_PATH, PORTAL_SETTINGS,
            "ReadOne", nullptr, &reply, "ss", APPEARANCE_NS, "accent-color"
        ) >= 0 && reply != nullptr) {
        if (sd_bus_message_enter_container(reply, 'v', "(ddd)") >= 0) {
            double r = 0.0, g = 0.0, b = 0.0;
            if (sd_bus_message_read(reply, "(ddd)", &r, &g, &b) > 0 &&
                r >= 0.0 && r <= 1.0 && g >= 0.0 && g <= 1.0 && b >= 0.0 && b <= 1.0) {
                ctx->portal_accent_found = true;
                ctx->portal_accent = (iceberg_nm_color_t){(float)r, (float)g, (float)b, 1.0f};
            }
            sd_bus_message_exit_container(reply);
        }
        sd_bus_message_unref(reply);
    }
}

void iceberg_nm_theme_resolve(iceberg_nm_theme_ctx_t *ctx) {
    if (ctx == nullptr) {
        return;
    }

    bool use_dark = false;
    bool from_comp = false;

    if (ctx->mode == ICEBERG_NM_THEME_DARK) {
        use_dark = true;
    } else if (ctx->mode == ICEBERG_NM_THEME_LIGHT) {
        use_dark = false;
    } else if (ctx->prefer_compositor_theme && ctx->portal_scheme_found) {
        use_dark = (ctx->portal_color_scheme == 1U);
        from_comp = true;
    } else {
        /* Fallback to static iceberg-nm Light palette when no desktop theme is exposed */
        use_dark = false;
    }

    ctx->active = use_dark ? STATIC_DARK_PALETTE : STATIC_LIGHT_PALETTE;
    ctx->active.from_compositor = from_comp;

    if (ctx->prefer_compositor_theme && ctx->portal_accent_found) {
        ctx->active.accent = ctx->portal_accent;
        ctx->active.accent_soft = (iceberg_nm_color_t){
            ctx->portal_accent.r,
            ctx->portal_accent.g,
            ctx->portal_accent.b,
            use_dark ? 0.18f : 0.12f,
        };
        ctx->active.from_compositor = true;
    }
}

iceberg_nm_theme_ctx_t *iceberg_nm_theme_create(void) {
    auto ctx = (iceberg_nm_theme_ctx_t *)calloc(1U, sizeof(iceberg_nm_theme_ctx_t));
    if (ctx == nullptr) {
        return nullptr;
    }

    ctx->mode = ICEBERG_NM_THEME_COMPOSITOR;
    ctx->prefer_compositor_theme = true;

    if (sd_bus_open_user(&ctx->user_bus) >= 0) {
        sd_bus_match_signal(
            ctx->user_bus, nullptr, PORTAL_SERVICE, PORTAL_PATH,
            PORTAL_SETTINGS, "SettingChanged",
            on_portal_setting_changed, ctx
        );
        iceberg_nm_theme_query_portal(ctx);
    }

    iceberg_nm_theme_resolve(ctx);
    return ctx;
}

void iceberg_nm_theme_destroy(iceberg_nm_theme_ctx_t *ctx) {
    if (ctx == nullptr) {
        return;
    }
    if (ctx->user_bus != nullptr) {
        sd_bus_unref(ctx->user_bus);
    }
    free(ctx);
}

int iceberg_nm_theme_get_fd(const iceberg_nm_theme_ctx_t *ctx) {
    return (ctx != nullptr && ctx->user_bus != nullptr) ? sd_bus_get_fd(ctx->user_bus) : -1;
}

void iceberg_nm_theme_process_bus(iceberg_nm_theme_ctx_t *ctx) {
    if (ctx == nullptr || ctx->user_bus == nullptr) {
        return;
    }
    while (sd_bus_process(ctx->user_bus, nullptr) > 0) {}
    if (ctx->dirty) {
        iceberg_nm_theme_query_portal(ctx);
        iceberg_nm_theme_resolve(ctx);
        ctx->dirty = false;
    }
}
