#ifndef ICEBERG_NM_WL_H
#define ICEBERG_NM_WL_H

#include <EGL/egl.h>
#include <EGL/eglext.h>
#include <stddef.h>
#include <stdint.h>
#include <wayland-client.h>
#include <wayland-egl.h>
#include <xkbcommon/xkbcommon.h>

#include "xdg-decoration-client-protocol.h"
#include "xdg-shell-client-protocol.h"

constexpr int32_t ICEBERG_NM_DEFAULT_WIDTH  = 1200;
constexpr int32_t ICEBERG_NM_DEFAULT_HEIGHT = 780;

typedef struct iceberg_nm_input_state {
    double pointer_x;
    double pointer_y;
    bool mouse_down;
    bool mouse_pressed;   /* Edge-triggered true for 1 frame */
    bool mouse_released;  /* Edge-triggered true for 1 frame */
    double scroll_delta_y;
    char text_input[32];  /* UTF-8 characters typed this frame */
    size_t text_len;
    bool key_backspace;
    bool key_enter;
    bool key_escape;
    bool key_tab;
} iceberg_nm_input_state_t;

typedef struct iceberg_nm_wl_window {
    struct wl_display *display;
    struct wl_registry *registry;
    struct wl_compositor *compositor;
    struct wl_seat *seat;
    struct wl_pointer *pointer;
    struct wl_keyboard *keyboard;
    struct wl_data_device_manager *data_mgr;
    struct wl_data_device *data_dev;
    struct wl_surface *surface;

    /* XDG-Shell & Server-Side Decoration */
    struct xdg_wm_base *xdg_wm_base;
    struct xdg_surface *xdg_surface;
    struct xdg_toplevel *xdg_toplevel;
    struct zxdg_decoration_manager_v1 *deco_mgr;
    struct zxdg_toplevel_decoration_v1 *toplevel_deco;

    /* EGL 1.5 / OpenGL 4.6 Core on Wayland */
    struct wl_egl_window *egl_window;
    EGLDisplay egl_display;
    EGLConfig egl_config;
    EGLContext egl_context;
    EGLSurface egl_surface;

    /* xkbcommon keyboard handling */
    struct xkb_context *xkb_ctx;
    struct xkb_keymap *xkb_keymap;
    struct xkb_state *xkb_state;

    int32_t width;
    int32_t height;
    int32_t scale;
    bool configured;
    bool running;
    bool needs_redraw;

    iceberg_nm_input_state_t input;
    char compositor_name[64];
} iceberg_nm_wl_window_t;

[[nodiscard]] iceberg_nm_wl_window_t *iceberg_nm_wl_create(const char *title, const char *app_id);
void iceberg_nm_wl_destroy(iceberg_nm_wl_window_t *win);

[[nodiscard]] int iceberg_nm_wl_get_fd(const iceberg_nm_wl_window_t *win);
bool iceberg_nm_wl_dispatch_events(iceberg_nm_wl_window_t *win);
void iceberg_nm_wl_begin_frame(iceberg_nm_wl_window_t *win);
void iceberg_nm_wl_end_frame(iceberg_nm_wl_window_t *win);
void iceberg_nm_wl_clear_frame_input(iceberg_nm_wl_window_t *win);

#endif /* ICEBERG_NM_WL_H */
