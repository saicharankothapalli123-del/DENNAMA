export function isAuthDbTimeoutError(err: unknown): boolean {
  if (!err) return false;
  const code = (err as { code?: string })?.code || '';
  const message =
    err instanceof Error
      ? err.message
      : typeof (err as { message?: string })?.message === 'string'
        ? (err as { message: string }).message
        : String(err);

  return (
    message.includes('DB_TIMEOUT') ||
    (code === 'auth/internal-error' && /indexeddb|db_timeout|storage/i.test(message))
  );
}

export function formatAuthError(err: unknown): string {
  const code = (err as { code?: string })?.code || '';

  if (isAuthDbTimeoutError(err)) {
    return 'Browser storage timed out while signing in. Please tap Sign In again or reload the page.';
  }

  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Invalid email or password. Please check your credentials and try again.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Try signing in instead.';
    case 'auth/weak-password':
      return 'Password is too weak. Use at least 6 characters.';
    case 'auth/too-many-requests':
      return 'Too many failed attempts. Please wait a few minutes before trying again.';
    case 'auth/popup-closed-by-user':
      return 'Google sign-in window was closed before completing sign-in.';
    case 'auth/popup-blocked':
      return 'Sign-in popup was blocked by your browser. Please allow popups for this site and try again.';
    case 'auth/cancelled-popup-request':
      return 'A sign-in window is already open. Please complete it or try again.';
    case 'auth/unauthorized-domain':
      return 'This domain is not yet authorized in Firebase Authentication settings. Please contact the administrator.';
    case 'auth/network-request-failed':
      return 'Network error while signing in. Please check your internet connection.';
    case 'auth/operation-not-allowed':
      return 'Email/Password sign-in is not yet enabled in Firebase Console -> Authentication -> Sign-in method. Please use Sign in with Google or enable Email/Password in Firebase Console.';
    case 'auth/internal-error':
      return 'Sign-in could not be completed due to a temporary browser or network error. Please try again.';
    default:
      return err instanceof Error ? err.message : 'Authentication failed. Please try again.';
  }
}
