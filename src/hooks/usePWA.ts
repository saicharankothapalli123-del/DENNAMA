import { useCallback, useEffect, useState } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { auth, db } from '../lib/firebase';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

const BANNER_DISMISS_KEY = 'dcpl_install_banner_dismissed_v2';

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isInstalling, setIsInstalling] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const [bannerDismissed, setBannerDismissed] = useState(() => {
    try {
      return localStorage.getItem(BANNER_DISMISS_KEY) === '1';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    const standalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsInstalled(standalone);

    const ua = window.navigator.userAgent.toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(ua));

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const onAppInstalled = () => {
      setIsInstalled(true);
      setIsInstalling(false);
      setDeferredPrompt(null);
      setBannerDismissed(true);
      try {
        localStorage.setItem(BANNER_DISMISS_KEY, '1');
      } catch {
        // ignore
      }
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onAppInstalled);

    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, []);

  const install = useCallback(async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
    if (!deferredPrompt || isInstalling) return 'unavailable';
    setIsInstalling(true);
    try {
      await deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;
      if (outcome === 'accepted') {
        setDeferredPrompt(null);
        // Hide banner immediately after user accepts so Android finishes shortcut creation cleanly in background
        setIsInstalled(true);
        return 'accepted';
      }
      return outcome;
    } finally {
      setIsInstalling(false);
    }
  }, [deferredPrompt, isInstalling]);

  const dismissBanner = useCallback(() => {
    setBannerDismissed(true);
    try {
      localStorage.setItem(BANNER_DISMISS_KEY, '1');
    } catch {
      // ignore
    }
  }, []);

  return {
    isInstallable: Boolean(deferredPrompt),
    isInstalled,
    isInstalling,
    isIOS,
    bannerDismissed,
    dismissBanner,
    install,
  };
}

export function useOnlineStatus() {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [syncState, setSyncState] = useState<'synced' | 'offline' | 'reconnecting'>(
    typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'synced',
  );
  const [lastSyncedAt, setLastSyncedAt] = useState<string>(() => new Date().toISOString());

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      setSyncState('reconnecting');
      window.setTimeout(() => {
        setSyncState('synced');
        setLastSyncedAt(new Date().toISOString());
      }, 1400);
    };
    const handleOffline = () => {
      setIsOnline(false);
      setSyncState('offline');
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const markSynced = useCallback(() => {
    if (navigator.onLine) {
      setLastSyncedAt(new Date().toISOString());
      setSyncState('synced');
    }
  }, []);

  return { isOnline, syncState, lastSyncedAt, markSynced };
}

export function usePWAUpdate() {
  const [registration, setRegistration] = useState<ServiceWorkerRegistration | null>(null);
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    offlineReady: [offlineReady, setOfflineReady],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_url, reg) {
      if (reg) setRegistration(reg);
    },
    onRegisterError(err) {
      console.warn('Service Worker registration notice:', err);
    },
  });

  const updateApp = useCallback(async () => {
    await updateServiceWorker(true);
  }, [updateServiceWorker]);

  const checkForUpdates = useCallback(async (): Promise<boolean> => {
    if (!registration) return false;
    await registration.update();
    return Boolean(registration.waiting);
  }, [registration]);

  const dismissUpdate = useCallback(() => {
    setNeedRefresh(false);
    setOfflineReady(false);
  }, [setNeedRefresh, setOfflineReady]);

  return {
    needRefresh,
    offlineReady,
    updateApp,
    checkForUpdates,
    dismissUpdate,
  };
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function usePushNotifications() {
  const isSupported =
    typeof window !== 'undefined' &&
    'Notification' in window &&
    'serviceWorker' in navigator &&
    'PushManager' in window;

  const [permission, setPermission] = useState<NotificationPermission>(
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'default',
  );
  const [isSubscribed, setIsSubscribed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string>('');

  useEffect(() => {
    if (!isSupported) return;
    navigator.serviceWorker.ready
      .then((reg) => reg.pushManager.getSubscription())
      .then((sub) => setIsSubscribed(Boolean(sub)))
      .catch(() => {});
  }, [isSupported]);

  const enableNotifications = useCallback(async (topics: string[] = ['all']) => {
    if (!isSupported) {
      setStatusMessage('Push notifications are not supported on this browser.');
      return false;
    }
    setBusy(true);
    setStatusMessage('');
    try {
      const result = await Notification.requestPermission();
      setPermission(result);
      if (result !== 'granted') {
        setStatusMessage('Notification permission was not granted.');
        return false;
      }

      const keyRes = await fetch('/api/push/vapid-public-key');
      if (!keyRes.ok) throw new Error('Unable to load push server key.');
      const { publicKey } = (await keyRes.json()) as { publicKey: string };

      const reg = await navigator.serviceWorker.ready;
      const subscription = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey) as unknown as BufferSource,
      });

      const subJson = subscription.toJSON();
      const idToken = await auth.currentUser?.getIdToken();
      const saveRes = await fetch('/api/push/subscribe', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
        },
        body: JSON.stringify({ subscription: subJson, topics }),
      });

      if (!saveRes.ok) throw new Error('Failed to register push subscription on server.');

      // Also persist under owner-isolated Firestore collection if signed in with verified email
      if (auth.currentUser && auth.currentUser.emailVerified && subJson.endpoint) {
        const subId = `sub_${auth.currentUser.uid.slice(0, 24)}`;
        await setDoc(doc(db, 'pushSubscriptions', subId), {
          id: subId,
          uid: auth.currentUser.uid,
          endpoint: subJson.endpoint.slice(0, 1000),
          keys: subJson.keys || {},
          enabled: true,
          topics: topics.slice(0, 12),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }

      setIsSubscribed(true);
      setStatusMessage('Push notifications enabled for official match results, schedules, and announcements.');
      return true;
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Unable to enable push notifications.');
      return false;
    } finally {
      setBusy(false);
    }
  }, [isSupported]);

  const disableNotifications = useCallback(async () => {
    if (!isSupported) return;
    setBusy(true);
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        const endpoint = sub.endpoint;
        await sub.unsubscribe();
        await fetch('/api/push/unsubscribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ endpoint }),
        }).catch(() => {});
      }
      setIsSubscribed(false);
      setStatusMessage('Push notifications paused on this device.');
    } finally {
      setBusy(false);
    }
  }, [isSupported]);

  return {
    isSupported,
    permission,
    isSubscribed,
    busy,
    statusMessage,
    enableNotifications,
    disableNotifications,
  };
}
