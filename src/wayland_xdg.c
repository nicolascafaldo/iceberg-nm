#include "iceberg_nm_wl.h"

#include <linux/input-event-codes.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
#include <unistd.h>

#ifndef EGL_PLATFORM_WAYLAND_KHR
#define EGL_PLATFORM_WAYLAND_KHR 0x31D8
#endif

/* ---------------- Pointer Listener ---------------- */

static void pointer_enter_cb(
    void *data,
    [[maybe_unused]] struct wl_pointer *pointer,
    [[maybe_unused]] uint32_t serial,
    [[maybe_unused]] struct wl_surface *surface,
    wl_fixed_t sx,
    wl_fixed_t sy
) {
    auto win = (iceberg_nm_wl_window_t *)data;
    win->input.pointer_x = wl_fixed_to_double(sx);
    win->input.pointer_y = wl_fixed_to_double(sy);
    win->needs_redraw = true;
}

static void pointer_leave_cb(
    [[maybe_unused]] void *data,
    [[maybe_unused]] struct wl_pointer *pointer,
    [[maybe_unused]] uint32_t serial,
    [[maybe_unused]] struct wl_surface *surface
) {}

static void pointer_motion_cb(
    void *data,
    [[maybe_unused]] struct wl_pointer *pointer,
    [[maybe_unused]] uint32_t time,
    wl_fixed_t sx,
    wl_fixed_t sy
) {
    auto win = (iceberg_nm_wl_window_t *)data;
    win->input.pointer_x = wl_fixed_to_double(sx);
    win->input.pointer_y = wl_fixed_to_double(sy);
    win->needs_redraw = true;
}

static void pointer_button_cb(
    void *data,
    [[maybe_unused]] struct wl_pointer *pointer,
    [[maybe_unused]] uint32_t serial,
    [[maybe_unused]] uint32_t time,
    uint32_t button,
    uint32_t state
) {
    auto win = (iceberg_nm_wl_window_t *)data;
    if (button == BTN_LEFT) {
        bool pressed = (state == WL_POINTER_BUTTON_STATE_PRESSED);
        win->input.mouse_down = pressed;
        if (pressed) {
            win->input.mouse_pressed = true;
        } else {
            win->input.mouse_released = true;
        }
        win->needs_redraw = true;
    }
}

static void pointer_axis_cb(
    void *data,
    [[maybe_unused]] struct wl_pointer *pointer,
    [[maybe_unused]] uint32_t time,
    uint32_t axis,
    wl_fixed_t value
) {
    auto win = (iceberg_nm_wl_window_t *)data;
    if (axis == WL_POINTER_AXIS_VERTICAL_SCROLL) {
        win->input.scroll_delta_y += wl_fixed_to_double(value);
        win->needs_redraw = true;
    }
}

static void pointer_frame_cb(
    [[maybe_unused]] void *data,
    [[maybe_unused]] struct wl_pointer *pointer
) {}

static void pointer_axis_source_cb(
    [[maybe_unused]] void *data,
    [[maybe_unused]] struct wl_pointer *pointer,
    [[maybe_unused]] uint32_t axis_source
) {}

static void pointer_axis_stop_cb(
    [[maybe_unused]] void *data,
    [[maybe_unused]] struct wl_pointer *pointer,
    [[maybe_unused]] uint32_t time,
    [[maybe_unused]] uint32_t axis
) {}

static void pointer_axis_discrete_cb(
    [[maybe_unused]] void *data,
    [[maybe_unused]] struct wl_pointer *pointer,
    [[maybe_unused]] uint32_t axis,
    [[maybe_unused]] int32_t discrete
) {}

static const struct wl_pointer_listener POINTER_LISTENER = {
    .enter = pointer_enter_cb,
    .leave = pointer_leave_cb,
    .motion = pointer_motion_cb,
    .button = pointer_button_cb,
    .axis = pointer_axis_cb,
    .frame = pointer_frame_cb,
    .axis_source = pointer_axis_source_cb,
    .axis_stop = pointer_axis_stop_cb,
    .axis_discrete = pointer_axis_discrete_cb,
};

/* ---------------- Keyboard Listener (xkbcommon) ---------------- */

static void keyboard_keymap_cb(
    void *data,
    [[maybe_unused]] struct wl_keyboard *kb,
    uint32_t format,
    int32_t fd,
    uint32_t size
) {
    auto win = (iceberg_nm_wl_window_t *)data;
    if (format != WL_KEYBOARD_KEYMAP_FORMAT_XKB_V1) {
        close(fd);
        return;
    }
    char *map_shm = (char *)mmap(nullptr, size, PROT_READ, MAP_PRIVATE, fd, 0);
    if (map_shm == MAP_FAILED) {
        close(fd);
        return;
    }
    struct xkb_keymap *keymap = xkb_keymap_new_from_string(
        win->xkb_ctx, map_shm, XKB_KEYMAP_FORMAT_TEXT_V1, XKB_KEYMAP_COMPILE_NO_FLAGS
    );
    munmap(map_shm, size);
    close(fd);

    if (keymap != nullptr) {
        if (win->xkb_state != nullptr) xkb_state_unref(win->xkb_state);
        if (win->xkb_keymap != nullptr) xkb_keymap_unref(win->xkb_keymap);
        win->xkb_keymap = keymap;
        win->xkb_state = xkb_state_new(keymap);
    }
}

static void keyboard_enter_cb(
    [[maybe_unused]] void *data,
    [[maybe_unused]] struct wl_keyboard *kb,
    [[maybe_unused]] uint32_t serial,
    [[maybe_unused]] struct wl_surface *surface,
    [[maybe_unused]] struct wl_array *keys
) {}

static void keyboard_leave_cb(
    [[maybe_unused]] void *data,
    [[maybe_unused]] struct wl_keyboard *kb,
    [[maybe_unused]] uint32_t serial,
    [[maybe_unused]] struct wl_surface *surface
) {}

static void keyboard_key_cb(
    void *data,
    [[maybe_unused]] struct wl_keyboard *kb,
    [[maybe_unused]] uint32_t serial,
    [[maybe_unused]] uint32_t time,
    uint32_t key,
    uint32_t state
) {
    auto win = (iceberg_nm_wl_window_t *)data;
    if (state != WL_KEYBOARD_KEY_STATE_PRESSED || win->xkb_state == nullptr) {
        return;
    }
    xkb_keycode_t keycode = key + 8U;
    xkb_keysym_t sym = xkb_state_key_get_one_sym(win->xkb_state, keycode);

    if (sym == XKB_KEY_BackSpace) {
        win->input.key_backspace = true;
    } else if (sym == XKB_KEY_Return || sym == XKB_KEY_KP_Enter) {
        win->input.key_enter = true;
    } else if (sym == XKB_KEY_Escape) {
        win->input.key_escape = true;
    } else if (sym == XKB_KEY_Tab) {
        win->input.key_tab = true;
    } else {
        char buf[16] = {0};
        int n = xkb_state_key_get_utf8(win->xkb_state, keycode, buf, sizeof(buf));
        if (n > 0 && (unsigned char)buf[0] >= 0x20U &&
            win->input.text_len + (size_t)n < sizeof(win->input.text_input) - 1U) {
            memcpy(win->input.text_input + win->input.text_len, buf, (size_t)n);
            win->input.text_len += (size_t)n;
            win->input.text_input[win->input.text_len] = '\0';
        }
    }
    win->needs_redraw = true;
}

static void keyboard_modifiers_cb(
    void *data,
    [[maybe_unused]] struct wl_keyboard *kb,
    [[maybe_unused]] uint32_t serial,
    uint32_t mods_depressed,
    uint32_t mods_latched,
    uint32_t mods_locked,
    uint32_t group
) {
    auto win = (iceberg_nm_wl_window_t *)data;
    if (win->xkb_state != nullptr) {
        xkb_state_update_mask(
            win->xkb_state, mods_depressed, mods_latched, mods_locked, 0U, 0U, group
        );
    }
}

static void keyboard_repeat_info_cb(
    [[maybe_unused]] void *data,
    [[maybe_unused]] struct wl_keyboard *kb,
    [[maybe_unused]] int32_t rate,
    [[maybe_unused]] int32_t delay
) {}

static const struct wl_keyboard_listener KEYBOARD_LISTENER = {
    .keymap = keyboard_keymap_cb,
    .enter = keyboard_enter_cb,
    .leave = keyboard_leave_cb,
    .key = keyboard_key_cb,
    .modifiers = keyboard_modifiers_cb,
    .repeat_info = keyboard_repeat_info_cb,
};

/* ---------------- Seat & XDG-Shell Listeners ---------------- */

static void seat_capabilities_cb(void *data, struct wl_seat *seat, uint32_t caps) {
    auto win = (iceberg_nm_wl_window_t *)data;
    if ((caps & WL_SEAT_CAPABILITY_POINTER) != 0U && win->pointer == nullptr) {
        win->pointer = wl_seat_get_pointer(seat);
        wl_pointer_add_listener(win->pointer, &POINTER_LISTENER, win);
    }
    if ((caps & WL_SEAT_CAPABILITY_KEYBOARD) != 0U && win->keyboard == nullptr) {
        win->keyboard = wl_seat_get_keyboard(seat);
        wl_keyboard_add_listener(win->keyboard, &KEYBOARD_LISTENER, win);
    }
}

static void seat_name_cb(
    [[maybe_unused]] void *data,
    [[maybe_unused]] struct wl_seat *seat,
    [[maybe_unused]] const char *name
) {}

static const struct wl_seat_listener SEAT_LISTENER = {
    .capabilities = seat_capabilities_cb,
    .name = seat_name_cb,
};

static void xdg_wm_base_ping_cb(
    [[maybe_unused]] void *data,
    struct xdg_wm_base *wm_base,
    uint32_t serial
) {
    xdg_wm_base_pong(wm_base, serial);
}

static const struct xdg_wm_base_listener XDG_WM_BASE_LISTENER = {
    .ping = xdg_wm_base_ping_cb,
};

static void xdg_surface_configure_cb(void *data, struct xdg_surface *surface, uint32_t serial) {
    auto win = (iceberg_nm_wl_window_t *)data;
    xdg_surface_ack_configure(surface, serial);
    win->configured = true;
    win->needs_redraw = true;
}

static const struct xdg_surface_listener XDG_SURFACE_LISTENER = {
    .configure = xdg_surface_configure_cb,
};

static void xdg_toplevel_configure_cb(
    void *data,
    [[maybe_unused]] struct xdg_toplevel *toplevel,
    int32_t width,
    int32_t height,
    [[maybe_unused]] struct wl_array *states
) {
    auto win = (iceberg_nm_wl_window_t *)data;
    if (width > 0 && height > 0) {
        win->width = width;
        win->height = height;
        if (win->egl_window != nullptr) {
            wl_egl_window_resize(win->egl_window, width * win->scale, height * win->scale, 0, 0);
        }
        win->needs_redraw = true;
    }
}

static void xdg_toplevel_close_cb(void *data, [[maybe_unused]] struct xdg_toplevel *toplevel) {
    auto win = (iceberg_nm_wl_window_t *)data;
    win->running = false;
}

static const struct xdg_toplevel_listener XDG_TOPLEVEL_LISTENER = {
    .configure = xdg_toplevel_configure_cb,
    .close = xdg_toplevel_close_cb,
};

/* ---------------- Wayland Registry ---------------- */

static void registry_global_cb(
    void *data,
    struct wl_registry *registry,
    uint32_t name,
    const char *interface,
    uint32_t version
) {
    auto win = (iceberg_nm_wl_window_t *)data;
    if (strcmp(interface, wl_compositor_interface.name) == 0) {
        uint32_t v = version < 5U ? version : 5U;
        win->compositor = wl_registry_bind(registry, name, &wl_compositor_interface, v);
    } else if (strcmp(interface, xdg_wm_base_interface.name) == 0) {
        win->xdg_wm_base = wl_registry_bind(registry, name, &xdg_wm_base_interface, 2U);
        xdg_wm_base_add_listener(win->xdg_wm_base, &XDG_WM_BASE_LISTENER, win);
    } else if (strcmp(interface, zxdg_decoration_manager_v1_interface.name) == 0) {
        win->deco_mgr = wl_registry_bind(
            registry, name, &zxdg_decoration_manager_v1_interface, 1U
        );
    } else if (strcmp(interface, wl_seat_interface.name) == 0) {
        uint32_t v = version < 5U ? version : 5U;
        win->seat = wl_registry_bind(registry, name, &wl_seat_interface, v);
        wl_seat_add_listener(win->seat, &SEAT_LISTENER, win);
    } else if (strcmp(interface, wl_data_device_manager_interface.name) == 0) {
        win->data_mgr = wl_registry_bind(registry, name, &wl_data_device_manager_interface, 3U);
    }
}

static void registry_global_remove_cb(
    [[maybe_unused]] void *data,
    [[maybe_unused]] struct wl_registry *registry,
    [[maybe_unused]] uint32_t name
) {}

static const struct wl_registry_listener REGISTRY_LISTENER = {
    .global = registry_global_cb,
    .global_remove = registry_global_remove_cb,
};

/* ---------------- EGL 1.5 / OpenGL 4.6 Core Setup ---------------- */

static bool init_egl_opengl(iceberg_nm_wl_window_t *win) {
    win->egl_display = eglGetPlatformDisplay(EGL_PLATFORM_WAYLAND_KHR, win->display, nullptr);
    if (win->egl_display == EGL_NO_DISPLAY) {
        return false;
    }

    EGLint major = 0;
    EGLint minor = 0;
    if (!eglInitialize(win->egl_display, &major, &minor)) {
        return false;
    }

    if (!eglBindAPI(EGL_OPENGL_API)) {
        return false;
    }

    static const EGLint config_attribs[] = {
        EGL_SURFACE_TYPE,    EGL_WINDOW_BIT,
        EGL_RED_SIZE,        8,
        EGL_GREEN_SIZE,      8,
        EGL_BLUE_SIZE,       8,
        EGL_ALPHA_SIZE,      8,
        EGL_SAMPLES,         4,
        EGL_RENDERABLE_TYPE, EGL_OPENGL_BIT,
        EGL_NONE,
    };

    EGLint num_configs = 0;
    if (!eglChooseConfig(win->egl_display, config_attribs, &win->egl_config, 1, &num_configs) ||
        num_configs < 1) {
        return false;
    }

    static const EGLint ctx_attribs[] = {
        EGL_CONTEXT_MAJOR_VERSION, 4,
        EGL_CONTEXT_MINOR_VERSION, 6,
        EGL_CONTEXT_OPENGL_PROFILE_MASK, EGL_CONTEXT_OPENGL_CORE_PROFILE_BIT,
        EGL_NONE,
    };

    win->egl_context = eglCreateContext(
        win->egl_display, win->egl_config, EGL_NO_CONTEXT, ctx_attribs
    );
    if (win->egl_context == EGL_NO_CONTEXT) {
        return false;
    }

    win->egl_window = wl_egl_window_create(
        win->surface, win->width * win->scale, win->height * win->scale
    );
    if (win->egl_window == nullptr) {
        return false;
    }

    win->egl_surface = eglCreateWindowSurface(
        win->egl_display, win->egl_config, (EGLNativeWindowType)win->egl_window, nullptr
    );
    if (win->egl_surface == EGL_NO_SURFACE) {
        return false;
    }

    if (!eglMakeCurrent(win->egl_display, win->egl_surface, win->egl_surface, win->egl_context)) {
        return false;
    }
    eglSwapInterval(win->egl_display, 1);
    return true;
}

iceberg_nm_wl_window_t *iceberg_nm_wl_create(const char *title, const char *app_id) {
    auto win = (iceberg_nm_wl_window_t *)calloc(1U, sizeof(iceberg_nm_wl_window_t));
    if (win == nullptr) {
        return nullptr;
    }

    win->width = ICEBERG_NM_DEFAULT_WIDTH;
    win->height = ICEBERG_NM_DEFAULT_HEIGHT;
    win->scale = 1;
    win->running = true;
    win->needs_redraw = true;
    win->xkb_ctx = xkb_context_new(XKB_CONTEXT_NO_FLAGS);

    win->display = wl_display_connect(nullptr);
    if (win->display == nullptr) {
        fprintf(stderr, "iceberg-nm: failed to connect to Wayland display (check WAYLAND_DISPLAY).\n");
        iceberg_nm_wl_destroy(win);
        return nullptr;
    }

    win->registry = wl_display_get_registry(win->display);
    wl_registry_add_listener(win->registry, &REGISTRY_LISTENER, win);
    wl_display_roundtrip(win->display);

    if (win->compositor == nullptr || win->xdg_wm_base == nullptr) {
        fprintf(stderr, "iceberg-nm: compositor lacks wl_compositor or xdg_wm_base.\n");
        iceberg_nm_wl_destroy(win);
        return nullptr;
    }

    win->surface = wl_compositor_create_surface(win->compositor);
    win->xdg_surface = xdg_wm_base_get_xdg_surface(win->xdg_wm_base, win->surface);
    xdg_surface_add_listener(win->xdg_surface, &XDG_SURFACE_LISTENER, win);

    win->xdg_toplevel = xdg_surface_get_toplevel(win->xdg_surface);
    xdg_toplevel_add_listener(win->xdg_toplevel, &XDG_TOPLEVEL_LISTENER, win);
    xdg_toplevel_set_title(win->xdg_toplevel, title);
    xdg_toplevel_set_app_id(win->xdg_toplevel, app_id);
    xdg_toplevel_set_min_size(win->xdg_toplevel, 900, 620);

    if (win->deco_mgr != nullptr) {
        win->toplevel_deco = zxdg_decoration_manager_v1_get_toplevel_decoration(
            win->deco_mgr, win->xdg_toplevel
        );
        zxdg_toplevel_decoration_v1_set_mode(
            win->toplevel_deco, ZXDG_TOPLEVEL_DECORATION_V1_MODE_SERVER_SIDE
        );
    }

    if (win->data_mgr != nullptr && win->seat != nullptr) {
        win->data_dev = wl_data_device_manager_get_data_device(win->data_mgr, win->seat);
    }

    wl_surface_commit(win->surface);
    wl_display_roundtrip(win->display);

    if (!init_egl_opengl(win)) {
        fprintf(stderr, "iceberg-nm: failed to initialize EGL 1.5 / OpenGL 4.6 Core context.\n");
        iceberg_nm_wl_destroy(win);
        return nullptr;
    }

    const char *desktop = getenv("XDG_CURRENT_DESKTOP");
    snprintf(
        win->compositor_name,
        sizeof(win->compositor_name),
        "%s (Wayland xdg-shell + OpenGL 4.6)",
        (desktop != nullptr && desktop[0] != '\0') ? desktop : "Wayland"
    );

    return win;
}

void iceberg_nm_wl_destroy(iceberg_nm_wl_window_t *win) {
    if (win == nullptr) {
        return;
    }
    if (win->egl_display != EGL_NO_DISPLAY) {
        eglMakeCurrent(win->egl_display, EGL_NO_SURFACE, EGL_NO_SURFACE, EGL_NO_CONTEXT);
        if (win->egl_surface != EGL_NO_SURFACE) eglDestroySurface(win->egl_display, win->egl_surface);
        if (win->egl_context != EGL_NO_CONTEXT) eglDestroyContext(win->egl_display, win->egl_context);
        eglTerminate(win->egl_display);
    }
    if (win->egl_window != nullptr) wl_egl_window_destroy(win->egl_window);
    if (win->toplevel_deco != nullptr) zxdg_toplevel_decoration_v1_destroy(win->toplevel_deco);
    if (win->deco_mgr != nullptr) zxdg_decoration_manager_v1_destroy(win->deco_mgr);
    if (win->xdg_toplevel != nullptr) xdg_toplevel_destroy(win->xdg_toplevel);
    if (win->xdg_surface != nullptr) xdg_surface_destroy(win->xdg_surface);
    if (win->surface != nullptr) wl_surface_destroy(win->surface);
    if (win->data_dev != nullptr) wl_data_device_destroy(win->data_dev);
    if (win->data_mgr != nullptr) wl_data_device_manager_destroy(win->data_mgr);
    if (win->pointer != nullptr) wl_pointer_destroy(win->pointer);
    if (win->keyboard != nullptr) wl_keyboard_destroy(win->keyboard);
    if (win->seat != nullptr) wl_seat_destroy(win->seat);
    if (win->xdg_wm_base != nullptr) xdg_wm_base_destroy(win->xdg_wm_base);
    if (win->compositor != nullptr) wl_compositor_destroy(win->compositor);
    if (win->registry != nullptr) wl_registry_destroy(win->registry);
    if (win->display != nullptr) wl_display_disconnect(win->display);
    if (win->xkb_state != nullptr) xkb_state_unref(win->xkb_state);
    if (win->xkb_keymap != nullptr) xkb_keymap_unref(win->xkb_keymap);
    if (win->xkb_ctx != nullptr) xkb_context_unref(win->xkb_ctx);
    free(win);
}

int iceberg_nm_wl_get_fd(const iceberg_nm_wl_window_t *win) {
    return (win != nullptr && win->display != nullptr) ? wl_display_get_fd(win->display) : -1;
}

bool iceberg_nm_wl_dispatch_events(iceberg_nm_wl_window_t *win) {
    if (win == nullptr || win->display == nullptr) {
        return false;
    }
    while (wl_display_prepare_read(win->display) != 0) {
        if (wl_display_dispatch_pending(win->display) < 0) {
            return false;
        }
    }
    wl_display_flush(win->display);
    if (wl_display_read_events(win->display) < 0) {
        return false;
    }
    return wl_display_dispatch_pending(win->display) >= 0;
}

void iceberg_nm_wl_begin_frame(iceberg_nm_wl_window_t *win) {
    if (win != nullptr) {
        eglMakeCurrent(win->egl_display, win->egl_surface, win->egl_surface, win->egl_context);
    }
}

void iceberg_nm_wl_end_frame(iceberg_nm_wl_window_t *win) {
    if (win != nullptr) {
        eglSwapBuffers(win->egl_display, win->egl_surface);
        win->needs_redraw = false;
    }
}

void iceberg_nm_wl_clear_frame_input(iceberg_nm_wl_window_t *win) {
    if (win == nullptr) {
        return;
    }
    win->input.mouse_pressed = false;
    win->input.mouse_released = false;
    win->input.scroll_delta_y = 0.0;
    win->input.text_len = 0U;
    win->input.text_input[0] = '\0';
    win->input.key_backspace = false;
    win->input.key_enter = false;
    win->input.key_escape = false;
    win->input.key_tab = false;
}
