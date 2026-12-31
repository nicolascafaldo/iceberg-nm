import React from 'react';
import type { ThroughputPoint } from '../../types/network';

interface ToggleSwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  ariaLabel: string;
}

export function ToggleSwitch({ checked, onChange, disabled, ariaLabel }: ToggleSwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => !disabled && onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--waynet-accent)] disabled:cursor-not-allowed disabled:opacity-45 ${
        checked
          ? 'bg-[var(--waynet-accent)]'
          : 'bg-[#CFD5DF] dark:bg-[#323846]'
      }`}
    >
      <span
        className={`pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow-sm transition-transform duration-150 ${
          checked ? 'translate-x-[22px]' : 'translate-x-[2px]'
        }`}
      />
    </button>
  );
}

interface SegmentedOption<T extends string> {
  value: T;
  label: string;
}

interface SegmentedControlProps<T extends string> {
  value: T;
  options: SegmentedOption<T>[];
  onChange: (value: T) => void;
  size?: 'sm' | 'md';
}

export function SegmentedControl<T extends string>({
  value,
  options,
  onChange,
  size = 'sm',
}: SegmentedControlProps<T>) {
  return (
    <div className="inline-flex items-center gap-0.5 rounded-lg bg-[#EBEEF3] p-1 dark:bg-[#1E222B]">
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            onClick={() => onChange(opt.value)}
            className={`whitespace-nowrap shrink-0 rounded-md font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-[#3584E4] ${
              size === 'sm' ? 'px-2.5 py-1 text-xs' : 'px-3.5 py-1.5 text-sm'
            } ${
              active
                ? 'bg-white text-[#14171F] shadow-xs dark:bg-[#2C3240] dark:text-[#F4F6FA]'
                : 'text-[#5A6270] hover:text-[#14171F] dark:text-[#9AA3B2] dark:hover:text-[#EEF0F4]'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

interface SettingRowProps {
  title: string;
  description?: string;
  control: React.ReactNode;
}

export function SettingRow({ title, description, control }: SettingRowProps) {
  return (
    <div className="flex flex-col gap-3 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <div className="text-sm font-medium text-[#14171F] dark:text-[#EEF0F4]">{title}</div>
        {description && (
          <p className="mt-0.5 text-xs text-[#616977] dark:text-[#8E97A6]">{description}</p>
        )}
      </div>
      <div className="shrink-0">{control}</div>
    </div>
  );
}

export function SignalBars({ percent, active }: { percent: number; active?: boolean }) {
  const bars = [20, 45, 70, 90];
  return (
    <svg
      width="18"
      height="15"
      viewBox="0 0 18 15"
      fill="none"
      aria-label={`Signal ${percent}%`}
      className="shrink-0"
    >
      {bars.map((threshold, idx) => {
        const filled = percent >= threshold;
        const height = 4 + idx * 3;
        const y = 14 - height;
        const x = 1 + idx * 4.5;
        return (
          <rect
            key={threshold}
            x={x}
            y={y}
            width="3"
            height={height}
            rx="1"
            className={
              filled
                ? active
                  ? 'fill-[#3584E4]'
                  : 'fill-[#2A303D] dark:fill-[#DCE2EC]'
                : 'fill-[#D6DCE6] dark:fill-[#303644]'
            }
          />
        );
      })}
    </svg>
  );
}

export function LiveThroughputChart({ data }: { data: ThroughputPoint[] }) {
  const width = 640;
  const height = 140;
  const padTop = 14;
  const padBottom = 22;
  const plotH = height - padTop - padBottom;

  const maxVal = Math.max(
    50,
    ...data.map((d) => Math.max(d.rxMbps, d.txMbps))
  );
  const ceilMax = Math.ceil(maxVal / 50) * 50;

  const toPoints = (key: 'rxMbps' | 'txMbps') => {
    if (data.length === 0) return '';
    return data
      .map((pt, i) => {
        const x = (i / Math.max(1, data.length - 1)) * width;
        const y = padTop + plotH - (pt[key] / ceilMax) * plotH;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  };

  const rxLine = toPoints('rxMbps');
  const txLine = toPoints('txMbps');
  const rxArea = rxLine ? `0,${padTop + plotH} ${rxLine} ${width},${padTop + plotH}` : '';

  return (
    <div className="w-full">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-36 w-full overflow-visible"
        role="img"
        aria-label="Live network throughput chart"
      >
        {[0, 0.5, 1].map((ratio) => {
          const y = padTop + plotH * ratio;
          const label = Math.round(ceilMax * (1 - ratio));
          return (
            <g key={ratio}>
              <line
                x1="0"
                y1={y}
                x2={width}
                y2={y}
                className="stroke-[#E6E9F0] dark:stroke-[#262B36]"
                strokeWidth="1"
              />
              <text
                x={width - 2}
                y={y - 4}
                textAnchor="end"
                className="fill-[#7A8291] font-mono text-[10px] dark:fill-[#7D8696]"
              >
                {label} Mbps
              </text>
            </g>
          );
        })}

        {rxArea && (
          <polygon
            points={rxArea}
            className="fill-[#3584E4]/10 dark:fill-[#3584E4]/15"
          />
        )}
        {rxLine && (
          <polyline
            fill="none"
            stroke="#3584E4"
            strokeWidth="2"
            strokeLinejoin="round"
            strokeLinecap="round"
            points={rxLine}
          />
        )}
        {txLine && (
          <polyline
            fill="none"
            stroke="#16A34A"
            strokeWidth="1.75"
            strokeDasharray="4 3"
            strokeLinejoin="round"
            strokeLinecap="round"
            points={txLine}
          />
        )}
      </svg>
      <div className="mt-1 flex items-center justify-between text-xs text-[#616977] dark:text-[#8E97A6]">
        <div className="flex items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-0.5 w-3.5 bg-[#3584E4]" />
            Receive (Rx)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-0.5 w-3.5 border-t-2 border-dashed border-[#16A34A]" />
            Transmit (Tx)
          </span>
        </div>
        <span className="font-mono tabular-nums">
          60s window · /sys/class/net telemetry
        </span>
      </div>
    </div>
  );
}
