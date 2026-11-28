-- ==============================================================================
-- MSGI One Migration: 20261126_02_onboarding_walkthrough.sql
-- Description:
--   1. Add onboarding & institution columns to public.profiles
--   2. Add check constraint and indexes for institution_code and walkthrough state
-- ==============================================================================

-- 1. Add columns to public.profiles if not present
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS institution_code text,
  ADD COLUMN IF NOT EXISTS walkthrough_completed boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS walkthrough_completed_at timestamptz;

-- 2. Add check constraint to restrict institution_code to valid MSGI colleges
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'check_institution_code'
      AND conrelid = 'public.profiles'::regclass
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT check_institution_code
      CHECK (institution_code IN ('MSEC', 'MSSM', 'MCW') OR institution_code IS NULL);
  END IF;
END $$;

-- 3. Create indexes for quick lookup by institution and walkthrough status
CREATE INDEX IF NOT EXISTS idx_profiles_institution_code
  ON public.profiles (institution_code);

CREATE INDEX IF NOT EXISTS idx_profiles_walkthrough_completed
  ON public.profiles (walkthrough_completed);

COMMENT ON COLUMN public.profiles.institution_code
  IS 'MSGI college code: MSEC (Engineering), MSSM (Management), or MCW (Women Arts/Science).';

COMMENT ON COLUMN public.profiles.walkthrough_completed
  IS 'Tracks whether the alumni has completed the initial onboarding walkthrough.';
