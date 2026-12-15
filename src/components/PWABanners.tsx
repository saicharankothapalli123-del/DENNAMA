import React, { useState } from 'react';
import { Download, RefreshCw, WifiOff, CheckCircle2, X } from 'lucide-react';
import type { SiteConfig } from '../types/cricket';
import { GlobalDcplLogo } from './GlobalDcplLogo';

interface InstallGuideModalProps {
  open: boolean;
  isIOS: boolean;
  logoUrl?: string;
  onClose: () => void;
}

export const InstallGuideModal: React.FC<InstallGuideModalProps> = ({ open, isIOS, logoUrl, onClose }) => {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Install DCPL App Instructions"
    >
      <div className="w-full max-w-md dcpl-surface-solid rounded-2xl p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <GlobalDcplLogo
              logoUrl={logoUrl}
              alt="DCPL Logo"
              className="w-9 h-9 rounded-xl overflow-hidden bg-[#070B18] border border-sky-400/35 shrink-0"
            />
            <h2 className="font-display text-2xl font-bold text-white">Install DCPL App</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close install instructions"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-slate-400 hover:text-white hover:bg-white/5"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {isIOS ? (
          <ol className="space-y-3 text-sm text-slate-200 list-decimal list-inside leading-relaxed">
            <li>Tap the <strong>Share</strong> icon in your Safari bottom toolbar.</li>
            <li>Scroll down and choose <strong>Add to Home Screen</strong>.</li>
            <li>Tap <strong>Add</strong> to launch DCPL in full-screen app mode.</li>
          </ol>
        ) : (
          <ol className="space-y-3 text-sm text-slate-200 list-decimal list-inside leading-relaxed">
            <li>Open the browser menu (<strong>⋮</strong> in Chrome or Edge on Android / Desktop).</li>
            <li>Select <strong>Install app</strong> or <strong>Add to Home screen</strong>.</li>
            <li>Confirm installation to add the DCPL icon and unlock standalone mode & offline scorecards.</li>
          </ol>
        )}

        <button
          type="button"
          onClick={onClose}
          className="w-full min-h-[44px] rounded-xl bg-amber-500 text-slate-950 font-semibold text-sm hover:bg-amber-400 transition-colors"
        >
          Got it
        </button>
      </div>
    </div>
  );
};

interface PWAUpdateToastProps {
  needRefresh: boolean;
  onUpdate: () => void;
  onDismiss: () => void;
}

export const PWAUpdateToast: React.FC<PWAUpdateToastProps> = ({
  needRefresh,
  onUpdate,
  onDismiss,
}) => {
  if (!needRefresh) return null;
  return (
    <div
      role="status"
      className="fixed top-16 right-4 left-4 sm:left-auto sm:w-96 z-50 dcpl-surface-solid rounded-xl p-4 shadow-2xl border border-amber-500/40 flex items-center justify-between gap-3"
    >
      <div className="min-w-0">
        <p className="text-sm font-semibold text-white">DCPL update ready</p>
        <p className="text-xs text-slate-300 mt-0.5">
          Refresh safely to activate the latest version without losing your session.
        </p>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={onUpdate}
          className="min-h-[40px] px-3.5 py-2 rounded-lg bg-amber-500 text-slate-950 text-xs font-semibold hover:bg-amber-400 transition-colors flex items-center gap-1.5 whitespace-nowrap"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Update Now
        </button>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss update notice"
          className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-400 hover:text-white"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};

interface OfflineBarProps {
  isOnline: boolean;
  syncState: 'synced' | 'offline' | 'reconnecting';
  lastSyncedAt: string;
}

export const OfflineStatusBanner: React.FC<OfflineBarProps> = ({
  isOnline,
  syncState,
  lastSyncedAt,
}) => {
  if (isOnline && syncState === 'synced') return null;
  const formatted = new Date(lastSyncedAt).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });

  return (
    <div
      role="status"
      className={`w-full px-4 py-2 text-xs font-medium flex items-center justify-center gap-2 ${
        !isOnline
          ? 'bg-amber-500/20 border-b border-amber-500/40 text-amber-200'
          : 'bg-emerald-500/20 border-b border-emerald-500/40 text-emerald-200'
      }`}
    >
      {!isOnline ? (
        <>
          <WifiOff className="w-3.5 h-3.5 shrink-0" />
          <span>
            Offline Mode · Showing cached tournament data (last updated {formatted}). Scores are not live until reconnected.
          </span>
        </>
      ) : (
        <>
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          <span>Back online · Refreshing latest DCPL tournament data...</span>
        </>
      )}
    </div>
  );
};

interface InlineInstallCardProps {
  siteConfig: SiteConfig;
  isInstallable: boolean;
  isInstalled: boolean;
  isInstalling?: boolean;
  isIOS: boolean;
  bannerDismissed: boolean;
  onInstall: () => Promise<'accepted' | 'dismissed' | 'unavailable'>;
  onDismiss: () => void;
}

export const InlineInstallBanner: React.FC<InlineInstallCardProps> = ({
  siteConfig,
  isInstallable,
  isInstalled,
  isInstalling = false,
  isIOS,
  bannerDismissed,
  onInstall,
  onDismiss,
}) => {
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled || bannerDismissed) return null;

  const handleClick = async () => {
    if (isInstalling) return;
    if (isInstallable) {
      await onInstall();
    } else {
      setShowGuide(true);
    }
  };

  return (
    <>
      <section
        aria-label="Install DCPL App"
        className="dcpl-surface rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
      >
        <div className="flex items-start sm:items-center gap-3.5 min-w-0">
          <GlobalDcplLogo
            logoUrl={siteConfig.logoUrl}
            alt={`${siteConfig.appName || 'DCPL'} Logo`}
            className="w-12 h-12 rounded-xl overflow-hidden border border-sky-400/35 bg-[#070B18] shrink-0"
          />
          <div className="min-w-0">
            <h2 className="font-display text-xl font-bold text-white leading-tight">
              {siteConfig.pwaInstallHeadline || 'Install DCPL App'}
            </h2>
            <p className="text-xs sm:text-sm text-slate-300 mt-0.5 leading-snug">
              {siteConfig.pwaInstallNote}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={isInstalling}
            onClick={handleClick}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-amber-500 text-slate-950 font-semibold text-sm hover:bg-amber-400 disabled:opacity-70 transition-colors flex items-center gap-2 whitespace-nowrap"
          >
            {isInstalling ? (
              <RefreshCw className="w-4 h-4 animate-spin" />
            ) : (
              <Download className="w-4 h-4" />
            )}
            {isInstalling ? 'Installing...' : 'Install DCPL App'}
          </button>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss install banner"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-white hover:bg-white/5"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </section>
      <InstallGuideModal
        open={showGuide}
        isIOS={isIOS}
        logoUrl={siteConfig.logoUrl}
        onClose={() => setShowGuide(false)}
      />
    </>
  );
};
