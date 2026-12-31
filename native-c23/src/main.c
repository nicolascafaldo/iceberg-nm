#include "waynet_app.h"

#include <poll.h>
#include <stdio.h>
#include <sys/timerfd.h>
#include <unistd.h>

static int create_telemetry_timer_fd(void) {
    int tfd = timerfd_create(CLOCK_MONOTONIC, TFD_NONBLOCK | TFD_CLOEXEC);
    if (tfd < 0) {
        return -1;
    }
    struct itimerspec spec = {
        .it_interval = {.tv_sec = 1, .tv_nsec = 0},
        .it_value    = {.tv_sec = 1, .tv_nsec = 0},
    };
    if (timerfd_settime(tfd, 0, &spec, nullptr) < 0) {
        close(tfd);
        return -1;
    }
    return tfd;
}

int main(void) {
    /* 1. Connect directly to NetworkManager over system D-Bus (sd-bus) */
    waynet_nm_ctx_t *nm = waynet_nm_create();
    if (nm == nullptr) {
        fprintf(stderr, "WayNet fatal: unable to open system D-Bus for NetworkManager.\n");
        return 1;
    }

    /* 2. Query XDG Desktop Portal session bus for compositor theme & accent */
    waynet_theme_ctx_t *theme = waynet_theme_create();

    if (!nm->kernel.meets_minimum) {
        fprintf(
            stderr,
            "WayNet warning: Linux %s detected (Fedora 44 >= %u.%u.%u or Fedora 45 >= %u.%u.%u recommended).\n",
            nm->kernel.release_str,
            WAYNET_KERNEL_REQ_MAJOR,
            WAYNET_KERNEL_REQ_MINOR,
            WAYNET_KERNEL_REQ_PATCH,
            WAYNET_KERNEL_F45_MAJOR,
            WAYNET_KERNEL_F45_MINOR,
            WAYNET_KERNEL_F45_PATCH
        );
    }

    /* 3. Open pure Wayland xdg-shell + EGL 1.5 / OpenGL 4.6 Core window (zero GTK/Qt/MATE) */
    waynet_wl_window_t *win = waynet_wl_create("WayNet Network Manager", "org.fedora.WayNet");
    if (win == nullptr) {
        waynet_theme_destroy(theme);
        waynet_nm_destroy(nm);
        return 1;
    }

    /* 4. Initialize OpenGL 4.6 SDF shaders & FreeType glyph atlas */
    waynet_gl_ctx_t gl = {0};
    if (!waynet_gl_init(&gl, "/usr/share/fonts/google-noto-sans-fonts/NotoSans-Regular.ttf", 16)) {
        waynet_wl_destroy(win);
        waynet_theme_destroy(theme);
        waynet_nm_destroy(nm);
        return 1;
    }

    waynet_ui_state_t ui = {0};
    waynet_ui_init(&ui, nm);

    int timer_fd = create_telemetry_timer_fd();
    struct pollfd fds[4] = {
        {.fd = waynet_wl_get_fd(win),      .events = POLLIN},
        {.fd = waynet_nm_get_fd(nm),       .events = POLLIN},
        {.fd = waynet_theme_get_fd(theme), .events = POLLIN},
        {.fd = timer_fd,                   .events = POLLIN},
    };

    /* 5. Zero-toolkit Linux poll() event loop */
    while (win->running) {
        if (win->configured && win->needs_redraw) {
            waynet_wl_begin_frame(win);
            waynet_ui_render_frame(&ui, win, &gl, nm, theme);
            waynet_wl_end_frame(win);
            waynet_wl_clear_frame_input(win);
        }

        wl_display_flush(win->display);
        int ready = poll(fds, 4U, 100);
        if (ready < 0) {
            continue;
        }

        if ((fds[0].revents & POLLIN) != 0) {
            if (!waynet_wl_dispatch_events(win)) {
                break;
            }
        }
        if ((fds[1].revents & POLLIN) != 0) {
            waynet_nm_process_bus(nm);
            win->needs_redraw = true;
        }
        if (fds[2].fd >= 0 && (fds[2].revents & POLLIN) != 0) {
            waynet_theme_process_bus(theme);
            win->needs_redraw = true;
        }
        if (fds[3].fd >= 0 && (fds[3].revents & POLLIN) != 0) {
            uint64_t expirations = 0U;
            (void)read(timer_fd, &expirations, sizeof(expirations));
            waynet_ui_sample_telemetry(&ui, nm);
            win->needs_redraw = true;
        }
    }

    if (timer_fd >= 0) {
        close(timer_fd);
    }
    waynet_ui_shutdown(&ui);
    waynet_gl_shutdown(&gl);
    waynet_wl_destroy(win);
    waynet_theme_destroy(theme);
    waynet_nm_destroy(nm);
    return 0;
}
