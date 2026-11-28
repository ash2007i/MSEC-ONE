-- 1. One-time Alumni Registration Codes table
CREATE TABLE IF NOT EXISTS public.alumni_access_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text UNIQUE NOT NULL,
  expected_full_name text NOT NULL,
  institution_code text NOT NULL CHECK (institution_code IN ('MSEC', 'MSSM', 'MCW')),
  department_name text,
  graduation_year integer NOT NULL CHECK (graduation_year >= 1950 AND graduation_year <= 2100),
  assigned_email text,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'used', 'revoked', 'expired')),
  expires_at timestamptz,
  used_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  used_at timestamptz,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_alumni_access_codes_code ON public.alumni_access_codes (code);
CREATE INDEX IF NOT EXISTS idx_alumni_access_codes_status ON public.alumni_access_codes (status);

-- 2. Strict RLS: regular users can NEVER read/dump unused codes; only admins manage them
ALTER TABLE public.alumni_access_codes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins manage alumni access codes" ON public.alumni_access_codes;
CREATE POLICY "Admins manage alumni access codes"
ON public.alumni_access_codes
FOR ALL
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.user_id = auth.uid() AND p.role = 'admin'
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.user_id = auth.uid() AND p.role = 'admin'
  )
);

-- 3. Atomic SECURITY DEFINER RPC to validate & redeem a one-time code
CREATE OR REPLACE FUNCTION public.redeem_alumni_access_code(
  p_code text,
  p_full_name text,
  p_institution_code text,
  p_graduation_year integer
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_user_email text;
  v_row public.alumni_access_codes%ROWTYPE;
  v_clean_code text := btrim(COALESCE(p_code, ''));
  v_dept_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error_code', 'verification-failed');
  END IF;

  IF v_clean_code = '' THEN
    RETURN jsonb_build_object('ok', false, 'error_code', 'invalid-code');
  END IF;

  -- Lock the matching row so two users cannot redeem the same code concurrently
  SELECT *
  INTO v_row
  FROM public.alumni_access_codes
  WHERE code = v_clean_code
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error_code', 'invalid-code');
  END IF;

  IF v_row.status = 'used' OR v_row.used_by IS NOT NULL THEN
    RETURN jsonb_build_object('ok', false, 'error_code', 'used-code');
  END IF;

  IF v_row.status = 'revoked' THEN
    RETURN jsonb_build_object('ok', false, 'error_code', 'revoked-code');
  END IF;

  IF v_row.status = 'expired' OR (v_row.expires_at IS NOT NULL AND v_row.expires_at < now()) THEN
    UPDATE public.alumni_access_codes
    SET status = 'expired'
    WHERE id = v_row.id AND status = 'active';
    RETURN jsonb_build_object('ok', false, 'error_code', 'expired-code');
  END IF;

  -- Check institution match
  IF upper(v_row.institution_code) <> upper(btrim(COALESCE(p_institution_code, ''))) THEN
    RETURN jsonb_build_object('ok', false, 'error_code', 'institution-mismatch');
  END IF;

  -- Check graduation year & college-record full name match
  IF v_row.graduation_year <> p_graduation_year
     OR lower(btrim(v_row.expected_full_name)) <> lower(btrim(COALESCE(p_full_name, ''))) THEN
    RETURN jsonb_build_object('ok', false, 'error_code', 'membership-mismatch');
  END IF;

  -- If the code is bound to a specific personal email, enforce it
  IF v_row.assigned_email IS NOT NULL AND btrim(v_row.assigned_email) <> '' THEN
    SELECT email INTO v_user_email FROM auth.users WHERE id = v_uid;
    IF lower(btrim(COALESCE(v_user_email, ''))) <> lower(btrim(v_row.assigned_email)) THEN
      RETURN jsonb_build_object('ok', false, 'error_code', 'membership-mismatch');
    END IF;
  END IF;

  -- Atomically mark the code as used
  UPDATE public.alumni_access_codes
  SET
    status = 'used',
    used_by = v_uid,
    used_at = now()
  WHERE id = v_row.id AND status = 'active';

  -- Activate & verify the user's alumni profile
  INSERT INTO public.profiles (
    user_id,
    full_name,
    role,
    account_status,
    is_verified,
    institution_code,
    updated_at
  )
  VALUES (
    v_uid,
    btrim(p_full_name),
    'alumni',
    'active',
    true,
    upper(v_row.institution_code),
    now()
  )
  ON CONFLICT (user_id) DO UPDATE SET
    full_name = EXCLUDED.full_name,
    role = CASE WHEN public.profiles.role = 'admin' THEN 'admin' ELSE 'alumni' END,
    account_status = 'active',
    is_verified = true,
    institution_code = EXCLUDED.institution_code,
    updated_at = now();

  -- Match department if present and upsert primary academic record
  IF v_row.department_name IS NOT NULL AND btrim(v_row.department_name) <> '' THEN
    SELECT id INTO v_dept_id
    FROM public.departments
    WHERE upper(COALESCE(code, '')) = upper(btrim(v_row.department_name))
       OR lower(name) LIKE '%' || lower(btrim(v_row.department_name)) || '%'
    LIMIT 1;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.academic_records WHERE user_id = v_uid) THEN
    INSERT INTO public.academic_records (
      user_id,
      department_id,
      specialization,
      graduation_year,
      is_current
    )
    VALUES (
      v_uid,
      v_dept_id,
      v_row.department_name,
      v_row.graduation_year,
      false
    );
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'code', v_row.code,
    'institution_code', v_row.institution_code,
    'graduation_year', v_row.graduation_year
  );
END;
$$;

REVOKE ALL ON FUNCTION public.redeem_alumni_access_code(text, text, text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.redeem_alumni_access_code(text, text, text, integer) TO authenticated;

-- 4. Seed initial test codes so you can test immediately
INSERT INTO public.alumni_access_codes (code, expected_full_name, institution_code, department_name, graduation_year)
VALUES
  ('Msec-Xs21-b7sg', 'Sam', 'MSEC', 'ECE', 2005),
  ('Msec-sU6d-as87', 'Kumar', 'MSEC', 'EEE', 2008),
  ('Msec-NHKU-89Kl', 'Mathesh', 'MSEC', 'CSE', 2010)
ON CONFLICT (code) DO NOTHING;