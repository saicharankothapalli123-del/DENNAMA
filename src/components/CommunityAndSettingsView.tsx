import React, { useEffect, useState } from 'react';
import {
  Bell,
  BellOff,
  BookOpen,
  CheckCircle2,
  Download,
  LogOut,
  Megaphone,
  RefreshCw,
  Shield,
  Smartphone,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type {
  Announcement,
  AppView,
  NotificationItem,
  RulesSection,
  SiteConfig,
  UserProfile,
} from '../types/cricket';
import { InstallGuideModal } from './PWABanners';

interface CommunityAndSettingsViewProps {
  mode: 'community' | 'settings';
  initialTab?: 'announcements' | 'notifications' | 'rules';
  announcements: Announcement[];
  notifications: NotificationItem[];
  rulesSections: RulesSection[];
  siteConfig: SiteConfig;
  userProfile: UserProfile | null;
  isAdmin: boolean;
  isOnline: boolean;
  lastSyncedAt: string;
  onNavigate: (view: AppView, matchId?: string) => void;
  onOpenAuth: (tab?: 'user' | 'admin') => void;
  onSignOut: () => void;
  pwaInstall: {
    isInstallable: boolean;
    isInstalled: boolean;
    isIOS: boolean;
    install: () => Promise<'accepted' | 'dismissed' | 'unavailable'>;
  };
  pwaUpdate: {
    needRefresh: boolean;
    updateApp: () => Promise<void>;
    checkForUpdates: () => Promise<boolean>;
  };
  push: {
    isSupported: boolean;
    permission: NotificationPermission;
    isSubscribed: boolean;
    busy: boolean;
    statusMessage: string;
    enableNotifications: (topics?: string[]) => Promise<boolean>;
    disableNotifications: () => Promise<void>;
  };
}

export const CommunityAndSettingsView: React.FC<CommunityAndSettingsViewProps> = ({
  mode,
  initialTab = 'announcements',
  announcements,
  notifications,
  rulesSections,
  siteConfig,
  userProfile,
  isAdmin,
  isOnline,
  lastSyncedAt,
  onNavigate,
  onOpenAuth,
  onSignOut,
  pwaInstall,
  pwaUpdate,
  push,
}) => {
  const [commTab, setCommTab] = useState<'announcements' | 'notifications' | 'rules'>(initialTab);
  const [showGuide, setShowGuide] = useState(false);

  useEffect(() => {
    setCommTab(initialTab);
  }, [initialTab]);
  const [updateMsg, setUpdateMsg] = useState('');
  const [selectedTopics, setSelectedTopics] = useState<string[]>([
    'match_result',
    'new_match',
    'announcement',
    'important',
  ]);

  const toggleTopic = (topic: string) => {
    setSelectedTopics((prev) =>
      prev.includes(topic) ? prev.filter((t) => t !== topic) : [...prev, topic],
    );
  };

  const handleInstallClick = async () => {
    if (pwaInstall.isInstallable) {
      await pwaInstall.install();
    } else {
      setShowGuide(true);
    }
  };

  const handleCheckUpdate = async () => {
    setUpdateMsg('Checking for updates...');
    const found = await pwaUpdate.checkForUpdates();
    setUpdateMsg(
      found
        ? 'A newer version of DCPL is ready! Tap Update Now above.'
        : 'You are running the latest DCPL 2.0 release.',
    );
  };

  if (mode === 'community') {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-white">
            Tournament Hub & Rules
          </h1>
          <p className="text-sm text-slate-300 mt-1">
            Official DCPL announcements, tournament notification centre, and regulations.
          </p>
        </div>

        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {[
            { id: 'announcements', label: 'Announcements', icon: Megaphone },
            { id: 'notifications', label: `Notification Centre (${notifications.length})`, icon: Bell },
            { id: 'rules', label: 'Tournament Rules', icon: BookOpen },
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setCommTab(t.id as typeof commTab)}
                className={`min-h-[44px] px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors ${
                  commTab === t.id
                    ? 'bg-amber-500 text-slate-950'
                    : 'dcpl-surface text-slate-200 hover:bg-white/10'
                }`}
              >
                <Icon className="w-4 h-4" />
                {t.label}
              </button>
            );
          })}
        </div>

        {commTab === 'announcements' && (
          <div className="space-y-4">
            {announcements.length === 0 ? (
              <div className="dcpl-surface rounded-2xl p-8 text-center space-y-2">
                <Megaphone className="w-8 h-8 text-amber-400/70 mx-auto" />
                <p className="font-display text-xl font-bold text-white">No Official Announcements Yet</p>
                <p className="text-xs text-slate-400 max-w-md mx-auto">
                  League updates, schedule notices, and official committee posts will appear here once published.
                </p>
              </div>
            ) : (
              announcements.map((ann) => (
                <article key={ann.id} className="dcpl-surface rounded-2xl p-5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                    <span className="capitalize font-medium text-amber-300">
                      {ann.pinned ? 'Pinned · ' : ''}
                      {ann.category}
                    </span>
                    <span>
                      {ann.publishedBy && !ann.publishedBy.includes('@') ? ann.publishedBy : 'DCPL Committee'} · {new Date(ann.createdAt).toLocaleDateString()}
                    </span>
                  </div>
                  <h2 className="font-display text-2xl font-bold text-white leading-snug">
                    {ann.title}
                  </h2>
                  <p className="text-sm text-slate-200 leading-relaxed">{ann.body}</p>
                  {ann.imageUrl && (
                    <img
                      src={ann.imageUrl}
                      alt={ann.title}
                      loading="lazy"
                      referrerPolicy="no-referrer"
                      className="w-full max-h-72 object-cover rounded-xl border border-white/10 mt-2"
                    />
                  )}
                </article>
              ))
            )}
          </div>
        )}

        {commTab === 'notifications' && (
          <section className="dcpl-surface rounded-2xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/10 pb-4">
              <div>
                <h2 className="font-display text-2xl font-bold text-white">Notification Centre</h2>
                <p className="text-xs text-slate-300 mt-0.5">
                  Tap any alert to jump straight to the match summary or announcement.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('settings')}
                className="min-h-[40px] px-3.5 py-2 rounded-xl bg-white/10 text-xs font-semibold text-white hover:bg-white/15 whitespace-nowrap self-start"
              >
                Push Alert Preferences
              </button>
            </div>

            {notifications.length === 0 ? (
              <div className="py-8 text-center space-y-2">
                <Bell className="w-8 h-8 text-amber-400/70 mx-auto" />
                <p className="font-display text-xl font-bold text-white">No Notifications Yet</p>
                <p className="text-xs text-slate-400 max-w-md mx-auto">
                  Match result alerts, fixture changes, and important DCPL updates will appear here automatically.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-white/10">
                {notifications.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      if (item.matchId) onNavigate('matches', item.matchId);
                      else setCommTab('announcements');
                    }}
                    className="w-full py-3.5 text-left hover:bg-white/5 px-2 rounded-xl transition-colors flex items-start justify-between gap-4"
                  >
                    <div className="space-y-1 min-w-0">
                      <p className="text-xs text-amber-300 capitalize">
                        {item.type.replace('_', ' ')} · {new Date(item.createdAt).toLocaleString()}
                      </p>
                      <p className="text-sm font-semibold text-white">{item.title}</p>
                      <p className="text-xs text-slate-300 leading-relaxed">{item.body}</p>
                    </div>
                    <span className="text-xs font-semibold text-amber-300 shrink-0 mt-1">Open →</span>
                  </button>
                ))}
              </div>
            )}
          </section>
        )}

        {commTab === 'rules' && (
          <div className="space-y-4">
            {rulesSections.map((section) => (
              <section key={section.id} className="dcpl-surface rounded-2xl p-5 space-y-3">
                <h2 className="font-display text-2xl font-bold text-white">{section.title}</h2>
                <p className="text-sm text-amber-200/90">{section.summary}</p>
                <ul className="space-y-2 text-sm text-slate-200 list-disc list-inside leading-relaxed">
                  {section.points.map((pt, idx) => (
                    <li key={idx}>{pt}</li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}
      </div>
    );
  }

  // SETTINGS & PWA CONTROL VIEW
  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-white">
          App Settings & PWA Controls
        </h1>
        <p className="text-sm text-slate-300 mt-1">
          Install DCPL on Android or Desktop, configure push alerts, inspect offline sync, and manage your account.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* PWA Installation Card */}
        <section className="dcpl-surface rounded-2xl p-5 space-y-4">
          <div className="flex items-center gap-2.5">
            <Smartphone className="w-5 h-5 text-amber-400" />
            <h2 className="font-display text-2xl font-bold text-white">Install DCPL App</h2>
          </div>

          <p className="text-sm text-slate-300 leading-relaxed">
            {siteConfig.pwaInstallNote}
          </p>

          {pwaInstall.isInstalled ? (
            <div className="rounded-xl bg-emerald-500/15 border border-emerald-500/30 p-3.5 text-sm text-emerald-200 flex items-center gap-2.5">
              <CheckCircle2 className="w-5 h-5 shrink-0" />
              <span>DCPL is installed and running in standalone app mode.</span>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={handleInstallClick}
                className="min-h-[44px] px-4 py-2.5 rounded-xl bg-amber-500 text-slate-950 font-semibold text-sm hover:bg-amber-400 transition-colors flex items-center gap-2"
              >
                <Download className="w-4 h-4" />
                Install App
              </button>
              <button
                type="button"
                onClick={() => setShowGuide(true)}
                className="min-h-[44px] px-4 py-2.5 rounded-xl bg-white/10 text-white text-sm font-medium hover:bg-white/15 transition-colors"
              >
                Manual Install Instructions
              </button>
            </div>
          )}

          <div className="pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-slate-300">
              <p className="font-semibold text-white">Application Updates (v2.2.0)</p>
              <p className="text-slate-400 mt-0.5">{updateMsg || 'Service Worker active for offline & automatic updates.'}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleCheckUpdate}
                className="min-h-[40px] px-3.5 py-2 rounded-xl bg-white/10 text-xs font-semibold text-white hover:bg-white/15 flex items-center gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Check Updates
              </button>
              <button
                type="button"
                onClick={async () => {
                  try {
                    if ('caches' in window) {
                      const keys = await window.caches.keys();
                      await Promise.all(keys.map((k) => window.caches.delete(k)));
                    }
                    if ('serviceWorker' in navigator) {
                      const regs = await navigator.serviceWorker.getRegistrations();
                      await Promise.all(regs.map((r) => r.update()));
                    }
                    window.location.reload();
                  } catch {
                    window.location.reload();
                  }
                }}
                className="min-h-[40px] px-3.5 py-2 rounded-xl bg-white/5 border border-white/15 text-xs font-medium text-slate-200 hover:bg-white/10"
              >
                Refresh App Cache
              </button>
            </div>
          </div>
        </section>

        {/* Push Notifications Card */}
        <section className="dcpl-surface rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <Bell className="w-5 h-5 text-amber-400" />
              <h2 className="font-display text-2xl font-bold text-white">Push Notifications</h2>
            </div>
            <span className="text-xs text-slate-300 capitalize">
              Status: {push.isSubscribed ? 'Enabled' : push.permission}
            </span>
          </div>

          <p className="text-sm text-slate-300 leading-relaxed">
            Receive real background alerts from the DCPL server for official match results, schedule changes, announcements, and new seasons.
          </p>

          <div className="grid grid-cols-2 gap-2 text-xs">
            {[
              { id: 'match_result', label: 'Match Results' },
              { id: 'new_match', label: 'Schedule & Changes' },
              { id: 'announcement', label: 'Announcements & Seasons' },
              { id: 'important', label: 'Important Alerts' },
            ].map((topic) => (
              <label
                key={topic.id}
                className="flex items-center gap-2 p-2.5 rounded-xl bg-white/[0.03] border border-white/10 cursor-pointer"
              >
                <input
                  type="checkbox"
                  checked={selectedTopics.includes(topic.id)}
                  onChange={() => toggleTopic(topic.id)}
                  className="accent-amber-500 w-4 h-4"
                />
                <span className="text-slate-200">{topic.label}</span>
              </label>
            ))}
          </div>

          <div className="flex items-center gap-3">
            {push.isSubscribed ? (
              <button
                type="button"
                disabled={push.busy}
                onClick={() => push.disableNotifications()}
                className="min-h-[44px] px-4 py-2.5 rounded-xl bg-white/10 text-white font-semibold text-sm hover:bg-white/15 flex items-center gap-2"
              >
                <BellOff className="w-4 h-4" />
                Disable Notifications
              </button>
            ) : (
              <button
                type="button"
                disabled={push.busy || !push.isSupported}
                onClick={() => push.enableNotifications(selectedTopics)}
                className="min-h-[44px] px-4 py-2.5 rounded-xl bg-amber-500 text-slate-950 font-semibold text-sm hover:bg-amber-400 disabled:opacity-50 flex items-center gap-2"
              >
                <Bell className="w-4 h-4" />
                {push.busy ? 'Subscribing...' : 'Enable Push Alerts'}
              </button>
            )}
          </div>
          {push.statusMessage && (
            <p className="text-xs text-amber-300">{push.statusMessage}</p>
          )}
        </section>

        {/* Account & Admin Access Card */}
        <section className="dcpl-surface rounded-2xl p-5 space-y-4">
          <div className="flex items-center gap-2.5">
            <Shield className="w-5 h-5 text-amber-400" />
            <h2 className="font-display text-2xl font-bold text-white">Account & Role</h2>
          </div>

          {userProfile ? (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-base font-semibold text-white">
                    {isAdmin ? 'DCPL Administrator' : userProfile.displayName}
                  </p>
                  {!isAdmin && userProfile.email && (
                    <p className="text-xs text-slate-300">{userProfile.email}</p>
                  )}
                  <p className="text-xs text-amber-300 mt-1">
                    Role: {isAdmin ? 'Verified Administrator · Private Account' : 'Registered Fan'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onSignOut}
                  className="min-h-[44px] px-3.5 py-2 rounded-xl bg-white/10 text-xs font-semibold text-white hover:bg-white/15 flex items-center gap-1.5"
                >
                  <LogOut className="w-4 h-4" />
                  Sign Out
                </button>
              </div>
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => onNavigate('admin')}
                  className="w-full min-h-[44px] rounded-xl bg-amber-500 text-slate-950 font-semibold text-sm hover:bg-amber-400 transition-colors"
                >
                  Open Admin Control Studio
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-sm text-slate-300">
                Sign in to sync favorite teams, save push subscriptions across devices, or access the Admin Dashboard.
              </p>
              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  onClick={() => onOpenAuth('user')}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-amber-500 text-slate-950 font-semibold text-sm hover:bg-amber-400"
                >
                  User Sign In / Register
                </button>
                <button
                  type="button"
                  onClick={() => onOpenAuth('admin')}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-white/10 text-white font-semibold text-sm hover:bg-white/15"
                >
                  Admin Login
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Offline & Sync Status Card */}
        <section className="dcpl-surface rounded-2xl p-5 space-y-3">
          <div className="flex items-center gap-2.5">
            {isOnline ? (
              <Wifi className="w-5 h-5 text-emerald-400" />
            ) : (
              <WifiOff className="w-5 h-5 text-amber-400" />
            )}
            <h2 className="font-display text-2xl font-bold text-white">Offline Persistence & Sync</h2>
          </div>
          <p className="text-sm text-slate-300 leading-relaxed">
            Cloud Firestore IndexedDB caching and Service Worker asset caching keep previously viewed matches, teams, team scores, and seasons available offline.
          </p>
          <div className="text-xs text-slate-300 space-y-1 font-mono-num pt-2 border-t border-white/10">
            <p>Network: {isOnline ? 'Connected (Cloud Sync Active)' : 'Offline (Cached Read-Only Mode)'}</p>
            <p>Last Synced: {new Date(lastSyncedAt).toLocaleString()}</p>
            <p>Official Score Guard: Server confirmation required for all score publications</p>
          </div>
        </section>
      </div>

      <InstallGuideModal open={showGuide} isIOS={pwaInstall.isIOS} onClose={() => setShowGuide(false)} />
    </div>
  );
};
