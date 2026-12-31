import { Check, Copy, Terminal, X } from 'lucide-react';

interface FedoraRecoveryModalProps {
  wgIface: string;
  copiedId: string | null;
  onCopy: (id: string, text: string, label: string) => void;
  onClose: () => void;
}

export function FedoraRecoveryModal({
  wgIface,
  copiedId,
  onCopy,
  onClose,
}: FedoraRecoveryModalProps) {
  const iface = wgIface.trim() || 'wg0';

  const filePaths = [
    {
      id: 'p-bin',
      label: 'WayNet GUI Binary',
      path: '/usr/local/bin/waynet',
      note: 'Pure Wayland + OpenGL binary',
    },
    {
      id: 'p-ctl',
      label: 'Headless Recovery CLI',
      path: '/usr/local/bin/waynet-ctl',
      note: 'Installed by sudo make install',
    },
    {
      id: 'p-wg',
      label: 'WireGuard Interface Config',
      path: `/etc/wireguard/${iface}.conf`,
      note: 'Mode 0600 (wg-quick / wg)',
    },
    {
      id: 'p-peers',
      label: 'WireGuard Peer Exports',
      path: '/etc/waynet/wireguard/peers/',
      note: 'Mode 0600 client .conf files',
    },
    {
      id: 'p-nm',
      label: 'NetworkManager Keyfiles',
      path: `/etc/NetworkManager/system-connections/${iface}.nmconnection`,
      note: 'Managed over systemd sd-bus',
    },
    {
      id: 'p-tor',
      label: 'Tor Drop-in Config',
      path: '/etc/tor/torrc.d/99-waynet.conf',
      note: 'Included from /etc/tor/torrc',
    },
    {
      id: 'p-nft',
      label: 'nftables NAT & Kill-Switch',
      path: '/etc/nftables/waynet-wg-tor.nft',
      note: 'Isolated inet waynet_wg table',
    },
    {
      id: 'p-sysctl',
      label: 'Kernel IP Forwarding',
      path: '/etc/sysctl.d/99-waynet-forwarding.conf',
      note: 'IPv4 & IPv6 forwarding persistence',
    },
  ];

  const recoveryCommands = [
    {
      id: 'c-paths',
      label: 'List every config path & disk status',
      cmd: 'waynet-ctl paths',
    },
    {
      id: 'c-status',
      label: 'Inspect WireGuard, NetworkManager, Tor & nftables',
      cmd: 'sudo waynet-ctl status',
    },
    {
      id: 'c-wgdown',
      label: 'Bring down WireGuard tunnel without GUI',
      cmd: `sudo waynet-ctl wg-down ${iface}`,
    },
    {
      id: 'c-nft',
      label: 'Clear WayNet nftables kill-switch / NAT table',
      cmd: 'sudo waynet-ctl flush-firewall',
    },
    {
      id: 'c-reset',
      label: 'Full emergency restore (stop WG/Tor, flush KS, restart NM)',
      cmd: 'sudo waynet-ctl emergency-restore',
    },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]">
      <div className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-[#DCE0E8] bg-white shadow-xl dark:border-[#2A303D] dark:bg-[#1A1E28]">
        <div className="flex items-start justify-between border-b border-[#EBEEF3] px-6 py-4 dark:border-[#262B36]">
          <div className="flex items-start gap-2.5">
            <Terminal className="mt-0.5 h-5 w-5 shrink-0 text-[var(--waynet-accent)]" />
            <div>
              <h3 className="text-base font-semibold text-[#14171F] dark:text-[#F4F6FA]">
                Fedora 44 / 45 Config Locations & Headless Recovery
              </h3>
              <p className="mt-0.5 text-xs text-[#616977] dark:text-[#8E97A6]">
                Switch to a terminal or TTY (<span className="font-mono">Ctrl+Alt+F3</span>) to inspect configs or reset networking if the GUI is ever unresponsive.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close paths and recovery"
            className="text-[#7A8291] hover:text-[#14171F] dark:hover:text-white"
          >
            <X className="h-4.5 w-4.5" />
          </button>
        </div>

        <div className="space-y-5 overflow-y-auto px-6 py-5">
          <div>
            <div className="text-xs font-semibold text-[#14171F] dark:text-[#F4F6FA]">
              Managed System Paths
            </div>
            <div className="mt-2 divide-y divide-[#EBEEF3] overflow-hidden rounded-lg border border-[#E2E5EC] dark:divide-[#262B36] dark:border-[#2B3140]">
              {filePaths.map((item) => (
                <div
                  key={item.id}
                  className="flex flex-col gap-1.5 bg-[#FAFBFD] px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between dark:bg-[#14171F]"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-[#14171F] dark:text-[#EEF0F4]">
                      {item.label}{' '}
                      <span className="font-normal text-[#616977] dark:text-[#8E97A6]">
                        · {item.note}
                      </span>
                    </div>
                    <div className="mt-0.5 truncate font-mono text-[11px] text-[#3C4351] dark:text-[#CBD2DE]">
                      {item.path}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onCopy(item.id, item.path, item.label)}
                    className="inline-flex shrink-0 items-center gap-1 self-start rounded-md border border-[#D4D9E3] bg-white px-2.5 py-1 text-[11px] font-medium text-[#14171F] hover:bg-[#F3F5F8] sm:self-center dark:border-[#323846] dark:bg-[#222733] dark:text-[#EEF0F4] dark:hover:bg-[#2B3140]"
                  >
                    {copiedId === item.id ? (
                      <Check className="h-3 w-3 text-[#16A34A]" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    Copy
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div>
            <div className="text-xs font-semibold text-[#14171F] dark:text-[#F4F6FA]">
              CLI Recovery Commands (waynet-ctl)
            </div>
            <div className="mt-2 space-y-2">
              {recoveryCommands.map((c) => (
                <div
                  key={c.id}
                  className="flex flex-col gap-2 rounded-lg border border-[#E2E5EC] bg-[#FAFBFD] px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between dark:border-[#2B3140] dark:bg-[#14171F]"
                >
                  <div className="min-w-0">
                    <div className="text-xs text-[#616977] dark:text-[#8E97A6]">{c.label}</div>
                    <code className="mt-0.5 block font-mono text-xs text-[#14171F] dark:text-[#F4F6FA]">
                      {c.cmd}
                    </code>
                  </div>
                  <button
                    type="button"
                    onClick={() => onCopy(c.id, c.cmd, 'recovery command')}
                    className="inline-flex shrink-0 items-center gap-1 self-start rounded-md border border-[#D4D9E3] bg-white px-2.5 py-1 text-[11px] font-medium text-[#14171F] hover:bg-[#F3F5F8] sm:self-center dark:border-[#323846] dark:bg-[#222733] dark:text-[#EEF0F4] dark:hover:bg-[#2B3140]"
                  >
                    {copiedId === c.id ? (
                      <Check className="h-3 w-3 text-[#16A34A]" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    Copy
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
