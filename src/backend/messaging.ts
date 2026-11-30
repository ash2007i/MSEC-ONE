import { requireAuthenticatedUser, supabase } from './supabase';

export interface Conversation {
  id: string;
  conversation_type: string;
  title: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface ChatMemberProfile {
  user_id: string;
  full_name: string;
  avatar_url: string | null;
  headline: string | null;
  is_verified: boolean;
}

export interface ChatMessage {
  id: string;
  conversation_id: string;
  sender_id: string;
  message_text: string | null;
  attachment_path: string | null;
  created_at: string;
  edited_at: string | null;
  deleted_at: string | null;
}

export interface InboxConversation {
  conversation: Conversation;
  members: ChatMemberProfile[];
  lastMessage: ChatMessage | null;
  unreadCount: number;
}

export async function getInboxConversations(): Promise<InboxConversation[]> {
  const user = await requireAuthenticatedUser();

  const { data: myMemberships, error: memError } = await supabase
    .from('conversation_members')
    .select('conversation_id')
    .eq('user_id', user.id);

  if (memError) throw memError;

  const conversationIds = Array.from(
    new Set((myMemberships ?? []).map((m) => m.conversation_id as string)),
  );
  if (conversationIds.length === 0) return [];

  const [convsRes, allMembersRes, messagesRes, readsRes] = await Promise.all([
    supabase
      .from('conversations')
      .select('*')
      .in('id', conversationIds)
      .order('updated_at', { ascending: false }),
    supabase
      .from('conversation_members')
      .select('conversation_id, user_id')
      .in('conversation_id', conversationIds),
    supabase
      .from('messages')
      .select('*')
      .in('conversation_id', conversationIds)
      .is('deleted_at', null)
      .order('created_at', { ascending: false }),
    supabase
      .from('message_reads')
      .select('message_id')
      .eq('user_id', user.id),
  ]);

  if (convsRes.error) throw convsRes.error;
  if (allMembersRes.error) throw allMembersRes.error;
  if (messagesRes.error) throw messagesRes.error;
  if (readsRes.error) throw readsRes.error;

  const memberUserIds = Array.from(
    new Set((allMembersRes.data ?? []).map((m) => m.user_id as string)),
  );

  const { data: memberProfiles, error: profError } = await supabase
    .from('profiles')
    .select('user_id, full_name, avatar_url, headline, is_verified')
    .in('user_id', memberUserIds);

  if (profError) throw profError;

  const profileMap = new Map(
    ((memberProfiles ?? []) as ChatMemberProfile[]).map((p) => [p.user_id, p]),
  );

  const membersByConv = new Map<string, ChatMemberProfile[]>();
  for (const row of allMembersRes.data ?? []) {
    const cid = row.conversation_id as string;
    const prof = profileMap.get(row.user_id as string);
    if (!prof) continue;
    const list = membersByConv.get(cid) ?? [];
    list.push(prof);
    membersByConv.set(cid, list);
  }

  const readIds = new Set(
    (readsRes.data ?? []).map((r) => r.message_id as string),
  );
  const lastMessageByConv = new Map<string, ChatMessage>();
  const unreadByConv = new Map<string, number>();

  for (const msg of (messagesRes.data ?? []) as ChatMessage[]) {
    if (!lastMessageByConv.has(msg.conversation_id)) {
      lastMessageByConv.set(msg.conversation_id, msg);
    }
    if (msg.sender_id !== user.id && !readIds.has(msg.id)) {
      unreadByConv.set(
        msg.conversation_id,
        (unreadByConv.get(msg.conversation_id) ?? 0) + 1,
      );
    }
  }

  const inbox = ((convsRes.data ?? []) as Conversation[]).map((conversation) => ({
    conversation,
    members: membersByConv.get(conversation.id) ?? [],
    lastMessage: lastMessageByConv.get(conversation.id) ?? null,
    unreadCount: unreadByConv.get(conversation.id) ?? 0,
  }));

  inbox.sort((a, b) => {
    const timeA = a.lastMessage?.created_at ?? a.conversation.updated_at;
    const timeB = b.lastMessage?.created_at ?? b.conversation.updated_at;
    return timeB.localeCompare(timeA);
  });

  return inbox;
}

export async function getOrCreateDirectConversation(
  otherUserId: string,
): Promise<string> {
  const user = await requireAuthenticatedUser();
  if (otherUserId === user.id) {
    throw new Error('Cannot start a direct conversation with yourself.');
  }

  const existingInbox = await getInboxConversations();
  const match = existingInbox.find(
    (item) =>
      item.conversation.conversation_type === 'direct' &&
      item.members.length === 2 &&
      item.members.some((m) => m.user_id === otherUserId),
  );
  if (match) return match.conversation.id;

  const conversationId = crypto.randomUUID();

  const { error: convError } = await supabase.from('conversations').insert({
    id: conversationId,
    conversation_type: 'direct',
    title: null,
    created_by: user.id,
  });
  if (convError) throw convError;

  const { error: membersError } = await supabase
    .from('conversation_members')
    .upsert(
      [
        { conversation_id: conversationId, user_id: user.id },
        { conversation_id: conversationId, user_id: otherUserId },
      ],
      { onConflict: 'conversation_id,user_id', ignoreDuplicates: true },
    );
  if (membersError) throw membersError;

  return conversationId;
}

export async function createGroupConversation(
  title: string,
  memberUserIds: string[],
): Promise<string> {
  const user = await requireAuthenticatedUser();
  const conversationId = crypto.randomUUID();
  const uniqueMembers = Array.from(new Set([user.id, ...memberUserIds]));

  const { error: convError } = await supabase.from('conversations').insert({
    id: conversationId,
    conversation_type: 'group',
    title: title.trim(),
    created_by: user.id,
  });
  if (convError) throw convError;

  const { error: membersError } = await supabase
    .from('conversation_members')
    .upsert(
      uniqueMembers.map((uid) => ({
        conversation_id: conversationId,
        user_id: uid,
      })),
      { onConflict: 'conversation_id,user_id', ignoreDuplicates: true },
    );
  if (membersError) throw membersError;

  return conversationId;
}

export async function getConversationMessages(
  conversationId: string,
  limit = 50,
): Promise<ChatMessage[]> {
  const { data, error } = await supabase
    .from('messages')
    .select('*')
    .eq('conversation_id', conversationId)
    .is('deleted_at', null)
    .order('created_at', { ascending: true })
    .limit(limit);

  if (error) throw error;
  return (data ?? []) as ChatMessage[];
}

export async function getConversationReadMessageIds(
  messageIds: string[],
): Promise<string[]> {
  if (messageIds.length === 0) return [];
  const user = await requireAuthenticatedUser();

  const { data, error } = await supabase
    .from('message_reads')
    .select('message_id, user_id')
    .in('message_id', messageIds)
    .neq('user_id', user.id);

  if (error) return [];
  return Array.from(new Set((data ?? []).map((r) => r.message_id as string)));
}

export async function sendMessage(
  conversationId: string,
  messageText: string,
  attachmentPath?: string | null,
): Promise<ChatMessage> {
  const user = await requireAuthenticatedUser();
  const trimmed = messageText.trim();

  if (!trimmed && !attachmentPath) {
    throw new Error('Message must include text or an attachment.');
  }

  const { data, error } = await supabase
    .from('messages')
    .insert({
      conversation_id: conversationId,
      sender_id: user.id,
      message_text: trimmed || null,
      attachment_path: attachmentPath ?? null,
    })
    .select()
    .single();

  if (error) throw error;
  return data as ChatMessage;
}

export async function deleteMessage(messageId: string): Promise<void> {
  const user = await requireAuthenticatedUser();

  // Prefer soft-delete so message_reads foreign keys never block deletion
  const { data: updated, error: softErr } = await supabase
    .from('messages')
    .update({ deleted_at: new Date().toISOString() })
    .eq('id', messageId)
    .eq('sender_id', user.id)
    .select('id');

  if (!softErr && updated && updated.length > 0) return;

  // Fallback to hard delete if UPDATE policy isn't applied yet
  const { error: hardErr } = await supabase
    .from('messages')
    .delete()
    .eq('id', messageId)
    .eq('sender_id', user.id);

  if (hardErr) throw softErr ?? hardErr;
}

export async function markMessagesAsRead(messageIds: string[]): Promise<void> {
  if (messageIds.length === 0) return;
  const user = await requireAuthenticatedUser();
  const now = new Date().toISOString();

  const { error } = await supabase.from('message_reads').upsert(
    messageIds.map((message_id) => ({
      message_id,
      user_id: user.id,
      read_at: now,
    })),
    { onConflict: 'message_id,user_id', ignoreDuplicates: true },
  );

  if (error) throw error;
}

export function subscribeToConversation(
  conversationId: string,
  onMessage: (message: ChatMessage) => void,
  callbacks?: {
    onMessageDeleted?: (messageId: string) => void;
    onMessageRead?: (messageId: string, readerId: string) => void;
  },
): () => void {
  const channel = supabase
    .channel(`conversation:${conversationId}`)
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'messages',
        filter: `conversation_id=eq.${conversationId}`,
      },
      (payload) => {
        onMessage(payload.new as ChatMessage);
      },
    )
    .on(
      'postgres_changes',
      {
        event: 'UPDATE',
        schema: 'public',
        table: 'messages',
        filter: `conversation_id=eq.${conversationId}`,
      },
      (payload) => {
        const updated = payload.new as ChatMessage;
        if (updated.deleted_at) {
          callbacks?.onMessageDeleted?.(updated.id);
        }
      },
    )
    .on(
      'postgres_changes',
      {
        event: 'DELETE',
        schema: 'public',
        table: 'messages',
      },
      (payload) => {
        const oldRow = payload.old as { id?: string } | null;
        if (oldRow?.id) {
          callbacks?.onMessageDeleted?.(oldRow.id);
        }
      },
    )
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'message_reads',
      },
      (payload) => {
        const row = payload.new as { message_id?: string; user_id?: string };
        if (row.message_id && row.user_id) {
          callbacks?.onMessageRead?.(row.message_id, row.user_id);
        }
      },
    )
    .subscribe();

  return () => {
    void supabase.removeChannel(channel);
  };
}

export function subscribeToPresence(
  currentUserId: string,
  onOnlineChange: (onlineIds: Set<string>) => void,
): () => void {
  const channel = supabase.channel('msgi-chat-presence', {
    config: { presence: { key: currentUserId } },
  });

  const emitState = () => {
    const state = channel.presenceState();
    onOnlineChange(new Set(Object.keys(state)));
  };

  channel
    .on('presence', { event: 'sync' }, emitState)
    .on('presence', { event: 'join' }, emitState)
    .on('presence', { event: 'leave' }, emitState)
    .subscribe(async (status) => {
      if (status === 'SUBSCRIBED') {
        await channel.track({
          user_id: currentUserId,
          online_at: new Date().toISOString(),
        });
      }
    });

  return () => {
    void supabase.removeChannel(channel);
  };
}

export interface ChatAttachmentMeta {
  url: string;
  name: string;
  mime: string;
  size: number;
  kind: 'image' | 'file';
}

const MAX_CHAT_FILE_BYTES = 10 * 1024 * 1024; // 10 MB

export function parseChatAttachment(
  raw: string | null | undefined,
): ChatAttachmentMeta | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as Partial<ChatAttachmentMeta>;
      if (typeof parsed.url === 'string' && parsed.url.trim()) {
        return {
          url: parsed.url.trim(),
          name: parsed.name?.trim() || 'Attachment',
          mime: parsed.mime?.trim() || 'application/octet-stream',
          size: typeof parsed.size === 'number' ? parsed.size : 0,
          kind: parsed.kind === 'image' ? 'image' : 'file',
        };
      }
    } catch {
      // Fall through to plain URL handling
    }
  }

  const isImg = /\.(png|jpe?g|gif|webp|avif)(\?|$)/i.test(trimmed);
  const name = trimmed.split('/').pop()?.split('?')[0] || 'Attachment';
  return {
    url: trimmed,
    name,
    mime: isImg ? 'image/jpeg' : 'application/octet-stream',
    size: 0,
    kind: isImg ? 'image' : 'file',
  };
}

async function compressChatImage(file: File): Promise<Blob> {
  const objectUrl = URL.createObjectURL(file);
  try {
    return await new Promise<Blob>((resolve) => {
      const img = new Image();
      img.onload = () => {
        const maxDim = 1440;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(file);
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        canvas.toBlob((blob) => resolve(blob ?? file), 'image/jpeg', 0.84);
      };
      img.onerror = () => resolve(file);
      img.src = objectUrl;
    });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function uploadChatAttachment(
  conversationId: string,
  file: File,
): Promise<string> {
  const user = await requireAuthenticatedUser();

  if (file.size > MAX_CHAT_FILE_BYTES) {
    throw new Error('File is too large. Maximum attachment size is 10 MB.');
  }

  const isImage = file.type.startsWith('image/');
  const payload = isImage ? await compressChatImage(file) : file;
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80);
  const extName = isImage ? safeName.replace(/\.[^.]+$/, '.jpg') : safeName;
  const filePath = `${user.id}/${conversationId}/${Date.now()}-${extName}`;

  const { error: uploadErr } = await supabase.storage
    .from('chat-media')
    .upload(filePath, payload, {
      upsert: false,
      contentType: isImage
        ? 'image/jpeg'
        : file.type || 'application/octet-stream',
    });

  if (uploadErr) {
    throw new Error(
      `Attachment upload failed (${uploadErr.message}). Make sure the chat-media bucket SQL has been run.`,
    );
  }

  const { data } = supabase.storage.from('chat-media').getPublicUrl(filePath);
  const meta: ChatAttachmentMeta = {
    url: data.publicUrl,
    name: file.name,
    mime: isImage ? 'image/jpeg' : file.type || 'application/octet-stream',
    size: payload.size,
    kind: isImage ? 'image' : 'file',
  };

  return JSON.stringify(meta);
}

export async function deleteConversationForMe(
  conversationId: string,
): Promise<void> {
  const user = await requireAuthenticatedUser();

  const { error } = await supabase
    .from('conversation_members')
    .delete()
    .eq('conversation_id', conversationId)
    .eq('user_id', user.id);

  if (error) throw error;
}

function blockedStorageKey(userId: string): string {
  return `msgi_blocked_users_${userId}`;
}

export async function getBlockedUserIds(): Promise<string[]> {
  const user = await requireAuthenticatedUser();
  const metaIds = Array.isArray(user.user_metadata?.blocked_user_ids)
    ? (user.user_metadata.blocked_user_ids as unknown[]).filter(
        (id): id is string => typeof id === 'string' && id.trim().length > 0,
      )
    : [];

  let localIds: string[] = [];
  try {
    const raw = localStorage.getItem(blockedStorageKey(user.id));
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        localIds = parsed.filter((id): id is string => typeof id === 'string');
      }
    }
  } catch {
    // Ignore storage errors
  }

  return Array.from(new Set([...metaIds, ...localIds]));
}

export async function blockUser(targetUserId: string): Promise<string[]> {
  const user = await requireAuthenticatedUser();
  const current = await getBlockedUserIds();
  const next = Array.from(new Set([...current, targetUserId]));

  try {
    localStorage.setItem(blockedStorageKey(user.id), JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
  await supabase.auth.updateUser({ data: { blocked_user_ids: next } });
  return next;
}

export async function unblockUser(targetUserId: string): Promise<string[]> {
  const user = await requireAuthenticatedUser();
  const current = await getBlockedUserIds();
  const next = current.filter((id) => id !== targetUserId);

  try {
    localStorage.setItem(blockedStorageKey(user.id), JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
  await supabase.auth.updateUser({ data: { blocked_user_ids: next } });
  return next;
}