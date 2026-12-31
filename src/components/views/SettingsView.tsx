import { Monitor, Palette, Sliders } from 'lucide-react';
import type {
  AppearanceSettings,
  PortalSimulationMode,
  ThemeMode,
} from '../../types/network';
import { SegmentedControl, SettingRow, ToggleSwitch } from '../ui/Primitives';

interface SettingsViewProps {
  appearance: AppearanceSettings;
  osPrefersDark: boolean;
  resolvedDark: boolean;
  usingCompositorTheme: boolean;
  activeAccent: string;
  onUpdateAppearance: (patch: Partial<AppearanceSettings>) => void;
}

const ACCENT_PRESETS = [
  { label: 'Fedora Blue', hex: '#3584E4' },
  { label: 'Emerald', hex: '#2EC27E' },
  { label: 'Amber', hex: '#D97706' },
  { label: 'Plum', hex: '#9141AC' },
  { label: 'Crimson', hex: '#E01B24' },
  { label: 'Slate', hex: '#475569' },
];

export function SettingsView({
  appearance,
  osPrefersDark,
  resolvedDark,
  usingCompositorTheme,
  activeAccent,
  onUpdateAppearance,
}: SettingsViewProps) {
  const portalDetectedLabel =
    appearance.portalSimulation === 'portal-none'
      ? 'Not exposed by compositor (using static WayNet fallback)'
      : appearance.portalSimulation === 'portal-dark'
      ? 'org.freedesktop.appearance.color-scheme = 1 (Prefer Dark)'
      : appearance.portalSimulation === 'portal-light'
      ? 'org.freedesktop.appearance.color-scheme = 2 (Prefer Light)'
      : `OS / Compositor detected: ${osPrefersDark ? 'Prefer Dark' : 'Prefer Light'}`;

  return (
    <div className="space-y-6">
      {/* Appearance & Desktop/Compositor Theme */}
      <section className="overflow-hidden rounded-xl border border-[#E2E5EC] bg-white dark:border-[#262B36] dark:bg-[#1A1E28]">
        <div className="flex items-center gap-2.5 border-b border-[#EBEEF3] px-5 py-3.5 dark:border-[#262B36]">
          <Palette className="h-4 w-4 text-[var(--waynet-accent)]" />
          <div>
            <h2 className="text-sm font-semibold text-[#14171F] dark:text-[#F4F6FA]">
              Appearance & Theme
            </h2>
            <p className="text-xs text-[#616977] dark:text-[#8E97A6]">
              Queries the Wayland compositor / XDG Desktop Portal theme before falling back to WayNet&apos;s static palette
            </p>
          </div>
        </div>

        <div className="divide-y divide-[#EBEEF3] dark:divide-[#262B36]">
          <SettingRow
            title="Use Desktop / Compositor Theme When Found"
            description="Reads org.freedesktop.portal.Settings (color-scheme & accent-color) over sd-bus before defaulting to our static color scheme"
            control={
              <ToggleSwitch
                checked={appearance.preferCompositorTheme}
                onChange={(preferCompositorTheme) =>
                  onUpdateAppearance({ preferCompositorTheme })
                }
                ariaLabel="Use Desktop or Compositor Theme"
              />
            }
          />

          <SettingRow
            title="Color Scheme"
            description={
              appearance.mode === 'compositor'
                ? usingCompositorTheme
                  ? `Following compositor theme (${resolvedDark ? 'Dark' : 'Light'})`
                  : 'No compositor theme active · Using static WayNet Light fallback'
                : `Static override: ${appearance.mode === 'dark' ? 'Dark' : 'Light'} mode`
            }
            control={
              <SegmentedControl<ThemeMode>
                value={appearance.mode}
                onChange={(mode) => onUpdateAppearance({ mode })}
                options={[
                  { value: 'compositor', label: 'Compositor' },
                  { value: 'light', label: 'Light' },
                  { value: 'dark', label: 'Dark' },
                ]}
              />
            }
          />

          {/* Active Resolution Summary */}
          <div className="flex flex-col gap-2 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="text-sm font-medium text-[#14171F] dark:text-[#EEF0F4]">
                Active Theme Source
              </div>
              <p className="mt-0.5 font-mono text-xs text-[#616977] dark:text-[#8E97A6]">
                {portalDetectedLabel}
              </p>
            </div>
            <div className="flex items-center gap-2 text-xs font-medium text-[#14171F] dark:text-[#EEF0F4]">
              <span
                className="inline-block h-3 w-3 rounded-full border border-black/15"
                style={{ backgroundColor: activeAccent }}
                aria-hidden="true"
              />
              <span>
                {usingCompositorTheme ? 'Compositor Theme' : 'Static WayNet Scheme'} ·{' '}
                {resolvedDark ? 'Dark' : 'Light'}
              </span>
            </div>
          </div>

          {/* Compositor Portal Probe / Accent Selector */}
          <SettingRow
            title="Compositor Theme Detection Source"
            description="Follow live system media query or test portal dark/light/unavailable fallback behavior"
            control={
              <SegmentedControl<PortalSimulationMode>
                value={appearance.portalSimulation}
                onChange={(portalSimulation) => onUpdateAppearance({ portalSimulation })}
                options={[
                  { value: 'os-detect', label: 'Auto' },
                  { value: 'portal-light', label: 'Portal Light' },
                  { value: 'portal-dark', label: 'Portal Dark' },
                  { value: 'portal-none', label: 'None (Fallback)' },
                ]}
              />
            }
          />

          <div className="px-5 py-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div className="text-sm font-medium text-[#14171F] dark:text-[#EEF0F4]">
                  Compositor Accent Color
                </div>
                <p className="mt-0.5 text-xs text-[#616977] dark:text-[#8E97A6]">
                  Applied when desktop/compositor theme integration is enabled (reverts to #3584E4 static fallback when disabled or portal absent)
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {ACCENT_PRESETS.map((preset) => {
                  const selected = appearance.compositorAccent === preset.hex;
                  return (
                    <button
                      key={preset.hex}
                      type="button"
                      disabled={!appearance.preferCompositorTheme || appearance.portalSimulation === 'portal-none'}
                      onClick={() => onUpdateAppearance({ compositorAccent: preset.hex })}
                      title={preset.label}
                      aria-label={`Select ${preset.label} accent`}
                      className={`h-7 w-7 rounded-full border-2 transition-transform disabled:cursor-not-allowed disabled:opacity-35 ${
                        selected
                          ? 'scale-110 border-[#14171F] dark:border-white'
                          : 'border-transparent hover:scale-105'
                      }`}
                      style={{ backgroundColor: preset.hex }}
                    />
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Wayland XDG-Shell & OpenGL Rendering Preferences */}
      <section className="overflow-hidden rounded-xl border border-[#E2E5EC] bg-white dark:border-[#262B36] dark:bg-[#1A1E28]">
        <div className="flex items-center gap-2.5 border-b border-[#EBEEF3] px-5 py-3.5 dark:border-[#262B36]">
          <Monitor className="h-4 w-4 text-[var(--waynet-accent)]" />
          <div>
            <h3 className="text-sm font-semibold text-[#14171F] dark:text-[#F4F6FA]">
              Wayland XDG-Shell & OpenGL 4.6 Renderer
            </h3>
            <p className="text-xs text-[#616977] dark:text-[#8E97A6]">
              Native compositor surface and EGL presentation settings
            </p>
          </div>
        </div>

        <div className="divide-y divide-[#EBEEF3] dark:divide-[#262B36]">
          <SettingRow
            title="Server-Side Window Decorations (xdg-decoration)"
            description="Request compositor titlebars via zxdg_toplevel_decoration_v1 when supported"
            control={
              <ToggleSwitch
                checked={appearance.serverSideDecorations}
                onChange={(serverSideDecorations) =>
                  onUpdateAppearance({ serverSideDecorations })
                }
                ariaLabel="Server-Side Window Decorations"
              />
            }
          />
          <SettingRow
            title="Vertical Sync (eglSwapInterval)"
            description="Synchronize OpenGL 4.6 frame presentation to Wayland output refresh rate"
            control={
              <ToggleSwitch
                checked={appearance.vsyncEnabled}
                onChange={(vsyncEnabled) => onUpdateAppearance({ vsyncEnabled })}
                ariaLabel="Vertical Sync"
              />
            }
          />
        </div>
      </section>

      {/* Runtime Environment Info */}
      <section className="overflow-hidden rounded-xl border border-[#E2E5EC] bg-white dark:border-[#262B36] dark:bg-[#1A1E28]">
        <div className="flex items-center gap-2.5 border-b border-[#EBEEF3] px-5 py-3.5 dark:border-[#262B36]">
          <Sliders className="h-4 w-4 text-[var(--waynet-accent)]" />
          <h3 className="text-sm font-semibold text-[#14171F] dark:text-[#F4F6FA]">
            Backend Stack Summary
          </h3>
        </div>
        <dl className="divide-y divide-[#EBEEF3] text-xs dark:divide-[#262B36]">
          {[
            ['Windowing Protocol', 'wayland-client · xdg-shell · xdg-decoration-unstable-v1'],
            ['Graphics API', 'wayland-egl · EGL 1.5 · OpenGL 4.6 Core (GLSL 460)'],
            ['Input & Text', 'wl_pointer · wl_keyboard · xkbcommon · FreeType2'],
            ['Network Backend', 'org.freedesktop.NetworkManager via systemd sd-bus'],
            ['Theme Discovery', 'org.freedesktop.portal.Settings (color-scheme & accent-color)'],
          ].map(([label, val]) => (
            <div key={label} className="grid grid-cols-3 gap-4 px-5 py-3">
              <dt className="text-[#616977] dark:text-[#8E97A6]">{label}</dt>
              <dd className="col-span-2 text-right font-mono text-[#14171F] dark:text-[#EEF0F4]">
                {val}
              </dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}
