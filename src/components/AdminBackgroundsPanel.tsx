import React, { useEffect, useRef, useState } from 'react';
import { Image as ImageIcon, Monitor, RotateCcw, Save, Smartphone, Trash2, Upload } from 'lucide-react';
import type { BackgroundSettings, SiteConfig } from '../types/cricket';
import {
  DEFAULT_DESKTOP_BACKGROUND,
  DEFAULT_MOBILE_BACKGROUND,
  validateLogoFile,
} from '../utils/cricketEngine';
import { uploadTournamentImage } from '../lib/mediaUpload';
import {
  resetPwaIconsOnServer,
  syncDocumentIconsAndManifest,
  syncPwaIconsToCloudAndServer,
} from '../utils/pwaIcons';
import { DEFAULT_DCPL_LOGO } from './GlobalDcplLogo';

interface AdminBackgroundsPanelProps {
  backgrounds: BackgroundSettings;
  siteConfig: SiteConfig;
  isOnline: boolean;
  onSaveBackgrounds: (next: BackgroundSettings) => Promise<void>;
  onSaveSiteConfig: (next: SiteConfig) => Promise<void>;
}

export const AdminBackgroundsPanel: React.FC<AdminBackgroundsPanelProps> = ({
  backgrounds,
  siteConfig,
  isOnline,
  onSaveBackgrounds,
  onSaveSiteConfig,
}) => {
  const [bgDraft, setBgDraft] = useState<BackgroundSettings>(backgrounds);
  const [cfgDraft, setCfgDraft] = useState<SiteConfig>(siteConfig);
  const [uploading, setUploading] = useState<'mobile' | 'desktop' | 'logo' | null>(null);
  const [savingBg, setSavingBg] = useState(false);
  const [savingCfg, setSavingCfg] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [logoError, setLogoError] = useState('');
  const [pendingLogoFile, setPendingLogoFile] = useState<File | null>(null);
  const [pendingLogoPreview, setPendingLogoPreview] = useState<string>('');
  const logoInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setBgDraft(backgrounds);
  }, [backgrounds]);

  useEffect(() => {
    setCfgDraft(siteConfig);
  }, [siteConfig]);

  useEffect(() => {
    return () => {
      if (pendingLogoPreview) URL.revokeObjectURL(pendingLogoPreview);
    };
  }, [pendingLogoPreview]);

  const handleSelectLogoFile = (file: File | undefined) => {
    setLogoError('');
    setFeedback('');
    if (!file) return;

    const check = validateLogoFile({ name: file.name, type: file.type, size: file.size });
    if (!check.valid) {
      setLogoError(check.error || 'Invalid website logo file.');
      if (logoInputRef.current) logoInputRef.current.value = '';
      return;
    }

    if (pendingLogoPreview) URL.revokeObjectURL(pendingLogoPreview);
    const previewUrl = URL.createObjectURL(file);
    setPendingLogoFile(file);
    setPendingLogoPreview(previewUrl);
  };

  const handleCancelPendingLogo = () => {
    if (pendingLogoPreview) URL.revokeObjectURL(pendingLogoPreview);
    setPendingLogoFile(null);
    setPendingLogoPreview('');
    setLogoError('');
    if (logoInputRef.current) logoInputRef.current.value = '';
  };

  const handleSaveWebsiteLogo = async () => {
    if (!pendingLogoFile) return;
    if (!isOnline) {
      setLogoError('Connect to the internet to upload and publish the website logo.');
      return;
    }
    setUploading('logo');
    setLogoError('');
    setFeedback('');
    try {
      const res = await uploadTournamentImage(pendingLogoFile, 'branding', 'website_logo');
      await syncPwaIconsToCloudAndServer(pendingLogoFile, res.url);
      const nextCfg: SiteConfig = { ...cfgDraft, logoUrl: res.url };
      await onSaveSiteConfig(nextCfg);
      setCfgDraft(nextCfg);
      syncDocumentIconsAndManifest(res.url, new Date().toISOString());
      handleCancelPendingLogo();
      setFeedback(
        `Website logo uploaded (${res.provider === 'firebase-storage' ? 'Firebase Storage' : 'Authenticated Media Store'}) and synced across all pages, favicon, Apple touch icon, and PWA home-screen icons (192x192, 512x512, maskable).`,
      );
    } catch (err) {
      setLogoError(err instanceof Error ? err.message : 'Logo upload failed.');
    } finally {
      setUploading(null);
    }
  };

  const handleRemoveWebsiteLogo = async () => {
    if (!isOnline) {
      setLogoError('Connect to the internet to remove the website logo.');
      return;
    }
    setSavingCfg(true);
    setLogoError('');
    setFeedback('');
    try {
      await resetPwaIconsOnServer();
      const nextCfg: SiteConfig = { ...cfgDraft, logoUrl: '' };
      await onSaveSiteConfig(nextCfg);
      setCfgDraft(nextCfg);
      syncDocumentIconsAndManifest('', new Date().toISOString());
      handleCancelPendingLogo();
      setFeedback('Website logo removed across all pages and default PWA app icons restored.');
    } catch (err) {
      setLogoError(err instanceof Error ? err.message : 'Failed to remove logo.');
    } finally {
      setSavingCfg(false);
    }
  };

  const handleRestoreDefaultLogo = async () => {
    if (!isOnline) {
      setLogoError('Connect to the internet to restore the default website logo.');
      return;
    }
    setSavingCfg(true);
    setLogoError('');
    setFeedback('');
    try {
      await resetPwaIconsOnServer();
      const nextCfg: SiteConfig = { ...cfgDraft, logoUrl: DEFAULT_DCPL_LOGO };
      await onSaveSiteConfig(nextCfg);
      setCfgDraft(nextCfg);
      syncDocumentIconsAndManifest(DEFAULT_DCPL_LOGO, new Date().toISOString());
      handleCancelPendingLogo();
      setFeedback('Official DCPL logo and PWA icons restored permanently across all pages.');
    } catch (err) {
      setLogoError(err instanceof Error ? err.message : 'Failed to restore default logo.');
    } finally {
      setSavingCfg(false);
    }
  };

  const handleUpload = async (
    file: File | undefined,
    target: 'mobile' | 'desktop',
  ) => {
    if (!file) return;
    if (!isOnline) {
      setFeedback('Cannot upload images while offline. Reconnect to publish media.');
      return;
    }
    setUploading(target);
    setFeedback('');
    try {
      const slug = target === 'mobile' ? 'mobile_bg' : 'desktop_bg';
      const res = await uploadTournamentImage(file, 'backgrounds', slug);
      if (target === 'mobile') {
        setBgDraft((prev) => ({ ...prev, mobileBackgroundUrl: res.url }));
        setFeedback(`Mobile background uploaded (${res.provider}). Tap "Save & Publish Backgrounds" to apply live for all users.`);
      } else {
        setBgDraft((prev) => ({ ...prev, desktopBackgroundUrl: res.url }));
        setFeedback(`Desktop background uploaded (${res.provider}). Tap "Save & Publish Backgrounds" to apply live for all users.`);
      }
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Image upload failed.');
    } finally {
      setUploading(null);
    }
  };

  const handlePublishBackgrounds = async () => {
    if (!isOnline) {
      setFeedback('Server confirmation required. Connect to the internet to publish backgrounds.');
      return;
    }
    setSavingBg(true);
    setFeedback('');
    try {
      await onSaveBackgrounds(bgDraft);
      setFeedback('Responsive Mobile & Desktop backgrounds saved and published to all PWA users.');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Failed to save background settings.');
    } finally {
      setSavingBg(false);
    }
  };

  const handlePublishSiteConfig = async () => {
    if (!isOnline) {
      setFeedback('Connect to the internet to publish site appearance settings.');
      return;
    }
    setSavingCfg(true);
    setFeedback('');
    try {
      await onSaveSiteConfig(cfgDraft);
      setFeedback('Theme, branding, and homepage sections published live.');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Failed to publish appearance settings.');
    } finally {
      setSavingCfg(false);
    }
  };

  const activeLogoPreviewSrc = pendingLogoPreview || cfgDraft.logoUrl;

  return (
    <div className="space-y-6">
      {feedback && (
        <div
          role="status"
          className="rounded-xl bg-amber-500/15 border border-amber-500/35 px-4 py-3 text-sm text-amber-200"
        >
          {feedback}
        </div>
      )}

      {/* FEATURE 7: WEBSITE LOGO MANAGEMENT */}
      <section className="dcpl-surface rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/10 pb-4">
          <div className="flex items-start gap-2.5">
            <ImageIcon className="w-5 h-5 text-amber-400 mt-1 shrink-0" />
            <div>
              <h2 className="font-display text-2xl font-bold text-white">
                Change Website Logo
              </h2>
              <p className="text-xs sm:text-sm text-slate-300 mt-0.5">
                Upload a PNG, JPG, JPEG, or WebP logo (max 2 MB). Preview before saving — updates automatically across Desktop, Mobile, Install Banner, and browser tab icon.
              </p>
            </div>
          </div>
          {pendingLogoFile && (
            <button
              type="button"
              disabled={uploading === 'logo' || !isOnline}
              onClick={handleSaveWebsiteLogo}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-amber-500 text-slate-950 font-semibold text-sm hover:bg-amber-400 disabled:opacity-50 flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
            >
              <Save className="w-4 h-4" />
              {uploading === 'logo' ? 'Uploading Logo...' : 'Save & Publish Logo'}
            </button>
          )}
        </div>

        {logoError && (
          <div
            role="alert"
            className="rounded-xl bg-red-500/15 border border-red-500/35 px-4 py-3 text-xs sm:text-sm text-red-200"
          >
            {logoError}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-[220px_1fr] gap-5 items-center">
          {/* Live Logo Preview Box */}
          <div className="rounded-2xl bg-[#060913] border border-white/15 p-5 flex flex-col items-center justify-center gap-3">
            <div className="w-24 h-24 rounded-2xl bg-[#0D1326] border border-white/15 flex items-center justify-center overflow-hidden p-2">
              {activeLogoPreviewSrc ? (
                <img
                  src={activeLogoPreviewSrc === '/icon.svg' ? DEFAULT_DCPL_LOGO : activeLogoPreviewSrc}
                  alt="Website logo preview"
                  referrerPolicy="no-referrer"
                  onError={(e) => {
                    const img = e.currentTarget;
                    if (!img.dataset.fallback) {
                      img.dataset.fallback = '1';
                      img.src = DEFAULT_DCPL_LOGO;
                    }
                  }}
                  className="w-full h-full object-cover rounded-xl"
                />
              ) : (
                <span className="text-xs text-slate-400 text-center px-2">
                  No logo set
                </span>
              )}
            </div>
            <span className="text-[11px] font-medium text-slate-300 text-center">
              {pendingLogoFile
                ? `Unsaved preview: ${pendingLogoFile.name}`
                : cfgDraft.logoUrl
                  ? 'Current live website logo'
                  : 'Logo removed (text-only header)'}
            </span>
          </div>

          {/* Controls */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <label className="min-h-[44px] px-4 py-2.5 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-200 text-sm font-semibold hover:bg-amber-500/25 transition-colors inline-flex items-center gap-2 cursor-pointer">
                <Upload className="w-4 h-4" />
                {cfgDraft.logoUrl || pendingLogoFile ? 'Replace Website Logo' : 'Upload Website Logo'}
                <input
                  ref={logoInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
                  className="hidden"
                  onChange={(e) => handleSelectLogoFile(e.target.files?.[0])}
                />
              </label>

              {pendingLogoFile && (
                <>
                  <button
                    type="button"
                    disabled={uploading === 'logo' || !isOnline}
                    onClick={handleSaveWebsiteLogo}
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-emerald-500 text-slate-950 font-semibold text-sm hover:bg-emerald-400 disabled:opacity-50 inline-flex items-center gap-2"
                  >
                    <Save className="w-4 h-4" />
                    {uploading === 'logo' ? 'Saving...' : 'Confirm & Save Logo'}
                  </button>
                  <button
                    type="button"
                    onClick={handleCancelPendingLogo}
                    className="min-h-[44px] px-3.5 py-2 rounded-xl bg-white/10 text-slate-200 text-xs font-semibold hover:bg-white/15"
                  >
                    Discard Preview
                  </button>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={savingCfg || uploading === 'logo' || !isOnline}
                onClick={handleRestoreDefaultLogo}
                className="min-h-[40px] px-3 py-1.5 rounded-xl bg-white/10 text-xs font-medium text-white hover:bg-white/15 disabled:opacity-50 flex items-center gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Restore Default DCPL Logo
              </button>
              <button
                type="button"
                disabled={savingCfg || uploading === 'logo' || !isOnline || !cfgDraft.logoUrl}
                onClick={handleRemoveWebsiteLogo}
                className="min-h-[40px] px-3 py-1.5 rounded-xl bg-red-500/15 text-xs font-medium text-red-200 hover:bg-red-500/25 disabled:opacity-50 flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Remove Website Logo
              </button>
            </div>

            <p className="text-[11px] text-slate-400">
              Accepted formats: PNG, JPG, JPEG, WebP · Maximum file size: 2 MB · Stored persistently in Firebase Storage & Firestore (`settings/site_config`).
            </p>
          </div>
        </div>
      </section>

      {/* MANDATORY TWO-SLOT RESPONSIVE BACKGROUND MANAGER */}
      <section className="dcpl-surface rounded-2xl p-5 sm:p-6 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/10 pb-4">
          <div>
            <h2 className="font-display text-2xl font-bold text-white">
              Responsive Background Image Management
            </h2>
            <p className="text-xs sm:text-sm text-slate-300 mt-0.5">
              Mobile and Desktop backgrounds switch automatically via CSS media queries and never cross-substitute unless you explicitly assign the same URL.
            </p>
          </div>
          <button
            type="button"
            disabled={savingBg || !isOnline}
            onClick={handlePublishBackgrounds}
            className="min-h-[44px] px-5 py-2.5 rounded-xl bg-amber-500 text-slate-950 font-semibold text-sm hover:bg-amber-400 disabled:opacity-50 flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
          >
            <Save className="w-4 h-4" />
            {savingBg ? 'Publishing...' : 'Save & Publish Backgrounds'}
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* SLOT 1: MOBILE / ANDROID BACKGROUND */}
          <div className="rounded-2xl bg-white/[0.03] border border-white/10 p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Smartphone className="w-5 h-5 text-amber-400" />
                <div>
                  <h3 className="text-base font-semibold text-white">Mobile / Android Background</h3>
                  <p className="text-xs text-slate-400">Active below 768px (Android phones & portrait screens)</p>
                </div>
              </div>
            </div>

            <div className="flex justify-center bg-[#060913] rounded-xl p-4 border border-white/10">
              <div className="relative w-36 aspect-[9/16] rounded-2xl overflow-hidden border border-white/20 bg-[#070B18]">
                {bgDraft.mobileBackgroundUrl ? (
                  <img
                    src={bgDraft.mobileBackgroundUrl}
                    alt="Mobile background preview"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover object-bottom"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-center p-3 text-xs text-slate-400">
                    Solid dark backdrop (image removed)
                  </div>
                )}
                <div
                  className="absolute inset-0 pointer-events-none"
                  style={{ backgroundColor: `rgba(7, 11, 24, ${bgDraft.overlayOpacity * 0.65})` }}
                />
                <div className="absolute bottom-2 inset-x-2 text-center text-[10px] font-semibold text-white">
                  Android Preview
                </div>
              </div>
            </div>

            <div className="space-y-3">
              <label className="block">
                <span className="sr-only">Upload Mobile Background</span>
                <div className="min-h-[44px] px-4 py-2.5 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-200 text-sm font-semibold hover:bg-amber-500/25 transition-colors flex items-center justify-center gap-2 cursor-pointer">
                  <Upload className="w-4 h-4" />
                  {uploading === 'mobile' ? 'Compressing & Uploading...' : 'Upload Mobile Background'}
                </div>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={(e) => handleUpload(e.target.files?.[0], 'mobile')}
                />
              </label>

              <div>
                <label htmlFor="mobile-bg-url" className="block text-xs text-slate-400 mb-1">
                  Mobile Background URL
                </label>
                <input
                  id="mobile-bg-url"
                  type="text"
                  value={bgDraft.mobileBackgroundUrl}
                  onChange={(e) =>
                    setBgDraft((prev) => ({ ...prev, mobileBackgroundUrl: e.target.value }))
                  }
                  placeholder="/assets/aistudio/background_27e871dd.jpg"
                  className="w-full min-h-[42px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-xs text-white font-mono-num"
                />
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setBgDraft((prev) => ({
                      ...prev,
                      mobileBackgroundUrl: DEFAULT_MOBILE_BACKGROUND,
                    }))
                  }
                  className="min-h-[40px] px-3 py-1.5 rounded-xl bg-white/10 text-xs font-medium text-white hover:bg-white/15 flex items-center gap-1.5"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Restore Default Mobile
                </button>
                <button
                  type="button"
                  onClick={() => setBgDraft((prev) => ({ ...prev, mobileBackgroundUrl: '' }))}
                  className="min-h-[40px] px-3 py-1.5 rounded-xl bg-red-500/15 text-xs font-medium text-red-200 hover:bg-red-500/25 flex items-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Remove Mobile Image
                </button>
              </div>
            </div>
          </div>

          {/* SLOT 2: LAPTOP / DESKTOP BACKGROUND */}
          <div className="rounded-2xl bg-white/[0.03] border border-white/10 p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Monitor className="w-5 h-5 text-amber-400" />
                <div>
                  <h3 className="text-base font-semibold text-white">Laptop / Desktop Background</h3>
                  <p className="text-xs text-slate-400">Active at 768px and wider (laptops & widescreen displays)</p>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-center bg-[#060913] rounded-xl p-4 border border-white/10 min-h-[288px]">
              <div className="relative w-full aspect-[16/9] rounded-xl overflow-hidden border border-white/20 bg-[#070B18]">
                {bgDraft.desktopBackgroundUrl ? (
                  <img
                    src={bgDraft.desktopBackgroundUrl}
                    alt="Desktop background preview"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover object-center"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-center p-3 text-xs text-slate-400">
                    Solid dark backdrop (image removed)
                  </div>
                )}
                <div
                  className="absolute inset-0 pointer-events-none"
                  style={{ backgroundColor: `rgba(7, 11, 24, ${bgDraft.overlayOpacity * 0.65})` }}
                />
                <div className="absolute bottom-2 inset-x-2 text-center text-[11px] font-semibold text-white">
                  Desktop Widescreen Preview
                </div>
              </div>
            </div>

            <div className="space-y-3">
              <label className="block">
                <span className="sr-only">Upload Desktop Background</span>
                <div className="min-h-[44px] px-4 py-2.5 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-200 text-sm font-semibold hover:bg-amber-500/25 transition-colors flex items-center justify-center gap-2 cursor-pointer">
                  <Upload className="w-4 h-4" />
                  {uploading === 'desktop' ? 'Compressing & Uploading...' : 'Upload Desktop Background'}
                </div>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={(e) => handleUpload(e.target.files?.[0], 'desktop')}
                />
              </label>

              <div>
                <label htmlFor="desktop-bg-url" className="block text-xs text-slate-400 mb-1">
                  Desktop Background URL
                </label>
                <input
                  id="desktop-bg-url"
                  type="text"
                  value={bgDraft.desktopBackgroundUrl}
                  onChange={(e) =>
                    setBgDraft((prev) => ({ ...prev, desktopBackgroundUrl: e.target.value }))
                  }
                  placeholder="/assets/aistudio/IMG-20261212-WA0154_4309b9db.jpg"
                  className="w-full min-h-[42px] rounded-xl bg-[#070B18] border border-white/15 px-3 text-xs text-white font-mono-num"
                />
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setBgDraft((prev) => ({
                      ...prev,
                      desktopBackgroundUrl: DEFAULT_DESKTOP_BACKGROUND,
                    }))
                  }
                  className="min-h-[40px] px-3 py-1.5 rounded-xl bg-white/10 text-xs font-medium text-white hover:bg-white/15 flex items-center gap-1.5"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Restore Default Desktop
                </button>
                <button
                  type="button"
                  onClick={() => setBgDraft((prev) => ({ ...prev, desktopBackgroundUrl: '' }))}
                  className="min-h-[40px] px-3 py-1.5 rounded-xl bg-red-500/15 text-xs font-medium text-red-200 hover:bg-red-500/25 flex items-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Remove Desktop Image
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Readability Scrim Control */}
        <div className="pt-2 border-t border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex-1">
            <label htmlFor="scrim-slider" className="text-xs font-semibold text-white block">
              Content Readability Scrim Opacity ({Math.round(bgDraft.overlayOpacity * 100)}%)
            </label>
            <p className="text-xs text-slate-400">
              Adjusts the dark overlay over both backgrounds so match scores and tables stay easy to read.
            </p>
          </div>
          <input
            id="scrim-slider"
            type="range"
            min={0.35}
            max={0.9}
            step={0.02}
            value={bgDraft.overlayOpacity}
            onChange={(e) =>
              setBgDraft((prev) => ({ ...prev, overlayOpacity: Number(e.target.value) }))
            }
            className="w-full sm:w-64 accent-amber-500"
          />
        </div>
      </section>

      {/* SITE BRANDING, THEME & HOMEPAGE SECTIONS */}
      <section className="dcpl-surface rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/10 pb-4">
          <div>
            <h2 className="font-display text-2xl font-bold text-white">
              Branding, Theme & Homepage Layout
            </h2>
            <p className="text-xs text-slate-300">
              Appearance updates sync live to the public PWA without requiring users to reinstall.
            </p>
          </div>
          <button
            type="button"
            disabled={savingCfg || !isOnline}
            onClick={handlePublishSiteConfig}
            className="min-h-[44px] px-5 py-2.5 rounded-xl bg-amber-500 text-slate-950 font-semibold text-sm hover:bg-amber-400 disabled:opacity-50 flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
          >
            <Save className="w-4 h-4" />
            {savingCfg ? 'Saving...' : 'Publish Appearance'}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="cfg-app-name" className="block text-xs text-slate-300 mb-1">
              Display Brand Title
            </label>
            <input
              id="cfg-app-name"
              type="text"
              value={cfgDraft.appName}
              onChange={(e) => setCfgDraft((p) => ({ ...p, appName: e.target.value }))}
              className="w-full min-h-[44px] rounded-xl bg-[#070B18] border border-white/15 px-3.5 text-sm text-white"
            />
          </div>
          <div>
            <label htmlFor="cfg-tagline" className="block text-xs text-slate-300 mb-1">
              Tournament Tagline
            </label>
            <input
              id="cfg-tagline"
              type="text"
              value={cfgDraft.tagline}
              onChange={(e) => setCfgDraft((p) => ({ ...p, tagline: e.target.value }))}
              className="w-full min-h-[44px] rounded-xl bg-[#070B18] border border-white/15 px-3.5 text-sm text-white"
            />
          </div>
          <div>
            <label htmlFor="cfg-install-head" className="block text-xs text-slate-300 mb-1">
              PWA Install Banner Headline
            </label>
            <input
              id="cfg-install-head"
              type="text"
              value={cfgDraft.pwaInstallHeadline}
              onChange={(e) => setCfgDraft((p) => ({ ...p, pwaInstallHeadline: e.target.value }))}
              className="w-full min-h-[44px] rounded-xl bg-[#070B18] border border-white/15 px-3.5 text-sm text-white"
            />
          </div>
          <div>
            <label htmlFor="cfg-accent" className="block text-xs text-slate-300 mb-1">
              Accent Color
            </label>
            <div className="flex items-center gap-2">
              <input
                id="cfg-accent"
                type="color"
                value={cfgDraft.accentColor}
                onChange={(e) => setCfgDraft((p) => ({ ...p, accentColor: e.target.value }))}
                className="h-11 w-14 rounded-lg bg-transparent border border-white/15 cursor-pointer"
              />
              <input
                type="text"
                value={cfgDraft.accentColor}
                onChange={(e) => setCfgDraft((p) => ({ ...p, accentColor: e.target.value }))}
                className="flex-1 min-h-[44px] rounded-xl bg-[#070B18] border border-white/15 px-3.5 text-sm text-white font-mono-num"
              />
            </div>
          </div>
        </div>

        <div>
          <p className="text-xs font-semibold text-slate-300 mb-2.5">Visible Homepage Sections</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
            {(
              [
                ['showFeaturedMatch', 'Featured Match Hero'],
                ['showQuickStats', 'Season Metrics Strip'],
                ['showStandingsPreview', 'Points Table Preview'],
                ['showTopPerformers', 'Team Scores Preview'],
                ['showAnnouncements', 'Latest Announcements'],
              ] as const
            ).map(([key, label]) => (
              <label
                key={key}
                className="flex items-center gap-2.5 p-3 rounded-xl bg-white/[0.03] border border-white/10 cursor-pointer"
              >
                <input
                  type="checkbox"
                  checked={cfgDraft.homepageSections[key]}
                  onChange={(e) =>
                    setCfgDraft((prev) => ({
                      ...prev,
                      homepageSections: {
                        ...prev.homepageSections,
                        [key]: e.target.checked,
                      },
                    }))
                  }
                  className="accent-amber-500 w-4 h-4"
                />
                <span className="text-slate-200">{label}</span>
              </label>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
};
