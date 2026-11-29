import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type ReactNode,
} from "react";
import { ChatIcon, type ChatIconName } from "./ChatIcon";
import { EmojiPicker } from "./EmojiPicker";
import { useAnimatedDismiss } from "../ui/motion";
import { useAuth } from "../backend/AuthContext";
import {
  deleteMessage,
  getConversationMessages,
  getInboxConversations,
  getOrCreateDirectConversation,
  markMessagesAsRead,
  parseChatAttachment,
  sendMessage,
  subscribeToConversation,
  uploadChatAttachment,
  type ChatMemberProfile,
  type ChatMessage,
  type InboxConversation,
} from "../backend/messaging";
import {
  listAlumniDirectory,
  type AcademicRecord,
  type Profile,
} from "../backend/profile";
import { supabase } from "../backend/supabase";
import "./messaging.css";

export type ActiveChatTarget = {
  conversationId: string;
  partnerUserId: string | null;
  partnerName: string;
  partnerAvatar: string | null;
  partnerHeadline: string | null;
};

type DirectoryMember = Profile & { academicRecords: AcademicRecord[] };

function formatChatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const now = new Date();
  const sameDay =
    date.getDate() === now.getDate() &&
    date.getMonth() === now.getMonth() &&
    date.getFullYear() === now.getFullYear();
  if (sameDay) {
    return date.toLocaleTimeString("en-IN", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
  }
  return date.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

function formatFileSize(bytes: number): string {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "M";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function MediaIcon({ kind }: { kind: "image" | "paperclip" | "file" }) {
  if (kind === "image") {
    return (
      <svg
        width="19"
        height="19"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden
      >
        <rect x="3" y="3" width="18" height="18" rx="3" />
        <circle cx="8.5" cy="8.5" r="1.5" />
        <path d="m21 15-5-5L5 21" />
      </svg>
    );
  }
  if (kind === "paperclip") {
    return (
      <svg
        width="19"
        height="19"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden
      >
        <path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48" />
      </svg>
    );
  }
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <polyline points="14 2 14 8 20 8" />
    </svg>
  );
}

function LiveAvatar({
  name,
  image,
  small = false,
}: {
  name: string;
  image?: string | null;
  small?: boolean;
}) {
  return (
    <span
      className={`msg-avatar ${small ? "msg-avatar--small" : ""}`}
      style={{
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        background: "#27446a",
        color: "#ffffff",
        fontWeight: 700,
        fontSize: small ? "0.74rem" : "0.88rem",
      }}
    >
      {image ? <img src={image} alt="" /> : getInitials(name)}
    </span>
  );
}

function IconButton({
  icon,
  label,
  onClick,
  active = false,
  disabled = false,
}: {
  icon: ChatIconName;
  label: string;
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className={`msg-icon-button ${active ? "is-active" : ""}`}
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
    >
      <ChatIcon name={icon} />
    </button>
  );
}

function Dialog({
  title,
  onClose,
  children,
  className = "",
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const dismiss = useAnimatedDismiss(ref, onClose);
  const closeRef = useRef(dismiss);
  closeRef.current = dismiss;
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const selector =
      'button:not(:disabled), input, select, textarea, a[href], [tabindex="0"]';
    (
      ref.current?.querySelector<HTMLElement>("input, textarea") ||
      ref.current?.querySelector<HTMLElement>("button")
    )?.focus();
    function keydown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        closeRef.current();
      }
      if (e.key !== "Tab") return;
      const elements = [
        ...(ref.current?.querySelectorAll<HTMLElement>(selector) || []),
      ].filter((el) => el.getClientRects().length);
      if (!elements.length) {
        e.preventDefault();
        return;
      }
      if (e.shiftKey && document.activeElement === elements[0]) {
        e.preventDefault();
        elements[elements.length - 1]?.focus();
      } else if (
        !e.shiftKey &&
        document.activeElement === elements[elements.length - 1]
      ) {
        e.preventDefault();
        elements[0].focus();
      }
    }
    document.addEventListener("keydown", keydown, true);
    return () => {
      document.removeEventListener("keydown", keydown, true);
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);
  return (
    <div className="msg-overlay" onClick={dismiss}>
      <div
        ref={ref}
        className={`msg-dialog msg-frost ${className}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="msg-dialog-heading">
          <div>
            <span className="msg-overline">MSGI ONE · MESSAGING</span>
            <h2>{title}</h2>
          </div>
          <IconButton icon="close" label={`Close ${title}`} onClick={dismiss} />
        </div>
        {children}
      </div>
    </div>
  );
}

function EmptyState({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="msg-empty">
      <span className="msg-empty-icon">
        <ChatIcon name="smile" size={26} />
      </span>
      <h3>{title}</h3>
      <p>{children}</p>
    </div>
  );
}

function resolvePartner(
  item: InboxConversation,
  myUserId?: string,
): {
  partner: ChatMemberProfile | null;
  title: string;
  subtitle: string;
} {
  const other =
    item.members.find((m) => m.user_id !== myUserId) ?? item.members[0] ?? null;
  if (item.conversation.conversation_type === "group") {
    return {
      partner: other,
      title: item.conversation.title || "Group Conversation",
      subtitle: `${item.members.length} members`,
    };
  }
  return {
    partner: other,
    title: other?.full_name?.trim() || "MSGI Member",
    subtitle: other?.headline?.trim() || "MSGI alumni",
  };
}

export function MessagingInbox({
  openChat,
  renderHeader,
  onUnreadTotalChange,
}: {
  openChat: (target: ActiveChatTarget) => void;
  renderHeader: (compose: () => void, search: () => void) => ReactNode;
  onUnreadTotalChange?: (total: number) => void;
}) {
  const { user } = useAuth();
  const [tab, setTab] = useState("Messages");
  const [query, setQuery] = useState("");
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [compose, setCompose] = useState(false);
  const [contactSearch, setContactSearch] = useState("");
  const [conversations, setConversations] = useState<InboxConversation[]>([]);
  const [directory, setDirectory] = useState<DirectoryMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [startingUserId, setStartingUserId] = useState<string | null>(null);
  const searchInput = useRef<HTMLInputElement>(null);

  const loadInbox = useCallback(async () => {
    try {
      const list = await getInboxConversations();
      setConversations(list);
      const unreadTotal = list.reduce((sum, item) => sum + item.unreadCount, 0);
      onUnreadTotalChange?.(unreadTotal);
      setError(null);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not load conversations from Supabase.",
      );
    } finally {
      setLoading(false);
    }
  }, [onUnreadTotalChange]);

  useEffect(() => {
    setLoading(true);
    void loadInbox();
    void listAlumniDirectory()
      .then((rows) => setDirectory(rows))
      .catch(() => {});

    const channel = supabase
      .channel("inbox-realtime-updates")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "messages" },
        () => {
          void loadInbox();
        },
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [loadInbox]);

  const totalUnread = useMemo(
    () => conversations.reduce((sum, item) => sum + item.unreadCount, 0),
    [conversations],
  );

  const filteredConversations = useMemo(() => {
    const q = query.trim().toLowerCase();
    return conversations.filter((item) => {
      const info = resolvePartner(item, user?.id);
      const matchesText =
        !q ||
        `${info.title} ${info.subtitle} ${item.lastMessage?.message_text ?? ""}`
          .toLowerCase()
          .includes(q);
      const matchesUnread = !unreadOnly || item.unreadCount > 0;
      return matchesText && matchesUnread;
    });
  }, [conversations, query, unreadOnly, user?.id]);

  const otherAlumni = useMemo(
    () => directory.filter((member) => member.user_id !== user?.id),
    [directory, user?.id],
  );

  const handleStartDirectChat = async (member: DirectoryMember) => {
    if (startingUserId) return;
    setStartingUserId(member.user_id);
    try {
      const conversationId = await getOrCreateDirectConversation(
        member.user_id,
      );
      setCompose(false);
      openChat({
        conversationId,
        partnerUserId: member.user_id,
        partnerName: member.full_name,
        partnerAvatar: member.avatar_url,
        partnerHeadline: member.headline || member.company || "MSGI alumni",
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not start conversation.",
      );
    } finally {
      setStartingUserId(null);
    }
  };

  return (
    <div className="screen msg-inbox">
      {renderHeader(
        () => setCompose(true),
        () => {
          setTab("Messages");
          window.requestAnimationFrame(() => searchInput.current?.focus());
        },
      )}
      <div className="msg-inbox-content">
        <div className="msg-tabs" role="tablist" aria-label="Inbox sections">
          {["Messages", "Directory"].map((label) => (
            <button
              role="tab"
              key={label}
              aria-selected={tab === label}
              className={tab === label ? "is-active" : ""}
              onClick={() => setTab(label)}
            >
              {label}
              {label === "Messages" && totalUnread > 0 && <b>{totalUnread}</b>}
            </button>
          ))}
        </div>

        {error && (
          <div className="msg-recording-error" role="alert">
            <span>{error}</span>
            <button
              aria-label="Retry loading inbox"
              onClick={() => void loadInbox()}
            >
              <ChatIcon name="retry" size={15} />
            </button>
          </div>
        )}

        {tab === "Messages" ? (
          <>
            <label className="msg-search msg-frost">
              <ChatIcon name="search" size={19} />
              <input
                ref={searchInput}
                placeholder="Search conversations"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              {query && (
                <button
                  onClick={() => setQuery("")}
                  aria-label="Clear conversation search"
                >
                  <ChatIcon name="close" size={16} />
                </button>
              )}
            </label>

            {otherAlumni.length > 0 && (
              <section
                className="msg-active-panel msg-frost"
                aria-label="Start a chat"
              >
                <div className="msg-section-label">
                  <span className="msg-overline">ALUMNI IN YOUR NETWORK</span>
                  <button
                    type="button"
                    className="msg-text-button"
                    onClick={() => setCompose(true)}
                  >
                    New chat <ChatIcon name="plus" size={14} />
                  </button>
                </div>
                <div className="msg-active-list">
                  {otherAlumni.slice(0, 8).map((member) => (
                    <button
                      key={member.user_id}
                      disabled={startingUserId === member.user_id}
                      onClick={() => void handleStartDirectChat(member)}
                    >
                      <LiveAvatar
                        name={member.full_name}
                        image={member.avatar_url}
                      />
                      <span>{member.full_name.split(" ")[0]}</span>
                    </button>
                  ))}
                </div>
              </section>
            )}

            <div className="msg-list-heading">
              <h2>Conversations</h2>
              <button
                className={unreadOnly ? "is-active" : ""}
                aria-pressed={unreadOnly}
                onClick={() => setUnreadOnly(!unreadOnly)}
              >
                Unread{totalUnread > 0 && <span>{totalUnread}</span>}
              </button>
            </div>

            {loading ? (
              <div
                className="msg-loading"
                aria-label="Loading conversations"
                role="status"
              >
                <span />
                <span />
                <span />
              </div>
            ) : (
              <div className="msg-conversations">
                {filteredConversations.map((item) => {
                  const info = resolvePartner(item, user?.id);
                  const last = item.lastMessage;
                  const lastAttachment = parseChatAttachment(
                    last?.attachment_path,
                  );
                  const prefix = last?.sender_id === user?.id ? "You: " : "";
                  const preview = last?.message_text
                    ? `${prefix}${last.message_text}`
                    : lastAttachment
                      ? `${prefix}${lastAttachment.kind === "image" ? "Photo" : `File: ${lastAttachment.name}`}`
                      : "No messages yet. Say hello.";
                  const timeLabel = formatChatTime(
                    last?.created_at ?? item.conversation.updated_at,
                  );

                  return (
                    <button
                      className={`msg-conversation msg-frost ${item.unreadCount > 0 ? "is-unread" : ""}`}
                      key={item.conversation.id}
                      onClick={() =>
                        openChat({
                          conversationId: item.conversation.id,
                          partnerUserId: info.partner?.user_id ?? null,
                          partnerName: info.title,
                          partnerAvatar: info.partner?.avatar_url ?? null,
                          partnerHeadline: info.subtitle,
                        })
                      }
                    >
                      <LiveAvatar
                        name={info.title}
                        image={info.partner?.avatar_url}
                      />
                      <span className="msg-conversation-copy">
                        <span className="msg-conversation-top">
                          <strong>{info.title}</strong>
                          <time>{timeLabel}</time>
                        </span>
                        <span className="msg-contact-company">
                          {info.subtitle}
                        </span>
                        <span className="msg-conversation-preview">
                          {preview}
                        </span>
                      </span>
                      {item.unreadCount > 0 && (
                        <b className="msg-unread-count">{item.unreadCount}</b>
                      )}
                    </button>
                  );
                })}
              </div>
            )}

            {!loading && !filteredConversations.length && (
              <EmptyState
                title={
                  unreadOnly ? "You’re all caught up" : "No conversations yet"
                }
              >
                {unreadOnly
                  ? "There are no unread conversations."
                  : "Tap an alumnus above or start a new conversation to chat in real time."}
              </EmptyState>
            )}

            <p className="msg-session-note">
              <ChatIcon name="shield" size={13} />
              Live Supabase Realtime · Synced across devices
            </p>
          </>
        ) : (
          <div className="msg-recipient-list">
            {otherAlumni.map((member) => (
              <button
                key={member.user_id}
                disabled={startingUserId === member.user_id}
                onClick={() => void handleStartDirectChat(member)}
              >
                <LiveAvatar
                  name={member.full_name}
                  image={member.avatar_url}
                  small
                />
                <span>
                  <strong>{member.full_name}</strong>
                  <small>
                    {member.company || member.city || "MSGI Network"}
                  </small>
                </span>
                <ChatIcon name="forward" size={17} />
              </button>
            ))}
            {!otherAlumni.length && (
              <EmptyState title="No other members yet">
                Alumni accounts will appear here as soon as they join.
              </EmptyState>
            )}
          </div>
        )}
      </div>

      {compose && (
        <Dialog title="New conversation" onClose={() => setCompose(false)}>
          <label className="msg-search">
            <ChatIcon name="search" size={18} />
            <input
              autoFocus
              placeholder="Search alumni or company"
              value={contactSearch}
              onChange={(e) => setContactSearch(e.target.value)}
            />
          </label>
          <div className="msg-recipient-list">
            {otherAlumni
              .filter((member) =>
                `${member.full_name} ${member.company ?? ""} ${member.city ?? ""}`
                  .toLowerCase()
                  .includes(contactSearch.trim().toLowerCase()),
              )
              .map((member) => (
                <button
                  key={member.user_id}
                  disabled={startingUserId === member.user_id}
                  onClick={() => void handleStartDirectChat(member)}
                >
                  <LiveAvatar
                    name={member.full_name}
                    image={member.avatar_url}
                    small
                  />
                  <span>
                    <strong>{member.full_name}</strong>
                    <small>
                      {member.company || member.city || "MSGI alumni"}
                    </small>
                  </span>
                  <ChatIcon name="forward" size={17} />
                </button>
              ))}
            {!otherAlumni.some((member) =>
              `${member.full_name} ${member.company ?? ""} ${member.city ?? ""}`
                .toLowerCase()
                .includes(contactSearch.trim().toLowerCase()),
            ) && <p className="msg-panel-note">No alumni match your search.</p>}
          </div>
        </Dialog>
      )}
    </div>
  );
}

export function ConversationScreen({
  chat,
  onBack,
  viewProfile,
}: {
  chat: ActiveChatTarget;
  onBack: () => void;
  viewProfile: () => void;
}) {
  const { user } = useAuth();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [draft, setDraft] = useState("");
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [pendingPreviewUrl, setPendingPreviewUrl] = useState<string | null>(
    null,
  );
  const [searchOpen, setSearchOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [headerMenu, setHeaderMenu] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ChatMessage | null>(null);
  const [toast, setToast] = useState("");
  const [error, setError] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const clearPendingAttachment = useCallback(() => {
    setPendingFile(null);
    setPendingPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
  }, []);

  useEffect(() => {
    return () => {
      if (pendingPreviewUrl) URL.revokeObjectURL(pendingPreviewUrl);
    };
  }, [pendingPreviewUrl]);

  const handleSelectAttachment = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.currentTarget.value = "";
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      setError("File is too large. Choose a file under 10 MB.");
      return;
    }
    setError(null);
    setPendingFile(file);
    setPendingPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return file.type.startsWith("image/") ? URL.createObjectURL(file) : null;
    });
  };

  const loadMessages = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await getConversationMessages(chat.conversationId, 100);
      setMessages(list);
      const unreadIds = list
        .filter((m) => m.sender_id !== user?.id)
        .map((m) => m.id);
      if (unreadIds.length > 0) {
        void markMessagesAsRead(unreadIds).catch(() => {});
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not load conversation messages.",
      );
    } finally {
      setLoading(false);
    }
  }, [chat.conversationId, user?.id]);

  useEffect(() => {
    void loadMessages();

    const unsubscribe = subscribeToConversation(
      chat.conversationId,
      (incoming) => {
        setMessages((prev) => {
          if (prev.some((m) => m.id === incoming.id)) return prev;
          return [...prev, incoming];
        });
        if (incoming.sender_id !== user?.id) {
          void markMessagesAsRead([incoming.id]).catch(() => {});
        }
      },
    );

    return () => {
      unsubscribe();
    };
  }, [chat.conversationId, loadMessages, user?.id]);

  useEffect(() => {
    if (!loading) {
      scroller.current?.scrollTo({
        top: scroller.current.scrollHeight,
        behavior: "auto",
      });
    }
  }, [messages.length, loading]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(""), 2800);
    return () => clearTimeout(timer);
  }, [toast]);

  const displayedMessages = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return messages;
    return messages.filter((m) => {
      const att = parseChatAttachment(m.attachment_path);
      return `${m.message_text ?? ""} ${att?.name ?? ""}`
        .toLowerCase()
        .includes(q);
    });
  }, [messages, search]);

  const canSend = Boolean(draft.trim() || pendingFile) && !sending;

  const handleSend = async () => {
    const trimmed = draft.trim();
    if ((!trimmed && !pendingFile) || sending) return;
    setSending(true);
    setError(null);
    try {
      let attachmentPayload: string | null = null;
      if (pendingFile) {
        attachmentPayload = await uploadChatAttachment(
          chat.conversationId,
          pendingFile,
        );
      }
      const saved = await sendMessage(
        chat.conversationId,
        trimmed,
        attachmentPayload,
      );
      setMessages((prev) =>
        prev.some((m) => m.id === saved.id) ? prev : [...prev, saved],
      );
      setDraft("");
      clearPendingAttachment();
      if (composer.current) composer.current.style.height = "auto";
      composer.current?.focus();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to send message.");
    } finally {
      setSending(false);
    }
  };

  const handleDelete = async (msg: ChatMessage) => {
    try {
      await deleteMessage(msg.id);
      setMessages((prev) => prev.filter((m) => m.id !== msg.id));
      setDeleteTarget(null);
      setToast("Message deleted");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not delete message.",
      );
      setDeleteTarget(null);
    }
  };

  const handleCopy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setToast("Message copied");
    } catch {
      setToast("Clipboard unavailable");
    }
  };

  const addEmoji = (emoji: string) => {
    const start = composer.current?.selectionStart ?? draft.length;
    const end = composer.current?.selectionEnd ?? start;
    setDraft(draft.slice(0, start) + emoji + draft.slice(end));
    setEmojiOpen(false);
    requestAnimationFrame(() => {
      composer.current?.focus();
      composer.current?.setSelectionRange(
        start + emoji.length,
        start + emoji.length,
      );
    });
  };

  return (
    <div className="screen msg-chat">
      <header className="msg-chat-header">
        <IconButton icon="back" label="Back to inbox" onClick={onBack} />
        <button
          className="msg-chat-contact"
          onClick={viewProfile}
          aria-label={`View ${chat.partnerName}'s profile`}
        >
          <LiveAvatar
            name={chat.partnerName}
            image={chat.partnerAvatar}
            small
          />
          <span>
            <strong>{chat.partnerName}</strong>
            <small>{chat.partnerHeadline || "MSGI Alumni"}</small>
          </span>
        </button>
        <div className="msg-call-actions">
          <IconButton
            icon="search"
            label="Search messages"
            active={searchOpen}
            onClick={() => setSearchOpen((v) => !v)}
          />
          <IconButton
            icon="more"
            label="Conversation options"
            active={headerMenu}
            onClick={() => setHeaderMenu((v) => !v)}
          />
        </div>
      </header>

      {headerMenu && (
        <>
          <button
            className="msg-dismiss"
            aria-label="Dismiss conversation options"
            onClick={() => setHeaderMenu(false)}
          />
          <div
            className="msg-header-menu msg-frost"
            role="menu"
            aria-label="Conversation options"
          >
            <button
              role="menuitem"
              onClick={() => {
                setHeaderMenu(false);
                viewProfile();
              }}
            >
              <ChatIcon name="user" />
              View profile
            </button>
            <button
              role="menuitem"
              onClick={() => {
                setHeaderMenu(false);
                setSearchOpen(true);
              }}
            >
              <ChatIcon name="search" />
              Search messages
            </button>
            <button
              role="menuitem"
              onClick={() => {
                setHeaderMenu(false);
                void loadMessages();
              }}
            >
              <ChatIcon name="retry" />
              Refresh chat
            </button>
          </div>
        </>
      )}

      {searchOpen && (
        <div className="msg-chat-search">
          <label className="msg-search">
            <ChatIcon name="search" size={17} />
            <input
              autoFocus
              placeholder="Search this conversation"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          <IconButton
            icon="close"
            label="Close message search"
            onClick={() => {
              setSearchOpen(false);
              setSearch("");
            }}
          />
        </div>
      )}

      <div className="msg-chat-scroll" ref={scroller}>
        <p className="msg-prototype-note">
          <ChatIcon name="shield" size={12} />
          Connected to Supabase Realtime
        </p>

        {error && (
          <div className="msg-recording-error" role="alert">
            <span>{error}</span>
            <button
              aria-label="Dismiss chat error"
              onClick={() => setError(null)}
            >
              <ChatIcon name="close" size={15} />
            </button>
          </div>
        )}

        {loading ? (
          <div
            className="msg-loading"
            aria-label="Loading conversation"
            role="status"
          >
            <span />
            <span />
            <span />
          </div>
        ) : (
          <>
            {!messages.length && (
              <EmptyState title="Start a meaningful conversation">
                Say hello to {chat.partnerName.split(" ")[0]}. Messages and
                attachments sync in real time.
              </EmptyState>
            )}
            {messages.length > 0 && !displayedMessages.length && (
              <EmptyState title="No matching messages">
                Try a different search term.
              </EmptyState>
            )}
            {displayedMessages.map((msg) => {
              const isMine = msg.sender_id === user?.id;
              const attachment = parseChatAttachment(msg.attachment_path);

              return (
                <div
                  key={msg.id}
                  className={`msg-message-row ${isMine ? "is-outgoing" : "is-incoming"}`}
                >
                  <div
                    className="msg-message-toolbar msg-frost"
                    role="toolbar"
                    aria-label="Message actions"
                  >
                    <IconButton
                      icon="copy"
                      label="Copy message"
                      onClick={() =>
                        void handleCopy(
                          msg.message_text || attachment?.url || "",
                        )
                      }
                    />
                    {isMine && (
                      <IconButton
                        icon="trash"
                        label="Delete message"
                        onClick={() => setDeleteTarget(msg)}
                      />
                    )}
                  </div>
                  <div className="msg-bubble">
                    {attachment && attachment.kind === "image" && (
                      <a
                        href={attachment.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{
                          display: "block",
                          marginBottom: msg.message_text ? "6px" : "4px",
                        }}
                      >
                        <img
                          src={attachment.url}
                          alt={attachment.name}
                          style={{
                            maxWidth: "230px",
                            maxHeight: "230px",
                            width: "100%",
                            borderRadius: "10px",
                            objectFit: "cover",
                            display: "block",
                          }}
                        />
                      </a>
                    )}
                    {attachment && attachment.kind === "file" && (
                      <a
                        href={attachment.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        download={attachment.name}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: "8px",
                          padding: "8px 10px",
                          borderRadius: "10px",
                          background: "rgba(255,255,255,0.12)",
                          color: "inherit",
                          textDecoration: "none",
                          marginBottom: msg.message_text ? "6px" : "4px",
                          maxWidth: "240px",
                        }}
                      >
                        <MediaIcon kind="file" />
                        <span style={{ overflow: "hidden" }}>
                          <strong
                            style={{
                              display: "block",
                              fontSize: "0.84rem",
                              whiteSpace: "nowrap",
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                            }}
                          >
                            {attachment.name}
                          </strong>
                          {attachment.size > 0 && (
                            <small
                              style={{ opacity: 0.78, fontSize: "0.72rem" }}
                            >
                              {formatFileSize(attachment.size)} · Tap to open
                            </small>
                          )}
                        </span>
                      </a>
                    )}
                    {msg.message_text && (
                      <p
                        className="msg-message-text"
                        style={{ whiteSpace: "pre-wrap" }}
                      >
                        {msg.message_text}
                      </p>
                    )}
                    <span className="msg-receipt msg-receipt--sent">
                      <time>{formatChatTime(msg.created_at)}</time>
                      {isMine && <ChatIcon name="checks" size={13} />}
                    </span>
                  </div>
                </div>
              );
            })}
          </>
        )}
      </div>

      {toast && (
        <div className="msg-toast msg-frost" role="status">
          <ChatIcon name="check" size={16} />
          {toast}
        </div>
      )}

      <div className="msg-composer">
        <input
          ref={imageInputRef}
          type="file"
          accept="image/*"
          style={{ display: "none" }}
          onChange={handleSelectAttachment}
        />
        <input
          ref={fileInputRef}
          type="file"
          accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.zip,image/*"
          style={{ display: "none" }}
          onChange={handleSelectAttachment}
        />

        {pendingFile && (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "10px",
              padding: "8px 10px",
              marginBottom: "8px",
              borderRadius: "12px",
              background: "rgba(15, 36, 72, 0.08)",
              border: "1px solid rgba(216, 188, 131, 0.35)",
            }}
          >
            {pendingPreviewUrl ? (
              <img
                src={pendingPreviewUrl}
                alt="Selected preview"
                style={{
                  width: "44px",
                  height: "44px",
                  borderRadius: "8px",
                  objectFit: "cover",
                  flexShrink: 0,
                }}
              />
            ) : (
              <span
                style={{
                  width: "40px",
                  height: "40px",
                  borderRadius: "8px",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  background: "rgba(216, 188, 131, 0.22)",
                  flexShrink: 0,
                }}
              >
                <MediaIcon kind="file" />
              </span>
            )}
            <div style={{ flex: 1, minWidth: 0 }}>
              <div
                style={{
                  fontSize: "0.84rem",
                  fontWeight: 600,
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                }}
              >
                {pendingFile.name}
              </div>
              <small style={{ opacity: 0.72, fontSize: "0.74rem" }}>
                {formatFileSize(pendingFile.size)}
              </small>
            </div>
            <IconButton
              icon="close"
              label="Remove attachment"
              onClick={clearPendingAttachment}
              disabled={sending}
            />
          </div>
        )}

        <div className="msg-composer-row">
          <IconButton
            icon="smile"
            label="Open emoji picker"
            onClick={() => setEmojiOpen(true)}
            disabled={sending}
          />
          <button
            type="button"
            className="msg-icon-button"
            aria-label="Attach image"
            title="Attach image"
            disabled={sending}
            onClick={() => imageInputRef.current?.click()}
          >
            <MediaIcon kind="image" />
          </button>
          <button
            type="button"
            className="msg-icon-button"
            aria-label="Attach file"
            title="Attach file"
            disabled={sending}
            onClick={() => fileInputRef.current?.click()}
          >
            <MediaIcon kind="paperclip" />
          </button>
          <div className="msg-input-shell">
            <textarea
              ref={composer}
              rows={1}
              value={draft}
              placeholder={
                pendingFile ? "Add a caption (optional)" : "Write a message"
              }
              aria-label="Message"
              disabled={sending}
              onChange={(e) => {
                setDraft(e.target.value);
                e.currentTarget.style.height = "auto";
                e.currentTarget.style.height = `${Math.min(e.currentTarget.scrollHeight, 112)}px`;
              }}
              onKeyDown={(e) => {
                if (
                  e.key === "Enter" &&
                  !e.shiftKey &&
                  !e.nativeEvent.isComposing
                ) {
                  e.preventDefault();
                  void handleSend();
                }
              }}
            />
          </div>
          <button
            className={`msg-icon-button msg-send ${canSend ? "is-ready" : ""}`}
            aria-label="Send message"
            disabled={!canSend}
            onClick={() => void handleSend()}
          >
            <ChatIcon name={sending ? "clock" : "send"} />
          </button>
        </div>
      </div>

      {emojiOpen && (
        <Dialog
          title="Choose an emoji"
          onClose={() => setEmojiOpen(false)}
          className="msg-emoji-dialog"
        >
          <EmojiPicker onSelect={addEmoji} />
        </Dialog>
      )}

      {deleteTarget && (
        <Dialog title="Delete message?" onClose={() => setDeleteTarget(null)}>
          <p className="msg-panel-note">
            This permanently deletes your message from the conversation in
            Supabase.
          </p>
          <div className="msg-dialog-actions">
            <button
              className="msg-secondary"
              onClick={() => setDeleteTarget(null)}
            >
              Cancel
            </button>
            <button
              className="msg-primary"
              onClick={() => void handleDelete(deleteTarget)}
            >
              Delete
            </button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
