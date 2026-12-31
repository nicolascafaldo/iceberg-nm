#include "iceberg_nm_gl.h"

#include <ft2build.h>
#include FT_FREETYPE_H
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

/* ---------------- GLSL 4.60 Core Shaders (ISO C23 string literals) ---------------- */

static const char RECT_VS[] =
    "#version 460 core\n"
    "layout(location = 0) in vec2 a_pos;\n"
    "uniform vec2 u_viewport;\n"
    "uniform vec4 u_rect;\n"
    "out vec2 v_local;\n"
    "void main() {\n"
    "    vec2 px = u_rect.xy + a_pos * u_rect.zw;\n"
    "    v_local = a_pos * u_rect.zw;\n"
    "    vec2 ndc = vec2(\n"
    "        (px.x / u_viewport.x) * 2.0 - 1.0,\n"
    "        1.0 - (px.y / u_viewport.y) * 2.0\n"
    "    );\n"
    "    gl_Position = vec4(ndc, 0.0, 1.0);\n"
    "}\n";

static const char RECT_FS[] =
    "#version 460 core\n"
    "in vec2 v_local;\n"
    "uniform vec2 u_size;\n"
    "uniform float u_radius;\n"
    "uniform float u_border_px;\n"
    "uniform vec4 u_fill;\n"
    "uniform vec4 u_border;\n"
    "out vec4 frag_color;\n"
    "float sd_round_box(vec2 p, vec2 b, float r) {\n"
    "    vec2 q = abs(p) - b + vec2(r);\n"
    "    return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;\n"
    "}\n"
    "void main() {\n"
    "    vec2 half_sz = u_size * 0.5;\n"
    "    float d = sd_round_box(v_local - half_sz, half_sz, u_radius);\n"
    "    float aa = max(fwidth(d), 0.75);\n"
    "    float outer_alpha = 1.0 - smoothstep(-aa, aa, d);\n"
    "    float inner_alpha = 1.0 - smoothstep(-aa, aa, d + u_border_px);\n"
    "    vec4 col = mix(u_border, u_fill, u_border_px > 0.0 ? inner_alpha : 1.0);\n"
    "    frag_color = vec4(col.rgb, col.a * outer_alpha);\n"
    "}\n";

static const char TEX_VS[] =
    "#version 460 core\n"
    "layout(location = 0) in vec4 a_vert;\n"
    "uniform vec2 u_viewport;\n"
    "out vec2 v_uv;\n"
    "void main() {\n"
    "    v_uv = a_vert.zw;\n"
    "    vec2 ndc = vec2(\n"
    "        (a_vert.x / u_viewport.x) * 2.0 - 1.0,\n"
    "        1.0 - (a_vert.y / u_viewport.y) * 2.0\n"
    "    );\n"
    "    gl_Position = vec4(ndc, 0.0, 1.0);\n"
    "}\n";

static const char TEXT_FS[] =
    "#version 460 core\n"
    "in vec2 v_uv;\n"
    "uniform sampler2D u_atlas;\n"
    "uniform vec4 u_color;\n"
    "out vec4 frag_color;\n"
    "void main() {\n"
    "    float alpha = texture(u_atlas, v_uv).r;\n"
    "    frag_color = vec4(u_color.rgb, u_color.a * alpha);\n"
    "}\n";

static const char QUAD_TEX_FS[] =
    "#version 460 core\n"
    "in vec2 v_uv;\n"
    "uniform sampler2D u_tex;\n"
    "out vec4 frag_color;\n"
    "void main() {\n"
    "    frag_color = texture(u_tex, v_uv);\n"
    "}\n";

static GLuint compile_shader(GLenum type, const char *src) {
    GLuint sh = glCreateShader(type);
    glShaderSource(sh, 1, &src, nullptr);
    glCompileShader(sh);
    GLint ok = 0;
    glGetShaderiv(sh, GL_COMPILE_STATUS, &ok);
    if (!ok) {
        char log[512] = {0};
        glGetShaderInfoLog(sh, sizeof(log), nullptr, log);
        fprintf(stderr, "iceberg-nm OpenGL shader error: %s\n", log);
        glDeleteShader(sh);
        return 0U;
    }
    return sh;
}

static GLuint link_program(const char *vs_src, const char *fs_src) {
    GLuint vs = compile_shader(GL_VERTEX_SHADER, vs_src);
    GLuint fs = compile_shader(GL_FRAGMENT_SHADER, fs_src);
    if (vs == 0U || fs == 0U) {
        return 0U;
    }
    GLuint prog = glCreateProgram();
    glAttachShader(prog, vs);
    glAttachShader(prog, fs);
    glLinkProgram(prog);
    glDeleteShader(vs);
    glDeleteShader(fs);
    return prog;
}

static bool build_freetype_atlas(iceberg_nm_gl_ctx_t *gl, const char *font_path, int32_t font_px) {
    FT_Library ft = nullptr;
    if (FT_Init_FreeType(&ft) != 0) {
        return false;
    }

    FT_Face face = nullptr;
    const char *fallbacks[] = {
        font_path,
        "/usr/share/fonts/google-noto-sans-fonts/NotoSans-Regular.ttf",
        "/usr/share/fonts/dejavu-sans-fonts/DejaVuSans.ttf",
        "/usr/share/fonts/liberation-sans-fonts/LiberationSans-Regular.ttf",
    };

    for (size_t i = 0U; i < sizeof(fallbacks) / sizeof(fallbacks[0]); ++i) {
        if (fallbacks[i] != nullptr && FT_New_Face(ft, fallbacks[i], 0, &face) == 0) {
            break;
        }
    }
    if (face == nullptr) {
        FT_Done_FreeType(ft);
        return false;
    }

    FT_Set_Pixel_Sizes(face, 0U, (FT_UInt)font_px);

    constexpr int32_t atlas_w = 512;
    constexpr int32_t atlas_h = 512;
    uint8_t *pixels = (uint8_t *)calloc((size_t)atlas_w * (size_t)atlas_h, 1U);
    if (pixels == nullptr) {
        FT_Done_Face(face);
        FT_Done_FreeType(ft);
        return false;
    }

    int32_t pen_x = 2;
    int32_t pen_y = 2;
    int32_t row_h = 0;

    for (uint32_t c = 32U; c < 127U; ++c) {
        if (FT_Load_Char(face, c, FT_LOAD_RENDER) != 0) {
            continue;
        }
        FT_Bitmap *bmp = &face->glyph->bitmap;
        int32_t gw = (int32_t)bmp->width;
        int32_t gh = (int32_t)bmp->rows;

        if (pen_x + gw + 2 >= atlas_w) {
            pen_x = 2;
            pen_y += row_h + 2;
            row_h = 0;
        }
        if (pen_y + gh + 2 >= atlas_h) {
            break;
        }

        for (int32_t row = 0; row < gh; ++row) {
            memcpy(
                pixels + ((size_t)(pen_y + row) * (size_t)atlas_w) + (size_t)pen_x,
                bmp->buffer + ((size_t)row * (size_t)bmp->pitch),
                (size_t)gw
            );
        }

        gl->glyphs[c] = (iceberg_nm_glyph_t){
            .u0 = (float)pen_x / (float)atlas_w,
            .v0 = (float)pen_y / (float)atlas_h,
            .u1 = (float)(pen_x + gw) / (float)atlas_w,
            .v1 = (float)(pen_y + gh) / (float)atlas_h,
            .w = gw,
            .h = gh,
            .bearing_x = face->glyph->bitmap_left,
            .bearing_y = face->glyph->bitmap_top,
            .advance_x = (int32_t)(face->glyph->advance.x >> 6),
        };

        pen_x += gw + 2;
        if (gh > row_h) {
            row_h = gh;
        }
    }

    glGenTextures(1, &gl->font_tex);
    glBindTexture(GL_TEXTURE_2D, gl->font_tex);
    glPixelStorei(GL_UNPACK_ALIGNMENT, 1);
    glTexImage2D(
        GL_TEXTURE_2D, 0, GL_R8, atlas_w, atlas_h, 0, GL_RED, GL_UNSIGNED_BYTE, pixels
    );
    glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, GL_LINEAR);
    glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MAG_FILTER, GL_LINEAR);

    gl->atlas_w = atlas_w;
    gl->atlas_h = atlas_h;
    gl->font_px = font_px;

    free(pixels);
    FT_Done_Face(face);
    FT_Done_FreeType(ft);
    return true;
}

bool iceberg_nm_gl_init(iceberg_nm_gl_ctx_t *gl, const char *font_path, int32_t font_px) {
    if (gl == nullptr) {
        return false;
    }
    *gl = (iceberg_nm_gl_ctx_t){0};

    gl->rect_prog = link_program(RECT_VS, RECT_FS);
    gl->text_prog = link_program(TEX_VS, TEXT_FS);
    gl->tex_prog  = link_program(TEX_VS, QUAD_TEX_FS);
    if (gl->rect_prog == 0U || gl->text_prog == 0U || gl->tex_prog == 0U) {
        return false;
    }

    glGenVertexArrays(1, &gl->vao);
    glGenBuffers(1, &gl->vbo);
    glBindVertexArray(gl->vao);
    glBindBuffer(GL_ARRAY_BUFFER, gl->vbo);
    glBufferData(GL_ARRAY_BUFFER, 64 * 1024, nullptr, GL_DYNAMIC_DRAW);

    glEnable(GL_BLEND);
    glBlendFunc(GL_SRC_ALPHA, GL_ONE_MINUS_SRC_ALPHA);
    glEnable(GL_MULTISAMPLE);

    (void)build_freetype_atlas(gl, font_path, font_px);
    return true;
}

void iceberg_nm_gl_shutdown(iceberg_nm_gl_ctx_t *gl) {
    if (gl == nullptr) {
        return;
    }
    if (gl->font_tex != 0U) glDeleteTextures(1, &gl->font_tex);
    if (gl->vbo != 0U) glDeleteBuffers(1, &gl->vbo);
    if (gl->vao != 0U) glDeleteVertexArrays(1, &gl->vao);
    if (gl->rect_prog != 0U) glDeleteProgram(gl->rect_prog);
    if (gl->text_prog != 0U) glDeleteProgram(gl->text_prog);
    if (gl->tex_prog != 0U) glDeleteProgram(gl->tex_prog);
}

void iceberg_nm_gl_begin(iceberg_nm_gl_ctx_t *gl, int32_t width, int32_t height, iceberg_nm_color_t clear_color) {
    gl->viewport_w = width;
    gl->viewport_h = height;
    glViewport(0, 0, width, height);
    glClearColor(clear_color.r, clear_color.g, clear_color.b, clear_color.a);
    glClear(GL_COLOR_BUFFER_BIT);
}

void iceberg_nm_gl_set_theme(
    iceberg_nm_gl_ctx_t *gl,
    bool is_dark,
    iceberg_nm_color_t canvas,
    iceberg_nm_color_t surface,
    iceberg_nm_color_t border,
    iceberg_nm_color_t text,
    iceberg_nm_color_t muted,
    iceberg_nm_color_t accent,
    iceberg_nm_color_t green
) {
    if (gl == nullptr) {
        return;
    }
    gl->theme_is_dark = is_dark;
    gl->theme_canvas  = canvas;
    gl->theme_surface = surface;
    gl->theme_border  = border;
    gl->theme_text    = text;
    gl->theme_muted   = muted;
    gl->theme_accent  = accent;
    gl->theme_green   = green;
}

void iceberg_nm_gl_draw_rounded_rect(
    iceberg_nm_gl_ctx_t *gl,
    iceberg_nm_rect_t r,
    float radius,
    iceberg_nm_color_t fill,
    iceberg_nm_color_t border,
    float border_px
) {
    static const float UNIT_QUAD[12] = {
        0.0f, 0.0f,  1.0f, 0.0f,  1.0f, 1.0f,
        0.0f, 0.0f,  1.0f, 1.0f,  0.0f, 1.0f,
    };

    glUseProgram(gl->rect_prog);
    glUniform2f(glGetUniformLocation(gl->rect_prog, "u_viewport"), (float)gl->viewport_w, (float)gl->viewport_h);
    glUniform4f(glGetUniformLocation(gl->rect_prog, "u_rect"), r.x, r.y, r.w, r.h);
    glUniform2f(glGetUniformLocation(gl->rect_prog, "u_size"), r.w, r.h);
    glUniform1f(glGetUniformLocation(gl->rect_prog, "u_radius"), radius);
    glUniform1f(glGetUniformLocation(gl->rect_prog, "u_border_px"), border_px);
    glUniform4f(glGetUniformLocation(gl->rect_prog, "u_fill"), fill.r, fill.g, fill.b, fill.a);
    glUniform4f(glGetUniformLocation(gl->rect_prog, "u_border"), border.r, border.g, border.b, border.a);

    glBindVertexArray(gl->vao);
    glBindBuffer(GL_ARRAY_BUFFER, gl->vbo);
    glBufferSubData(GL_ARRAY_BUFFER, 0, sizeof(UNIT_QUAD), UNIT_QUAD);
    glEnableVertexAttribArray(0);
    glVertexAttribPointer(0, 2, GL_FLOAT, GL_FALSE, 2 * sizeof(float), nullptr);
    glDrawArrays(GL_TRIANGLES, 0, 6);
}

void iceberg_nm_gl_draw_text(
    iceberg_nm_gl_ctx_t *gl,
    float x,
    float y,
    float scale,
    iceberg_nm_color_t color,
    const char *text
) {
    if (text == nullptr || gl->font_tex == 0U) {
        return;
    }

    float verts[6 * 4 * 256];
    size_t vcount = 0U;
    float pen_x = x;
    float baseline = y + ((float)gl->font_px * scale * 0.85f);

    for (size_t i = 0U; text[i] != '\0' && vcount + 6U <= 6U * 256U; ++i) {
        unsigned char c = (unsigned char)text[i];
        if (c < 32U || c >= 127U) {
            continue;
        }
        const iceberg_nm_glyph_t *g = &gl->glyphs[c];
        float x0 = pen_x + (float)g->bearing_x * scale;
        float y0 = baseline - (float)g->bearing_y * scale;
        float w  = (float)g->w * scale;
        float h  = (float)g->h * scale;

        if (w > 0.0f && h > 0.0f) {
            float quad[24] = {
                x0,     y0,     g->u0, g->v0,
                x0 + w, y0,     g->u1, g->v0,
                x0 + w, y0 + h, g->u1, g->v1,
                x0,     y0,     g->u0, g->v0,
                x0 + w, y0 + h, g->u1, g->v1,
                x0,     y0 + h, g->u0, g->v1,
            };
            memcpy(&verts[vcount * 4U], quad, sizeof(quad));
            vcount += 6U;
        }
        pen_x += (float)g->advance_x * scale;
    }

    if (vcount == 0U) {
        return;
    }

    glUseProgram(gl->text_prog);
    glUniform2f(glGetUniformLocation(gl->text_prog, "u_viewport"), (float)gl->viewport_w, (float)gl->viewport_h);
    glUniform4f(glGetUniformLocation(gl->text_prog, "u_color"), color.r, color.g, color.b, color.a);
    glActiveTexture(GL_TEXTURE0);
    glBindTexture(GL_TEXTURE_2D, gl->font_tex);

    glBindVertexArray(gl->vao);
    glBindBuffer(GL_ARRAY_BUFFER, gl->vbo);
    glBufferSubData(GL_ARRAY_BUFFER, 0, (GLsizeiptr)(vcount * 4U * sizeof(float)), verts);
    glEnableVertexAttribArray(0);
    glVertexAttribPointer(0, 4, GL_FLOAT, GL_FALSE, 4 * sizeof(float), nullptr);
    glDrawArrays(GL_TRIANGLES, 0, (GLsizei)vcount);
}

void iceberg_nm_gl_draw_texture(iceberg_nm_gl_ctx_t *gl, GLuint texture_id, iceberg_nm_rect_t r) {
    if (texture_id == 0U) {
        return;
    }
    float quad[24] = {
        r.x,       r.y,       0.0f, 0.0f,
        r.x + r.w, r.y,       1.0f, 0.0f,
        r.x + r.w, r.y + r.h, 1.0f, 1.0f,
        r.x,       r.y,       0.0f, 0.0f,
        r.x + r.w, r.y + r.h, 1.0f, 1.0f,
        r.x,       r.y + r.h, 0.0f, 1.0f,
    };

    glUseProgram(gl->tex_prog);
    glUniform2f(glGetUniformLocation(gl->tex_prog, "u_viewport"), (float)gl->viewport_w, (float)gl->viewport_h);
    glActiveTexture(GL_TEXTURE0);
    glBindTexture(GL_TEXTURE_2D, texture_id);

    glBindVertexArray(gl->vao);
    glBindBuffer(GL_ARRAY_BUFFER, gl->vbo);
    glBufferSubData(GL_ARRAY_BUFFER, 0, sizeof(quad), quad);
    glEnableVertexAttribArray(0);
    glVertexAttribPointer(0, 4, GL_FLOAT, GL_FALSE, 4 * sizeof(float), nullptr);
    glDrawArrays(GL_TRIANGLES, 0, 6);
}

float iceberg_nm_gl_measure_text(const iceberg_nm_gl_ctx_t *gl, float scale, const char *text) {
    if (gl == nullptr || text == nullptr) {
        return 0.0f;
    }
    float width = 0.0f;
    for (size_t i = 0U; text[i] != '\0'; ++i) {
        unsigned char c = (unsigned char)text[i];
        if (c < 32U || c >= 127U) {
            continue;
        }
        width += (float)gl->glyphs[c].advance_x * scale;
    }
    return width;
}

bool iceberg_nm_gl_point_in_rect(double px, double py, iceberg_nm_rect_t r) {
    return px >= r.x && px <= (r.x + r.w) && py >= r.y && py <= (r.y + r.h);
}

static iceberg_nm_color_t adjust_color(iceberg_nm_color_t c, float delta) {
    float r = fminf(1.0f, fmaxf(0.0f, c.r + delta));
    float g = fminf(1.0f, fmaxf(0.0f, c.g + delta));
    float b = fminf(1.0f, fmaxf(0.0f, c.b + delta));
    return (iceberg_nm_color_t){r, g, b, c.a};
}

bool iceberg_nm_gl_button(
    iceberg_nm_gl_ctx_t *gl,
    const iceberg_nm_input_state_t *in,
    iceberg_nm_rect_t r,
    const char *label,
    bool primary
) {
    bool hovered = iceberg_nm_gl_point_in_rect(in->pointer_x, in->pointer_y, r);
    bool clicked = hovered && in->mouse_pressed;

    iceberg_nm_color_t accent = (gl->theme_accent.a > 0.0f)
        ? gl->theme_accent
        : (iceberg_nm_color_t){0.208f, 0.518f, 0.894f, 1.0f};

    iceberg_nm_color_t fill;
    iceberg_nm_color_t border;
    iceberg_nm_color_t text_col;

    if (primary) {
        fill = hovered ? adjust_color(accent, gl->theme_is_dark ? 0.07f : -0.06f) : accent;
        border = fill;
        text_col = (iceberg_nm_color_t){1.0f, 1.0f, 1.0f, 1.0f};
    } else if (gl->theme_is_dark) {
        fill = hovered
            ? (iceberg_nm_color_t){0.20f, 0.23f, 0.29f, 1.0f}
            : (iceberg_nm_color_t){0.15f, 0.17f, 0.22f, 1.0f};
        border = hovered
            ? (iceberg_nm_color_t){0.30f, 0.34f, 0.42f, 1.0f}
            : (iceberg_nm_color_t){0.23f, 0.26f, 0.33f, 1.0f};
        text_col = gl->theme_text;
    } else {
        fill = hovered
            ? (iceberg_nm_color_t){0.93f, 0.94f, 0.97f, 1.0f}
            : (iceberg_nm_color_t){1.0f, 1.0f, 1.0f, 1.0f};
        border = (iceberg_nm_color_t){0.83f, 0.85f, 0.89f, 1.0f};
        text_col = (iceberg_nm_color_t){0.08f, 0.09f, 0.12f, 1.0f};
    }

    iceberg_nm_gl_draw_rounded_rect(gl, r, 7.0f, fill, border, 1.0f);
    float tw = iceberg_nm_gl_measure_text(gl, 0.82f, label);
    float tx = (tw + 16.0f < r.w) ? (r.x + (r.w - tw) * 0.5f) : (r.x + 10.0f);
    iceberg_nm_gl_draw_text(gl, tx, r.y + (r.h - 14.0f) * 0.5f, 0.82f, text_col, label);
    return clicked;
}

bool iceberg_nm_gl_toggle(
    iceberg_nm_gl_ctx_t *gl,
    const iceberg_nm_input_state_t *in,
    float x,
    float y,
    bool *state
) {
    iceberg_nm_rect_t track = {x, y, 44.0f, 24.0f};
    bool clicked = iceberg_nm_gl_point_in_rect(in->pointer_x, in->pointer_y, track) && in->mouse_pressed;
    if (clicked) {
        *state = !(*state);
    }

    iceberg_nm_color_t accent = (gl->theme_accent.a > 0.0f)
        ? gl->theme_accent
        : (iceberg_nm_color_t){0.208f, 0.518f, 0.894f, 1.0f};
    iceberg_nm_color_t off_track = gl->theme_is_dark
        ? (iceberg_nm_color_t){0.22f, 0.25f, 0.31f, 1.0f}
        : (iceberg_nm_color_t){0.78f, 0.81f, 0.86f, 1.0f};
    iceberg_nm_color_t track_col = *state ? accent : off_track;
    iceberg_nm_color_t border_col = *state
        ? accent
        : (gl->theme_is_dark ? (iceberg_nm_color_t){0.30f, 0.34f, 0.42f, 1.0f} : off_track);
    iceberg_nm_gl_draw_rounded_rect(gl, track, 12.0f, track_col, border_col, 1.0f);

    float knob_x = *state ? (x + 22.0f) : (x + 2.0f);
    iceberg_nm_rect_t knob = {knob_x, y + 2.0f, 20.0f, 20.0f};
    iceberg_nm_color_t knob_col = (*state || !gl->theme_is_dark)
        ? (iceberg_nm_color_t){1.0f, 1.0f, 1.0f, 1.0f}
        : (iceberg_nm_color_t){0.86f, 0.89f, 0.94f, 1.0f};
    iceberg_nm_gl_draw_rounded_rect(gl, knob, 10.0f, knob_col, knob_col, 0.0f);
    return clicked;
}

bool iceberg_nm_gl_text_input(
    iceberg_nm_gl_ctx_t *gl,
    const iceberg_nm_input_state_t *in,
    iceberg_nm_rect_t r,
    int32_t field_id,
    int32_t *focused_field,
    char *buf,
    size_t buf_cap,
    const char *placeholder,
    bool numeric_only
) {
    if (gl == nullptr || in == nullptr || focused_field == nullptr || buf == nullptr || buf_cap < 2U) {
        return false;
    }

    bool hovered = iceberg_nm_gl_point_in_rect(in->pointer_x, in->pointer_y, r);
    if (in->mouse_pressed) {
        if (hovered) {
            *focused_field = field_id;
        } else if (*focused_field == field_id) {
            *focused_field = 0;
        }
    }

    bool focused = (*focused_field == field_id);
    bool changed = false;

    if (focused) {
        if (in->key_escape || in->key_enter) {
            *focused_field = 0;
            focused = false;
        } else {
            size_t len = strlen(buf);
            if (in->key_backspace && len > 0U) {
                buf[len - 1U] = '\0';
                changed = true;
                --len;
            }
            if (in->text_len > 0U) {
                for (size_t i = 0U; i < in->text_len && len + 1U < buf_cap; ++i) {
                    char c = in->text_input[i];
                    if ((unsigned char)c < 32U || (unsigned char)c >= 127U) {
                        continue;
                    }
                    if (numeric_only && (c < '0' || c > '9')) {
                        continue;
                    }
                    buf[len++] = c;
                    buf[len] = '\0';
                    changed = true;
                }
            }
        }
    }

    iceberg_nm_color_t fill = gl->theme_is_dark
        ? (focused ? (iceberg_nm_color_t){0.08f, 0.095f, 0.13f, 1.0f} : (iceberg_nm_color_t){0.07f, 0.082f, 0.11f, 1.0f})
        : (iceberg_nm_color_t){1.0f, 1.0f, 1.0f, 1.0f};
    iceberg_nm_color_t accent = (gl->theme_accent.a > 0.0f)
        ? gl->theme_accent
        : (iceberg_nm_color_t){0.208f, 0.518f, 0.894f, 1.0f};
    iceberg_nm_color_t border = focused
        ? accent
        : (hovered
            ? (gl->theme_is_dark ? (iceberg_nm_color_t){0.30f, 0.34f, 0.42f, 1.0f} : (iceberg_nm_color_t){0.65f, 0.69f, 0.76f, 1.0f})
            : (gl->theme_is_dark ? (iceberg_nm_color_t){0.20f, 0.23f, 0.29f, 1.0f} : (iceberg_nm_color_t){0.83f, 0.85f, 0.89f, 1.0f}));

    iceberg_nm_gl_draw_rounded_rect(gl, r, 6.0f, fill, border, focused ? 1.5f : 1.0f);

    const bool is_empty = (buf[0] == '\0');
    char display[256] = {0};
    if (is_empty && !focused) {
        snprintf(display, sizeof(display), "%s", placeholder != nullptr ? placeholder : "");
    } else if (focused) {
        snprintf(display, sizeof(display), "%s|", buf);
    } else {
        snprintf(display, sizeof(display), "%s", buf);
    }

    /* Trim visible prefix from left if text exceeds input box width */
    const char *vis = display;
    float max_w = r.w - 18.0f;
    while (*vis != '\0' && iceberg_nm_gl_measure_text(gl, 0.80f, vis) > max_w) {
        ++vis;
    }

    iceberg_nm_color_t col = (is_empty && !focused) ? gl->theme_muted : gl->theme_text;
    iceberg_nm_gl_draw_text(gl, r.x + 9.0f, r.y + (r.h - 14.0f) * 0.5f, 0.80f, col, vis);
    return changed;
}

bool iceberg_nm_gl_password_input(
    iceberg_nm_gl_ctx_t *gl,
    const iceberg_nm_input_state_t *in,
    iceberg_nm_rect_t r,
    int32_t field_id,
    int32_t *focused_field,
    char *buf,
    size_t buf_cap,
    const char *placeholder
) {
    if (gl == nullptr || in == nullptr || focused_field == nullptr || buf == nullptr || buf_cap < 2U) {
        return false;
    }

    bool hovered = iceberg_nm_gl_point_in_rect(in->pointer_x, in->pointer_y, r);
    if (in->mouse_pressed && hovered) {
        *focused_field = field_id;
    }

    bool focused = (*focused_field == field_id);
    bool submitted = false;

    if (focused) {
        if (in->key_enter) {
            submitted = true;
        } else {
            size_t len = strlen(buf);
            if (in->key_backspace && len > 0U) {
                buf[len - 1U] = '\0';
                --len;
            }
            if (in->text_len > 0U) {
                for (size_t i = 0U; i < in->text_len && len + 1U < buf_cap; ++i) {
                    char c = in->text_input[i];
                    if ((unsigned char)c < 32U || (unsigned char)c >= 127U) {
                        continue;
                    }
                    buf[len++] = c;
                    buf[len] = '\0';
                }
            }
        }
    }

    iceberg_nm_color_t fill = gl->theme_is_dark
        ? (iceberg_nm_color_t){0.075f, 0.088f, 0.12f, 1.0f}
        : (iceberg_nm_color_t){1.0f, 1.0f, 1.0f, 1.0f};
    iceberg_nm_color_t accent = (gl->theme_accent.a > 0.0f)
        ? gl->theme_accent
        : (iceberg_nm_color_t){0.208f, 0.518f, 0.894f, 1.0f};
    iceberg_nm_color_t border = focused
        ? accent
        : (gl->theme_is_dark ? (iceberg_nm_color_t){0.22f, 0.25f, 0.32f, 1.0f} : (iceberg_nm_color_t){0.83f, 0.85f, 0.89f, 1.0f});

    iceberg_nm_gl_draw_rounded_rect(gl, r, 6.0f, fill, border, focused ? 1.5f : 1.0f);

    size_t len = strlen(buf);
    char masked[160] = {0};
    if (len == 0U && !focused) {
        snprintf(masked, sizeof(masked), "%s", placeholder != nullptr ? placeholder : "Enter sudo password");
    } else {
        size_t stars = len < (sizeof(masked) - 2U) ? len : (sizeof(masked) - 2U);
        memset(masked, '*', stars);
        if (focused) {
            masked[stars] = '|';
            masked[stars + 1U] = '\0';
        } else {
            masked[stars] = '\0';
        }
    }

    const char *vis = masked;
    float max_w = r.w - 18.0f;
    while (*vis != '\0' && iceberg_nm_gl_measure_text(gl, 0.84f, vis) > max_w) {
        ++vis;
    }

    iceberg_nm_color_t col = (len == 0U && !focused) ? gl->theme_muted : gl->theme_text;
    iceberg_nm_gl_draw_text(gl, r.x + 10.0f, r.y + (r.h - 14.0f) * 0.5f, 0.84f, col, vis);
    return submitted;
}

void iceberg_nm_gl_signal_bars(
    iceberg_nm_gl_ctx_t *gl,
    float x,
    float y,
    uint8_t signal_percent,
    bool active
) {
    constexpr uint8_t thresholds[4] = {20U, 45U, 70U, 90U};
    iceberg_nm_color_t accent = (gl->theme_accent.a > 0.0f)
        ? gl->theme_accent
        : (iceberg_nm_color_t){0.208f, 0.518f, 0.894f, 1.0f};
    iceberg_nm_color_t filled_inactive = gl->theme_is_dark
        ? (iceberg_nm_color_t){0.78f, 0.82f, 0.88f, 1.0f}
        : (iceberg_nm_color_t){0.16f, 0.19f, 0.24f, 1.0f};
    iceberg_nm_color_t unfilled = gl->theme_is_dark
        ? (iceberg_nm_color_t){0.22f, 0.25f, 0.31f, 1.0f}
        : (iceberg_nm_color_t){0.84f, 0.86f, 0.90f, 1.0f};

    for (int i = 0; i < 4; ++i) {
        float h = 4.0f + (float)i * 3.0f;
        iceberg_nm_rect_t bar = {x + (float)i * 5.0f, y + (13.0f - h), 3.0f, h};
        bool filled = signal_percent >= thresholds[i];
        iceberg_nm_color_t col = filled ? (active ? accent : filled_inactive) : unfilled;
        iceberg_nm_gl_draw_rounded_rect(gl, bar, 1.0f, col, col, 0.0f);
    }
}

void iceberg_nm_gl_throughput_graph(
    iceberg_nm_gl_ctx_t *gl,
    iceberg_nm_rect_t r,
    const float *rx_samples,
    const float *tx_samples,
    size_t count
) {
    iceberg_nm_color_t bg = gl->theme_is_dark
        ? (iceberg_nm_color_t){0.072f, 0.082f, 0.106f, 1.0f}
        : (iceberg_nm_color_t){0.968f, 0.974f, 0.986f, 1.0f};
    iceberg_nm_color_t border = gl->theme_is_dark
        ? (iceberg_nm_color_t){0.18f, 0.21f, 0.27f, 1.0f}
        : (iceberg_nm_color_t){0.86f, 0.88f, 0.92f, 1.0f};
    iceberg_nm_color_t grid = gl->theme_is_dark
        ? (iceberg_nm_color_t){0.14f, 0.165f, 0.215f, 0.85f}
        : (iceberg_nm_color_t){0.88f, 0.90f, 0.94f, 0.85f};
    iceberg_nm_color_t rx_col = (gl->theme_accent.a > 0.0f)
        ? (iceberg_nm_color_t){gl->theme_accent.r, gl->theme_accent.g, gl->theme_accent.b, 0.90f}
        : (iceberg_nm_color_t){0.21f, 0.52f, 0.89f, 0.90f};
    iceberg_nm_color_t tx_col = (gl->theme_green.a > 0.0f)
        ? (iceberg_nm_color_t){gl->theme_green.r, gl->theme_green.g, gl->theme_green.b, 0.82f}
        : (iceberg_nm_color_t){0.20f, 0.78f, 0.45f, 0.82f};

    iceberg_nm_gl_draw_rounded_rect(gl, r, 8.0f, bg, border, 1.0f);

    /* Subtle horizontal reference gridlines */
    float plot_top = r.y + 28.0f;
    float plot_h = fmaxf(20.0f, r.h - 38.0f);
    for (int g = 1; g <= 3; ++g) {
        float gy = plot_top + plot_h * ((float)g / 4.0f);
        iceberg_nm_gl_draw_rounded_rect(
            gl,
            (iceberg_nm_rect_t){r.x + 10.0f, gy, r.w - 20.0f, 1.0f},
            0.0f, grid, grid, 0.0f
        );
    }

    if (count == 0U || rx_samples == nullptr) {
        return;
    }

    float max_v = 1.0f;
    for (size_t i = 0U; i < count; ++i) {
        if (rx_samples[i] > max_v) max_v = rx_samples[i];
        if (tx_samples != nullptr && tx_samples[i] > max_v) max_v = tx_samples[i];
    }

    /* Live RX / TX readout header inside graph */
    float last_rx = rx_samples[count - 1U];
    float last_tx = (tx_samples != nullptr) ? tx_samples[count - 1U] : 0.0f;
    char legend[128] = {0};
    snprintf(legend, sizeof(legend), "RX: %.2f Mbps   |   TX: %.2f Mbps   |   Peak: %.1f Mbps", last_rx, last_tx, max_v);
    iceberg_nm_gl_draw_text(gl, r.x + 12.0f, r.y + 7.0f, 0.72f, gl->theme_muted, legend);

    float step = (r.w - 20.0f) / (float)count;
    for (size_t i = 0U; i < count; ++i) {
        float rx_h = (rx_samples[i] / max_v) * plot_h;
        iceberg_nm_rect_t bar_rx = {
            r.x + 10.0f + (float)i * step,
            r.y + r.h - 10.0f - fmaxf(2.0f, rx_h),
            fmaxf(2.0f, step * 0.44f),
            fmaxf(2.0f, rx_h),
        };
        iceberg_nm_gl_draw_rounded_rect(gl, bar_rx, 1.5f, rx_col, rx_col, 0.0f);

        if (tx_samples != nullptr) {
            float tx_h = (tx_samples[i] / max_v) * plot_h;
            iceberg_nm_rect_t bar_tx = {
                bar_rx.x + bar_rx.w + 1.0f,
                r.y + r.h - 10.0f - fmaxf(2.0f, tx_h),
                fmaxf(2.0f, step * 0.36f),
                fmaxf(2.0f, tx_h),
            };
            iceberg_nm_gl_draw_rounded_rect(gl, bar_tx, 1.5f, tx_col, tx_col, 0.0f);
        }
    }
}
