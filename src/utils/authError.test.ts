import test from 'node:test';
import assert from 'node:assert/strict';
import { formatAuthError, isAuthDbTimeoutError } from './authError';

test('isAuthDbTimeoutError detects Firebase IndexedDB DB_TIMEOUT auth error', () => {
  const err = Object.assign(
    new Error('Firebase: An internal AuthError has occurred: DB_TIMEOUT (auth/internal-error).'),
    { code: 'auth/internal-error' },
  );
  assert.equal(isAuthDbTimeoutError(err), true);
});

test('isAuthDbTimeoutError ignores unrelated credential and network errors', () => {
  const wrongPass = Object.assign(new Error('Firebase: Error (auth/invalid-credential).'), {
    code: 'auth/invalid-credential',
  });
  const networkErr = Object.assign(new Error('Firebase: Error (auth/network-request-failed).'), {
    code: 'auth/network-request-failed',
  });
  assert.equal(isAuthDbTimeoutError(wrongPass), false);
  assert.equal(isAuthDbTimeoutError(networkErr), false);
  assert.equal(isAuthDbTimeoutError(null), false);
});

test('formatAuthError returns clean user-friendly messages for DB_TIMEOUT and common auth errors', () => {
  const dbTimeout = Object.assign(
    new Error('Firebase: An internal AuthError has occurred: DB_TIMEOUT (auth/internal-error).'),
    { code: 'auth/internal-error' },
  );
  assert.match(formatAuthError(dbTimeout), /storage timed out/i);
  assert.doesNotMatch(formatAuthError(dbTimeout), /DB_TIMEOUT/);

  const popupBlocked = Object.assign(new Error('popup blocked'), { code: 'auth/popup-blocked' });
  assert.match(formatAuthError(popupBlocked), /popup was blocked/i);

  const invalidCred = Object.assign(new Error('bad creds'), { code: 'auth/invalid-credential' });
  assert.match(formatAuthError(invalidCred), /Invalid email or password/i);
});
