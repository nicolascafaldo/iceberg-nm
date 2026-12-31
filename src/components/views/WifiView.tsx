import { useState } from 'react';
import {
  Wifi,
  Lock,
  Info,
  RefreshCw,
  Plus,
  Radio,
  AlertTriangle,
  Eye,
  EyeOff,
  Check,
  Smartphone,
  X,
} from 'lucide-react';
import type {
  AskToJoinMode,
  AutoJoinHotspotMode,
  EapMethod,
  GlobalRandomMacMode,
  NetworkState,
  SecurityType,
  WifiNetwork,
} from '../../types/network';
import { SegmentedControl, SettingRow, SignalBars, ToggleSwitch } from '../ui/Primitives';

interface WifiViewProps {
  state: NetworkState;
  onToggleWifi: (enabled: boolean) => void;
  onScan: () => void;
  scanning: boolean;
  onConnect: (id: string, passphrase?: string, autoJoin?: boolean, eapIdentity?: string) => void;
  onDisconnect: (id: string) => void;
  onInspect: (id: string) => void;
  onAddHiddenNetwork: (payload: {
    ssid: string;
    security: SecurityType;
    passphrase: string;
    autoJoin: boolean;
    eapMethod?: EapMethod;
    eapIdentity?: string;
  }) => void;
  onUpdateGlobalPolicies: (patch: {
    askToJoin?: AskToJoinMode;
    autoJoinHotspot?: AutoJoinHotspotMode;
    globalRandomMac?: GlobalRandomMacMode;
  }) => void;
}

export function WifiView({
  state,
  onToggleWifi,
  onScan,
  scanning,
  onConnect,
  onDisconnect,
  onInspect,
  onAddHiddenNetwork,
  onUpdateGlobalPolicies,
}: WifiViewProps) {
  const [connectModalNet, setConnectModalNet] = useState<WifiNetwork | null>(null);
  const [passwordInput, setPasswordInput] = useState('');
  const [eapUserInput, setEapUserInput] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [connectAutoJoin, setConnectAutoJoin] = useState(true);

  const [showHiddenModal, setShowHiddenModal] = useState(false);
  const [hiddenSsid, setHiddenSsid] = useState('');
  const [hiddenSecurity, setHiddenSecurity] = useState<SecurityType>('WPA3-Personal');
  const [hiddenPass, setHiddenPass] = useState('');
  const [hiddenEapMethod, setHiddenEapMethod] = useState<EapMethod>('eap-tls');
  const [hiddenEapId, setHiddenEapId] = useState('');
  const [hiddenAutoJoin, setHiddenAutoJoin] = useState(true);

  const [showWpsModal, setShowWpsModal] = useState(false);
  const [wpsDone, setWpsDone] = useState(false);

  const [portalNet, setPortalNet] = useState<WifiNetwork | null>(null);

  const wifiOn = state.wifiEnabled && !state.airplaneMode;
  const activeNet = wifiOn ? state.wifiNetworks.find((n) => n.connected) : undefined;
  const knownNets = wifiOn
    ? state.wifiNetworks.filter((n) => n.saved && !n.connected)
    : [];
  const otherNets = wifiOn
    ? state.wifiNetworks.filter((n) => !n.saved && !n.connected)
    : [];

  const handleRowClick = (net: WifiNetwork) => {
    if (net.connected) {
      onInspect(net.id);
      return;
    }
    if (net.saved || net.security === 'Open') {
      onConnect(net.id);
      if (net.captivePortal && net.autoLogin) {
        setPortalNet(net);
      }
      return;
    }
    setConnectModalNet(net);
    setPasswordInput('');
    setEapUserInput(net.eapIdentity || '');
    setConnectAutoJoin(true);
    setShowPass(false);
  };

  const submitPasswordConnect = (e: React.FormEvent) => {
    e.preventDefault();
    if (!connectModalNet) return;
    onConnect(connectModalNet.id, passwordInput, connectAutoJoin, eapUserInput || undefined);
    setConnectModalNet(null);
  };

  const submitHiddenConnect = (e: React.FormEvent) => {
    e.preventDefault();
    if (!hiddenSsid.trim()) return;
    onAddHiddenNetwork({
      ssid: hiddenSsid.trim(),
      security: hiddenSecurity,
      passphrase: hiddenPass,
      autoJoin: hiddenAutoJoin,
      eapMethod: hiddenSecurity.includes('Enterprise') ? hiddenEapMethod : undefined,
      eapIdentity: hiddenSecurity.includes('Enterprise') ? hiddenEapId : undefined,
    });
    setHiddenSsid('');
    setHiddenPass('');
    setHiddenEapId('');
    setShowHiddenModal(false);
  };

  const renderNetworkRow = (net: WifiNetwork) => {
    const isWarning = net.security === 'WEP' || net.security === 'Open';
    return (
      <div
        key={net.id}
        className="flex items-center justify-between gap-3 px-5 py-3.5 hover:bg-[#F8F9FB] dark:hover:bg-[#1F2430]"
      >
        <button
          type="button"
          onClick={() => handleRowClick(net)}
          className="flex min-w-0 flex-1 items-center gap-3.5 text-left"
        >
          <div className="flex w-5 shrink-0 justify-center">
            {net.connected ? (
              <Check className="h-4.5 w-4.5 text-[#3584E4]" />
            ) : net.isPersonalHotspot ? (
              <Smartphone className="h-4 w-4 text-[#616977] dark:text-[#8E97A6]" />
            ) : (
              <span className="h-4 w-4" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="truncate text-sm font-medium text-[#14171F] dark:text-[#EEF0F4]">
                {net.ssid}
              </span>
              {net.connected && (
                <span className="text-xs font-semibold text-[#16A34A] dark:text-[#4ADE80] whitespace-nowrap">
                  Connected
                </span>
              )}
              {net.lowDataMode && (
                <span className="text-xs text-[#616977] dark:text-[#8E97A6] whitespace-nowrap">
                  · Low Data
                </span>
              )}
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-[#616977] dark:text-[#8E97A6]">
              <span>{net.security}</span>
              <span aria-hidden="true">·</span>
              <span>{net.band}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">Ch {net.channel}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{net.signalDbm} dBm</span>
              {isWarning && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 font-medium text-[#D97706] dark:text-[#FBBF24]">
                    <AlertTriangle className="h-3 w-3" />
                    {net.security === 'WEP' ? 'Weak Security' : 'Unencrypted'}
                  </span>
                </>
              )}
            </div>
          </div>
        </button>

        <div className="flex shrink-0 items-center gap-3">
          {net.connected && (
            <button
              type="button"
              onClick={() => onDisconnect(net.id)}
              className="hidden rounded-md border border-[#D4D9E3] px-2.5 py-1 text-xs font-medium text-[#3C4351] hover:bg-[#EBEEF3] dark:border-[#323846] dark:text-[#CBD2DE] dark:hover:bg-[#262C38] sm:inline-block whitespace-nowrap"
            >
              Disconnect
            </button>
          )}
          {net.security !== 'Open' && (
            <Lock className="h-3.5 w-3.5 text-[#7A8291] dark:text-[#8E97A6]" aria-label="Secured" />
          )}
          <SignalBars percent={net.signalPercent} active={net.connected} />
          <button
            type="button"
            onClick={() => onInspect(net.id)}
            aria-label={`Inspect ${net.ssid}`}
            className="flex h-8 w-8 items-center justify-center rounded-full text-[#3584E4] hover:bg-[#3584E4]/10"
          >
            <Info className="h-4.5 w-4.5" />
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* Master Wi-Fi Control Bar */}
      <section className="rounded-xl border border-[#E2E5EC] bg-white dark:border-[#262B36] dark:bg-[#1A1E28]">
        <div className="flex flex-col gap-4 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#3584E4]/10 text-[#3584E4]">
              <Wifi className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-[#14171F] dark:text-[#F4F6FA]">
                Wi-Fi · {state.hostInfo.wifiIface}
              </h2>
              <p className="text-xs text-[#616977] dark:text-[#8E97A6]">
                {state.hostInfo.wifiHardware} · {state.hostInfo.wifiDriver}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={!wifiOn || scanning}
              onClick={onScan}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4D9E3] bg-white px-3 py-1.5 text-xs font-medium text-[#14171F] hover:bg-[#F3F5F8] disabled:opacity-45 dark:border-[#323846] dark:bg-[#222733] dark:text-[#EEF0F4] dark:hover:bg-[#2B3140] whitespace-nowrap"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${scanning ? 'animate-spin' : ''}`} />
              {scanning ? 'Scanning...' : 'Scan'}
            </button>
            <button
              type="button"
              disabled={!wifiOn}
              onClick={() => setShowHiddenModal(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4D9E3] bg-white px-3 py-1.5 text-xs font-medium text-[#14171F] hover:bg-[#F3F5F8] disabled:opacity-45 dark:border-[#323846] dark:bg-[#222733] dark:text-[#EEF0F4] dark:hover:bg-[#2B3140] whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              Other Network
            </button>
            <button
              type="button"
              disabled={!wifiOn}
              onClick={() => {
                setWpsDone(false);
                setShowWpsModal(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4D9E3] bg-white px-3 py-1.5 text-xs font-medium text-[#14171F] hover:bg-[#F3F5F8] disabled:opacity-45 dark:border-[#323846] dark:bg-[#222733] dark:text-[#EEF0F4] dark:hover:bg-[#2B3140] whitespace-nowrap"
            >
              <Radio className="h-3.5 w-3.5" />
              WPS
            </button>
            <ToggleSwitch
              checked={wifiOn}
              onChange={onToggleWifi}
              ariaLabel="Master Wi-Fi Toggle"
            />
          </div>
        </div>
      </section>

      {!wifiOn ? (
        <section className="rounded-xl border border-[#E2E5EC] bg-white px-6 py-12 text-center dark:border-[#262B36] dark:bg-[#1A1E28]">
          <Wifi className="mx-auto h-8 w-8 text-[#8E97A6]" />
          <h3 className="mt-3 text-sm font-semibold text-[#14171F] dark:text-[#F4F6FA]">
            {state.airplaneMode ? 'Wi-Fi is disabled by Airplane Mode' : 'Wi-Fi is turned off'}
          </h3>
          <p className="mt-1 text-xs text-[#616977] dark:text-[#8E97A6]">
            Turn on the wireless radio to scan for 2.4 GHz, 5 GHz, and 6 GHz Wi-Fi 7 networks.
          </p>
          <button
            type="button"
            onClick={() => onToggleWifi(true)}
            className="mt-4 rounded-lg bg-[#3584E4] px-4 py-2 text-xs font-medium text-white hover:bg-[#2A72CA]"
          >
            Turn Wi-Fi On
          </button>
        </section>
      ) : (
        <>
          {/* Active Network */}
          {activeNet && (
            <section className="overflow-hidden rounded-xl border border-[#E2E5EC] bg-white dark:border-[#262B36] dark:bg-[#1A1E28]">
              <div className="border-b border-[#EBEEF3] px-5 py-2.5 text-xs font-semibold text-[#616977] dark:border-[#262B36] dark:text-[#8E97A6]">
                Current Network
              </div>
              {renderNetworkRow(activeNet)}
            </section>
          )}

          {/* My Known Networks */}
          {knownNets.length > 0 && (
            <section className="overflow-hidden rounded-xl border border-[#E2E5EC] bg-white dark:border-[#262B36] dark:bg-[#1A1E28]">
              <div className="border-b border-[#EBEEF3] px-5 py-2.5 text-xs font-semibold text-[#616977] dark:border-[#262B36] dark:text-[#8E97A6]">
                My Networks
              </div>
              <div className="divide-y divide-[#EBEEF3] dark:divide-[#262B36]">
                {knownNets.map(renderNetworkRow)}
              </div>
            </section>
          )}

          {/* Other Nearby Networks */}
          <section className="overflow-hidden rounded-xl border border-[#E2E5EC] bg-white dark:border-[#262B36] dark:bg-[#1A1E28]">
            <div className="flex items-center justify-between border-b border-[#EBEEF3] px-5 py-2.5 text-xs font-semibold text-[#616977] dark:border-[#262B36] dark:text-[#8E97A6]">
              <span>Other Networks</span>
              <span className="font-mono font-normal tabular-nums">
                {otherNets.length} detected
              </span>
            </div>
            <div className="divide-y divide-[#EBEEF3] dark:divide-[#262B36]">
              {otherNets.length === 0 ? (
                <div className="px-5 py-6 text-center text-xs text-[#7A8291]">
                  No unsaved networks nearby. Click Scan to refresh beacons.
                </div>
              ) : (
                otherNets.map(renderNetworkRow)
              )}
            </div>
          </section>
        </>
      )}

      {/* Global iOS + Windows Wi-Fi Policies */}
      <section className="overflow-hidden rounded-xl border border-[#E2E5EC] bg-white dark:border-[#262B36] dark:bg-[#1A1E28]">
        <div className="border-b border-[#EBEEF3] px-5 py-3 dark:border-[#262B36]">
          <h3 className="text-sm font-semibold text-[#14171F] dark:text-[#F4F6FA]">
            Global Wireless Policies
          </h3>
        </div>
        <div className="divide-y divide-[#EBEEF3] dark:divide-[#262B36]">
          <SettingRow
            title="Ask to Join Networks"
            description="Known networks join automatically. Choose behavior when none are available (iOS parity)"
            control={
              <SegmentedControl<AskToJoinMode>
                value={state.askToJoin}
                onChange={(askToJoin) => onUpdateGlobalPolicies({ askToJoin })}
                options={[
                  { value: 'off', label: 'Off' },
                  { value: 'notify', label: 'Notify' },
                  { value: 'ask', label: 'Ask' },
                ]}
              />
            }
          />
          <SettingRow
            title="Auto-Join Hotspot"
            description="Automatically discover and connect to personal hotspots when Wi-Fi is unavailable"
            control={
              <SegmentedControl<AutoJoinHotspotMode>
                value={state.autoJoinHotspot}
                onChange={(autoJoinHotspot) => onUpdateGlobalPolicies({ autoJoinHotspot })}
                options={[
                  { value: 'never', label: 'Never' },
                  { value: 'ask', label: 'Ask to Join' },
                  { value: 'automatic', label: 'Automatic' },
                ]}
              />
            }
          />
          <SettingRow
            title="Random Hardware Addresses (Default)"
            description="Default MAC randomization policy for newly joined networks (Windows + libnm)"
            control={
              <SegmentedControl<GlobalRandomMacMode>
                value={state.globalRandomMac}
                onChange={(globalRandomMac) => onUpdateGlobalPolicies({ globalRandomMac })}
                options={[
                  { value: 'off', label: 'Off' },
                  { value: 'on', label: 'On (Fixed)' },
                  { value: 'daily', label: 'Change Daily' },
                ]}
              />
            }
          />
        </div>
      </section>

      {/* Connect to Secured Network Modal */}
      {connectModalNet && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]">
          <form
            onSubmit={submitPasswordConnect}
            className="w-full max-w-md rounded-xl border border-[#DCE0E8] bg-white p-6 shadow-xl dark:border-[#2A303D] dark:bg-[#1A1E28]"
          >
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-base font-semibold text-[#14171F] dark:text-[#F4F6FA]">
                  Connect to {connectModalNet.ssid}
                </h3>
                <p className="mt-0.5 text-xs text-[#616977] dark:text-[#8E97A6]">
                  {connectModalNet.security} · {connectModalNet.band}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setConnectModalNet(null)}
                className="text-[#7A8291] hover:text-[#14171F] dark:hover:text-white"
              >
                <X className="h-4.5 w-4.5" />
              </button>
            </div>

            <div className="mt-4 space-y-3">
              {connectModalNet.security.includes('Enterprise') && (
                <div>
                  <label className="block text-xs font-medium text-[#5A6270] dark:text-[#9AA3B2]">
                    802.1X Username / Identity
                  </label>
                  <input
                    type="text"
                    required
                    value={eapUserInput}
                    onChange={(e) => setEapUserInput(e.target.value)}
                    placeholder="user@company.org"
                    className="mt-1 w-full rounded-lg border border-[#D4D9E3] bg-white px-3 py-2 text-sm text-[#14171F] dark:border-[#323846] dark:bg-[#14171F] dark:text-[#EEF0F4]"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-[#5A6270] dark:text-[#9AA3B2]">
                  Network Security Key
                </label>
                <div className="relative mt-1">
                  <input
                    type={showPass ? 'text' : 'password'}
                    required
                    minLength={connectModalNet.security === 'WEP' ? 5 : 8}
                    value={passwordInput}
                    onChange={(e) => setPasswordInput(e.target.value)}
                    placeholder="Enter passphrase"
                    className="w-full rounded-lg border border-[#D4D9E3] bg-white py-2 pr-10 pl-3 font-mono text-sm text-[#14171F] dark:border-[#323846] dark:bg-[#14171F] dark:text-[#EEF0F4]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPass((s) => !s)}
                    className="absolute top-1/2 right-2.5 -translate-y-1/2 text-[#616977] hover:text-[#14171F] dark:text-[#8E97A6]"
                    aria-label={showPass ? 'Hide password' : 'Show password'}
                  >
                    {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <label className="flex items-center gap-2 pt-1 text-xs text-[#3C4351] dark:text-[#CBD2DE]">
                <input
                  type="checkbox"
                  checked={connectAutoJoin}
                  onChange={(e) => setConnectAutoJoin(e.target.checked)}
                  className="h-4 w-4 rounded accent-[#3584E4]"
                />
                Connect automatically (Auto-Join)
              </label>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConnectModalNet(null)}
                className="rounded-lg border border-[#D4D9E3] px-4 py-2 text-xs font-medium text-[#14171F] hover:bg-[#F3F5F8] dark:border-[#323846] dark:text-[#EEF0F4] dark:hover:bg-[#262C38]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-[#3584E4] px-4 py-2 text-xs font-medium text-white hover:bg-[#2A72CA]"
              >
                Connect
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Join Hidden / Other Network Modal */}
      {showHiddenModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]">
          <form
            onSubmit={submitHiddenConnect}
            className="w-full max-w-md rounded-xl border border-[#DCE0E8] bg-white p-6 shadow-xl dark:border-[#2A303D] dark:bg-[#1A1E28]"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-[#14171F] dark:text-[#F4F6FA]">
                Join Hidden / Other Network
              </h3>
              <button
                type="button"
                onClick={() => setShowHiddenModal(false)}
                className="text-[#7A8291] hover:text-[#14171F] dark:hover:text-white"
              >
                <X className="h-4.5 w-4.5" />
              </button>
            </div>

            <div className="mt-4 space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-[#5A6270] dark:text-[#9AA3B2]">
                  Network Name (SSID)
                </label>
                <input
                  type="text"
                  required
                  value={hiddenSsid}
                  onChange={(e) => setHiddenSsid(e.target.value)}
                  placeholder="Enter exact SSID"
                  className="mt-1 w-full rounded-lg border border-[#D4D9E3] bg-white px-3 py-2 text-sm text-[#14171F] dark:border-[#323846] dark:bg-[#14171F] dark:text-[#EEF0F4]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#5A6270] dark:text-[#9AA3B2]">
                  Security
                </label>
                <select
                  value={hiddenSecurity}
                  onChange={(e) => setHiddenSecurity(e.target.value as SecurityType)}
                  className="mt-1 w-full rounded-lg border border-[#D4D9E3] bg-white px-3 py-2 text-sm text-[#14171F] dark:border-[#323846] dark:bg-[#14171F] dark:text-[#EEF0F4]"
                >
                  <option value="Open">None (Open)</option>
                  <option value="WEP">WEP (Legacy)</option>
                  <option value="WPA2-Personal">WPA2-Personal (AES)</option>
                  <option value="WPA3-Personal">WPA3-Personal (SAE)</option>
                  <option value="WPA2-Enterprise">WPA2-Enterprise (802.1X)</option>
                  <option value="WPA3-Enterprise">WPA3-Enterprise 192-bit</option>
                </select>
              </div>

              {hiddenSecurity.includes('Enterprise') && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-[#5A6270] dark:text-[#9AA3B2]">
                      EAP Method
                    </label>
                    <select
                      value={hiddenEapMethod}
                      onChange={(e) => setHiddenEapMethod(e.target.value as EapMethod)}
                      className="mt-1 w-full rounded-lg border border-[#D4D9E3] bg-white px-2.5 py-2 text-xs text-[#14171F] dark:border-[#323846] dark:bg-[#14171F] dark:text-[#EEF0F4]"
                    >
                      <option value="eap-tls">EAP-TLS</option>
                      <option value="peap">PEAP</option>
                      <option value="ttls">EAP-TTLS</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#5A6270] dark:text-[#9AA3B2]">
                      Identity
                    </label>
                    <input
                      type="text"
                      required
                      value={hiddenEapId}
                      onChange={(e) => setHiddenEapId(e.target.value)}
                      placeholder="user@corp.org"
                      className="mt-1 w-full rounded-lg border border-[#D4D9E3] bg-white px-2.5 py-2 text-xs text-[#14171F] dark:border-[#323846] dark:bg-[#14171F] dark:text-[#EEF0F4]"
                    />
                  </div>
                </div>
              )}

              {hiddenSecurity !== 'Open' && (
                <div>
                  <label className="block text-xs font-medium text-[#5A6270] dark:text-[#9AA3B2]">
                    Password
                  </label>
                  <input
                    type="password"
                    required
                    value={hiddenPass}
                    onChange={(e) => setHiddenPass(e.target.value)}
                    placeholder="Enter security key"
                    className="mt-1 w-full rounded-lg border border-[#D4D9E3] bg-white px-3 py-2 font-mono text-sm text-[#14171F] dark:border-[#323846] dark:bg-[#14171F] dark:text-[#EEF0F4]"
                  />
                </div>
              )}

              <label className="flex items-center gap-2 text-xs text-[#3C4351] dark:text-[#CBD2DE]">
                <input
                  type="checkbox"
                  checked={hiddenAutoJoin}
                  onChange={(e) => setHiddenAutoJoin(e.target.checked)}
                  className="h-4 w-4 rounded accent-[#3584E4]"
                />
                Connect automatically even if network is not broadcasting SSID
              </label>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowHiddenModal(false)}
                className="rounded-lg border border-[#D4D9E3] px-4 py-2 text-xs font-medium text-[#14171F] hover:bg-[#F3F5F8] dark:border-[#323846] dark:text-[#EEF0F4]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-[#3584E4] px-4 py-2 text-xs font-medium text-white hover:bg-[#2A72CA]"
              >
                Join Network
              </button>
            </div>
          </form>
        </div>
      )}

      {/* WPS Push-Button Modal */}
      {showWpsModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]">
          <div className="w-full max-w-sm rounded-xl border border-[#DCE0E8] bg-white p-6 shadow-xl dark:border-[#2A303D] dark:bg-[#1A1E28]">
            <h3 className="text-base font-semibold text-[#14171F] dark:text-[#F4F6FA]">
              WPS Push-Button Pairing
            </h3>
            <p className="mt-1.5 text-xs text-[#616977] dark:text-[#8E97A6]">
              {wpsDone
                ? 'WPS negotiation succeeded via wpa_supplicant. Profile saved to NetworkManager.'
                : 'Press the physical WPS button on your router within 120 seconds to pair automatically.'}
            </p>
            <div className="mt-5 flex justify-end gap-2">
              {!wpsDone && (
                <button
                  type="button"
                  onClick={() => {
                    onAddHiddenNetwork({
                      ssid: 'Router_WPS_5G',
                      security: 'WPA2-Personal',
                      passphrase: 'wps-negotiated-key',
                      autoJoin: true,
                    });
                    setWpsDone(true);
                  }}
                  className="rounded-lg bg-[#3584E4] px-4 py-2 text-xs font-medium text-white hover:bg-[#2A72CA]"
                >
                  Simulate Router Press
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowWpsModal(false)}
                className="rounded-lg border border-[#D4D9E3] px-4 py-2 text-xs font-medium text-[#14171F] hover:bg-[#F3F5F8] dark:border-[#323846] dark:text-[#EEF0F4]"
              >
                {wpsDone ? 'Done' : 'Cancel'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Captive Portal Sheet (iOS Auto-Login Parity) */}
      {portalNet && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]">
          <div className="w-full max-w-md rounded-xl border border-[#DCE0E8] bg-white p-6 shadow-xl dark:border-[#2A303D] dark:bg-[#1A1E28]">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-[#14171F] dark:text-[#F4F6FA]">
                Captive Portal · {portalNet.ssid}
              </h3>
              <button
                type="button"
                onClick={() => setPortalNet(null)}
                className="text-[#7A8291] hover:text-[#14171F] dark:hover:text-white"
              >
                <X className="h-4.5 w-4.5" />
              </button>
            </div>
            <p className="mt-2 text-xs text-[#616977] dark:text-[#8E97A6]">
              NetworkManager connectivity check detected a captive portal redirect on{' '}
              <span className="font-mono">http://fedoraproject.org/static/hotspot.txt</span>. Accept
              the guest network terms to enable internet routing.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPortalNet(null)}
                className="rounded-lg border border-[#D4D9E3] px-4 py-2 text-xs font-medium text-[#14171F] hover:bg-[#F3F5F8] dark:border-[#323846] dark:text-[#EEF0F4]"
              >
                Dismiss
              </button>
              <button
                type="button"
                onClick={() => setPortalNet(null)}
                className="rounded-lg bg-[#3584E4] px-4 py-2 text-xs font-medium text-white hover:bg-[#2A72CA]"
              >
                Accept & Sign In
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
