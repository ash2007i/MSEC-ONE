import type { AuthChangeEvent, Session, User } from '@supabase/supabase-js';
import { requireAuthenticatedUser, supabase } from './supabase';
import {
  validateRegistrationStep1,
  validateRegistrationStep2,
  type InstitutionCode,
} from './onboarding';
import { Capacitor } from '@capacitor/core';
import { Browser } from '@capacitor/browser';

export interface SignUpInput {
  email: string;
  password: string;
  fullName: string;
  role?: 'alumni' | 'student' | 'admin';
  graduationYear?: number;
  departmentId?: string;
  institutionCode?: InstitutionCode;
}

export interface AlumniVerification {
  id: string;
  user_id: string;
  institution_email: string | null;
  graduation_year: number | null;
  proof_path: string | null;
  status: string;
  reviewed_by: string | null;
  reviewed_at: string | null;
  admin_notes: string | null;
  created_at: string;
}

export async function signIn(email: string, password: string) {
  const { data, error } = await supabase.auth.signInWithPassword({
    email: email.trim(),
    password,
  });

  if (error) throw error;
  return data;
}

export async function signUp(input: SignUpInput) {
  const { data, error } = await supabase.auth.signUp({
    email: input.email.trim(),
    password: input.password,
    options: {
      data: {
        full_name: input.fullName.trim(),
        role: input.role ?? 'alumni',
        graduation_year: input.graduationYear ?? null,
        department_id: input.departmentId ?? null,
        institution_code: input.institutionCode ?? null,
      },
    },
  });

  if (error) throw error;
  return data;
}

export async function resetPassword(email: string, redirectTo?: string) {
  const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
    redirectTo: redirectTo ?? `${window.location.origin}/reset-password`,
  });

  if (error) throw error;
}

export async function updatePassword(newPassword: string) {
  const { data, error } = await supabase.auth.updateUser({
    password: newPassword,
  });

  if (error) throw error;
  return data.user;
}

export async function signOut() {
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}

export async function getSession(): Promise<Session | null> {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  return data.session;
}

export async function getCurrentUser(): Promise<User | null> {
  const { data, error } = await supabase.auth.getUser();
  if (error) throw error;
  return data.user;
}

export function onAuthStateChange(
  callback: (event: AuthChangeEvent, session: Session | null) => void
) {
  const { data } = supabase.auth.onAuthStateChange(callback);
  return () => data.subscription.unsubscribe();
}

export async function submitAlumniVerification(input: {
  institutionEmail?: string;
  graduationYear?: number;
  proofPath?: string;
}): Promise<AlumniVerification> {
  const user = await requireAuthenticatedUser();

  const { data, error } = await supabase
    .from('alumni_verifications')
    .insert({
      user_id: user.id,
      institution_email: input.institutionEmail?.trim() ?? null,
      graduation_year: input.graduationYear ?? null,
      proof_path: input.proofPath ?? null,
      status: 'pending',
      reviewed_by: null,
      reviewed_at: null,
    })
    .select()
    .single();

  if (error) throw error;
  return data as AlumniVerification;
}

export async function getMyVerificationStatus(): Promise<AlumniVerification | null> {
  const user = await requireAuthenticatedUser();

  const { data, error } = await supabase
    .from('alumni_verifications')
    .select('*')
    .eq('user_id', user.id)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) throw error;
  return data as AlumniVerification | null;
}

/**
 * Normalizes raw Supabase Auth error strings and objects into friendly,
 * user-ready error messages for forms and toast alerts.
 */
export function normalizeAuthError(error: unknown): string {
  if (!error) return 'An unexpected authentication error occurred.';

  const raw =
    typeof error === 'string'
      ? error
      : error instanceof Error
      ? error.message
      : typeof (error as any)?.message === 'string'
      ? (error as any).message
      : String(error);

  const lower = raw.toLowerCase();

  if (
    lower.includes('invalid login credentials') ||
    lower.includes('invalid username or password') ||
    lower.includes('invalid_grant')
  ) {
    return 'Incorrect email or password. Please verify your credentials and try again.';
  }

  if (
    lower.includes('email not confirmed') ||
    lower.includes('email_not_confirmed')
  ) {
    return 'Your email address has not been confirmed yet. Please check your inbox for the verification link.';
  }

  if (
    lower.includes('user already registered') ||
    lower.includes('already exists') ||
    lower.includes('unique constraint')
  ) {
    return 'An account with this email address already exists. Please sign in instead.';
  }

  if (
    lower.includes('rate limit') ||
    lower.includes('over_email_send_rate_limit') ||
    lower.includes('too many requests') ||
    (error as any)?.status === 429
  ) {
    return 'Too many attempts. For your security, please wait a minute before trying again.';
  }

  if (lower.includes('password should be at least')) {
    return 'Password must be at least 8 characters long and include numbers and special characters.';
  }

  if (
    lower.includes('network') ||
    lower.includes('failed to fetch') ||
    lower.includes('fetch failed')
  ) {
    return 'Network connection issue. Please check your internet connection and try again.';
  }

  return raw;
}

export interface GuidedRegistrationPayload {
  firstName: string;
  lastName: string;
  email: string;
  password: string;
  confirmPassword?: string;
  institutionCode: InstitutionCode;
  departmentId: string;
  graduationYear: number;
  role?: 'alumni' | 'student';
}

export interface GuidedRegistrationResult {
  status: 'signed_in' | 'confirm_email';
  userId?: string;
  message: string;
}

/**
 * Validates Registration Steps 1 and 2, creates the account in Supabase Auth
 * with institution, department, and graduation year metadata, and returns
 * whether the session is immediately signed in or awaiting email confirmation.
 */
export async function completeGuidedRegistration(
  payload: GuidedRegistrationPayload
): Promise<GuidedRegistrationResult> {
  // Step 1 Validation
  const step1Errors = validateRegistrationStep1({
    firstName: payload.firstName,
    lastName: payload.lastName,
    email: payload.email,
    password: payload.password,
    confirmPassword: payload.confirmPassword ?? payload.password,
  });

  const firstStep1Key = Object.keys(step1Errors)[0];
  if (firstStep1Key) {
    throw new Error(step1Errors[firstStep1Key]);
  }

  // Step 2 Validation
  const step2Errors = validateRegistrationStep2({
    institutionCode: payload.institutionCode,
    departmentId: payload.departmentId,
    graduationYear: payload.graduationYear,
    role: payload.role,
  });

  const firstStep2Key = Object.keys(step2Errors)[0];
  if (firstStep2Key) {
    throw new Error(step2Errors[firstStep2Key]);
  }

  const fullName = `${payload.firstName.trim()} ${payload.lastName.trim()}`;
  const role = payload.role ?? 'alumni';

  try {
    const data = await signUp({
      email: payload.email,
      password: payload.password,
      fullName,
      role,
      institutionCode: payload.institutionCode,
      departmentId: payload.departmentId,
      graduationYear: payload.graduationYear,
    });

    const userId = data.user?.id;

    if (data.session) {
      return {
        status: 'signed_in',
        userId,
        message: 'Account created successfully! Welcome to MSGI One.',
      };
    }

    return {
      status: 'confirm_email',
      userId,
      message:
        'Registration successful! A verification link has been sent to your email. Please confirm it before logging in.',
    };
  } catch (err) {
    throw new Error(normalizeAuthError(err));
  }
}


export async function signInWithGoogle(): Promise<void> {
  const isNative = Capacitor.isNativePlatform();
  const redirectTo = isNative
    ? 'msgione://auth/callback'
    : `${window.location.origin}${window.location.pathname}`;

  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo,
      skipBrowserRedirect: isNative,
      queryParams: {
        prompt: 'select_account',
      },
    },
  });

  if (error) throw new Error(normalizeAuthError(error));

  if (isNative) {
    if (!data?.url) {
      throw new Error('Google sign-in URL was not returned by Supabase.');
    }
    await Browser.open({ url: data.url, windowName: '_self' });
  }
}

export async function completeOAuthCallbackUrl(
  rawUrl: string,
): Promise<boolean> {
  if (!rawUrl.startsWith('msgione://auth')) return false;

  const parsed = new URL(rawUrl);
  const code = parsed.searchParams.get('code');

  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) throw error;
    await Browser.close().catch(() => {});
    return true;
  }

  const hashParams = new URLSearchParams(parsed.hash.replace(/^#/, ''));
  const accessToken = hashParams.get('access_token');
  const refreshToken = hashParams.get('refresh_token');

  if (accessToken && refreshToken) {
    const { error } = await supabase.auth.setSession({
      access_token: accessToken,
      refresh_token: refreshToken,
    });
    if (error) throw error;
    await Browser.close().catch(() => {});
    return true;
  }

  return false;
}