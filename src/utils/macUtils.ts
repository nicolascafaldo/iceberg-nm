import type { SecurityType } from '../types/network';

/**
 * Generates a valid locally-administered unicast MAC address
 * (matches IEEE 802 / iOS Private Wi-Fi Address / NetworkManager random MAC:
 * first octet ends in 2, 6, A, or E).
 */
export function generateLocallyAdministeredMac(seed?: string): string {
  const localNibbles = ['2', '6', 'A', 'E'];
  const hex = '0123456789ABCDEF';
  let hash = 2166136261;

  if (seed) {
    for (let i = 0; i < seed.length; i++) {
      hash ^= seed.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
  } else {
    hash = Math.floor(Math.random() * 0xffffffff);
  }

  const nextByte = () => {
    hash ^= hash << 13;
    hash ^= hash >>> 17;
    hash ^= hash << 5;
    return Math.abs(hash) & 0xff;
  };

  const b0High = hex[nextByte() % 16];
  const b0Low = localNibbles[nextByte() % 4];
  const bytes = [`${b0High}${b0Low}`];

  for (let i = 1; i < 6; i++) {
    bytes.push(nextByte().toString(16).toUpperCase().padStart(2, '0'));
  }
  return bytes.join(':');
}

function escapeWifiQrField(input: string): string {
  return input.replace(/([\\;,:"])/g, '\\$1');
}

export function buildWifiQrPayload(
  ssid: string,
  passphrase: string,
  security: SecurityType,
  hidden: boolean
): string {
  const auth = security === 'Open' ? 'nopass' : security === 'WEP' ? 'WEP' : 'WPA';
  const s = escapeWifiQrField(ssid);
  const p = security === 'Open' ? '' : escapeWifiQrField(passphrase);
  return `WIFI:T:${auth};S:${s};P:${p};H:${hidden ? 'true' : 'false'};;`;
}

export function formatBytesFromMb(mb: number): string {
  if (mb >= 1024) {
    return `${(mb / 1024).toFixed(2)} GB`;
  }
  return `${mb.toFixed(0)} MB`;
}

export function formatLeaseDuration(seconds: number): string {
  if (seconds <= 0) return 'Static / No lease';
  const hours = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  return `${hours}h ${mins}m remaining`;
}

export function isValidIpv4(ip: string): boolean {
  const parts = ip.trim().split('.');
  if (parts.length !== 4) return false;
  return parts.every((p) => {
    if (!/^\d{1,3}$/.test(p)) return false;
    const n = Number(p);
    return n >= 0 && n <= 255;
  });
}

export function isValidMac(mac: string): boolean {
  return /^([0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}$/.test(mac.trim());
}

export function generatePassphrase(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789!@#$%';
  let out = '';
  for (let i = 0; i < 14; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}
