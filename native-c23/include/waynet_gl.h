#ifndef WAYNET_GL_H
#define WAYNET_GL_H

#include "waynet_types.h"
#include "waynet_wl.h"
#include <GL/gl.h>
#include <GL/glext.h>
#include <stdint.h>

typedef struct waynet_color {
    float r;
    float g;
    float b;
    float a;
} waynet_color_t;

typedef struct waynet_rect {
    float x;
    float y;
    float w;
    float h;
} waynet_rect_t;

typedef struct waynet_glyph {
    float u0, v0, u1, v1;
    int32_t w, h;
    int32_t bearing_x, bearing_y;
    int32_t advance_x;
} waynet_glyph_t;

typedef struct waynet_gl_ctx {
    GLuint rect_prog;
    GLuint text_prog;
    GLuint tex_prog;
    GLuint vao;
    GLuint vbo;

    /* FreeType ASCII glyph atlas (32..126) */
    GLuint font_tex;
    int32_t atlas_w;
    int32_t atlas_h;
    int32_t font_px;
    waynet_glyph_t glyphs[128];

    int32_t viewport_w;
    int32_t viewport_h;
} waynet_gl_ctx_t;

[[nodiscard]] bool waynet_gl_init(waynet_gl_ctx_t *gl, const char *font_path, int32_t font_px);
void waynet_gl_shutdown(waynet_gl_ctx_t *gl);

void waynet_gl_begin(waynet_gl_ctx_t *gl, int32_t width, int32_t height, waynet_color_t clear_color);

/* Core SDF & Textured OpenGL primitives */
void waynet_gl_draw_rounded_rect(
    waynet_gl_ctx_t *gl,
    waynet_rect_t r,
    float radius,
    waynet_color_t fill,
    waynet_color_t border,
    float border_px
);

void waynet_gl_draw_text(
    waynet_gl_ctx_t *gl,
    float x,
    float y,
    float scale,
    waynet_color_t color,
    const char *text
);

void waynet_gl_draw_texture(
    waynet_gl_ctx_t *gl,
    GLuint texture_id,
    waynet_rect_t r
);

/* Immediate-mode GUI widgets (zero GTK/Qt/MATE) */
[[nodiscard]] bool waynet_gl_point_in_rect(double px, double py, waynet_rect_t r);

[[nodiscard]] bool waynet_gl_button(
    waynet_gl_ctx_t *gl,
    const waynet_input_state_t *in,
    waynet_rect_t r,
    const char *label,
    bool primary
);

[[nodiscard]] bool waynet_gl_toggle(
    waynet_gl_ctx_t *gl,
    const waynet_input_state_t *in,
    float x,
    float y,
    bool *state
);

void waynet_gl_signal_bars(
    waynet_gl_ctx_t *gl,
    float x,
    float y,
    uint8_t signal_percent,
    bool active
);

void waynet_gl_throughput_graph(
    waynet_gl_ctx_t *gl,
    waynet_rect_t r,
    const float *rx_samples,
    const float *tx_samples,
    size_t count
);

/* OpenGL GL_RGBA8 QR Code texture via libqrencode (Wi-Fi & WireGuard peer .conf) */
[[nodiscard]] GLuint waynet_qr_create_raw_gl_texture(
    const char *payload,
    int32_t module_px
);

[[nodiscard]] GLuint waynet_qr_create_gl_texture(
    const char *ssid,
    const char *passphrase,
    enum waynet_security_type security,
    bool hidden,
    int32_t module_px
);

#endif /* WAYNET_GL_H */
