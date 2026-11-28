-- ==============================================================================
-- MSGI One Migration: 20261126_04_notifications.sql
-- Description:
--   1. Create public.notifications and public.device_push_tokens tables
--   2. Setup RLS policies and Realtime publication
--   3. Create auto-notification triggers for messages, post likes, comments,
--      alumni verifications, and mentorship requests.
-- ==============================================================================

-- 1. Create notifications table
CREATE TABLE IF NOT EXISTS public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  actor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  type text NOT NULL,
  title text NOT NULL,
  body text NOT NULL,
  target_type text,
  target_id text,
  is_read boolean NOT NULL DEFAULT false,
  read_at timestamptz,
  push_sent boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 2. Create device_push_tokens table
CREATE TABLE IF NOT EXISTS public.device_push_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  token text NOT NULL,
  platform text NOT NULL CHECK (platform IN ('android', 'ios', 'web')),
  device_label text,
  is_active boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_device_push_tokens_user_token UNIQUE (user_id, token)
);

-- 3. Indexes for rapid queries
CREATE INDEX IF NOT EXISTS idx_notifications_user_read_created
  ON public.notifications (user_id, is_read, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_notifications_user_id
  ON public.notifications (user_id);

CREATE INDEX IF NOT EXISTS idx_notifications_actor_id
  ON public.notifications (actor_id);

CREATE INDEX IF NOT EXISTS idx_device_push_tokens_user
  ON public.device_push_tokens (user_id, is_active);

CREATE INDEX IF NOT EXISTS idx_device_push_tokens_token
  ON public.device_push_tokens (token);

-- 4. Enable Row Level Security (RLS)
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.device_push_tokens ENABLE ROW LEVEL SECURITY;

-- Notifications RLS Policies
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'notifications' AND policyname = 'notifications_select_own'
  ) THEN
    CREATE POLICY notifications_select_own ON public.notifications
      FOR SELECT USING (auth.uid() = user_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'notifications' AND policyname = 'notifications_update_own'
  ) THEN
    CREATE POLICY notifications_update_own ON public.notifications
      FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'notifications' AND policyname = 'notifications_delete_own'
  ) THEN
    CREATE POLICY notifications_delete_own ON public.notifications
      FOR DELETE USING (auth.uid() = user_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'notifications' AND policyname = 'notifications_insert_policy'
  ) THEN
    CREATE POLICY notifications_insert_policy ON public.notifications
      FOR INSERT WITH CHECK (auth.uid() = actor_id OR auth.uid() = user_id OR auth.uid() IS NULL);
  END IF;
END $$;

-- Device Push Tokens RLS Policies
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'device_push_tokens' AND policyname = 'push_tokens_select_own'
  ) THEN
    CREATE POLICY push_tokens_select_own ON public.device_push_tokens
      FOR SELECT USING (auth.uid() = user_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'device_push_tokens' AND policyname = 'push_tokens_insert_own'
  ) THEN
    CREATE POLICY push_tokens_insert_own ON public.device_push_tokens
      FOR INSERT WITH CHECK (auth.uid() = user_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'device_push_tokens' AND policyname = 'push_tokens_update_own'
  ) THEN
    CREATE POLICY push_tokens_update_own ON public.device_push_tokens
      FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'device_push_tokens' AND policyname = 'push_tokens_delete_own'
  ) THEN
    CREATE POLICY push_tokens_delete_own ON public.device_push_tokens
      FOR DELETE USING (auth.uid() = user_id);
  END IF;
END $$;

-- 5. Enable Realtime on notifications
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'notifications'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
  END IF;
END $$;

-- 6. Trigger Functions (SECURITY DEFINER to write cross-user notifications safely)

-- 6a. New Chat Message Trigger
CREATE OR REPLACE FUNCTION public.handle_new_chat_message_notification()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  sender_name text;
  member_record RECORD;
BEGIN
  SELECT COALESCE(full_name, 'Someone') INTO sender_name
  FROM public.profiles
  WHERE user_id = NEW.sender_id;

  FOR member_record IN
    SELECT user_id
    FROM public.conversation_members
    WHERE conversation_id = NEW.conversation_id
      AND user_id != NEW.sender_id
  LOOP
    INSERT INTO public.notifications (
      user_id,
      actor_id,
      type,
      title,
      body,
      target_type,
      target_id
    ) VALUES (
      member_record.user_id,
      NEW.sender_id,
      'message',
      COALESCE(sender_name, 'New message'),
      substring(COALESCE(NEW.message_text, 'Sent an attachment') from 1 for 120),
      'message',
      NEW.conversation_id::text
    );
  END LOOP;

  RETURN NEW;
END;
$$;

-- 6b. New Post Like Trigger
CREATE OR REPLACE FUNCTION public.handle_new_post_like_notification()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  post_author_id uuid;
  liker_name text;
BEGIN
  SELECT author_id INTO post_author_id
  FROM public.posts
  WHERE id = NEW.post_id;

  IF post_author_id IS NOT NULL AND post_author_id != NEW.user_id THEN
    SELECT COALESCE(full_name, 'Someone') INTO liker_name
    FROM public.profiles
    WHERE user_id = NEW.user_id;

    INSERT INTO public.notifications (
      user_id,
      actor_id,
      type,
      title,
      body,
      target_type,
      target_id
    ) VALUES (
      post_author_id,
      NEW.user_id,
      'post_like',
      liker_name || ' liked your post',
      'Tap to view your post and interactions.',
      'feed',
      NEW.post_id::text
    );
  END IF;

  RETURN NEW;
END;
$$;

-- 6c. New Post Comment Trigger
CREATE OR REPLACE FUNCTION public.handle_new_post_comment_notification()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  post_author_id uuid;
  commenter_name text;
BEGIN
  SELECT author_id INTO post_author_id
  FROM public.posts
  WHERE id = NEW.post_id;

  IF post_author_id IS NOT NULL AND post_author_id != NEW.author_id THEN
    SELECT COALESCE(full_name, 'Someone') INTO commenter_name
    FROM public.profiles
    WHERE user_id = NEW.author_id;

    INSERT INTO public.notifications (
      user_id,
      actor_id,
      type,
      title,
      body,
      target_type,
      target_id
    ) VALUES (
      post_author_id,
      NEW.author_id,
      'post_comment',
      commenter_name || ' commented on your post',
      substring(COALESCE(NEW.content, 'Left a comment') from 1 for 120),
      'feed',
      NEW.post_id::text
    );
  END IF;

  RETURN NEW;
END;
$$;

-- 6d. Alumni Verification Status Update Trigger
CREATE OR REPLACE FUNCTION public.handle_alumni_verification_notification()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF OLD.status IS DISTINCT FROM NEW.status THEN
    IF NEW.status = 'approved' THEN
      INSERT INTO public.notifications (
        user_id,
        actor_id,
        type,
        title,
        body,
        target_type,
        target_id
      ) VALUES (
        NEW.user_id,
        NEW.reviewed_by,
        'verification_status',
        'Alumni Verification Approved!',
        'Congratulations! Your MSGI verified alumni badge is now active across directory, map, and messaging.',
        'profile',
        NEW.user_id::text
      );
    ELSIF NEW.status = 'rejected' THEN
      INSERT INTO public.notifications (
        user_id,
        actor_id,
        type,
        title,
        body,
        target_type,
        target_id
      ) VALUES (
        NEW.user_id,
        NEW.reviewed_by,
        'verification_status',
        'Alumni Verification Update',
        COALESCE(NEW.admin_notes, 'Your verification proof could not be verified. Please review requirements and re-submit in Settings.'),
        'profile',
        NEW.user_id::text
      );
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- 6e. Mentorship Request Trigger
CREATE OR REPLACE FUNCTION public.handle_mentorship_request_notification()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  student_name text;
BEGIN
  IF NEW.mentor_id != NEW.student_id THEN
    SELECT COALESCE(full_name, 'A student') INTO student_name
    FROM public.profiles
    WHERE user_id = NEW.student_id;

    INSERT INTO public.notifications (
      user_id,
      actor_id,
      type,
      title,
      body,
      target_type,
      target_id
    ) VALUES (
      NEW.mentor_id,
      NEW.student_id,
      'mentorship_request',
      'New Mentorship Request',
      student_name || ' sent you a mentorship request: ' || COALESCE(substring(NEW.message from 1 for 100), 'Tap to review.'),
      'opportunity',
      NEW.id::text
    );
  END IF;

  RETURN NEW;
END;
$$;

-- 7. Attach Triggers to Tables Idempotently

DO $$
BEGIN
  -- Chat messages
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'messages') THEN
    DROP TRIGGER IF EXISTS trg_notify_new_chat_message ON public.messages;
    CREATE TRIGGER trg_notify_new_chat_message
      AFTER INSERT ON public.messages
      FOR EACH ROW
      EXECUTE FUNCTION public.handle_new_chat_message_notification();
  END IF;

  -- Post likes
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'post_likes') THEN
    DROP TRIGGER IF EXISTS trg_notify_new_post_like ON public.post_likes;
    CREATE TRIGGER trg_notify_new_post_like
      AFTER INSERT ON public.post_likes
      FOR EACH ROW
      EXECUTE FUNCTION public.handle_new_post_like_notification();
  END IF;

  -- Post comments
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'post_comments') THEN
    DROP TRIGGER IF EXISTS trg_notify_new_post_comment ON public.post_comments;
    CREATE TRIGGER trg_notify_new_post_comment
      AFTER INSERT ON public.post_comments
      FOR EACH ROW
      EXECUTE FUNCTION public.handle_new_post_comment_notification();
  END IF;

  -- Alumni verifications
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'alumni_verifications') THEN
    DROP TRIGGER IF EXISTS trg_notify_alumni_verification ON public.alumni_verifications;
    CREATE TRIGGER trg_notify_alumni_verification
      AFTER UPDATE OF status ON public.alumni_verifications
      FOR EACH ROW
      EXECUTE FUNCTION public.handle_alumni_verification_notification();
  END IF;

  -- Mentorship requests
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'mentorship_requests') THEN
    DROP TRIGGER IF EXISTS trg_notify_mentorship_request ON public.mentorship_requests;
    CREATE TRIGGER trg_notify_mentorship_request
      AFTER INSERT ON public.mentorship_requests
      FOR EACH ROW
      EXECUTE FUNCTION public.handle_mentorship_request_notification();
  END IF;
END $$;
