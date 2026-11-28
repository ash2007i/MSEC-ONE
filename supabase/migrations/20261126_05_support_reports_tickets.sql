-- ==============================================================================
-- MSGI One Migration: 20261126_05_support_reports_tickets.sql
-- Description:
--   1. Support tickets, ticket messages, and content reports tables
--   2. Auto ticket_code sequence & trigger (e.g. MSGI-1001)
--   3. Row Level Security policies for users and admins
--   4. Public ticket creation RPC for anonymous / pre-login visitors
--   5. Auto-notification trigger on admin ticket replies
-- ==============================================================================

-- 1. Sequence for human-readable ticket code
CREATE SEQUENCE IF NOT EXISTS public.support_ticket_seq START 1001;

-- 2. Trigger function to auto-assign ticket_code
CREATE OR REPLACE FUNCTION public.generate_ticket_code()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.ticket_code IS NULL OR trim(NEW.ticket_code) = '' THEN
    NEW.ticket_code := 'MSGI-' || nextval('public.support_ticket_seq')::text;
  END IF;
  RETURN NEW;
END;
$$;

-- 3. Support Tickets Table
CREATE TABLE IF NOT EXISTS public.support_tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_code text UNIQUE,
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  contact_name text NOT NULL,
  contact_email text NOT NULL,
  category text NOT NULL CHECK (category IN ('account', 'verification', 'bug', 'safety', 'general', 'feedback')),
  priority text NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'waiting_user', 'resolved', 'closed')),
  subject text NOT NULL,
  description text NOT NULL,
  ai_summary text,
  assigned_admin_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz
);

DROP TRIGGER IF EXISTS trg_support_ticket_code ON public.support_tickets;
CREATE TRIGGER trg_support_ticket_code
  BEFORE INSERT ON public.support_tickets
  FOR EACH ROW
  EXECUTE FUNCTION public.generate_ticket_code();

-- 4. Ticket Messages Table
CREATE TABLE IF NOT EXISTS public.ticket_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid NOT NULL REFERENCES public.support_tickets(id) ON DELETE CASCADE,
  sender_type text NOT NULL CHECK (sender_type IN ('user', 'admin', 'ai_bot', 'system')),
  sender_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  message text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 5. Content Reports Table
CREATE TABLE IF NOT EXISTS public.content_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  target_type text NOT NULL CHECK (target_type IN ('user', 'post', 'comment', 'message', 'opportunity')),
  target_id text NOT NULL,
  reason text NOT NULL CHECK (reason IN ('spam', 'harassment', 'impersonation', 'inappropriate', 'scam', 'other')),
  details text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'reviewing', 'action_taken', 'dismissed')),
  reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  admin_notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz
);

-- 6. Indexes
CREATE INDEX IF NOT EXISTS idx_support_tickets_user_id ON public.support_tickets (user_id);
CREATE INDEX IF NOT EXISTS idx_support_tickets_status ON public.support_tickets (status);
CREATE INDEX IF NOT EXISTS idx_support_tickets_code ON public.support_tickets (ticket_code);
CREATE INDEX IF NOT EXISTS idx_ticket_messages_ticket_id ON public.ticket_messages (ticket_id, created_at);
CREATE INDEX IF NOT EXISTS idx_content_reports_reporter ON public.content_reports (reporter_id);
CREATE INDEX IF NOT EXISTS idx_content_reports_status ON public.content_reports (status);
CREATE INDEX IF NOT EXISTS idx_content_reports_target ON public.content_reports (target_type, target_id);

-- 7. Enable Row Level Security (RLS)
ALTER TABLE public.support_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ticket_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.content_reports ENABLE ROW LEVEL SECURITY;

-- Support Tickets Policies
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'support_tickets' AND policyname = 'tickets_select_policy') THEN
    CREATE POLICY tickets_select_policy ON public.support_tickets
      FOR SELECT USING (
        auth.uid() = user_id
        OR EXISTS (SELECT 1 FROM public.profiles WHERE profiles.user_id = auth.uid() AND profiles.role = 'admin')
      );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'support_tickets' AND policyname = 'tickets_insert_policy') THEN
    CREATE POLICY tickets_insert_policy ON public.support_tickets
      FOR INSERT WITH CHECK (
        auth.uid() = user_id
        OR auth.uid() IS NULL
        OR EXISTS (SELECT 1 FROM public.profiles WHERE profiles.user_id = auth.uid() AND profiles.role = 'admin')
      );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'support_tickets' AND policyname = 'tickets_update_policy') THEN
    CREATE POLICY tickets_update_policy ON public.support_tickets
      FOR UPDATE USING (
        (auth.uid() = user_id AND status != 'closed')
        OR EXISTS (SELECT 1 FROM public.profiles WHERE profiles.user_id = auth.uid() AND profiles.role = 'admin')
      );
  END IF;
END $$;

-- Ticket Messages Policies
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'ticket_messages' AND policyname = 'ticket_messages_select_policy') THEN
    CREATE POLICY ticket_messages_select_policy ON public.ticket_messages
      FOR SELECT USING (
        EXISTS (
          SELECT 1 FROM public.support_tickets t
          WHERE t.id = ticket_messages.ticket_id
            AND (t.user_id = auth.uid() OR EXISTS (SELECT 1 FROM public.profiles WHERE profiles.user_id = auth.uid() AND profiles.role = 'admin'))
        )
      );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'ticket_messages' AND policyname = 'ticket_messages_insert_policy') THEN
    CREATE POLICY ticket_messages_insert_policy ON public.ticket_messages
      FOR INSERT WITH CHECK (
        EXISTS (
          SELECT 1 FROM public.support_tickets t
          WHERE t.id = ticket_messages.ticket_id
            AND (t.user_id = auth.uid() OR EXISTS (SELECT 1 FROM public.profiles WHERE profiles.user_id = auth.uid() AND profiles.role = 'admin'))
        )
      );
  END IF;
END $$;

-- Content Reports Policies
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'content_reports' AND policyname = 'reports_select_policy') THEN
    CREATE POLICY reports_select_policy ON public.content_reports
      FOR SELECT USING (
        auth.uid() = reporter_id
        OR EXISTS (SELECT 1 FROM public.profiles WHERE profiles.user_id = auth.uid() AND profiles.role = 'admin')
      );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'content_reports' AND policyname = 'reports_insert_policy') THEN
    CREATE POLICY reports_insert_policy ON public.content_reports
      FOR INSERT WITH CHECK (auth.uid() = reporter_id);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'content_reports' AND policyname = 'reports_update_policy') THEN
    CREATE POLICY reports_update_policy ON public.content_reports
      FOR UPDATE USING (
        EXISTS (SELECT 1 FROM public.profiles WHERE profiles.user_id = auth.uid() AND profiles.role = 'admin')
      );
  END IF;
END $$;

-- 8. Controlled RPC for creating public tickets (supports logged-in or logged-out users securely)
CREATE OR REPLACE FUNCTION public.create_public_contact_ticket(
  p_contact_name text,
  p_contact_email text,
  p_category text,
  p_subject text,
  p_description text,
  p_priority text DEFAULT 'normal',
  p_ai_summary text DEFAULT NULL
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ticket record;
BEGIN
  IF p_contact_name IS NULL OR trim(p_contact_name) = '' THEN
    RAISE EXCEPTION 'Contact name is required';
  END IF;
  IF p_contact_email IS NULL OR trim(p_contact_email) = '' THEN
    RAISE EXCEPTION 'Contact email is required';
  END IF;
  IF p_subject IS NULL OR trim(p_subject) = '' THEN
    RAISE EXCEPTION 'Subject is required';
  END IF;
  IF p_description IS NULL OR trim(p_description) = '' THEN
    RAISE EXCEPTION 'Description is required';
  END IF;

  INSERT INTO public.support_tickets (
    user_id,
    contact_name,
    contact_email,
    category,
    priority,
    status,
    subject,
    description,
    ai_summary
  ) VALUES (
    auth.uid(),
    trim(p_contact_name),
    trim(lower(p_contact_email)),
    COALESCE(p_category, 'general'),
    COALESCE(p_priority, 'normal'),
    'open',
    trim(p_subject),
    trim(p_description),
    p_ai_summary
  )
  RETURNING * INTO v_ticket;

  INSERT INTO public.ticket_messages (
    ticket_id,
    sender_type,
    sender_id,
    message
  ) VALUES (
    v_ticket.id,
    'user',
    auth.uid(),
    trim(p_description)
  );

  RETURN row_to_json(v_ticket);
END;
$$;

GRANT EXECUTE ON FUNCTION public.create_public_contact_ticket(text, text, text, text, text, text, text) TO anon, authenticated;

-- 9. Auto-Notification Trigger for Admin Replies
CREATE OR REPLACE FUNCTION public.handle_admin_ticket_reply_notification()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  ticket_record record;
BEGIN
  IF NEW.sender_type = 'admin' THEN
    SELECT user_id, ticket_code INTO ticket_record
    FROM public.support_tickets
    WHERE id = NEW.ticket_id;

    IF ticket_record.user_id IS NOT NULL THEN
      INSERT INTO public.notifications (
        user_id,
        actor_id,
        type,
        title,
        body,
        target_type,
        target_id
      ) VALUES (
        ticket_record.user_id,
        NEW.sender_id,
        'support_ticket',
        'Support Ticket Update (' || ticket_record.ticket_code || ')',
        substring(NEW.message from 1 for 120),
        'ticket',
        NEW.ticket_id::text
      );
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_admin_ticket_reply ON public.ticket_messages;
CREATE TRIGGER trg_notify_admin_ticket_reply
  AFTER INSERT ON public.ticket_messages
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_admin_ticket_reply_notification();
