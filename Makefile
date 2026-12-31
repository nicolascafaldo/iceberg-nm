# Top-level Makefile delegating to the native C23 Wayland + OpenGL WayNet build
# Allows running `make`, `sudo make`, `sudo make install`, `sudo make uninstall`, and `make clean` from the repo root.

.PHONY: all check-deps install uninstall clean distclean run rpm

all check-deps install uninstall clean distclean run rpm:
	$(MAKE) -C native-c23 $@
