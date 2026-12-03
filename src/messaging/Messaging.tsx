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
  blockUser,
  deleteConversationForMe,
  deleteMessage,
  getBlockedUserIds,
  getConversationMessages,
  getConversationReadMessageIds,
  getInboxConversations,
  getOrCreateDirectConversation,
  markMessagesAsRead,
  parseChatAttachment,
  sendMessage,
  subscribeToConversation,
  subscribeToPresence,
  unblockUser,
  uploadChatAttachment,
  type ChatAttachmentMeta,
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
type CallMode = "audio" | "video";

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

function isPreviewableOfficeOrPdf(att: ChatAttachmentMeta): boolean {
  return (
    /\.(pdf|docx?|xlsx?|pptx?)$/i.test(att.name) || att.mime.includes("pdf")
  );
}

function isPreviewableText(att: ChatAttachmentMeta): boolean {
  return /\.(txt|csv|json|md)$/i.test(att.name) || att.mime.startsWith("text/");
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

function CallSvgIcon({
  kind,
  size = 18,
}: {
  kind: "phone" | "video" | "phoneOff" | "mic" | "micOff" | "videoOff" | "ban";
  size?: number;
}) {
  if (kind === "phone") {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden
      >
        <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.79 19.79 0 0 1 2.12 4.18 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.12.96.35 1.9.68 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.33 1.85.56 2.81.68A2 2 0 0 1 22 16.92z" />
      </svg>
    );
  }
  if (kind === "video") {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden
      >
        <polygon points="23 7 16 12 23 17 23 7" />
        <rect x="1" y="5" width="15" height="14" rx="2" ry="2" />
      </svg>
    );
  }
  if (kind === "videoOff") {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden
      >
        <path d="M16 16v1a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h2" />
        <path d="M10.66 5H14a2 2 0 0 1 2 2v3.34l1 1L23 7v10" />
        <line x1="1" y1="1" x2="23" y2="23" />
      </svg>
    );
  }
  if (kind === "mic") {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden
      >
        <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
        <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
        <line x1="12" y1="19" x2="12" y2="23" />
        <line x1="8" y1="23" x2="16" y2="23" />
      </svg>
    );
  }
  if (kind === "micOff") {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden
      >
        <line x1="1" y1="1" x2="23" y2="23" />
        <path d="M9 9v3a3 3 0 0 0 5.12 2.12" />
        <path d="M15 9.34V4a3 3 0 0 0-5.94-.6" />
        <path d="M17 16.95A7 7 0 0 1 5 12v-2m14 0v2c0 .76-.12 1.5-.34 2.18" />
        <line x1="12" y1="19" x2="12" y2="23" />
        <line x1="8" y1="23" x2="16" y2="23" />
      </svg>
    );
  }
  if (kind === "ban") {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden
      >
        <circle cx="12" cy="12" r="10" />
        <line x1="4.93" y1="4.93" x2="19.07" y2="19.07" />
      </svg>
    );
  }
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M10.68 13.31a16 16 0 0 0 3.41 2.6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.33 1.85.56 2.81.68A2 2 0 0 1 22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07" />
      <path d="M14.5 2.5 2 15" />
      <path d="M6.09 6.09A19.79 19.79 0 0 0 2.12 4.18 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.12.96.35 1.9.68 2.81" />
    </svg>
  );
}

function LiveAvatar({
  name,
  image,
  small = false,
  online = false,
}: {
  name: string;
  image?: string | null;
  small?: boolean;
  online?: boolean;
}) {
  return (
    <span
      className={`msg-avatar ${small ? "msg-avatar--small" : ""}`}
      style={{
        position: "relative",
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
      {online && (
        <span
          aria-label="Online"
          style={{
            position: "absolute",
            right: 0,
            bottom: 0,
            width: small ? "9px" : "11px",
            height: small ? "9px" : "11px",
            borderRadius: "50%",
            background: "#22c55e",
            border: "2px solid #ffffff",
          }}
        />
      )}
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

function AttachmentPreviewDialog({
  attachment,
  onClose,
}: {
  attachment: ChatAttachmentMeta;
  onClose: () => void;
}) {
  const [textContent, setTextContent] = useState<string | null>(null);
  const [loadingText, setLoadingText] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [downloadNote, setDownloadNote] = useState("");

  useEffect(() => {
    if (attachment.kind !== "file" || !isPreviewableText(attachment)) return;
    let active = true;
    setLoadingText(true);
    void fetch(attachment.url)
      .then((res) => res.text())
      .then((txt) => {
        if (active) setTextContent(txt.slice(0, 50000));
      })
      .catch(() => {
        if (active) setTextContent("Could not load file text preview.");
      })
      .finally(() => {
        if (active) setLoadingText(false);
      });
    return () => {
      active = false;
    };
  }, [attachment]);

  const handleSaveLocally = async () => {
    if (downloading) return;
    setDownloading(true);
    setDownloadNote("");
    try {
      const res = await fetch(attachment.url);
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = attachment.name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1500);
      setDownloadNote("Download started");
    } catch {
      setDownloadNote("Unable to save directly on this device.");
    } finally {
      setDownloading(false);
    }
  };

  const gviewUrl = `https://docs.google.com/gview?embedded=true&url=${encodeURIComponent(attachment.url)}`;

  return (
    <Dialog title={attachment.name} onClose={onClose}>
      <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
        {attachment.kind === "image" ? (
          <img
            src={attachment.url}
            alt={attachment.name}
            style={{
              width: "100%",
              maxHeight: "62vh",
              objectFit: "contain",
              borderRadius: "12px",
              background: "rgba(11, 31, 69, 0.06)",
            }}
          />
        ) : isPreviewableText(attachment) ? (
          <pre
            style={{
              margin: 0,
              padding: "12px",
              maxHeight: "55vh",
              overflow: "auto",
              borderRadius: "12px",
              background: "rgba(11, 31, 69, 0.06)",
              fontSize: "0.8rem",
              whiteSpace: "pre-wrap",
              wordBreak: "break-word",
            }}
          >
            {loadingText ? "Loading preview…" : textContent}
          </pre>
        ) : isPreviewableOfficeOrPdf(attachment) ? (
          <iframe
            title={attachment.name}
            src={gviewUrl}
            style={{
              width: "100%",
              height: "58vh",
              border: "1px solid rgba(148,163,184,0.3)",
              borderRadius: "12px",
              background: "#ffffff",
            }}
          />
        ) : (
          <div
            style={{
              padding: "20px 14px",
              borderRadius: "12px",
              background: "rgba(11, 31, 69, 0.06)",
              textAlign: "center",
            }}
          >
            <MediaIcon kind="file" />
            <p style={{ margin: "8px 0 4px", fontWeight: 600 }}>
              {attachment.name}
            </p>
            <small style={{ opacity: 0.75 }}>
              {attachment.size > 0
                ? `${formatFileSize(attachment.size)} · `
                : ""}
              In-app preview is not available for this file format.
            </small>
          </div>
        )}

        {downloadNote && (
          <small style={{ textAlign: "center", opacity: 0.8 }}>
            {downloadNote}
          </small>
        )}

        <div className="msg-dialog-actions">
          <button type="button" className="msg-secondary" onClick={onClose}>
            Close
          </button>
          <button
            type="button"
            className="msg-primary"
            disabled={downloading}
            onClick={() => void handleSaveLocally()}
          >
            {downloading ? "Saving…" : "Save File"}
          </button>
        </div>
      </div>
    </Dialog>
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
  const [onlineUserIds, setOnlineUserIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [startingUserId, setStartingUserId] = useState<string | null>(null);
  const searchInput = useRef<HTMLInputElement>(null);

  const [blockedIds, setBlockedIds] = useState<Set<string>>(() => new Set());
  const [longPressTarget, setLongPressTarget] = useState<{
    conversationId: string;
    partnerUserId: string | null;
    partnerName: string;
  } | null>(null);
  const [manageBusy, setManageBusy] = useState(false);
  const [inboxToast, setInboxToast] = useState("");
  const [blockedModalOpen, setBlockedModalOpen] = useState(false);
  const pressTimerRef = useRef<number | null>(null);
  const pressMovedRef = useRef(false);
  const longPressFiredRef = useRef(false);

  const cancelLongPress = useCallback(() => {
    if (pressTimerRef.current !== null) {
      window.clearTimeout(pressTimerRef.current);
      pressTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => cancelLongPress();
  }, [cancelLongPress]);

  useEffect(() => {
    void getBlockedUserIds()
      .then((ids) => setBlockedIds(new Set(ids)))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!inboxToast) return;
    const t = window.setTimeout(() => setInboxToast(""), 2800);
    return () => window.clearTimeout(t);
  }, [inboxToast]);

  const startLongPress = (target: {
    conversationId: string;
    partnerUserId: string | null;
    partnerName: string;
  }) => {
    cancelLongPress();
    pressMovedRef.current = false;
    longPressFiredRef.current = false;
    pressTimerRef.current = window.setTimeout(() => {
      if (!pressMovedRef.current) {
        longPressFiredRef.current = true;
        setLongPressTarget(target);
      }
    }, 520);
  };

  const handleDeleteChat = async () => {
    if (!longPressTarget || manageBusy) return;
    setManageBusy(true);
    try {
      await deleteConversationForMe(longPressTarget.conversationId);
      setConversations((prev) =>
        prev.filter(
          (c) => c.conversation.id !== longPressTarget.conversationId,
        ),
      );
      setInboxToast(`Deleted chat with ${longPressTarget.partnerName}`);
      setLongPressTarget(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete chat.");
      setLongPressTarget(null);
    } finally {
      setManageBusy(false);
    }
  };

  const handleToggleBlock = async (partnerUserId: string, name: string) => {
    if (manageBusy) return;
    setManageBusy(true);
    try {
      const currentlyBlocked = blockedIds.has(partnerUserId);
      const next = currentlyBlocked
        ? await unblockUser(partnerUserId)
        : await blockUser(partnerUserId);
      setBlockedIds(new Set(next));
      setInboxToast(currentlyBlocked ? `Unblocked ${name}` : `Blocked ${name}`);
      setLongPressTarget(null);
      if (next.length === 0) setBlockedModalOpen(false);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not update block list.",
      );
      setLongPressTarget(null);
    } finally {
      setManageBusy(false);
    }
  };

  const loadInbox = useCallback(async () => {
    try {
      const list = await getInboxConversations();
      setConversations(list);
      setError(null);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not load conversations.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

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
        { event: "*", schema: "public", table: "messages" },
        () => {
          void loadInbox();
        },
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [loadInbox]);

  useEffect(() => {
    if (!user?.id) return;
    return subscribeToPresence(user.id, setOnlineUserIds);
  }, [user?.id]);

  const visibleConversations = useMemo(
    () =>
      conversations.filter((item) => {
        const info = resolvePartner(item, user?.id);
        return !(info.partner?.user_id && blockedIds.has(info.partner.user_id));
      }),
    [conversations, user?.id, blockedIds],
  );

  const totalUnread = useMemo(
    () => visibleConversations.reduce((sum, item) => sum + item.unreadCount, 0),
    [visibleConversations],
  );

  useEffect(() => {
    onUnreadTotalChange?.(totalUnread);
  }, [totalUnread, onUnreadTotalChange]);

  const filteredConversations = useMemo(() => {
    const q = query.trim().toLowerCase();
    return visibleConversations.filter((item) => {
      const info = resolvePartner(item, user?.id);
      const matchesText =
        !q ||
        `${info.title} ${info.subtitle} ${item.lastMessage?.message_text ?? ""}`
          .toLowerCase()
          .includes(q);
      const matchesUnread = !unreadOnly || item.unreadCount > 0;
      return matchesText && matchesUnread;
    });
  }, [visibleConversations, query, unreadOnly, user?.id]);

  const otherAlumni = useMemo(
    () =>
      directory.filter(
        (member) =>
          member.user_id !== user?.id && !blockedIds.has(member.user_id),
      ),
    [directory, user?.id, blockedIds],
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
                        online={onlineUserIds.has(member.user_id)}
                      />
                      <span>{member.full_name.split(" ")[0]}</span>
                    </button>
                  ))}
                </div>
              </section>
            )}

            <div className="msg-list-heading">
              <h2>Conversations</h2>
              <div style={{ display: "flex", gap: "6px" }}>
                {blockedIds.size > 0 && (
                  <button
                    type="button"
                    onClick={() => setBlockedModalOpen(true)}
                  >
                    Blocked <span>{blockedIds.size}</span>
                  </button>
                )}
                <button
                  className={unreadOnly ? "is-active" : ""}
                  aria-pressed={unreadOnly}
                  onClick={() => setUnreadOnly(!unreadOnly)}
                >
                  Unread{totalUnread > 0 && <span>{totalUnread}</span>}
                </button>
              </div>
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
                  const isPartnerOnline = Boolean(
                    info.partner?.user_id &&
                    onlineUserIds.has(info.partner.user_id),
                  );
                  const pressPayload = {
                    conversationId: item.conversation.id,
                    partnerUserId: info.partner?.user_id ?? null,
                    partnerName: info.title,
                  };

                  return (
                    <button
                      type="button"
                      className={`msg-conversation msg-frost ${item.unreadCount > 0 ? "is-unread" : ""}`}
                      key={item.conversation.id}
                      onTouchStart={() => startLongPress(pressPayload)}
                      onTouchMove={() => {
                        pressMovedRef.current = true;
                        cancelLongPress();
                      }}
                      onTouchEnd={cancelLongPress}
                      onTouchCancel={cancelLongPress}
                      onMouseDown={() => startLongPress(pressPayload)}
                      onMouseUp={cancelLongPress}
                      onMouseLeave={cancelLongPress}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        cancelLongPress();
                        setLongPressTarget(pressPayload);
                      }}
                      onClick={() => {
                        if (longPressFiredRef.current) {
                          longPressFiredRef.current = false;
                          return;
                        }
                        openChat({
                          conversationId: item.conversation.id,
                          partnerUserId: info.partner?.user_id ?? null,
                          partnerName: info.title,
                          partnerAvatar: info.partner?.avatar_url ?? null,
                          partnerHeadline: info.subtitle,
                        });
                      }}
                    >
                      <LiveAvatar
                        name={info.title}
                        image={info.partner?.avatar_url}
                        online={isPartnerOnline}
                      />
                      <span className="msg-conversation-copy">
                        <span className="msg-conversation-top">
                          <strong>{info.title}</strong>
                          <time>{timeLabel}</time>
                        </span>
                        <span className="msg-contact-company">
                          {isPartnerOnline ? "Online · " : ""}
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
              MSGI One · Private alumni messaging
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
                  online={onlineUserIds.has(member.user_id)}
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

      {inboxToast && (
        <div className="msg-toast msg-frost" role="status">
          <ChatIcon name="check" size={16} />
          {inboxToast}
        </div>
      )}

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
                    online={onlineUserIds.has(member.user_id)}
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

      {longPressTarget && (
        <Dialog
          title={longPressTarget.partnerName}
          onClose={() => !manageBusy && setLongPressTarget(null)}
        >
          <p className="msg-panel-note">
            Choose an action for this conversation.
          </p>
          <div
            style={{ display: "flex", flexDirection: "column", gap: "10px" }}
          >
            <button
              type="button"
              className="msg-secondary"
              disabled={manageBusy}
              onClick={() => void handleDeleteChat()}
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: "8px",
                color: "#dc2626",
              }}
            >
              <ChatIcon name="trash" size={16} />
              {manageBusy ? "Updating…" : "Delete conversation"}
            </button>
            {longPressTarget.partnerUserId && (
              <button
                type="button"
                className="msg-primary"
                disabled={manageBusy}
                onClick={() =>
                  void handleToggleBlock(
                    longPressTarget.partnerUserId!,
                    longPressTarget.partnerName,
                  )
                }
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: "8px",
                  background: "#b42318",
                }}
              >
                <CallSvgIcon kind="ban" size={16} />
                {blockedIds.has(longPressTarget.partnerUserId)
                  ? `Unblock ${longPressTarget.partnerName}`
                  : `Block ${longPressTarget.partnerName}`}
              </button>
            )}
            <button
              type="button"
              className="msg-secondary"
              disabled={manageBusy}
              onClick={() => setLongPressTarget(null)}
            >
              Cancel
            </button>
          </div>
        </Dialog>
      )}

      {blockedModalOpen && (
        <Dialog
          title="Blocked users"
          onClose={() => setBlockedModalOpen(false)}
        >
          <div className="msg-recipient-list">
            {Array.from(blockedIds).map((uid) => {
              const member = directory.find((m) => m.user_id === uid);
              const label = member?.full_name || "MSGI Member";
              return (
                <div
                  key={uid}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "10px",
                    padding: "8px 0",
                  }}
                >
                  <strong>{label}</strong>
                  <button
                    type="button"
                    className="msg-secondary"
                    disabled={manageBusy}
                    onClick={() => void handleToggleBlock(uid, label)}
                  >
                    Unblock
                  </button>
                </div>
              );
            })}
          </div>
        </Dialog>
      )}
    </div>
  );
}

const DEFAULT_REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "🙏"] as const;

function parseReplyMessage(raw: string | null): {
  replyAuthor: string | null;
  replySnippet: string | null;
  body: string;
} {
  if (!raw) return { replyAuthor: null, replySnippet: null, body: "" };
  const match = raw.match(/^↩\s*([^:\n]+):\s*([^\n]+)\n—\n([\s\S]*)$/);
  if (!match) return { replyAuthor: null, replySnippet: null, body: raw };
  return {
    replyAuthor: match[1].trim(),
    replySnippet: match[2].trim(),
    body: match[3],
  };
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
  const [readByPartnerIds, setReadByPartnerIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [onlineUserIds, setOnlineUserIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [selectedMessageId, setSelectedMessageId] = useState<string | null>(
    null,
  );
  const [menuMessage, setMenuMessage] = useState<ChatMessage | null>(null);
  const [replyTo, setReplyTo] = useState<{
    id: string;
    author: string;
    snippet: string;
  } | null>(null);
  const [forwardTarget, setForwardTarget] = useState<ChatMessage | null>(null);
  const [forwardDirectory, setForwardDirectory] = useState<DirectoryMember[]>(
    [],
  );
  const [forwardBusyId, setForwardBusyId] = useState<string | null>(null);
  const [reportTarget, setReportTarget] = useState<ChatMessage | null>(null);

  const reactionsKey = `msgi_msg_reactions_${chat.conversationId}`;
  const pinnedKey = `msgi_msg_pinned_${chat.conversationId}`;

  const [reactionsByMsg, setReactionsByMsg] = useState<
    Record<string, Record<string, string>>
  >(() => {
    try {
      return JSON.parse(localStorage.getItem(reactionsKey) || "{}");
    } catch {
      return {};
    }
  });

  const [pinnedMessageId, setPinnedMessageId] = useState<string | null>(() => {
    try {
      return localStorage.getItem(pinnedKey) || null;
    } catch {
      return null;
    }
  });

  const msgPressTimerRef = useRef<number | null>(null);
  const msgPressMovedRef = useRef(false);
  const metaChannelRef = useRef<ReturnType<typeof supabase.channel> | null>(
    null,
  );

  useEffect(() => {
    try {
      localStorage.setItem(reactionsKey, JSON.stringify(reactionsByMsg));
    } catch {
      // Ignore storage quota errors
    }
  }, [reactionsByMsg, reactionsKey]);

  useEffect(() => {
    try {
      if (pinnedMessageId) localStorage.setItem(pinnedKey, pinnedMessageId);
      else localStorage.removeItem(pinnedKey);
    } catch {
      // Ignore storage errors
    }
  }, [pinnedMessageId, pinnedKey]);

  useEffect(() => {
    const ch = supabase.channel(`chat-meta:${chat.conversationId}`, {
      config: { broadcast: { self: false } },
    });
    metaChannelRef.current = ch;
    ch.on("broadcast", { event: "reaction" }, ({ payload }) => {
      const p = payload as {
        messageId?: string;
        userId?: string;
        emoji?: string | null;
      };
      if (!p?.messageId || !p?.userId) return;
      setReactionsByMsg((prev) => {
        const msgMap = { ...(prev[p.messageId!] ?? {}) };
        if (p.emoji) msgMap[p.userId!] = p.emoji;
        else delete msgMap[p.userId!];
        return { ...prev, [p.messageId!]: msgMap };
      });
    })
      .on("broadcast", { event: "pin" }, ({ payload }) => {
        const p = payload as { messageId?: string | null };
        setPinnedMessageId(p?.messageId ?? null);
      })
      .subscribe();

    return () => {
      metaChannelRef.current = null;
      void supabase.removeChannel(ch);
    };
  }, [chat.conversationId]);

  const cancelMsgLongPress = () => {
    if (msgPressTimerRef.current !== null) {
      window.clearTimeout(msgPressTimerRef.current);
      msgPressTimerRef.current = null;
    }
  };

  const startMsgLongPress = (msg: ChatMessage) => {
    cancelMsgLongPress();
    msgPressMovedRef.current = false;
    msgPressTimerRef.current = window.setTimeout(() => {
      if (!msgPressMovedRef.current) {
        setMenuMessage(msg);
        setSelectedMessageId(msg.id);
      }
    }, 420);
  };

  const handleToggleReaction = (msg: ChatMessage, emoji: string) => {
    if (!user?.id) return;
    const currentEmoji = reactionsByMsg[msg.id]?.[user.id] ?? null;
    const nextEmoji = currentEmoji === emoji ? null : emoji;

    setReactionsByMsg((prev) => {
      const msgMap = { ...(prev[msg.id] ?? {}) };
      if (nextEmoji) msgMap[user.id] = nextEmoji;
      else delete msgMap[user.id];
      return { ...prev, [msg.id]: msgMap };
    });

    void metaChannelRef.current?.send({
      type: "broadcast",
      event: "reaction",
      payload: { messageId: msg.id, userId: user.id, emoji: nextEmoji },
    });
    setMenuMessage(null);
    setSelectedMessageId(null);
  };

  const handleTogglePin = (msg: ChatMessage) => {
    const nextId = pinnedMessageId === msg.id ? null : msg.id;
    setPinnedMessageId(nextId);
    void metaChannelRef.current?.send({
      type: "broadcast",
      event: "pin",
      payload: { messageId: nextId },
    });
    setMenuMessage(null);
    setSelectedMessageId(null);
    setToast(nextId ? "Message pinned" : "Message unpinned");
  };

  const handleDownloadAttachment = async (att: ChatAttachmentMeta) => {
    setMenuMessage(null);
    setSelectedMessageId(null);
    try {
      const res = await fetch(att.url);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = att.name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
      setToast(`Downloading ${att.name}`);
    } catch {
      setToast("Could not download attachment");
    }
  };

  const openForwardPicker = (msg: ChatMessage) => {
    setMenuMessage(null);
    setSelectedMessageId(null);
    setForwardTarget(msg);
    if (forwardDirectory.length === 0) {
      void listAlumniDirectory()
        .then((rows) =>
          setForwardDirectory(rows.filter((r) => r.user_id !== user?.id)),
        )
        .catch(() => {});
    }
  };

  const handleForwardTo = async (member: DirectoryMember) => {
    if (!forwardTarget || forwardBusyId) return;
    setForwardBusyId(member.user_id);
    try {
      const cid = await getOrCreateDirectConversation(member.user_id);
      const parsed = parseReplyMessage(forwardTarget.message_text);
      await sendMessage(cid, parsed.body, forwardTarget.attachment_path);
      setForwardTarget(null);
      setToast(`Forwarded to ${member.full_name}`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not forward message.",
      );
    } finally {
      setForwardBusyId(null);
    }
  };

  const handleReportMessage = async (reason: string) => {
    if (!reportTarget || !user?.id) return;
    try {
      await supabase.from("content_reports").insert({
        reporter_id: user.id,
        target_type: "message",
        target_id: reportTarget.id,
        reason,
        details:
          reportTarget.message_text?.slice(0, 200) || "Reported chat message",
        status: "pending",
      });
    } catch {
      // Fall back gracefully if moderation table schema differs
    }
    setReportTarget(null);
    setToast("Message reported to moderators");
  };
  const [previewAttachment, setPreviewAttachment] =
    useState<ChatAttachmentMeta | null>(null);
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
  const [deleting, setDeleting] = useState(false);
  const [toast, setToast] = useState("");
  const [error, setError] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Voice & Video call state
  const [activeCall, setActiveCall] = useState<{
    mode: CallMode;
    status: "calling" | "connecting" | "connected";
    muted: boolean;
    cameraOff: boolean;
    startedAt: number | null;
    notice?: string;
  } | null>(null);
  const [incomingCall, setIncomingCall] = useState<{
    mode: CallMode;
    fromUserId: string;
    fromName: string;
  } | null>(null);
  const [callSeconds, setCallSeconds] = useState(0);

  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const remoteAudioRef = useRef<HTMLAudioElement>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const peerRef = useRef<RTCPeerConnection | null>(null);
  const pendingOfferRef = useRef<{
    mode: CallMode;
    sdp: RTCSessionDescriptionInit;
  } | null>(null);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const signalChannelRef = useRef<ReturnType<typeof supabase.channel> | null>(
    null,
  );

  const isPartnerOnline = Boolean(
    chat.partnerUserId && onlineUserIds.has(chat.partnerUserId),
  );

  const attachStreamsToElements = useCallback(() => {
    if (localVideoRef.current && localStreamRef.current) {
      localVideoRef.current.srcObject = localStreamRef.current;
    }
    if (remoteVideoRef.current && remoteStreamRef.current) {
      remoteVideoRef.current.srcObject = remoteStreamRef.current;
    }
    if (remoteAudioRef.current && remoteStreamRef.current) {
      remoteAudioRef.current.srcObject = remoteStreamRef.current;
    }
  }, []);

  useEffect(() => {
    if (activeCall) {
      attachStreamsToElements();
    }
  }, [activeCall, attachStreamsToElements]);

  const cleanupCallMedia = useCallback(() => {
    localStreamRef.current?.getTracks().forEach((track) => track.stop());
    localStreamRef.current = null;
    remoteStreamRef.current = null;
    pendingOfferRef.current = null;
    pendingIceRef.current = [];
    if (peerRef.current) {
      peerRef.current.close();
      peerRef.current = null;
    }
    if (localVideoRef.current) localVideoRef.current.srcObject = null;
    if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
    if (remoteAudioRef.current) remoteAudioRef.current.srcObject = null;
  }, []);

  const flushPendingIce = useCallback(async (pc: RTCPeerConnection) => {
    const queued = pendingIceRef.current.splice(0);
    for (const candidate of queued) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch {
        // Ignore stale ICE candidates
      }
    }
  }, []);

  const createPeerConnection = useCallback(
    (stream: MediaStream | null) => {
      if (peerRef.current) {
        peerRef.current.close();
      }
      const pc = new RTCPeerConnection({
        iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
      });
      if (stream) {
        stream.getTracks().forEach((track) => pc.addTrack(track, stream));
      }
      pc.onicecandidate = (ev) => {
        if (ev.candidate) {
          void signalChannelRef.current?.send({
            type: "broadcast",
            event: "call-signal",
            payload: {
              from: user?.id,
              kind: "ice",
              candidate: ev.candidate.toJSON(),
            },
          });
        }
      };
      pc.ontrack = (ev) => {
        const [remoteStream] = ev.streams;
        if (remoteStream) {
          remoteStreamRef.current = remoteStream;
          attachStreamsToElements();
        }
        setActiveCall((curr) =>
          curr
            ? {
                ...curr,
                status: "connected",
                startedAt: curr.startedAt ?? Date.now(),
                notice: undefined,
              }
            : curr,
        );
      };
      peerRef.current = pc;
      return pc;
    },
    [attachStreamsToElements, user?.id],
  );

  const acquireCallStream = useCallback(
    async (mode: CallMode): Promise<MediaStream | null> => {
      if (!navigator.mediaDevices?.getUserMedia) return null;
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: true,
          video: mode === "video" ? { facingMode: "user" } : false,
        });
        localStreamRef.current = stream;
        window.setTimeout(attachStreamsToElements, 60);
        return stream;
      } catch {
        return null;
      }
    },
    [attachStreamsToElements],
  );

  useEffect(() => {
    if (!user?.id) return;
    const ch = supabase.channel(`call:${chat.conversationId}`, {
      config: { broadcast: { self: false } },
    });
    signalChannelRef.current = ch;

    ch.on("broadcast", { event: "call-signal" }, async ({ payload }) => {
      const p = payload as Record<string, unknown> | null;
      if (!p || p.from === user.id) return;

      if (p.kind === "ring") {
        setIncomingCall({
          mode: p.mode === "video" ? "video" : "audio",
          fromUserId: String(p.from ?? ""),
          fromName: String(p.fromName || chat.partnerName),
        });
      } else if (p.kind === "offer" && p.sdp) {
        const mode: CallMode = p.mode === "video" ? "video" : "audio";
        const sdp = p.sdp as RTCSessionDescriptionInit;
        // Queue offer until recipient explicitly taps Accept
        pendingOfferRef.current = { mode, sdp };
        setIncomingCall(
          (curr) =>
            curr ?? {
              mode,
              fromUserId: String(p.from ?? ""),
              fromName: String(p.fromName || chat.partnerName),
            },
        );
      } else if (p.kind === "answer" && p.sdp && peerRef.current) {
        try {
          await peerRef.current.setRemoteDescription(
            new RTCSessionDescription(p.sdp as RTCSessionDescriptionInit),
          );
          await flushPendingIce(peerRef.current);
          setActiveCall((curr) =>
            curr
              ? {
                  ...curr,
                  status: "connected",
                  startedAt: curr.startedAt ?? Date.now(),
                }
              : curr,
          );
        } catch {
          // Ignore duplicate answer signals
        }
      } else if (p.kind === "ice" && p.candidate) {
        const candidate = p.candidate as RTCIceCandidateInit;
        if (peerRef.current?.remoteDescription) {
          try {
            await peerRef.current.addIceCandidate(
              new RTCIceCandidate(candidate),
            );
          } catch {
            // Ignore stale ICE candidates
          }
        } else {
          pendingIceRef.current.push(candidate);
        }
      } else if (p.kind === "hangup") {
        cleanupCallMedia();
        setActiveCall(null);
        setIncomingCall(null);
        setToast("Call ended");
      }
    }).subscribe();

    return () => {
      cleanupCallMedia();
      signalChannelRef.current = null;
      void supabase.removeChannel(ch);
    };
  }, [
    chat.conversationId,
    chat.partnerName,
    cleanupCallMedia,
    flushPendingIce,
    user?.id,
  ]);

  useEffect(() => {
    if (!activeCall?.startedAt) {
      setCallSeconds(0);
      return;
    }
    const timer = window.setInterval(() => {
      setCallSeconds(Math.floor((Date.now() - activeCall.startedAt!) / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [activeCall?.startedAt]);

  const startCall = async (mode: CallMode) => {
    cleanupCallMedia();
    const stream = await acquireCallStream(mode);
    setActiveCall({
      mode,
      status: "calling",
      muted: false,
      cameraOff: mode !== "video",
      startedAt: null,
      notice: stream
        ? undefined
        : "Microphone/camera permission unavailable on this device.",
    });

    const pc = createPeerConnection(stream);
    const callerName = String(user?.user_metadata?.full_name ?? "MSGI Member");

    void signalChannelRef.current?.send({
      type: "broadcast",
      event: "call-signal",
      payload: {
        from: user?.id,
        fromName: callerName,
        kind: "ring",
        mode,
      },
    });

    try {
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      void signalChannelRef.current?.send({
        type: "broadcast",
        event: "call-signal",
        payload: {
          from: user?.id,
          fromName: callerName,
          kind: "offer",
          mode,
          sdp: offer,
        },
      });
    } catch {
      // Keep calling UI open while waiting
    }
  };

  const acceptIncomingCall = async () => {
    if (!incomingCall) return;
    const mode = incomingCall.mode;
    const queuedOffer = pendingOfferRef.current;
    setIncomingCall(null);

    const stream = await acquireCallStream(mode);
    const pc = createPeerConnection(stream);

    setActiveCall({
      mode,
      status: queuedOffer ? "connecting" : "connected",
      muted: false,
      cameraOff: mode !== "video",
      startedAt: Date.now(),
      notice: stream
        ? undefined
        : "Microphone/camera permission unavailable on this device.",
    });

    if (queuedOffer?.sdp) {
      try {
        await pc.setRemoteDescription(
          new RTCSessionDescription(queuedOffer.sdp),
        );
        await flushPendingIce(pc);
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        void signalChannelRef.current?.send({
          type: "broadcast",
          event: "call-signal",
          payload: { from: user?.id, kind: "answer", sdp: answer },
        });
        setActiveCall((curr) =>
          curr ? { ...curr, status: "connected" } : curr,
        );
      } catch {
        // Fallback keeps call active
      }
    }
  };

  const endCall = () => {
    void signalChannelRef.current?.send({
      type: "broadcast",
      event: "call-signal",
      payload: { from: user?.id, kind: "hangup" },
    });
    cleanupCallMedia();
    setActiveCall(null);
    setIncomingCall(null);
  };

  const toggleMute = () => {
    setActiveCall((curr) => {
      if (!curr) return curr;
      const nextMuted = !curr.muted;
      localStreamRef.current
        ?.getAudioTracks()
        .forEach((t) => (t.enabled = !nextMuted));
      return { ...curr, muted: nextMuted };
    });
  };

  const toggleCamera = () => {
    setActiveCall((curr) => {
      if (!curr) return curr;
      const nextOff = !curr.cameraOff;
      localStreamRef.current
        ?.getVideoTracks()
        .forEach((t) => (t.enabled = !nextOff));
      return { ...curr, cameraOff: nextOff };
    });
  };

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

  const handleSelectImage = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.currentTarget.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setError("Please select an image file (JPG, PNG, WebP, or GIF).");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setError("Image is too large. Choose an image under 10 MB.");
      return;
    }
    setError(null);
    setPendingFile(file);
    setPendingPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return URL.createObjectURL(file);
    });
  };

  const handleSelectDocument = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.currentTarget.value = "";
    if (!file) return;
    if (file.type.startsWith("image/")) {
      setError("Use the gallery/photo button to send images.");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setError("File is too large. Choose a file under 10 MB.");
      return;
    }
    setError(null);
    setPendingFile(file);
    setPendingPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
  };

  const loadMessages = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await getConversationMessages(chat.conversationId, 100);
      setMessages(list);

      const myMessageIds = list
        .filter((m) => m.sender_id === user?.id)
        .map((m) => m.id);
      if (myMessageIds.length > 0) {
        const readIds = await getConversationReadMessageIds(myMessageIds);
        setReadByPartnerIds(new Set(readIds));
      } else {
        setReadByPartnerIds(new Set());
      }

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
      {
        onMessageDeleted: (deletedId) => {
          setMessages((prev) => prev.filter((m) => m.id !== deletedId));
          setSelectedMessageId((curr) => (curr === deletedId ? null : curr));
        },
        onMessageRead: (messageId, readerId) => {
          if (readerId !== user?.id) {
            setReadByPartnerIds((prev) => {
              if (prev.has(messageId)) return prev;
              const next = new Set(prev);
              next.add(messageId);
              return next;
            });
          }
        },
      },
    );

    return () => {
      unsubscribe();
    };
  }, [chat.conversationId, loadMessages, user?.id]);

  useEffect(() => {
    if (!user?.id) return;
    return subscribeToPresence(user.id, setOnlineUserIds);
  }, [user?.id]);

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
    const timer = window.setTimeout(() => setToast(""), 2800);
    return () => window.clearTimeout(timer);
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
      const outboundText =
        replyTo && trimmed
          ? `↩ ${replyTo.author}: ${replyTo.snippet}\n—\n${trimmed}`
          : trimmed;
      const saved = await sendMessage(
        chat.conversationId,
        outboundText,
        attachmentPayload,
      );
      setReplyTo(null);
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
    if (deleting) return;
    setDeleting(true);
    try {
      await deleteMessage(msg.id);
      setMessages((prev) => prev.filter((m) => m.id !== msg.id));
      setSelectedMessageId(null);
      setDeleteTarget(null);
      setToast("Message deleted");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not delete message.",
      );
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  const handleCopy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setToast("Message copied");
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
      setToast("Message copied");
    }
    setSelectedMessageId(null);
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
            online={isPartnerOnline}
          />
          <span>
            <strong>{chat.partnerName}</strong>
            <small
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "5px",
              }}
            >
              <span
                style={{
                  width: "7px",
                  height: "7px",
                  borderRadius: "50%",
                  background: isPartnerOnline ? "#22c55e" : "#94a3b8",
                  display: "inline-block",
                }}
              />
              {isPartnerOnline ? "Online" : "Offline"}
            </small>
          </span>
        </button>
        <div className="msg-call-actions">
          <button
            type="button"
            className="msg-icon-button"
            aria-label={`Voice call ${chat.partnerName}`}
            title="Voice call"
            onClick={() => void startCall("audio")}
          >
            <CallSvgIcon kind="phone" />
          </button>
          <button
            type="button"
            className="msg-icon-button"
            aria-label={`Video call ${chat.partnerName}`}
            title="Video call"
            onClick={() => void startCall("video")}
          >
            <CallSvgIcon kind="video" />
          </button>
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
      {pinnedMessageId &&
        (() => {
          const pinnedMsg = messages.find((m) => m.id === pinnedMessageId);
          if (!pinnedMsg) return null;
          const parsed = parseReplyMessage(pinnedMsg.message_text);
          const att = parseChatAttachment(pinnedMsg.attachment_path);
          return (
            <div className="msg-pinned-bar">
              <button
                type="button"
                onClick={() => {
                  document
                    .getElementById(`chat-msg-${pinnedMsg.id}`)
                    ?.scrollIntoView({ behavior: "smooth", block: "center" });
                }}
                style={{
                  flex: 1,
                  minWidth: 0,
                  border: 0,
                  background: "transparent",
                  textAlign: "left",
                  color: "inherit",
                  cursor: "pointer",
                }}
              >
                <strong style={{ display: "block", fontSize: "0.72rem" }}>
                  📌 Pinned message
                </strong>
                <span
                  style={{
                    display: "block",
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                  }}
                >
                  {parsed.body || att?.name || "Attachment"}
                </span>
              </button>
              <IconButton
                icon="close"
                label="Unpin message"
                onClick={() => handleTogglePin(pinnedMsg)}
              />
            </div>
          );
        })()}
      <div
        className="msg-chat-scroll"
        ref={scroller}
        onClick={() => {
          if (selectedMessageId) setSelectedMessageId(null);
        }}
      >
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
              const isSelected = selectedMessageId === msg.id;
              const isRead = isMine && readByPartnerIds.has(msg.id);
              const attachment = parseChatAttachment(msg.attachment_path);
              const parsed = parseReplyMessage(msg.message_text);
              const reactions = Object.values(reactionsByMsg[msg.id] ?? {});

              return (
                <div
                  key={msg.id}
                  id={`chat-msg-${msg.id}`}
                  className={`msg-message-row ${isMine ? "is-outgoing" : "is-incoming"}`}
                  style={{
                    flexDirection: "column",
                    alignItems: isMine ? "flex-end" : "flex-start",
                  }}
                >
                  <div
                    className="msg-bubble"
                    onTouchStart={() => startMsgLongPress(msg)}
                    onTouchMove={() => {
                      msgPressMovedRef.current = true;
                      cancelMsgLongPress();
                    }}
                    onTouchEnd={cancelMsgLongPress}
                    onTouchCancel={cancelMsgLongPress}
                    onMouseDown={() => startMsgLongPress(msg)}
                    onMouseUp={cancelMsgLongPress}
                    onMouseLeave={cancelMsgLongPress}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      cancelMsgLongPress();
                      setMenuMessage(msg);
                      setSelectedMessageId(msg.id);
                    }}
                    style={{
                      outline: isSelected
                        ? "2px solid rgba(216, 188, 131, 0.95)"
                        : undefined,
                    }}
                  >
                    {parsed.replyAuthor && parsed.replySnippet && (
                      <div className="msg-reply-quote">
                        <strong
                          style={{ display: "block", fontSize: "0.72rem" }}
                        >
                          {parsed.replyAuthor}
                        </strong>
                        <span>{parsed.replySnippet}</span>
                      </div>
                    )}
                    {attachment && attachment.kind === "image" && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setPreviewAttachment(attachment);
                        }}
                        style={{
                          display: "block",
                          padding: 0,
                          border: 0,
                          background: "transparent",
                          marginBottom: parsed.body ? "6px" : "4px",
                          cursor: "pointer",
                        }}
                        aria-label={`View image ${attachment.name}`}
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
                      </button>
                    )}
                    {attachment && attachment.kind === "file" && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setPreviewAttachment(attachment);
                        }}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: "8px",
                          padding: "8px 10px",
                          borderRadius: "10px",
                          border: 0,
                          background: "rgba(255,255,255,0.14)",
                          color: "inherit",
                          textAlign: "left",
                          marginBottom: parsed.body ? "6px" : "4px",
                          maxWidth: "240px",
                          cursor: "pointer",
                        }}
                        aria-label={`Preview file ${attachment.name}`}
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
                          <small style={{ opacity: 0.78, fontSize: "0.72rem" }}>
                            {attachment.size > 0
                              ? `${formatFileSize(attachment.size)} · `
                              : ""}
                            Tap to view in app
                          </small>
                        </span>
                      </button>
                    )}
                    {parsed.body && (
                      <p
                        className="msg-message-text"
                        style={{ whiteSpace: "pre-wrap" }}
                      >
                        {parsed.body}
                      </p>
                    )}
                    <span
                      className="msg-receipt msg-receipt--sent"
                      title={isMine ? (isRead ? "Read" : "Sent") : undefined}
                    >
                      {pinnedMessageId === msg.id && <span>📌</span>}
                      <time>{formatChatTime(msg.created_at)}</time>
                      {isMine && (
                        <span
                          style={{
                            display: "inline-flex",
                            color: isRead ? "#38bdf8" : "currentColor",
                            opacity: isRead ? 1 : 0.75,
                          }}
                        >
                          <ChatIcon
                            name={isRead ? "checks" : "check"}
                            size={13}
                          />
                        </span>
                      )}
                    </span>
                  </div>

                  {reactions.length > 0 && (
                    <div className="msg-reactions-row">
                      {reactions.map((emoji, idx) => (
                        <span key={`${msg.id}-r-${idx}`}>{emoji}</span>
                      ))}
                    </div>
                  )}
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
        {/* Discrete Photo/Gallery picker (images only) */}
        <input
          ref={imageInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/gif,image/heic,image/avif"
          style={{ display: "none" }}
          onChange={handleSelectImage}
        />
        {/* Discrete Document picker (non-image files only) */}
        <input
          ref={fileInputRef}
          type="file"
          accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.zip,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-powerpoint,application/vnd.openxmlformats-officedocument.presentationml.presentation,text/plain,text/csv,application/zip"
          style={{ display: "none" }}
          onChange={handleSelectDocument}
        />

        {replyTo && (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "8px",
              padding: "6px 10px",
              marginBottom: "8px",
              borderLeft: "3px solid #d8bc83",
              borderRadius: "10px",
              background: "rgba(11, 31, 69, 0.08)",
              fontSize: "0.8rem",
            }}
          >
            <div style={{ minWidth: 0 }}>
              <strong style={{ display: "block", fontSize: "0.74rem" }}>
                Replying to {replyTo.author}
              </strong>
              <span
                style={{
                  display: "block",
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  opacity: 0.8,
                }}
              >
                {replyTo.snippet}
              </span>
            </div>
            <IconButton
              icon="close"
              label="Cancel reply"
              onClick={() => setReplyTo(null)}
            />
          </div>
        )}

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
                {pendingPreviewUrl ? "Photo" : "Document"} ·{" "}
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
            aria-label="Send photo from gallery"
            title="Send photo"
            disabled={sending}
            onClick={() => imageInputRef.current?.click()}
          >
            <MediaIcon kind="image" />
          </button>
          <button
            type="button"
            className="msg-icon-button"
            aria-label="Attach document file"
            title="Attach document"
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

      {previewAttachment && (
        <AttachmentPreviewDialog
          attachment={previewAttachment}
          onClose={() => setPreviewAttachment(null)}
        />
      )}

      {deleteTarget && (
        <Dialog title="Delete message?" onClose={() => setDeleteTarget(null)}>
          <p className="msg-panel-note">
            This removes your message from the conversation for everyone.
          </p>
          <div className="msg-dialog-actions">
            <button
              className="msg-secondary"
              disabled={deleting}
              onClick={() => setDeleteTarget(null)}
            >
              Cancel
            </button>
            <button
              className="msg-primary"
              disabled={deleting}
              onClick={() => void handleDelete(deleteTarget)}
            >
              {deleting ? "Deleting…" : "Delete"}
            </button>
          </div>
        </Dialog>
      )}

      {incomingCall && !activeCall && (
        <Dialog
          title={`Incoming ${incomingCall.mode === "video" ? "video" : "voice"} call`}
          onClose={endCall}
        >
          <div style={{ textAlign: "center", padding: "8px 0 14px" }}>
            <LiveAvatar
              name={incomingCall.fromName}
              image={chat.partnerAvatar}
            />
            <h3 style={{ margin: "10px 0 4px" }}>{incomingCall.fromName}</h3>
            <p className="msg-panel-note">is calling you on MSGI One…</p>
          </div>
          <div className="msg-dialog-actions">
            <button type="button" className="msg-secondary" onClick={endCall}>
              Decline
            </button>
            <button
              type="button"
              className="msg-primary"
              onClick={() => void acceptIncomingCall()}
              style={{ background: "#16a34a" }}
            >
              Accept
            </button>
          </div>
        </Dialog>
      )}

      {activeCall && (
        <div
          className="msg-overlay"
          style={{ background: "rgba(7, 22, 47, 0.94)", zIndex: 90 }}
        >
          <div
            style={{
              width: "100%",
              maxWidth: "390px",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: "16px",
              color: "#ffffff",
              padding: "24px",
              textAlign: "center",
            }}
          >
            <span className="msg-overline" style={{ color: "#d8bc83" }}>
              {activeCall.mode === "video" ? "VIDEO CALL" : "VOICE CALL"}
            </span>

            {activeCall.mode === "video" ? (
              <div
                style={{
                  position: "relative",
                  width: "100%",
                  height: "340px",
                  borderRadius: "20px",
                  overflow: "hidden",
                  background: "#0b1f45",
                  border: "1px solid rgba(216,188,131,0.35)",
                }}
              >
                <video
                  ref={remoteVideoRef}
                  autoPlay
                  playsInline
                  style={{ width: "100%", height: "100%", objectFit: "cover" }}
                />
                <video
                  ref={localVideoRef}
                  autoPlay
                  playsInline
                  muted
                  style={{
                    position: "absolute",
                    right: "12px",
                    bottom: "12px",
                    width: "96px",
                    height: "136px",
                    borderRadius: "12px",
                    objectFit: "cover",
                    border: "2px solid #d8bc83",
                    background: "#07162f",
                  }}
                />
              </div>
            ) : (
              <>
                <audio ref={remoteAudioRef} autoPlay />
                <LiveAvatar
                  name={chat.partnerName}
                  image={chat.partnerAvatar}
                />
              </>
            )}

            <div>
              <h2 style={{ margin: "0 0 4px" }}>{chat.partnerName}</h2>
              <small style={{ color: "#dcebfa" }}>
                {activeCall.status === "connected"
                  ? `${String(Math.floor(callSeconds / 60)).padStart(2, "0")}:${String(callSeconds % 60).padStart(2, "0")}`
                  : activeCall.status === "connecting"
                    ? "Connecting…"
                    : isPartnerOnline
                      ? "Ringing…"
                      : "Calling (offline)…"}
              </small>
              {activeCall.notice && (
                <p
                  style={{
                    margin: "8px 0 0",
                    fontSize: "0.78rem",
                    color: "#fde68a",
                  }}
                >
                  {activeCall.notice}
                </p>
              )}
            </div>

            <div style={{ display: "flex", gap: "16px", marginTop: "8px" }}>
              <button
                type="button"
                onClick={toggleMute}
                aria-label={
                  activeCall.muted ? "Unmute microphone" : "Mute microphone"
                }
                style={{
                  width: "52px",
                  height: "52px",
                  borderRadius: "50%",
                  border: "1px solid rgba(255,255,255,0.25)",
                  background: activeCall.muted
                    ? "#ffffff"
                    : "rgba(255,255,255,0.14)",
                  color: activeCall.muted ? "#0b1f45" : "#ffffff",
                  display: "grid",
                  placeItems: "center",
                }}
              >
                <CallSvgIcon
                  kind={activeCall.muted ? "micOff" : "mic"}
                  size={20}
                />
              </button>

              {activeCall.mode === "video" && (
                <button
                  type="button"
                  onClick={toggleCamera}
                  aria-label={
                    activeCall.cameraOff ? "Turn camera on" : "Turn camera off"
                  }
                  style={{
                    width: "52px",
                    height: "52px",
                    borderRadius: "50%",
                    border: "1px solid rgba(255,255,255,0.25)",
                    background: activeCall.cameraOff
                      ? "#ffffff"
                      : "rgba(255,255,255,0.14)",
                    color: activeCall.cameraOff ? "#0b1f45" : "#ffffff",
                    display: "grid",
                    placeItems: "center",
                  }}
                >
                  <CallSvgIcon
                    kind={activeCall.cameraOff ? "videoOff" : "video"}
                    size={20}
                  />
                </button>
              )}

              <button
                type="button"
                onClick={endCall}
                aria-label="End call"
                style={{
                  width: "52px",
                  height: "52px",
                  borderRadius: "50%",
                  border: 0,
                  background: "#dc2626",
                  color: "#ffffff",
                  display: "grid",
                  placeItems: "center",
                }}
              >
                <CallSvgIcon kind="phoneOff" size={20} />
              </button>
            </div>
          </div>
        </div>
      )}
      {menuMessage &&
        (() => {
          const isMine = menuMessage.sender_id === user?.id;
          const att = parseChatAttachment(menuMessage.attachment_path);
          const parsed = parseReplyMessage(menuMessage.message_text);
          const myReaction = user?.id
            ? reactionsByMsg[menuMessage.id]?.[user.id]
            : null;

          return (
            <div
              className="msg-context-backdrop"
              onClick={() => {
                setMenuMessage(null);
                setSelectedMessageId(null);
              }}
            >
              <div
                className={`msg-context-sheet ${isMine ? "is-right" : "is-left"}`}
                role="menu"
                aria-label="Message options"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="msg-react-bar">
                  {DEFAULT_REACTIONS.map((emoji) => (
                    <button
                      key={emoji}
                      type="button"
                      className={myReaction === emoji ? "is-picked" : ""}
                      onClick={() => handleToggleReaction(menuMessage, emoji)}
                    >
                      {emoji}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  className="msg-context-item"
                  onClick={() => {
                    setReplyTo({
                      id: menuMessage.id,
                      author: isMine ? "You" : chat.partnerName,
                      snippet: (parsed.body || att?.name || "Attachment").slice(
                        0,
                        70,
                      ),
                    });
                    setMenuMessage(null);
                    setSelectedMessageId(null);
                    composer.current?.focus();
                  }}
                >
                  <span>Reply</span>
                  <span>↩</span>
                </button>

                <button
                  type="button"
                  className="msg-context-item"
                  onClick={() => {
                    setMenuMessage(null);
                    void handleCopy(parsed.body || att?.url || "");
                  }}
                >
                  <span>Copy</span>
                  <ChatIcon name="copy" size={16} />
                </button>

                {att && (
                  <button
                    type="button"
                    className="msg-context-item"
                    onClick={() => void handleDownloadAttachment(att)}
                  >
                    <span>Download</span>
                    <span>⬇</span>
                  </button>
                )}

                <button
                  type="button"
                  className="msg-context-item"
                  onClick={() => openForwardPicker(menuMessage)}
                >
                  <span>Forward</span>
                  <ChatIcon name="forward" size={16} />
                </button>

                <button
                  type="button"
                  className="msg-context-item"
                  onClick={() => handleTogglePin(menuMessage)}
                >
                  <span>
                    {pinnedMessageId === menuMessage.id ? "Unpin" : "Pin"}
                  </span>
                  <span>📌</span>
                </button>

                {!isMine && (
                  <button
                    type="button"
                    className="msg-context-item is-danger"
                    onClick={() => {
                      setReportTarget(menuMessage);
                      setMenuMessage(null);
                      setSelectedMessageId(null);
                    }}
                  >
                    <span>Report</span>
                    <span>⚑</span>
                  </button>
                )}

                {isMine && (
                  <button
                    type="button"
                    className="msg-context-item is-danger"
                    onClick={() => {
                      setDeleteTarget(menuMessage);
                      setMenuMessage(null);
                    }}
                  >
                    <span>Delete</span>
                    <ChatIcon name="trash" size={16} />
                  </button>
                )}
              </div>
            </div>
          );
        })()}

      {forwardTarget && (
        <Dialog
          title="Forward message to"
          onClose={() => setForwardTarget(null)}
        >
          <div className="msg-recipient-list">
            {forwardDirectory.map((member) => (
              <button
                key={member.user_id}
                disabled={forwardBusyId === member.user_id}
                onClick={() => void handleForwardTo(member)}
              >
                <LiveAvatar
                  name={member.full_name}
                  image={member.avatar_url}
                  small
                />
                <span>
                  <strong>{member.full_name}</strong>
                  <small>
                    {member.company || member.city || "MSGI Alumni"}
                  </small>
                </span>
                <ChatIcon name="forward" size={17} />
              </button>
            ))}
            {forwardDirectory.length === 0 && (
              <p className="msg-panel-note">Loading alumni list…</p>
            )}
          </div>
        </Dialog>
      )}

      {reportTarget && (
        <Dialog title="Report message" onClose={() => setReportTarget(null)}>
          <p className="msg-panel-note">Why are you reporting this message?</p>
          <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
            {["Spam or scam", "Harassment", "Inappropriate content"].map(
              (reason) => (
                <button
                  key={reason}
                  type="button"
                  className="msg-secondary"
                  onClick={() => void handleReportMessage(reason)}
                >
                  {reason}
                </button>
              ),
            )}
          </div>
        </Dialog>
      )}
    </div>
  );
}
