import type { User } from '@supabase/supabase-js';
import { supabase } from './supabase';
import {
  normalizeAuthError,
  signIn as backendSignIn,
  signInWithGoogle as backendSignInWithGoogle,
  signOut as backendSignOut,
} from './auth';
import { getMyFullProfile, type FullProfile, type Profile } from './profile';
import type { InstitutionCode } from './onboarding';
import { exchangeRecoveryCode, requestPasswordReset } from './passwordReset';
import {
  deleteNotification,
  getNotifications,
  type AppNotification,
} from './notifications';
import { createSupportTicket, type TicketCategory } from './support';
import {
  AuthFlowError,
  institutions,
  type MembershipAuthService,
  type MembershipDetails,
  type MembershipSession,
} from '../auth/model';
import {
  ServiceUnavailableError,
  type AppServices,
  type AuthService,
  type NetworkNotification,
  type NotificationKind,
  type NotificationService,
  type NotificationTarget,
  type SupportService,
} from '../network/services';
import { createSampleAccount, type AccountInfo } from '../settings/model';

// ============================================================================
// UUID <-> Positive Safe Integer Registry (for Ash's UI numeric ID validators)
// ============================================================================

const numericToUuidMap = new Map<number, string>();
const uuidToNumericMap = new Map<string, number>();

export function uuidToNumericId(uuid: string): number {
  const existing = uuidToNumericMap.get(uuid);
  if (existing) return existing;

  let hash = 2166136261;
  for (let i = 0; i < uuid.length; i++) {
    hash ^= uuid.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  let num = ((hash >>> 0) % 2147483646) + 1;
  while (numericToUuidMap.has(num) && numericToUuidMap.get(num) !== uuid) {
    num = (num % 2147483646) + 1;
  }
  uuidToNumericMap.set(uuid, num);
  numericToUuidMap.set(num, uuid);
  return num;
}

export function numericIdToUuid(id: number): string | null {
  return numericToUuidMap.get(id) ?? null;
}

// ============================================================================
// Institution & Pending Registration Helpers
// ============================================================================

const PENDING_REG_KEY = 'msgi_one_pending_reg';

const INSTITUTION_TO_CODE: Record<string, InstitutionCode> = {
  'Meenakshi Sundararajan Engineering College': 'MSEC',
  'Meenakshi Sundararajan School of Management': 'MSSM',
  'Meenakshi College for Women': 'MCW',
  MSEC: 'MSEC',
  MSSM: 'MSSM',
  MCW: 'MCW',
};

const CODE_TO_INSTITUTION: Record<string, string> = {
  MSEC: institutions[0],
  MSSM: institutions[1],
  MCW: institutions[2],
};

function toInstitutionCode(
  nameOrCode?: string | null,
): InstitutionCode | undefined {
  if (!nameOrCode) return undefined;
  return INSTITUTION_TO_CODE[nameOrCode.trim()];
}

function toInstitutionName(codeOrName?: string | null): string {
  if (!codeOrName) return '';
  const trimmed = codeOrName.trim();
  return CODE_TO_INSTITUTION[trimmed] ?? trimmed;
}

type PendingRegState = {
  email: string;
  details: Partial<MembershipDetails>;
};

function readPendingReg(): PendingRegState | null {
  try {
    const raw = sessionStorage.getItem(PENDING_REG_KEY);
    return raw ? (JSON.parse(raw) as PendingRegState) : null;
  } catch {
    return null;
  }
}

function writePendingReg(state: PendingRegState | null): void {
  try {
    if (!state) sessionStorage.removeItem(PENDING_REG_KEY);
    else sessionStorage.setItem(PENDING_REG_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage errors in restricted webviews
  }
}

function assertNotAborted(signal: AbortSignal): void {
  if (signal.aborted) {
    throw new DOMException('Request aborted', 'AbortError');
  }
}

function formatRoleLabel(role?: string | null): string {
  if (!role) return 'Alumni';
  if (role === 'admin') return 'Admin';
  if (role === 'student') return 'Student';
  return 'Alumni';
}

function buildAccountInfo(
  userId: string,
  email: string,
  profile: Profile | null,
  fallbackName?: string,
): AccountInfo {
  const base = createSampleAccount();
  const resolvedName =
    profile?.full_name?.trim() ||
    fallbackName?.trim() ||
    email.split('@')[0] ||
    base.fullName;

  return {
    ...base,
    id: uuidToNumericId(userId),
    fullName: resolvedName,
    email,
    role: formatRoleLabel(profile?.role),
    avatar: profile?.avatar_url || base.avatar,
    verified: true,
  };
}

function extractPendingDetails(
  user: User,
  full: FullProfile | null,
  pending: PendingRegState | null,
): Partial<MembershipDetails> {
  const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
  const fullName =
    pending?.details.fullName ||
    full?.profile.full_name ||
    String(meta.full_name ?? meta.name ?? '');
  const birthYear =
    pending?.details.birthYear ||
    (meta.birth_year ? String(meta.birth_year) : '');
  const graduationYear =
    pending?.details.graduationYear ||
    (full?.academicRecords?.[0]?.graduation_year
      ? String(full.academicRecords[0].graduation_year)
      : meta.graduation_year
        ? String(meta.graduation_year)
        : '');
  const institution =
    pending?.details.institution ||
    toInstitutionName(
      full?.profile.institution_code ??
        (meta.institution as string | undefined) ??
        (meta.institution_code as string | undefined),
    );

  return {
    fullName: fullName.trim(),
    birthYear,
    graduationYear,
    institution,
  };
}

function isMemberVerified(profile: Profile | null): boolean {
  return Boolean(profile && (profile.is_verified || profile.role === 'admin'));
}

function mapAuthErrorToFlowError(err: unknown): AuthFlowError {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  if (msg.includes('invalid login') || msg.includes('invalid_grant')) {
    return new AuthFlowError('invalid-credentials');
  }
  if (msg.includes('already registered') || msg.includes('already exists')) {
    return new AuthFlowError('email-registered');
  }
  if (msg.includes('network') || msg.includes('failed to fetch')) {
    return new AuthFlowError('network');
  }
  if (msg.includes('expired') || msg.includes('otp_expired')) {
    return new AuthFlowError('expired-code');
  }
  return new AuthFlowError('server');
}

// ============================================================================
// 1. MembershipAuthService (Alumni Registry + Email Access Code Gate)
// ============================================================================

async function requestRegistryAccessCode(details: {
  fullName: string;
  birthYear: string;
  graduationYear: string;
  institution: string;
}): Promise<void> {
  const { data, error } = await supabase.rpc('request_alumni_access_code', {
    p_full_name: details.fullName.trim(),
    p_birth_year: Number(details.birthYear),
    p_graduation_year: Number(details.graduationYear),
    p_institution: details.institution.trim(),
  });

  if (error) {
    throw new ServiceUnavailableError(error.message);
  }

  const result = data as { matched?: boolean; message?: string } | null;
  if (!result?.matched) {
    throw new ServiceUnavailableError(
      result?.message ||
        'No matching MSGI alumni record found. Check your name, birth year, batch, and institution.',
    );
  }
}

const membershipAuthService: MembershipAuthService = {
  async getSession(signal) {
    assertNotAborted(signal);
    const { data, error } = await supabase.auth.getSession();
    assertNotAborted(signal);
    if (error) throw new AuthFlowError('server');

    const session = data.session;
    if (!session?.user) {
      return null;
    }

    const user = session.user;
    const email = user.email ?? '';
    const full = await getMyFullProfile().catch(() => null);
    assertNotAborted(signal);

    // Already-verified alumni & admins enter directly
    if (isMemberVerified(full?.profile ?? null)) {
      writePendingReg(null);
      return {
        status: 'verified',
        account: buildAccountInfo(
          user.id,
          email,
          full?.profile ?? null,
          String(
            user.user_metadata?.full_name ?? user.user_metadata?.name ?? '',
          ),
        ),
      };
    }

    // Require registry identity match before allowing the access-code screen
    const isRegistryMatched = Boolean(user.user_metadata?.registry_matched);
    const rawDetails = extractPendingDetails(user, full, readPendingReg());
    const details = isRegistryMatched
      ? rawDetails
      : {
          fullName: rawDetails.fullName ?? '',
          birthYear: '',
          graduationYear: '',
          institution: '',
        };
    writePendingReg({ email, details });
    return {
      status: 'pending',
      email,
      details,
    };
  },

  async register(input, signal) {
    assertNotAborted(signal);
    const institutionCode = toInstitutionCode(input.institution);
    const graduationYear = Number(input.graduationYear) || null;
    const cleanEmail = input.email.trim();
    const cleanName = input.fullName.trim();

    try {
      const { data, error } = await supabase.auth.signUp({
        email: cleanEmail,
        password: input.password,
        options: {
          data: {
            full_name: cleanName,
            role: 'alumni',
            birth_year: input.birthYear,
            graduation_year: graduationYear,
            institution_code: institutionCode ?? null,
            institution: input.institution,
          },
        },
      });
      assertNotAborted(signal);
      if (error) throw error;

      if (data.session?.user) {
        await supabase
          .from('profiles')
          .update({
            full_name: cleanName,
            is_verified: false,
            ...(institutionCode ? { institution_code: institutionCode } : {}),
            updated_at: new Date().toISOString(),
          })
          .eq('user_id', data.session.user.id);

        // Match against alumni_registry and trigger Brevo email with secret code
        await requestRegistryAccessCode({
          fullName: cleanName,
          birthYear: input.birthYear,
          graduationYear: input.graduationYear,
          institution: input.institution,
        });
        assertNotAborted(signal);

        await supabase.auth.updateUser({
          data: { registry_matched: true },
        });
        assertNotAborted(signal);
      }

      const pending: PendingRegState = {
        email: cleanEmail,
        details: {
          fullName: cleanName,
          birthYear: input.birthYear,
          graduationYear: input.graduationYear,
          institution: input.institution,
        },
      };
      writePendingReg(pending);

      return {
        status: 'pending',
        email: pending.email,
        details: pending.details,
      };
    } catch (err) {
      if (
        err instanceof ServiceUnavailableError ||
        err instanceof AuthFlowError
      ) {
        throw err;
      }
      throw mapAuthErrorToFlowError(err);
    }
  },

  async signIn({ email, password }, signal) {
    assertNotAborted(signal);
    try {
      const data = await backendSignIn(email, password);
      assertNotAborted(signal);
      if (!data.user) throw new AuthFlowError('invalid-credentials');

      const full = await getMyFullProfile().catch(() => null);
      assertNotAborted(signal);
      const userEmail = data.user.email ?? email.trim();

      if (isMemberVerified(full?.profile ?? null)) {
        writePendingReg(null);
        return {
          status: 'verified',
          account: buildAccountInfo(
            data.user.id,
            userEmail,
            full?.profile ?? null,
            String(data.user.user_metadata?.full_name ?? ''),
          ),
        };
      }

      // Signed in, but still needs registry match + valid access code
      const isRegistryMatched = Boolean(
        data.user.user_metadata?.registry_matched,
      );
      const rawDetails = extractPendingDetails(
        data.user,
        full,
        readPendingReg(),
      );
      const details = isRegistryMatched
        ? rawDetails
        : {
            fullName: rawDetails.fullName ?? '',
            birthYear: '',
            graduationYear: '',
            institution: '',
          };
      writePendingReg({ email: userEmail, details });
      return {
        status: 'pending',
        email: userEmail,
        details,
      };
    } catch (err) {
      const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
      if (msg.includes('email not confirmed')) {
        throw new ServiceUnavailableError(
          'Please confirm your email link first (or disable "Confirm email" in Supabase Auth for test accounts).',
        );
      }
      throw mapAuthErrorToFlowError(err);
    }
  },

  async signInGoogle(signal) {
    assertNotAborted(signal);
    try {
      await backendSignInWithGoogle();
    } catch {
      throw new AuthFlowError('google-failed');
    }
    return new Promise<MembershipSession>(() => {});
  },

  async completeProfile(details, signal) {
    assertNotAborted(signal);
    const { data, error } = await supabase.auth.getUser();
    assertNotAborted(signal);
    if (error || !data.user) throw new AuthFlowError('registration-failed');

    const institutionCode = toInstitutionCode(details.institution);
    const graduationYear = Number(details.graduationYear) || null;
    const cleanName = details.fullName.trim();

    // 1. Match identity against alumni_registry & queue secret code email to their Google/Auth email
    await requestRegistryAccessCode({
      fullName: cleanName,
      birthYear: details.birthYear,
      graduationYear: details.graduationYear,
      institution: details.institution,
    });
    assertNotAborted(signal);

    // 2. Save matched details & registry_matched flag to user metadata & profile
    await supabase.auth.updateUser({
      data: {
        full_name: cleanName,
        birth_year: details.birthYear,
        graduation_year: graduationYear,
        institution_code: institutionCode ?? null,
        institution: details.institution,
        registry_matched: true,
      },
    });
    assertNotAborted(signal);

    await supabase
      .from('profiles')
      .update({
        full_name: cleanName,
        ...(institutionCode ? { institution_code: institutionCode } : {}),
        updated_at: new Date().toISOString(),
      })
      .eq('user_id', data.user.id);

    const pending: PendingRegState = {
      email: data.user.email ?? '',
      details: { ...details, fullName: cleanName },
    };
    writePendingReg(pending);

    return {
      status: 'pending',
      email: pending.email,
      details: pending.details,
    };
  },

  async verifyAccessCode(code, signal) {
    assertNotAborted(signal);
    const { data: sessionData } = await supabase.auth.getSession();
    assertNotAborted(signal);

    const activeUser = sessionData.session?.user ?? null;
    if (!activeUser) {
      throw new ServiceUnavailableError(
        'No active sign-up session found. Please sign in again to verify your access code.',
      );
    }

    const { data: rpcData, error: rpcError } = await supabase.rpc(
      'verify_alumni_access_code',
      { p_access_code: code.trim() },
    );
    assertNotAborted(signal);

    if (rpcError) {
      throw new ServiceUnavailableError(rpcError.message);
    }

    const result = rpcData as { verified?: boolean; message?: string } | null;
    if (!result?.verified) {
      throw new ServiceUnavailableError(
        result?.message ||
          'Invalid access code. You cannot complete registration without the code sent to your email.',
      );
    }

    const fullAfter = await getMyFullProfile().catch(() => null);
    assertNotAborted(signal);
    const details = extractPendingDetails(
      activeUser,
      fullAfter,
      readPendingReg(),
    );
    writePendingReg(null);

    return {
      status: 'verified',
      account: buildAccountInfo(
        activeUser.id,
        activeUser.email ?? '',
        fullAfter?.profile ?? null,
        details.fullName,
      ),
    };
  },

  async signOut(signal) {
    assertNotAborted(signal);
    writePendingReg(null);
    await backendSignOut();
  },
};

// ============================================================================
// 2. AuthService (Ash's ForgotPassword)
// ============================================================================

export const SUPABASE_RECOVERY_SESSION_TOKEN = 'supabase-recovery-session';

const passwordAuthService: AuthService = {
  async requestPasswordReset(email, { signal }) {
    assertNotAborted(signal);
    const result = await requestPasswordReset(email, {
      redirectPath: '#/reset-password',
    });
    assertNotAborted(signal);
    if (!result.ok) {
      throw new ServiceUnavailableError(result.message);
    }
    return { accepted: true };
  },

  async validateResetToken(token, signal) {
    assertNotAborted(signal);
    if (!token) return 'invalid';

    if (token === SUPABASE_RECOVERY_SESSION_TOKEN) {
      const { data } = await supabase.auth.getSession();
      return data.session ? 'valid' : 'expired';
    }

    const exchanged = await exchangeRecoveryCode(token);
    assertNotAborted(signal);
    if (exchanged.ok) return 'valid';
    if (exchanged.message.toLowerCase().includes('expired')) return 'expired';
    return 'invalid';
  },

  async resetPassword({ password }, signal) {
    assertNotAborted(signal);
    const { data: sessionData } = await supabase.auth.getSession();
    if (!sessionData.session) {
      throw new ServiceUnavailableError(
        'Your reset session has expired. Please request a new reset link.',
      );
    }

    const { error } = await supabase.auth.updateUser({ password });
    assertNotAborted(signal);
    if (error) {
      throw new ServiceUnavailableError(normalizeAuthError(error));
    }

    try {
      await supabase.auth.signOut({ scope: 'others' } as never);
    } catch {
      // Optional scope revoke
    }
    return { updated: true };
  },
};

// ============================================================================
// 3. NotificationService (Ash's NotificationsPage + Header Bell)
// ============================================================================

function mapNotificationKind(
  type: string,
  targetType?: string | null,
): NotificationKind {
  switch ((type || '').trim().toLowerCase()) {
    case 'new_post':
    case 'post_created':
    case 'post':
      return 'new-post';
    case 'post_like':
      return 'post-liked';
    case 'post_comment':
      return 'post-commented';
    case 'post_mention':
      return 'post-mentioned';
    case 'message':
    case 'new_message':
    case 'chat_message':
      return 'message';
    case 'mentorship_request':
    case 'connection_request':
      return 'connection-request';
    case 'connection_accepted':
    case 'mentorship_accepted':
    case 'verification_status':
      return 'connection-accepted';
    case 'event_reminder':
    case 'event':
      return 'event';
    case 'opportunity':
      return 'opportunity';
    default:
      if (targetType === 'message') return 'message';
      if (targetType === 'feed') return 'new-post';
      if (targetType === 'event') return 'event';
      if (targetType === 'opportunity') return 'opportunity';
      return 'connection-accepted';
  }
}

function mapNotificationTarget(
  item: AppNotification,
): NotificationTarget | undefined {
  if (!item.targetType || !item.targetId) return undefined;
  const tid = item.targetId.trim();
  if (!tid) return undefined;

  if (item.targetType === 'profile') {
    return { type: 'profile', id: uuidToNumericId(tid) };
  }
  if (item.targetType === 'message') {
    return { type: 'message', id: uuidToNumericId(tid) };
  }
  if (item.targetType === 'feed') {
    return { type: 'feed', id: tid };
  }
  if (item.targetType === 'event') {
    return { type: 'event', id: tid };
  }
  if (item.targetType === 'opportunity') {
    return { type: 'opportunity', id: tid };
  }
  return undefined;
}

function toNetworkNotification(item: AppNotification): NetworkNotification {
  const kind = mapNotificationKind(item.type, item.targetType);
  const actorName =
    item.actor?.fullName?.trim() || item.title?.trim() || 'MSGI Member';
  const cleanBody = item.body?.trim() || '';
  const subjectText =
    kind === 'connection-accepted'
      ? ''
      : cleanBody;

  return {
    id: item.id,
    kind,
    actor: {
      name: actorName,
      ...(item.actor?.avatarUrl ? { image: item.actor.avatarUrl } : {}),
    },
    createdAt: item.createdAt,
    read: Boolean(item.isRead),
    ...(subjectText ? { subject: subjectText } : {}),
    ...(mapNotificationTarget(item)
      ? { target: mapNotificationTarget(item) }
      : {}),
  };
}

const notificationService: NotificationService = {
  async list(signal) {
    assertNotAborted(signal);
    const rows = await getNotifications({ limit: 50 });
    assertNotAborted(signal);
    return rows.map(toNetworkNotification);
  },

  async markRead(ids, signal) {
    assertNotAborted(signal);
    if (ids.length === 0) return { saved: true };
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) {
      throw new ServiceUnavailableError('You must be signed in.');
    }

    const { error } = await supabase
      .from('notifications')
      .update({ is_read: true, read_at: new Date().toISOString() })
      .in('id', ids)
      .eq('user_id', userData.user.id);

    assertNotAborted(signal);
    if (error) throw new ServiceUnavailableError(error.message);
    return { saved: true };
  },

  async dismiss(id, signal) {
    assertNotAborted(signal);
    await deleteNotification(id);
    assertNotAborted(signal);
    return { saved: true };
  },
};

// ============================================================================
// 4. SupportService (Ash's SupportPage & Settings Support)
// ============================================================================

const SUPPORT_CATEGORY_MAP: Record<string, TicketCategory> = {
  'Account and Login': 'account',
  'Profile Issues': 'verification',
  'Alumni Directory': 'general',
  'Community Feed': 'general',
  'Messaging and Inbox': 'general',
  Notifications: 'bug',
  'Technical Issues': 'bug',
  Other: 'general',
};

const supportService: SupportService = {
  async submit(input, signal) {
    assertNotAborted(signal);
    const category: TicketCategory =
      SUPPORT_CATEGORY_MAP[input.category] ?? 'general';

    let description = input.description.trim();
    if (input.attachment) {
      description += `\n\n[Attachment selected: ${input.attachment.name} (${Math.round(input.attachment.size / 1024)} KB)]`;
    }

    try {
      const { ticket } = await createSupportTicket({
        name: input.fullName,
        email: input.email,
        category,
        subject: input.subject,
        description,
      });
      assertNotAborted(signal);
      return { saved: true, reference: ticket.ticketCode };
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Could not save support request. Please try again.';
      throw new ServiceUnavailableError(msg);
    }
  },
};

export const supabaseAppServices: AppServices = {
  membershipAuth: membershipAuthService,
  auth: passwordAuthService,
  notifications: notificationService,
  support: supportService,
};