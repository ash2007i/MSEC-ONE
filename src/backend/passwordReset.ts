import type { Session } from '@supabase/supabase-js';
import { supabase } from './supabase';
import { normalizeAuthError } from './auth';
import { evaluatePasswordStrength } from './onboarding';

export const RESET_COOLDOWN_MS = 60 * 1000;
const emailCooldowns = new Map<string, number>();

/**
 * Normalizes email address to trimmed lowercase.
 */
export function normalizeEmail(email: string): string {
  return (email || '').trim().toLowerCase();
}

/**
 * Validates a password reset email address.
 * Returns an error string if invalid, or null if valid.
 */
export function validateResetEmail(email: string): string | null {
  const normalized = normalizeEmail(email);

  if (!normalized) {
    return 'Email address is required.';
  }

  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(normalized)) {
    return 'Please enter a valid email address.';
  }

  return null;
}

/**
 * Returns the number of seconds remaining before another password reset email
 * can be requested for the given email address. Returns 0 if no cooldown applies.
 */
export function getResetCooldownSecondsRemaining(email: string): number {
  const normalized = normalizeEmail(email);
  const lastTime = emailCooldowns.get(normalized);
  if (!lastTime) return 0;

  const elapsed = Date.now() - lastTime;
  if (elapsed >= RESET_COOLDOWN_MS) {
    emailCooldowns.delete(normalized);
    return 0;
  }

  return Math.ceil((RESET_COOLDOWN_MS - elapsed) / 1000);
}

/**
 * Automatically builds the appropriate redirectTo URL for password reset links.
 * Handles standard Web origins as well as Capacitor Android native WebView origins.
 */
export function buildPasswordResetRedirectUrl(redirectPath = '#reset-password'): string {
  const isCapacitor =
    typeof (window as any)?.Capacitor !== 'undefined' &&
    typeof (window as any)?.Capacitor?.isNativePlatform === 'function'
      ? (window as any).Capacitor.isNativePlatform()
      : false;

  const cleanPath = redirectPath.startsWith('/')
    ? redirectPath
    : redirectPath.startsWith('#')
    ? `/${redirectPath}`
    : `/${redirectPath}`;

  if (isCapacitor) {
    return `https://localhost${cleanPath}`;
  }

  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'http://localhost:5173';

  return `${origin}${cleanPath}`;
}

export interface RequestPasswordResetResult {
  ok: boolean;
  cooldownSecondsRemaining?: number;
  message: string;
}

/**
 * Initiates the password recovery flow via Supabase Auth.
 * Enforces email validation, client-side cooldown rate limiting, and returns
 * a secure, non-enumerating message so account existence is not leaked.
 */
export async function requestPasswordReset(
  email: string,
  options?: { redirectPath?: string }
): Promise<RequestPasswordResetResult> {
  const error = validateResetEmail(email);
  if (error) {
    return {
      ok: false,
      message: error,
    };
  }

  const normalized = normalizeEmail(email);
  const cooldown = getResetCooldownSecondsRemaining(normalized);
  if (cooldown > 0) {
    return {
      ok: false,
      cooldownSecondsRemaining: cooldown,
      message: `A password reset email was recently requested. Please wait ${cooldown} seconds before trying again.`,
    };
  }

  const redirectTo = buildPasswordResetRedirectUrl(options?.redirectPath);

  try {
    const { error: resetErr } = await supabase.auth.resetPasswordForEmail(
      normalized,
      { redirectTo }
    );

    if (resetErr) {
      const lower = resetErr.message.toLowerCase();
      if (
        lower.includes('rate limit') ||
        lower.includes('over_email_send_rate_limit') ||
        (resetErr as any).status === 429
      ) {
        return {
          ok: false,
          cooldownSecondsRemaining: 60,
          message:
            'Too many reset requests. For security reasons, please wait a minute before trying again.',
        };
      }

      if (lower.includes('network') || lower.includes('fetch failed')) {
        return {
          ok: false,
          message:
            'Unable to connect to the authentication server. Please check your internet connection.',
        };
      }

      return {
        ok: false,
        message: normalizeAuthError(resetErr),
      };
    }

    emailCooldowns.set(normalized, Date.now());

    return {
      ok: true,
      cooldownSecondsRemaining: 60,
      message:
        'If an account exists with this email address, you will receive password reset instructions shortly. Please check your inbox and spam folder.',
    };
  } catch (err) {
    return {
      ok: false,
      message: normalizeAuthError(err),
    };
  }
}

export interface ParsedRecoveryUrl {
  isRecovery: boolean;
  code: string | null;
  accessToken: string | null;
  refreshToken: string | null;
  type: string | null;
  error: string | null;
  errorCode: string | null;
  errorDescription: string | null;
  hasError: boolean;
}

/**
 * Parses the incoming URL (defaults to window.location.href) for Supabase password recovery
 * tokens or errors. Supports both PKCE query code (?code=...) and implicit hash tokens (#access_token=...).
 */
export function parsePasswordRecoveryUrl(rawUrl?: string): ParsedRecoveryUrl {
  const targetUrl =
    rawUrl || (typeof window !== 'undefined' ? window.location.href : '');

  if (!targetUrl) {
    return {
      isRecovery: false,
      code: null,
      accessToken: null,
      refreshToken: null,
      type: null,
      error: null,
      errorCode: null,
      errorDescription: null,
      hasError: false,
    };
  }

  try {
    const parsed = new URL(targetUrl, 'http://localhost');
    const searchParams = parsed.searchParams;

    let hashParams = new URLSearchParams();
    if (parsed.hash) {
      const hashContent = parsed.hash.startsWith('#')
        ? parsed.hash.substring(1)
        : parsed.hash;

      const queryInHash = hashContent.includes('?')
        ? hashContent.split('?')[1]
        : hashContent.includes('&') || hashContent.includes('=')
        ? hashContent.startsWith('/')
          ? hashContent.substring(1)
          : hashContent
        : '';

      if (queryInHash) {
        hashParams = new URLSearchParams(queryInHash);
      }
    }

    const getParam = (key: string): string | null =>
      searchParams.get(key) || hashParams.get(key);

    const code = getParam('code');
    const accessToken = getParam('access_token');
    const refreshToken = getParam('refresh_token');
    const type = getParam('type');
    const error = getParam('error');
    const errorCode = getParam('error_code');
    const errorDescription = getParam('error_description');

    const isRecovery =
      type === 'recovery' ||
      parsed.hash.includes('reset-password') ||
      (code !== null && type === 'recovery') ||
      (accessToken !== null && type === 'recovery');

    const hasError = Boolean(error || errorCode);

    return {
      isRecovery,
      code,
      accessToken,
      refreshToken,
      type,
      error,
      errorCode,
      errorDescription: errorDescription
        ? decodeURIComponent(errorDescription.replace(/\+/g, ' '))
        : null,
      hasError,
    };
  } catch {
    return {
      isRecovery: false,
      code: null,
      accessToken: null,
      refreshToken: null,
      type: null,
      error: 'invalid_url',
      errorCode: 'parse_error',
      errorDescription: 'Failed to parse recovery URL.',
      hasError: true,
    };
  }
}

export interface ExchangeRecoveryCodeResult {
  ok: boolean;
  session: Session | null;
  message: string;
}

/**
 * Exchanges a PKCE recovery code for an authenticated session.
 * Used when a user arrives from an email link with ?code=...
 */
export async function exchangeRecoveryCode(
  code: string
): Promise<ExchangeRecoveryCodeResult> {
  const cleanCode = (code || '').trim();
  if (!cleanCode) {
    return {
      ok: false,
      session: null,
      message: 'Invalid or missing recovery authorization code.',
    };
  }

  try {
    const { data, error } = await supabase.auth.exchangeCodeForSession(cleanCode);
    if (error) {
      const lower = error.message.toLowerCase();
      if (lower.includes('expired') || lower.includes('otp_expired')) {
        return {
          ok: false,
          session: null,
          message:
            'This password reset link has expired. Please request a new recovery link.',
        };
      }
      return {
        ok: false,
        session: null,
        message: normalizeAuthError(error),
      };
    }

    return {
      ok: true,
      session: data.session,
      message: 'Recovery session established. Please set your new password.',
    };
  } catch (err) {
    return {
      ok: false,
      session: null,
      message: normalizeAuthError(err),
    };
  }
}

/**
 * Validates new password and confirmation matching.
 * Enforces min 8 characters, uppercase, lowercase, numbers, and symbols.
 */
export function validateNewPassword(
  newPassword: string,
  confirmPassword: string
): Record<string, string> {
  const errors: Record<string, string> = {};
  const pwd = newPassword || '';
  const cpwd = confirmPassword || '';

  if (!pwd) {
    errors.newPassword = 'New password is required.';
  } else {
    const strength = evaluatePasswordStrength(pwd);
    if (!strength.checks.minLength) {
      errors.newPassword = 'Password must be at least 8 characters long.';
    } else if (!strength.checks.hasUpper || !strength.checks.hasLower) {
      errors.newPassword =
        'Password must include uppercase and lowercase letters.';
    } else if (!strength.checks.hasNumber) {
      errors.newPassword = 'Password must include at least one number.';
    } else if (!strength.checks.hasSymbol) {
      errors.newPassword =
        'Password must include at least one symbol or special character.';
    }
  }

  if (!cpwd) {
    errors.confirmPassword = 'Please confirm your new password.';
  } else if (pwd && pwd !== cpwd) {
    errors.confirmPassword = 'Passwords do not match.';
  }

  return errors;
}

export interface CompletePasswordResetResult {
  ok: boolean;
  message: string;
}

/**
 * Finalizes the password reset flow by updating the user's password in Supabase.
 * Validates requirements, checks for an active session, updates credentials,
 * and signs out other active sessions for security.
 */
export async function completePasswordReset(
  newPassword: string,
  confirmPassword: string
): Promise<CompletePasswordResetResult> {
  const errors = validateNewPassword(newPassword, confirmPassword);
  const firstErrorKey = Object.keys(errors)[0];
  if (firstErrorKey) {
    return {
      ok: false,
      message: errors[firstErrorKey],
    };
  }

  // Verify that an active authenticated/recovery session exists
  const { data: sessionData, error: sessionErr } = await supabase.auth.getSession();
  if (sessionErr || !sessionData.session) {
    return {
      ok: false,
      message:
        'Your password reset session has expired or is invalid. Please request a new recovery link.',
    };
  }

  try {
    const { error } = await supabase.auth.updateUser({
      password: newPassword,
    });

    if (error) {
      return {
        ok: false,
        message: normalizeAuthError(error),
      };
    }

    // Revoke other active sessions for security
    try {
      await supabase.auth.signOut({ scope: 'others' } as any);
    } catch {
      // Ignore if others scope is not supported by environment
    }

    return {
      ok: true,
      message:
        'Your password has been reset successfully! You can now sign in with your new credentials.',
    };
  } catch (err) {
    return {
      ok: false,
      message: normalizeAuthError(err),
    };
  }
}
