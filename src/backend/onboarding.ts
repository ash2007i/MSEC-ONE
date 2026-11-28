import { requireAuthenticatedUser, supabase } from './supabase';
import type { AcademicRecord, Profile } from './profile';

export const INSTITUTION_CODES = ['MSEC', 'MSSM', 'MCW'] as const;
export type InstitutionCode = (typeof INSTITUTION_CODES)[number];

export interface InstitutionInfo {
  code: InstitutionCode;
  name: string;
  shortName: string;
  campus: string;
  description: string;
}

export const INSTITUTIONS: Record<InstitutionCode, InstitutionInfo> = {
  MSEC: {
    code: 'MSEC',
    name: 'Meenakshi Sundararajan Engineering College',
    shortName: 'MSEC',
    campus: 'Kodambakkam, Chennai',
    description: 'Premier Engineering, Technology & Research institution',
  },
  MSSM: {
    code: 'MSSM',
    name: 'Meenakshi Sundararajan School of Management',
    shortName: 'MSSM',
    campus: 'Kodambakkam, Chennai',
    description: 'Postgraduate Business Administration & Leadership',
  },
  MCW: {
    code: 'MCW',
    name: 'Meenakshi College for Women',
    shortName: 'MCW',
    campus: 'Kodambakkam, Chennai',
    description: 'Arts, Science & Commerce College for Women',
  },
};

export const MIN_GRADUATION_YEAR = 2000;
export const getMaxGraduationYear = (): number => new Date().getFullYear() + 4;

export interface PasswordStrengthResult {
  score: 0 | 1 | 2 | 3 | 4;
  label: 'Weak' | 'Fair' | 'Good' | 'Strong' | 'Very Strong';
  checks: {
    minLength: boolean;
    hasUpper: boolean;
    hasLower: boolean;
    hasNumber: boolean;
    hasSymbol: boolean;
  };
}

/**
 * Evaluates password strength and returns individual requirement checks
 * alongside a 0-4 score and human-readable label.
 */
export function evaluatePasswordStrength(password: string): PasswordStrengthResult {
  const pwd = password || '';
  const checks = {
    minLength: pwd.length >= 8,
    hasUpper: /[A-Z]/.test(pwd),
    hasLower: /[a-z]/.test(pwd),
    hasNumber: /[0-9]/.test(pwd),
    hasSymbol: /[^A-Za-z0-9]/.test(pwd),
  };

  let passCount = 0;
  if (checks.minLength) passCount++;
  if (checks.hasUpper && checks.hasLower) passCount++;
  if (checks.hasNumber) passCount++;
  if (checks.hasSymbol) passCount++;

  let score: 0 | 1 | 2 | 3 | 4 = 0;
  if (pwd.length === 0) {
    score = 0;
  } else if (!checks.minLength || passCount <= 1) {
    score = 1;
  } else if (passCount === 2) {
    score = 2;
  } else if (passCount === 3) {
    score = 3;
  } else {
    score = 4;
  }

  const labels: Record<0 | 1 | 2 | 3 | 4, PasswordStrengthResult['label']> = {
    0: 'Weak',
    1: 'Weak',
    2: 'Fair',
    3: 'Good',
    4: 'Strong',
  };

  const label = pwd.length >= 12 && score === 4 ? 'Very Strong' : labels[score];

  return { score, label, checks };
}

/**
 * Pure validator for the login screen.
 * Returns a map of field name -> error message.
 */
export function validateLoginStep(input: {
  email?: string;
  password?: string;
}): Record<string, string> {
  const errors: Record<string, string> = {};
  const email = input.email?.trim() ?? '';
  const password = input.password ?? '';

  if (!email) {
    errors.email = 'Email address is required.';
  } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    errors.email = 'Please enter a valid email address.';
  }

  if (!password) {
    errors.password = 'Password is required.';
  }

  return errors;
}

/**
 * Pure validator for Registration Step 1 (Personal & Credentials).
 * Enforces strict name, email, and password complexity rules.
 */
export function validateRegistrationStep1(input: {
  firstName?: string;
  lastName?: string;
  email?: string;
  password?: string;
  confirmPassword?: string;
}): Record<string, string> {
  const errors: Record<string, string> = {};
  const firstName = input.firstName?.trim() ?? '';
  const lastName = input.lastName?.trim() ?? '';
  const email = input.email?.trim() ?? '';
  const password = input.password ?? '';
  const confirmPassword = input.confirmPassword ?? '';

  if (!firstName) {
    errors.firstName = 'First name is required.';
  } else if (firstName.length < 2) {
    errors.firstName = 'First name must be at least 2 characters.';
  }

  if (!lastName) {
    errors.lastName = 'Last name is required.';
  }

  if (!email) {
    errors.email = 'Email address is required.';
  } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    errors.email = 'Please enter a valid email address.';
  }

  if (!password) {
    errors.password = 'Password is required.';
  } else {
    const strength = evaluatePasswordStrength(password);
    if (!strength.checks.minLength) {
      errors.password = 'Password must be at least 8 characters long.';
    } else if (!strength.checks.hasUpper || !strength.checks.hasLower) {
      errors.password = 'Password must include uppercase and lowercase letters.';
    } else if (!strength.checks.hasNumber) {
      errors.password = 'Password must include at least one number.';
    } else if (!strength.checks.hasSymbol) {
      errors.password = 'Password must include at least one symbol or special character.';
    }
  }

  if (!confirmPassword) {
    errors.confirmPassword = 'Please confirm your password.';
  } else if (password && password !== confirmPassword) {
    errors.confirmPassword = 'Passwords do not match.';
  }

  return errors;
}

/**
 * Pure validator for Registration Step 2 (Institutional & Academic Background).
 * Enforces valid MSGI college codes, department selection, and graduation year range.
 */
export function validateRegistrationStep2(input: {
  institutionCode?: string;
  departmentId?: string;
  graduationYear?: number | string;
  role?: string;
}): Record<string, string> {
  const errors: Record<string, string> = {};
  const code = input.institutionCode?.trim();
  const dept = input.departmentId?.trim();
  const minGradYear = MIN_GRADUATION_YEAR;
  const maxGradYear = getMaxGraduationYear();

  if (!code) {
    errors.institutionCode = 'Please select your institution (MSEC, MSSM, or MCW).';
  } else if (!INSTITUTION_CODES.includes(code as InstitutionCode)) {
    errors.institutionCode = 'Invalid institution. Choose MSEC, MSSM, or MCW.';
  }

  if (!dept) {
    errors.departmentId = 'Please select your department.';
  }

  const gradYearNum =
    typeof input.graduationYear === 'string'
      ? parseInt(input.graduationYear, 10)
      : input.graduationYear;

  if (!gradYearNum || isNaN(gradYearNum)) {
    errors.graduationYear = 'Graduation year is required.';
  } else if (gradYearNum < minGradYear || gradYearNum > maxGradYear) {
    errors.graduationYear = `Graduation year must be between ${minGradYear} and ${maxGradYear}.`;
  }

  if (input.role && !['alumni', 'student', 'admin'].includes(input.role)) {
    errors.role = 'Role must be alumni or student.';
  }

  return errors;
}

export type OnboardingStep =
  | 'welcome'
  | 'email_verification'
  | 'profile_setup'
  | 'alumni_verification'
  | 'completed';

export interface OnboardingStatus {
  currentStep: OnboardingStep;
  completedSteps: OnboardingStep[];
  completionPercent: number;
  isEmailConfirmed: boolean;
  isProfileComplete: boolean;
  verificationStatus: 'none' | 'pending' | 'approved' | 'rejected';
  shouldShowWalkthrough: boolean;
}

/**
 * Computes the authenticated user's current onboarding walkthrough status,
 * completed steps, completion percentage, and whether the walkthrough modal/screen
 * should be displayed.
 */
export async function getOnboardingStatus(): Promise<OnboardingStatus> {
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return {
      currentStep: 'welcome',
      completedSteps: [],
      completionPercent: 0,
      isEmailConfirmed: false,
      isProfileComplete: false,
      verificationStatus: 'none',
      shouldShowWalkthrough: true,
    };
  }

  const isEmailConfirmed = Boolean(user.email_confirmed_at || (user as any).confirmed_at);

  if (!isEmailConfirmed) {
    return {
      currentStep: 'email_verification',
      completedSteps: ['welcome'],
      completionPercent: 20,
      isEmailConfirmed: false,
      isProfileComplete: false,
      verificationStatus: 'none',
      shouldShowWalkthrough: true,
    };
  }

  const [profileRes, academicRes, verifRes] = await Promise.all([
    supabase.from('profiles').select('*').eq('user_id', user.id).maybeSingle(),
    supabase.from('academic_records').select('id, department_id, graduation_year').eq('user_id', user.id),
    supabase
      .from('alumni_verifications')
      .select('status')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  const profile = profileRes.data as (Profile & { walkthrough_completed?: boolean }) | null;
  const academicRecords = (academicRes.data ?? []) as Array<{ id: string; department_id: string | null; graduation_year: number | null }>;
  const rawStatus = verifRes.data?.status;
  const verificationStatus: 'none' | 'pending' | 'approved' | 'rejected' =
    rawStatus === 'approved' || rawStatus === 'pending' || rawStatus === 'rejected'
      ? rawStatus
      : 'none';

  const isProfileComplete = Boolean(
    profile && profile.full_name && academicRecords.length > 0 && academicRecords[0].department_id
  );

  // If walkthrough is explicitly marked completed in DB
  if (profile?.walkthrough_completed === true) {
    return {
      currentStep: 'completed',
      completedSteps: [
        'welcome',
        'email_verification',
        'profile_setup',
        'alumni_verification',
        'completed',
      ],
      completionPercent: 100,
      isEmailConfirmed: true,
      isProfileComplete,
      verificationStatus,
      shouldShowWalkthrough: false,
    };
  }

  // Progressively calculate step and completion %
  if (!isProfileComplete) {
    return {
      currentStep: 'profile_setup',
      completedSteps: ['welcome', 'email_verification'],
      completionPercent: 45,
      isEmailConfirmed: true,
      isProfileComplete: false,
      verificationStatus,
      shouldShowWalkthrough: true,
    };
  }

  if (verificationStatus === 'none') {
    return {
      currentStep: 'alumni_verification',
      completedSteps: ['welcome', 'email_verification', 'profile_setup'],
      completionPercent: 75,
      isEmailConfirmed: true,
      isProfileComplete: true,
      verificationStatus: 'none',
      shouldShowWalkthrough: true,
    };
  }

  // If verification submitted (pending/approved/rejected) but walkthrough not explicitly marked
  return {
    currentStep: 'completed',
    completedSteps: [
      'welcome',
      'email_verification',
      'profile_setup',
      'alumni_verification',
    ],
    completionPercent: 95,
    isEmailConfirmed: true,
    isProfileComplete: true,
    verificationStatus,
    shouldShowWalkthrough: verificationStatus !== 'approved',
  };
}

/**
 * Marks the onboarding walkthrough as completed for the current authenticated user.
 */
export async function markWalkthroughCompleted(): Promise<void> {
  const user = await requireAuthenticatedUser();

  const { error } = await supabase
    .from('profiles')
    .update({
      walkthrough_completed: true,
      walkthrough_completed_at: new Date().toISOString(),
    })
    .eq('user_id', user.id);

  if (error) throw error;
}

export interface SaveOnboardingAcademicInput {
  institutionCode: InstitutionCode;
  departmentId: string;
  graduationYear: number;
  degree?: string;
  specialization?: string;
  role?: 'alumni' | 'student';
}

/**
 * Persists institutional choice and department academic details during the onboarding walkthrough.
 * Updates public.profiles and inserts or updates public.academic_records.
 */
export async function saveOnboardingAcademicStep(
  input: SaveOnboardingAcademicInput
): Promise<{
  profile: Profile;
  academicRecord: AcademicRecord;
}> {
  const user = await requireAuthenticatedUser();

  // 1. Update institution_code and optional role on public.profiles
  const { data: updatedProfile, error: profErr } = await supabase
    .from('profiles')
    .update({
      institution_code: input.institutionCode,
      ...(input.role ? { role: input.role } : {}),
      updated_at: new Date().toISOString(),
    })
    .eq('user_id', user.id)
    .select()
    .single();

  if (profErr) throw profErr;

  // 2. Check if user already has an academic record
  const { data: existingRecords, error: fetchErr } = await supabase
    .from('academic_records')
    .select('id')
    .eq('user_id', user.id)
    .limit(1);

  if (fetchErr) throw fetchErr;

  let record: AcademicRecord;

  if (existingRecords && existingRecords.length > 0) {
    const recordId = existingRecords[0].id;
    const { data, error } = await supabase
      .from('academic_records')
      .update({
        department_id: input.departmentId,
        graduation_year: input.graduationYear,
        degree: input.degree ?? null,
        specialization: input.specialization ?? null,
      })
      .eq('id', recordId)
      .select()
      .single();

    if (error) throw error;
    record = data as AcademicRecord;
  } else {
    const isStudent = (input.role ?? updatedProfile.role) === 'student';
    const { data, error } = await supabase
      .from('academic_records')
      .insert({
        user_id: user.id,
        department_id: input.departmentId,
        graduation_year: input.graduationYear,
        degree: input.degree ?? null,
        specialization: input.specialization ?? null,
        is_current: isStudent,
      })
      .select()
      .single();

    if (error) throw error;
    record = data as AcademicRecord;
  }

  return {
    profile: updatedProfile as Profile,
    academicRecord: record,
  };
}

/**
 * Resends the Supabase signup confirmation email with friendly error message formatting.
 */
export async function resendConfirmationEmail(email: string): Promise<{
  success: boolean;
  message: string;
}> {
  const cleanEmail = email.trim();
  if (!cleanEmail) {
    return { success: false, message: 'Please enter a valid email address.' };
  }

  try {
    const { error } = await supabase.auth.resend({
      type: 'signup',
      email: cleanEmail,
    });

    if (error) {
      const msg = error.message.toLowerCase();
      if (
        msg.includes('rate limit') ||
        msg.includes('over_email_send_rate_limit') ||
        (error as any).status === 429
      ) {
        return {
          success: false,
          message:
            'A confirmation email was sent recently. Please wait a minute before requesting another.',
        };
      }

      return {
        success: false,
        message: error.message || 'Could not resend confirmation email. Please try again.',
      };
    }

    return {
      success: true,
      message:
        'A fresh confirmation link has been sent to your email. Please check your inbox and spam folder.',
    };
  } catch (err) {
    return {
      success: false,
      message:
        err instanceof Error ? err.message : 'Failed to send confirmation email.',
    };
  }
}
