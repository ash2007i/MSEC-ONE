import { requireAuthenticatedUser, supabase } from './supabase';

export type NotificationTarget =
  | 'profile'
  | 'message'
  | 'feed'
  | 'event'
  | 'opportunity'
  | 'ticket'
  | 'system';

export interface NotificationActor {
  userId: string;
  fullName: string;
  avatarUrl: string | null;
  headline: string | null;
  company: string | null;
  isVerified: boolean;
}

export interface AppNotification {
  id: string;
  userId: string;
  actorId: string | null;
  type: string;
  title: string;
  body: string;
  targetType: NotificationTarget | string | null;
  targetId: string | null;
  isRead: boolean;
  readAt: string | null;
  pushSent: boolean;
  createdAt: string;
  actor?: NotificationActor | null;
}

export interface NotificationPreferences {
  messages: boolean;
  feedActivity: boolean;
  verificationUpdates: boolean;
  mentorship: boolean;
  events: boolean;
}

type RawNotificationRow = {
  id: string;
  user_id: string;
  actor_id?: string | null;
  type?: string | null;
  notification_type?: string | null;
  title?: string | null;
  body?: string | null;
  message?: string | null;
  target_type?: string | null;
  target_id?: string | null;
  is_read?: boolean | null;
  read_at?: string | null;
  push_sent?: boolean | null;
  created_at: string;
};

function mapRawNotificationRow(
  raw: RawNotificationRow,
  actor: NotificationActor | null = null,
): AppNotification {
  return {
    id: raw.id,
    userId: raw.user_id,
    actorId: raw.actor_id ?? null,
    type: (raw.type || raw.notification_type || '').trim(),
    title: raw.title ?? '',
    body: raw.body ?? raw.message ?? '',
    targetType: raw.target_type ?? null,
    targetId: raw.target_id ?? null,
    isRead: Boolean(raw.is_read),
    readAt: raw.read_at ?? null,
    pushSent: Boolean(raw.push_sent),
    createdAt: raw.created_at,
    actor,
  };
}

/**
 * Fetches notification history for the current authenticated user,
 * optionally joining actor profile metadata.
 */
export async function getNotifications(options?: {
  limit?: number;
  offset?: number;
  unreadOnly?: boolean;
}): Promise<AppNotification[]> {
  const user = await requireAuthenticatedUser();
  const limit = options?.limit ?? 30;
  const offset = options?.offset ?? 0;

  let query = supabase
    .from('notifications')
    .select('*')
    .eq('user_id', user.id)
    .order('created_at', { ascending: false })
    .range(offset, offset + limit - 1);

  if (options?.unreadOnly) {
    query = query.eq('is_read', false);
  }

  const { data: rawRows, error } = await query;
  if (error) throw error;

  const rows = (rawRows ?? []) as RawNotificationRow[];
  if (rows.length === 0) return [];

  const actorIds = Array.from(
    new Set(
      rows
        .map((r) => r.actor_id)
        .filter((id): id is string => typeof id === 'string' && id.length > 0),
    ),
  );

  let actorMap = new Map<string, NotificationActor>();

  if (actorIds.length > 0) {
    const { data: actors, error: actorErr } = await supabase
      .from('profiles')
      .select('user_id, full_name, avatar_url, headline, company, is_verified')
      .in('user_id', actorIds);

    if (!actorErr && actors) {
      actorMap = new Map(
        actors.map(
          (a: {
            user_id: string;
            full_name: string | null;
            avatar_url?: string | null;
            headline?: string | null;
            company?: string | null;
            is_verified?: boolean | null;
          }) => [
            a.user_id,
            {
              userId: a.user_id,
              fullName: a.full_name?.trim() || 'MSGI Member',
              avatarUrl: a.avatar_url ?? null,
              headline: a.headline ?? null,
              company: a.company ?? null,
              isVerified: Boolean(a.is_verified),
            },
          ],
        ),
      );
    }
  }

  return rows.map((r) =>
    mapRawNotificationRow(
      r,
      r.actor_id ? (actorMap.get(r.actor_id) ?? null) : null,
    ),
  );
}

/**
 * Returns the total count of unread notifications for the current authenticated user.
 */
export async function getUnreadNotificationCount(): Promise<number> {
  const user = await requireAuthenticatedUser();

  const { count, error } = await supabase
    .from('notifications')
    .select('*', { count: 'exact', head: true })
    .eq('user_id', user.id)
    .eq('is_read', false);

  if (error) throw error;
  return count ?? 0;
}

/**
 * Marks a specific notification as read.
 */
export async function markNotificationRead(
  notificationId: string,
): Promise<void> {
  const user = await requireAuthenticatedUser();

  const { error } = await supabase
    .from('notifications')
    .update({
      is_read: true,
      read_at: new Date().toISOString(),
    })
    .eq('id', notificationId)
    .eq('user_id', user.id);

  if (error) throw error;
}

/**
 * Marks all unread notifications for the current authenticated user as read.
 */
export async function markAllNotificationsRead(): Promise<void> {
  const user = await requireAuthenticatedUser();

  const { error } = await supabase
    .from('notifications')
    .update({
      is_read: true,
      read_at: new Date().toISOString(),
    })
    .eq('user_id', user.id)
    .eq('is_read', false);

  if (error) throw error;
}

/**
 * Deletes a notification from the user's notification list.
 */
export async function deleteNotification(
  notificationId: string,
): Promise<void> {
  const user = await requireAuthenticatedUser();

  const { error } = await supabase
    .from('notifications')
    .delete()
    .eq('id', notificationId)
    .eq('user_id', user.id);

  if (error) throw error;
}

export interface NotificationSubscriptionCallbacks {
  onInsert?: (notification: AppNotification) => void;
  onUpdate?: (notification: AppNotification) => void;
  onChange?: () => void;
}

/**
 * Realtime subscription to the user's notification channel.
 * Triggers callbacks on incoming notifications, status updates, or deletions for live bell icon updates.
 * Returns a teardown function.
 */
export function subscribeToNotifications(
  userId: string,
  callbacks: NotificationSubscriptionCallbacks,
): () => void {
  const channel = supabase
    .channel(`notifications-user-${userId}`)
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'notifications',
        filter: `user_id=eq.${userId}`,
      },
      (payload) => {
        const item = mapRawNotificationRow(
          payload.new as RawNotificationRow,
          null,
        );
        if (callbacks.onInsert) callbacks.onInsert(item);
        if (callbacks.onChange) callbacks.onChange();
      },
    )
    .on(
      'postgres_changes',
      {
        event: 'UPDATE',
        schema: 'public',
        table: 'notifications',
        filter: `user_id=eq.${userId}`,
      },
      (payload) => {
        const item = mapRawNotificationRow(
          payload.new as RawNotificationRow,
          null,
        );
        if (callbacks.onUpdate) callbacks.onUpdate(item);
        if (callbacks.onChange) callbacks.onChange();
      },
    )
    .on(
      'postgres_changes',
      {
        event: 'DELETE',
        schema: 'public',
        table: 'notifications',
        filter: `user_id=eq.${userId}`,
      },
      () => {
        if (callbacks.onChange) callbacks.onChange();
      },
    )
    .subscribe();

  return () => {
    void supabase.removeChannel(channel);
  };
}