import { requireAuthenticatedUser, supabase } from './supabase';
import type { InstitutionCode } from './onboarding';

export type AccessCodeStatus = 'active' | 'used' | 'revoked' | 'expired';

export type AccessCodeErrorCode =
  | 'invalid-code'
  | 'used-code'
  | 'expired-code'
  | 'revoked-code'
  | 'institution-mismatch'
  | 'membership-mismatch'
  | 'verification-failed'
  | 'server';

export interface AlumniAccessCode {
  id: string;
  code: string;
  expectedFullName: string;
  institutionCode: InstitutionCode;
  departmentName: string | null;
  graduationYear: number;
  assignedEmail: string | null;
  status: AccessCodeStatus;
  expiresAt: string | null;
  usedBy: string | null;
  usedAt: string | null;
  createdAt: string;
}

const PREFIX_MAP: Record<InstitutionCode, string> = {
  MSEC: 'Msec',
  MSSM: 'Mssm',
  MCW: 'Mcw',
};

// Excludes confusing lookalikes (0/O, 1/l/I) for easier mobile typing
const CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz';

function randomSegment(length: number): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return out;
}

export function generateAlumniCode(institutionCode: InstitutionCode): string {
  const prefix = PREFIX_MAP[institutionCode] ?? 'Msec';
  return `${prefix}-${randomSegment(4)}-${randomSegment(4)}`;
}

function mapAccessCodeRow(row: any): AlumniAccessCode {
  return {
    id: row.id,
    code: row.code,
    expectedFullName: row.expected_full_name,
    institutionCode: row.institution_code as InstitutionCode,
    departmentName: row.department_name ?? null,
    graduationYear: Number(row.graduation_year),
    assignedEmail: row.assigned_email ?? null,
    status: row.status as AccessCodeStatus,
    expiresAt: row.expires_at ?? null,
    usedBy: row.used_by ?? null,
    usedAt: row.used_at ?? null,
    createdAt: row.created_at,
  };
}

export interface RedeemAccessCodeResult {
  ok: boolean;
  errorCode?: AccessCodeErrorCode;
}

export async function redeemAlumniAccessCode(input: {
  code: string;
  fullName: string;
  institutionCode: InstitutionCode;
  graduationYear: number;
}): Promise<RedeemAccessCodeResult> {
  const { data, error } = await supabase.rpc('redeem_alumni_access_code', {
    p_code: input.code,
    p_full_name: input.fullName.trim(),
    p_institution_code: input.institutionCode,
    p_graduation_year: input.graduationYear,
  });

  if (error) {
    console.error('redeem_alumni_access_code RPC error:', error);
    return { ok: false, errorCode: 'server' };
  }

  const payload = data as { ok?: boolean; error_code?: AccessCodeErrorCode } | null;
  if (payload?.ok === true) {
    return { ok: true };
  }

  return {
    ok: false,
    errorCode: payload?.error_code ?? 'verification-failed',
  };
}

export async function listAccessCodes(): Promise<AlumniAccessCode[]> {
  await requireAuthenticatedUser();
  const { data, error } = await supabase
    .from('alumni_access_codes')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) throw error;
  return (data ?? []).map(mapAccessCodeRow);
}

export async function createAccessCode(input: {
  expectedFullName: string;
  institutionCode: InstitutionCode;
  departmentName?: string;
  graduationYear: number;
  assignedEmail?: string;
  customCode?: string;
  expiresInDays?: number;
}): Promise<AlumniAccessCode> {
  const admin = await requireAuthenticatedUser();
  const cleanName = input.expectedFullName.trim();
  if (!cleanName) throw new Error('Alumnus full name is required.');

  const code = input.customCode?.trim() || generateAlumniCode(input.institutionCode);
  const expiresAt =
    input.expiresInDays && input.expiresInDays > 0
      ? new Date(Date.now() + input.expiresInDays * 24 * 60 * 60 * 1000).toISOString()
      : null;

  const { data, error } = await supabase
    .from('alumni_access_codes')
    .insert({
      code,
      expected_full_name: cleanName,
      institution_code: input.institutionCode,
      department_name: input.departmentName?.trim() || null,
      graduation_year: input.graduationYear,
      assigned_email: input.assignedEmail?.trim().toLowerCase() || null,
      expires_at: expiresAt,
      created_by: admin.id,
      status: 'active',
    })
    .select()
    .single();

  if (error) throw error;
  return mapAccessCodeRow(data);
}

export async function revokeAccessCode(codeId: string): Promise<void> {
  await requireAuthenticatedUser();
  const { error } = await supabase
    .from('alumni_access_codes')
    .update({ status: 'revoked' })
    .eq('id', codeId)
    .eq('status', 'active');

  if (error) throw error;
}