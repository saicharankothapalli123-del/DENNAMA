import React, { useEffect, useState } from 'react';
import {
  browserLocalPersistence,
  createUserWithEmailAndPassword,
  inMemoryPersistence,
  sendPasswordResetEmail,
  setPersistence,
  signInWithEmailAndPassword,
  signInWithPopup,
  updateProfile,
} from 'firebase/auth';
import { X } from 'lucide-react';
import { auth, googleProvider } from '../lib/firebase';
import { formatAuthError, isAuthDbTimeoutError } from '../utils/authError';
import { GlobalDcplLogo } from './GlobalDcplLogo';

async function withPersistenceRecovery<T>(action: () => Promise<T>): Promise<T> {
  try {
    return await action();
  } catch (err) {
    if (!isAuthDbTimeoutError(err)) {
      throw err;
    }
    try {
      await setPersistence(auth, browserLocalPersistence);
    } catch {
      await setPersistence(auth, inMemoryPersistence).catch(() => {});
    }
    return await action();
  }
}

interface AuthModalProps {
  open: boolean;
  initialTab: 'user' | 'admin';
  logoUrl?: string;
  onClose: () => void;
  onSuccess: (isAdminLogin: boolean) => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  open,
  initialTab,
  logoUrl,
  onClose,
  onSuccess,
}) => {
  const [tab, setTab] = useState<'user' | 'admin'>(initialTab);
  const [mode, setMode] = useState<'signin' | 'register' | 'reset'>('signin');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      setMode('signin');
      setError('');
      setInfo('');
    }
  }, [open, initialTab]);

  if (!open) return null;

  const handleGoogle = async () => {
    setBusy(true);
    setError('');
    setInfo('');
    try {
      await withPersistenceRecovery(() => signInWithPopup(auth, googleProvider));
      onSuccess(tab === 'admin');
      onClose();
    } catch (err) {
      setError(formatAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setError('Please enter a valid email address.');
      return;
    }

    setBusy(true);
    try {
      if (mode === 'reset') {
        await sendPasswordResetEmail(auth, trimmedEmail);
        setInfo('Password reset link sent to your email.');
        return;
      }

      if (password.length < 6) {
        setError('Password must be at least 6 characters.');
        return;
      }

      if (mode === 'register') {
        if (!displayName.trim()) {
          setError('Please enter your name.');
          return;
        }
        const cred = await withPersistenceRecovery(() =>
          createUserWithEmailAndPassword(auth, trimmedEmail, password),
        );
        await updateProfile(cred.user, { displayName: displayName.trim() });
      } else {
        await withPersistenceRecovery(() =>
          signInWithEmailAndPassword(auth, trimmedEmail, password),
        );
      }

      onSuccess(tab === 'admin');
      onClose();
    } catch (err) {
      setError(formatAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-label="DCPL Account Sign In"
    >
      <div className="w-full max-w-md dcpl-surface-solid rounded-2xl p-6 space-y-5 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <GlobalDcplLogo
              logoUrl={logoUrl}
              alt="DCPL Official Logo"
              className="w-10 h-10 rounded-xl overflow-hidden bg-[#070B18] border border-sky-400/35 shrink-0"
            />
            <h2 className="font-display text-2xl font-bold text-white">
              {tab === 'admin' ? 'DCPL Admin Portal Login' : 'DCPL Account'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sign in dialog"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-white"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* User vs Admin Login Switch */}
        <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-white/5 border border-white/10">
          <button
            type="button"
            onClick={() => {
              setTab('user');
              setError('');
            }}
            className={`min-h-[40px] rounded-lg text-xs font-semibold transition-colors ${
              tab === 'user' ? 'bg-amber-500 text-slate-950' : 'text-slate-300 hover:text-white'
            }`}
          >
            Fan / User Account
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('admin');
              setMode('signin');
              setError('');
            }}
            className={`min-h-[40px] rounded-lg text-xs font-semibold transition-colors ${
              tab === 'admin' ? 'bg-amber-500 text-slate-950' : 'text-slate-300 hover:text-white'
            }`}
          >
            Administrator Login
          </button>
        </div>

        {tab === 'admin' && (
          <p className="text-xs text-slate-300 leading-relaxed">
            Admin access is verified server-side via Firebase Authentication and authorized administrator records.
          </p>
        )}

        {/* Recommended Google Sign-In */}
        <button
          type="button"
          disabled={busy}
          onClick={handleGoogle}
          className="w-full min-h-[46px] rounded-xl bg-white text-slate-950 font-semibold text-sm hover:bg-slate-100 transition-colors flex items-center justify-center gap-2.5 disabled:opacity-60"
        >
          <span>Continue with Google</span>
        </button>

        <div className="flex items-center gap-3 text-xs text-slate-400">
          <div className="flex-1 h-px bg-white/10" />
          <span>or email & password</span>
          <div className="flex-1 h-px bg-white/10" />
        </div>

        <form onSubmit={handleEmailSubmit} className="space-y-3.5" noValidate>
          {tab === 'user' && mode === 'register' && (
            <div>
              <label htmlFor="auth-name" className="block text-xs text-slate-300 mb-1">
                Full Name
              </label>
              <input
                id="auth-name"
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                required
                placeholder="Your name"
                className="w-full min-h-[44px] rounded-xl bg-[#070B18] border border-white/15 px-3.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-amber-400"
              />
            </div>
          )}

          <div>
            <label htmlFor="auth-email" className="block text-xs text-slate-300 mb-1">
              Email Address
            </label>
            <input
              id="auth-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              placeholder="you@example.com"
              className="w-full min-h-[44px] rounded-xl bg-[#070B18] border border-white/15 px-3.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-amber-400"
            />
          </div>

          {mode !== 'reset' && (
            <div>
              <label htmlFor="auth-password" className="block text-xs text-slate-300 mb-1">
                Password
              </label>
              <input
                id="auth-password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                placeholder="••••••••"
                className="w-full min-h-[44px] rounded-xl bg-[#070B18] border border-white/15 px-3.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-amber-400"
              />
            </div>
          )}

          {error && <p className="text-xs text-red-300 leading-relaxed">{error}</p>}
          {info && <p className="text-xs text-emerald-300 leading-relaxed">{info}</p>}

          <button
            type="submit"
            disabled={busy}
            className="w-full min-h-[44px] rounded-xl bg-amber-500 text-slate-950 font-semibold text-sm hover:bg-amber-400 disabled:opacity-60 transition-colors"
          >
            {busy
              ? 'Please wait...'
              : mode === 'register'
                ? 'Create Account'
                : mode === 'reset'
                  ? 'Send Reset Email'
                  : tab === 'admin'
                    ? 'Sign In as Admin'
                    : 'Sign In'}
          </button>
        </form>

        {tab === 'user' && (
          <div className="flex items-center justify-between text-xs text-slate-300 pt-1">
            {mode === 'signin' ? (
              <>
                <button type="button" onClick={() => setMode('register')} className="hover:text-amber-300">
                  New here? Register
                </button>
                <button type="button" onClick={() => setMode('reset')} className="hover:text-amber-300">
                  Forgot password?
                </button>
              </>
            ) : (
              <button type="button" onClick={() => setMode('signin')} className="hover:text-amber-300">
                Back to Sign In
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
