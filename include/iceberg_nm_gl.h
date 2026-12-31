#ifndef ICEBERG_NM_GL_H
#define ICEBERG_NM_GL_H

#include "iceberg_nm_types.h"
#include "iceberg_nm_wl.h"
#include <GL/gl.h>
#include <GL/glext.h>
#include <stdint.h>

typedef struct iceberg_nm_color {
    float r;
    float g;
    float b;
    float a;
} iceberg_nm_color_t;

typedef struct iceberg_nm_rect {
    float x;
    float y;
    float w;
    float h;
} iceberg_nm_rect_t;

typedef struct iceberg_nm_glyph {
    float u0, v0, u1, v1;
    int32_t w, h;
    int32_t bearing_x, bearing_y;
    int32_t advance_x;
} iceberg_nm_glyph_t;

typedef struct iceberg_nm_gl_ctx {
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
    iceberg_nm_glyph_t glyphs[128];

    int32_t viewport_w;
    int32_t viewport_h;
} iceberg_nm_gl_ctx_t;

[[nodiscard]] bool iceberg_nm_gl_init(iceberg_nm_gl_ctx_t *gl, const char *font_path, int32_t font_px);
void iceberg_nm_gl_shutdown(iceberg_nm_gl_ctx_t *gl);

void iceberg_nm_gl_begin(iceberg_nm_gl_ctx_t *gl, int32_t width, int32_t height, iceberg_nm_color_t clear_color);

/* Core SDF & Textured OpenGL primitives */
void iceberg_nm_gl_draw_rounded_rect(
    iceberg_nm_gl_ctx_t *gl,
    iceberg_nm_rect_t r,
    float radius,
    iceberg_nm_color_t fill,
    iceberg_nm_color_t border,
    float border_px
);

void iceberg_nm_gl_draw_text(
    iceberg_nm_gl_ctx_t *gl,
    float x,
    float y,
    float scale,
    iceberg_nm_color_t color,
    const char *text
);

void iceberg_nm_gl_draw_texture(
    iceberg_nm_gl_ctx_t *gl,
    GLuint texture_id,
    iceberg_nm_rect_t r
);

/* Immediate-mode GUI widgets (zero GTK/Qt/MATE) */
[[nodiscard]] bool iceberg_nm_gl_point_in_rect(double px, double py, iceberg_nm_rect_t r);

[[nodiscard]] bool iceberg_nm_gl_button(
    iceberg_nm_gl_ctx_t *gl,
    const iceberg_nm_input_state_t *in,
    iceberg_nm_rect_t r,
    const char *label,
    bool primary
);

[[nodiscard]] bool iceberg_nm_gl_toggle(
    iceberg_nm_gl_ctx_t *gl,
    const iceberg_nm_input_state_t *in,
    float x,
    float y,
    bool *state
);

void iceberg_nm_gl_signal_bars(
    iceberg_nm_gl_ctx_t *gl,
    float x,
    float y,
    uint8_t signal_percent,
    bool active
);

void iceberg_nm_gl_throughput_graph(
    iceberg_nm_gl_ctx_t *gl,
    iceberg_nm_rect_t r,
    const float *rx_samples,
    const float *tx_samples,
    size_t count
);

/* OpenGL GL_RGBA8 QR Code texture via libqrencode (Wi-Fi & WireGuard peer .conf) */
[[nodiscard]] GLuint iceberg_nm_qr_create_raw_gl_texture(
    const char *payload,
    int32_t module_px
);

[[nodiscard]] GLuint iceberg_nm_qr_create_gl_texture(
    const char *ssid,
    const char *passphrase,
    enum iceberg_nm_security_type security,
    bool hidden,
    int32_t module_px
);

#endif /* ICEBERG_NM_GL_H */
