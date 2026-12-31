project(
  'iceberg-nm',
  'c',
  version: '1.0.0',
  license: 'MIT',
  meson_version: '>= 1.5.0',
  default_options: [
    'c_std=c23',
    'warning_level=3',
    'werror=false',
    'optimization=2',
    'b_lto=true',
    'b_pie=true',
  ],
)

cc = meson.get_compiler('c')

# Enforce ISO/IEC 9899:2024 (C23) support on Fedora 44/45 (GCC 15+ / Clang 20+)
if not cc.has_argument('-std=c23')
  error('A C23-compliant compiler (GCC 15+ or Clang 20+) is required.')
endif

add_project_arguments(
  '-std=c23',
  '-D_GNU_SOURCE',
  '-DGL_GLEXT_PROTOTYPES',
  '-DICEBERG_NM_MIN_KERNEL_MAJOR=6',
  '-DICEBERG_NM_MIN_KERNEL_MINOR=14',
  '-DICEBERG_NM_MIN_KERNEL_PATCH=0',
  language: 'c',
)

# Zero GTK, zero Qt, zero MATE, zero GLib: pure Wayland + XDG + EGL/OpenGL + sd-bus
dep_wl_client    = dependency('wayland-client', version: '>= 1.23')
dep_wl_egl       = dependency('wayland-egl', version: '>= 18.0')
dep_wl_protocols = dependency('wayland-protocols', version: '>= 1.38')
dep_egl          = dependency('egl')
dep_gl           = dependency('gl')
dep_xkb          = dependency('xkbcommon', version: '>= 1.7')
dep_freetype     = dependency('freetype2')
dep_sdbus        = dependency('libsystemd', version: '>= 256')
dep_qrencode     = dependency('libqrencode', version: '>= 4.1')
dep_m            = cc.find_library('m', required: false)

wl_scanner = find_program('wayland-scanner')
wl_proto_dir = dep_wl_protocols.get_variable('pkgdatadir')

# Generate XDG-Shell & XDG-Decoration Wayland protocol bindings
xdg_shell_xml = wl_proto_dir / 'stable/xdg-shell/xdg-shell.xml'
xdg_shell_h = custom_target(
  'xdg-shell-client-protocol.h',
  input: xdg_shell_xml,
  output: 'xdg-shell-client-protocol.h',
  command: [wl_scanner, 'client-header', '@INPUT@', '@OUTPUT@'],
)
xdg_shell_c = custom_target(
  'xdg-shell-protocol.c',
  input: xdg_shell_xml,
  output: 'xdg-shell-protocol.c',
  command: [wl_scanner, 'private-code', '@INPUT@', '@OUTPUT@'],
)

xdg_deco_xml = wl_proto_dir / 'unstable/xdg-decoration/xdg-decoration-unstable-v1.xml'
xdg_deco_h = custom_target(
  'xdg-decoration-client-protocol.h',
  input: xdg_deco_xml,
  output: 'xdg-decoration-client-protocol.h',
  command: [wl_scanner, 'client-header', '@INPUT@', '@OUTPUT@'],
)
xdg_deco_c = custom_target(
  'xdg-decoration-protocol.c',
  input: xdg_deco_xml,
  output: 'xdg-decoration-protocol.c',
  command: [wl_scanner, 'private-code', '@INPUT@', '@OUTPUT@'],
)

inc_dirs = include_directories('include')

iceberg_nm_sources = files(
  'src/main.c',
  'src/wayland_xdg.c',
  'src/gl_renderer.c',
  'src/nm_sdbus.c',
  'src/theme_portal.c',
  'src/wg_wrapper.c',
  'src/tor_wrapper.c',
  'src/qr_wifi.c',
  'src/ui_app.c',
)

executable(
  'iceberg-nm',
  [iceberg_nm_sources, xdg_shell_h, xdg_shell_c, xdg_deco_h, xdg_deco_c],
  include_directories: inc_dirs,
  dependencies: [
    dep_wl_client,
    dep_wl_egl,
    dep_egl,
    dep_gl,
    dep_xkb,
    dep_freetype,
    dep_sdbus,
    dep_qrencode,
    dep_m,
  ],
  install: true,
)

install_data(
  'scripts/iceberg-nm-ctl',
  install_dir: get_option('bindir'),
  install_mode: 'rwxr-xr-x',
)

install_data(
  'packaging/org.fedora.iceberg-nm.desktop',
  install_dir: get_option('datadir') / 'applications',
)
