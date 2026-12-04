import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { Share } from "@capacitor/share";
import { FeedCreation } from "./creation/FeedCreation";
import {
  Avatar,
  Icon,
  MainHeader,
  TopBar,
  type AvatarPerson,
  type IconName,
} from "../ui/chrome";
import { useAuth } from "../backend/AuthContext";
import {
  addPostComment,
  createPost,
  deletePost,
  deletePostComment,
  followUser,
  getFeedPosts,
  getMyFollowingIds,
  getPostComments,
  togglePostLike,
  unfollowUser,
  type FeedPost as BackendFeedPost,
  type PostComment,
} from "../backend/feed";
import { listAlumniDirectory } from "../backend/profile";
import { requireAuthenticatedUser, supabase } from "../backend/supabase";
import type { CommunitySettings } from "../settings/model";
import { buildFollowingFeed, rankForYouPosts } from "./feedAlgorithm";
import "./feed.css";
import { OpportunityComposer } from "./creation/OpportunityComposer";
import {
  emptyEvent,
  emptyOpportunity,
  emptyPost,
  localTimezone,
  zonedInstant,
  type CreationKind,
  type FeedPreview,
  type OpportunityDraft,
} from "./creation/model";
import { createOpportunity } from "../backend/opportunities";
import { WriteArticle } from "./WriteArticle";

type FeedFilter = "For You" | "Following";

export const feedPostExists = (id: string) => Boolean(id && id.trim());

const SEEN_POSTS_STORAGE_KEY = "msgi_seen_posts_v1";

function loadSeenPostIds(): Set<string> {
  try {
    const raw = localStorage.getItem(SEEN_POSTS_STORAGE_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw) as unknown;
    if (Array.isArray(arr)) {
      return new Set(arr.filter((v): v is string => typeof v === "string"));
    }
  } catch {
    // Ignore storage read errors
  }
  return new Set();
}

function persistSeenPostIds(ids: Set<string>): void {
  try {
    const trimmed = Array.from(ids).slice(-300);
    localStorage.setItem(SEEN_POSTS_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore quota errors
  }
}

const creationActions: { key: CreationKind; label: string; icon: IconName }[] =
  [
    { key: "post", label: "Create a Post", icon: "image" },
    { key: "event", label: "Create an Event", icon: "calendar" },
    { key: "opportunity", label: "Create an Opportunity", icon: "briefcase" },
    { key: "article", label: "Write an Article", icon: "file" },
  ];

function formatRelativeTime(iso: string): string {
  const diffSec = Math.max(
    0,
    Math.floor((Date.now() - new Date(iso).getTime()) / 1000),
  );
  if (diffSec < 60) return "Just now";
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(iso).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
  });
}

async function sharePostContent(
  authorName: string,
  content: string,
  postId: string,
): Promise<string> {
  const baseUrl =
    typeof window !== "undefined" &&
    !Capacitor.isNativePlatform() &&
    window.location.hostname !== "localhost"
      ? window.location.origin
      : "https://msgione.app";
  const shareUrl = `${baseUrl}/#post-${postId}`;
  const snippet = content.trim().slice(0, 240);
  const shareText = `${authorName} on MSGI One:\n${snippet}`;

  // 1. Native Android / iOS system share sheet (WhatsApp, Instagram, Messages, Gmail, etc.)
  if (Capacitor.isNativePlatform()) {
    try {
      await Share.share({
        title: `Post by ${authorName} · MSGI One`,
        text: shareText,
        url: shareUrl,
        dialogTitle: "Share post via",
      });
      return "";
    } catch (err) {
      const msg = err instanceof Error ? err.message.toLowerCase() : "";
      if (msg.includes("cancel") || msg.includes("abort")) {
        return "";
      }
      // Fall through to clipboard copy if share sheet was unavailable
    }
  }

  // 2. Web Share API on mobile browsers
  if (
    typeof navigator !== "undefined" &&
    typeof navigator.share === "function"
  ) {
    try {
      await navigator.share({
        title: `Post by ${authorName} · MSGI One`,
        text: shareText,
        url: shareUrl,
      });
      return "";
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        return "";
      }
    }
  }

  // 3. Clipboard fallback
  const fullClipboardText = `${shareText}\n\n${shareUrl}`;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(fullClipboardText);
      return "Post link copied to clipboard!";
    }
  } catch {
    // Fall through to execCommand fallback
  }

  try {
    const ta = document.createElement("textarea");
    ta.value = fullClipboardText;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok ? "Post link copied to clipboard!" : "Could not copy post link.";
  } catch {
    return "Sharing is not supported on this device.";
  }
}

function parsePostImages(raw: string | null | undefined): string[] {
  if (!raw) return [];
  const trimmed = raw.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith("[")) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (Array.isArray(parsed)) {
        return parsed.filter(
          (item): item is string =>
            typeof item === "string" && item.trim().length > 0,
        );
      }
    } catch {
      // Fall through to single URL
    }
  }
  return [trimmed];
}

function serializePostImages(urls: string[]): string | null {
  if (urls.length === 0) return null;
  if (urls.length === 1) return urls[0];
  return JSON.stringify(urls);
}

type RawImageSource = File | Blob | string;

const SKIP_KEYS = new Set([
  "avatar",
  "avatar_url",
  "avatarUrl",
  "profile",
  "author",
  "members",
  "collaborators",
]);

function collectImageSources(
  node: unknown,
  out: RawImageSource[],
  seenObjects: WeakSet<object>,
  seenKeys: Set<string>,
  depth = 0,
): void {
  if (!node || depth > 5) return;

  if (typeof File !== "undefined" && node instanceof File) {
    if (!node.type || node.type.startsWith("image/")) {
      const fileSig = `file:${node.name}:${node.size}:${node.lastModified}`;
      if (!seenKeys.has(fileSig)) {
        seenKeys.add(fileSig);
        out.push(node);
      }
    }
    return;
  }

  if (typeof Blob !== "undefined" && node instanceof Blob) {
    if (!node.type || node.type.startsWith("image/")) {
      if (!seenObjects.has(node)) {
        seenObjects.add(node);
        out.push(node);
      }
    }
    return;
  }

  if (typeof node === "string") {
    const s = node.trim();
    if (
      (s.startsWith("blob:") || s.startsWith("data:image/")) &&
      !seenKeys.has(s)
    ) {
      seenKeys.add(s);
      out.push(s);
    }
    return;
  }

  if (typeof node !== "object") return;
  if (seenObjects.has(node)) return;
  seenObjects.add(node);

  if (Array.isArray(node)) {
    for (const item of node) {
      collectImageSources(item, out, seenObjects, seenKeys, depth + 1);
    }
    return;
  }

  const record = node as Record<string, unknown>;
  const itemKind = String(record.kind ?? record.type ?? "").toLowerCase();
  if (
    itemKind &&
    (itemKind === "video" ||
      itemKind === "document" ||
      itemKind === "file" ||
      itemKind.startsWith("video/") ||
      itemKind.startsWith("application/"))
  ) {
    return;
  }

  const directFile = record.file ?? record.blob;
  if (
    (typeof File !== "undefined" && directFile instanceof File) ||
    (typeof Blob !== "undefined" && directFile instanceof Blob)
  ) {
    collectImageSources(directFile, out, seenObjects, seenKeys, depth + 1);
    return;
  }

  for (const [key, value] of Object.entries(record)) {
    if (SKIP_KEYS.has(key)) continue;
    collectImageSources(value, out, seenObjects, seenKeys, depth + 1);
  }
}

async function toCompressedImageBlob(source: RawImageSource): Promise<Blob> {
  let blob: Blob;
  if (typeof source === "string") {
    const res = await fetch(source);
    blob = await res.blob();
  } else {
    blob = source;
  }

  if (blob.type && !blob.type.startsWith("image/")) {
    throw new Error("Unsupported non-image attachment.");
  }

  const objectUrl = URL.createObjectURL(blob);
  try {
    return await new Promise<Blob>((resolve) => {
      const img = new Image();
      img.onload = () => {
        const maxDim = 1440;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(blob);
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(
          (compressed) => resolve(compressed ?? blob),
          "image/jpeg",
          0.84,
        );
      };
      img.onerror = () => resolve(blob);
      img.src = objectUrl;
    });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

async function uploadFeedAttachments(
  preview: FeedPreview,
  draft: unknown,
  onProgress?: (status: string) => void,
): Promise<string[]> {
  const sources: RawImageSource[] = [];
  const seenObjects = new WeakSet<object>();
  const seenKeys = new Set<string>();

  collectImageSources(preview, sources, seenObjects, seenKeys);
  if (sources.length === 0) {
    collectImageSources(draft, sources, seenObjects, seenKeys);
  }

  if (sources.length === 0) return [];

  const user = await requireAuthenticatedUser();
  const uploadedUrls: string[] = [];
  const total = Math.min(sources.length, 6);

  for (let idx = 0; idx < total; idx++) {
    onProgress?.(
      total === 1
        ? "Uploading photo…"
        : `Uploading photo ${idx + 1} of ${total}…`,
    );
    const src = sources[idx];
    if (
      typeof src === "string" &&
      /^https?:\/\//i.test(src) &&
      !src.startsWith("blob:")
    ) {
      uploadedUrls.push(src);
      continue;
    }

    const blob = await toCompressedImageBlob(src);
    const filePath = `${user.id}/post-${Date.now()}-${idx}.jpg`;
    const { error: uploadErr } = await supabase.storage
      .from("post-media")
      .upload(filePath, blob, {
        upsert: false,
        contentType: blob.type || "image/jpeg",
      });
    if (uploadErr) {
      throw new Error(
        `Photo upload failed (${uploadErr.message}). Make sure the post-media bucket SQL has been run.`,
      );
    }

    const { data: urlData } = supabase.storage
      .from("post-media")
      .getPublicUrl(filePath);
    if (urlData.publicUrl) {
      uploadedUrls.push(urlData.publicUrl);
    }
  }

  return uploadedUrls;
}

function countActivePreferences(community?: CommunitySettings): number {
  if (!community) return 0;
  const oppCount = Object.values(community.opportunities).filter(
    Boolean,
  ).length;
  const mentorCount = Object.values(community.mentorship).filter(
    Boolean,
  ).length;
  return (
    community.networkingInterests.length +
    community.industries.length +
    community.careerPreferences.length +
    oppCount +
    mentorCount
  );
}

/** LinkedIn-style responsive photo grid (1 full-bleed, 2 split, 3 collage, 4+ grid with +N) */
function LinkedInMediaGrid({
  images,
  authorName,
  onOpenImage,
}: {
  images: string[];
  authorName: string;
  onOpenImage: (index: number) => void;
}) {
  if (images.length === 0) return null;

  const shown = images.slice(0, 4);
  const count = shown.length;
  const extraCount = images.length - 4;

  return (
    <div
      className={`feed-li-grid feed-li-grid--${count}`}
      onClick={(e) => e.stopPropagation()}
    >
      {shown.map((url, idx) => {
        const showOverflow = idx === 3 && extraCount > 0;
        return (
          <button
            key={`${url}-${idx}`}
            type="button"
            className="feed-li-grid__cell"
            aria-label={`View photo ${idx + 1} of ${images.length} from ${authorName}`}
            onClick={(e) => {
              e.stopPropagation();
              onOpenImage(idx);
            }}
          >
            <img
              src={url}
              alt={`Attachment ${idx + 1} from ${authorName}`}
              loading="lazy"
            />
            {showOverflow && (
              <span className="feed-li-grid__more">+{extraCount}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/** Fullscreen lightbox viewer for inspecting feed photos & screenshots */
function FeedImageLightbox({
  images,
  initialIndex,
  authorName,
  caption,
  onClose,
}: {
  images: string[];
  initialIndex: number;
  authorName: string;
  caption?: string;
  onClose: () => void;
}) {
  const [index, setIndex] = useState(initialIndex);
  const touchStartX = useRef<number | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowRight") {
        setIndex((i) => (i + 1) % images.length);
      } else if (e.key === "ArrowLeft") {
        setIndex((i) => (i - 1 + images.length) % images.length);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [images.length, onClose]);

  return (
    <div
      className="feed-lightbox"
      role="dialog"
      aria-modal="true"
      aria-label={`Photo ${index + 1} of ${images.length} by ${authorName}`}
      onClick={onClose}
      onTouchStart={(e) => {
        touchStartX.current = e.touches[0]?.clientX ?? null;
      }}
      onTouchEnd={(e) => {
        const start = touchStartX.current;
        touchStartX.current = null;
        if (start === null || images.length <= 1) return;
        const dx = (e.changedTouches[0]?.clientX ?? start) - start;
        if (dx < -40) setIndex((i) => (i + 1) % images.length);
        else if (dx > 40)
          setIndex((i) => (i - 1 + images.length) % images.length);
      }}
    >
      <div className="feed-lightbox__top" onClick={(e) => e.stopPropagation()}>
        <div>
          <strong>{authorName}</strong>
          {images.length > 1 && (
            <span>
              {index + 1} / {images.length}
            </span>
          )}
        </div>
        <button
          type="button"
          className="feed-lightbox__close"
          aria-label="Close image viewer"
          onClick={onClose}
        >
          <Icon name="close" size={20} />
        </button>
      </div>

      <div
        className="feed-lightbox__stage"
        onClick={(e) => e.stopPropagation()}
      >
        {images.length > 1 && (
          <button
            type="button"
            className="feed-lightbox__nav feed-lightbox__nav--prev"
            aria-label="Previous photo"
            onClick={() =>
              setIndex((i) => (i - 1 + images.length) % images.length)
            }
          >
            <Icon name="chevron" size={22} className="back-icon" />
          </button>
        )}

        <img
          src={images[index]}
          alt={`Photo ${index + 1} from ${authorName}`}
          className="feed-lightbox__img"
        />

        {images.length > 1 && (
          <button
            type="button"
            className="feed-lightbox__nav feed-lightbox__nav--next"
            aria-label="Next photo"
            onClick={() => setIndex((i) => (i + 1) % images.length)}
          >
            <Icon name="chevron" size={22} />
          </button>
        )}
      </div>

      {caption && (
        <p
          className="feed-lightbox__caption"
          onClick={(e) => e.stopPropagation()}
        >
          {caption}
        </p>
      )}
    </div>
  );
}

function LiveFeedPostCard({
  post,
  currentUserId,
  isFollowing,
  followBusy,
  onToggleFollow,
  isUnseen,
  onOpenPost,
  onOpenLightbox,
  onToggleLike,
  onDeletePost,
  onCommentCountDelta,
  onShareNotice,
}: {
  post: BackendFeedPost;
  currentUserId: string | null;
  isFollowing: boolean;
  followBusy: boolean;
  onToggleFollow: (authorId: string) => Promise<void>;
  isUnseen: boolean;
  onOpenPost: (postId: string) => void;
  onOpenLightbox: (
    images: string[],
    startIndex: number,
    authorName: string,
    caption: string,
  ) => void;
  onToggleLike: (postId: string) => Promise<void>;
  onDeletePost: (postId: string) => Promise<boolean>;
  onCommentCountDelta: (postId: string, delta: number) => void;
  onShareNotice: (message: string) => void;
}) {
  const [bookmarked, setBookmarked] = useState(false);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [comments, setComments] = useState<PostComment[]>([]);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [commentText, setCommentText] = useState("");
  const [submittingComment, setSubmittingComment] = useState(false);
  const [likeBusy, setLikeBusy] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  const images = parsePostImages(post.image_url);
  const isLongText =
    post.content.length > 180 || post.content.split("\n").length > 3;

  const authorPerson: AvatarPerson = {
    name: post.author?.full_name?.trim() || "MSGI Member",
    role: post.author?.headline || "Alumni",
    image: post.author?.avatar_url || "",
  };
  const isOwner = Boolean(currentUserId && post.author_id === currentUserId);

  const loadComments = useCallback(async () => {
    setCommentsLoading(true);
    try {
      const list = await getPostComments(post.id);
      setComments(list);
    } catch (err) {
      console.error("Failed to load comments:", err);
    } finally {
      setCommentsLoading(false);
    }
  }, [post.id]);

  const toggleComments = () => {
    const next = !commentsOpen;
    setCommentsOpen(next);
    if (next) {
      void loadComments();
    }
  };

  const handleLike = async () => {
    if (likeBusy) return;
    setLikeBusy(true);
    try {
      await onToggleLike(post.id);
    } finally {
      setLikeBusy(false);
    }
  };

  const handleAddComment = async () => {
    const trimmed = commentText.trim();
    if (!trimmed || submittingComment) return;
    setSubmittingComment(true);
    try {
      const created = await addPostComment(post.id, trimmed);
      setComments((prev) =>
        prev.some((c) => c.id === created.id) ? prev : [...prev, created],
      );
      setCommentText("");
      onCommentCountDelta(post.id, 1);
    } catch (err) {
      console.error("Failed to post comment:", err);
    } finally {
      setSubmittingComment(false);
    }
  };

  const handleDeleteComment = async (commentId: string) => {
    try {
      await deletePostComment(commentId);
      setComments((prev) => prev.filter((c) => c.id !== commentId));
      onCommentCountDelta(post.id, -1);
    } catch (err) {
      console.error("Failed to delete comment:", err);
    }
  };

  const handleShare = async () => {
    const msg = await sharePostContent(
      authorPerson.name,
      post.content,
      post.id,
    );
    if (msg) onShareNotice(msg);
  };

  return (
    <article
      className={`feed-post ${isUnseen ? "feed-post--unseen" : ""}`}
      id={`network-post-${post.id}`}
      tabIndex={-1}
    >
      <div className="feed-post__author">
        <Avatar person={authorPerson} size="lg" />
        <div>
          <strong>
            {authorPerson.name}
            {post.author?.is_verified && (
              <span className="feed-verified" title="Verified alumni">
                <Icon name="check" size={9} />
              </span>
            )}
            {isUnseen && <span className="feed-unseen-badge">New</span>}
          </strong>
          <small>
            {post.author?.headline || "MSGI Member"}
            {post.author?.company ? ` at ${post.author.company}` : ""}
          </small>
          <small>
            {formatRelativeTime(post.created_at)}
            {post.category ? ` · ${post.category}` : ""} ·{" "}
            <Icon name="globe" size={11} />
          </small>
        </div>
        {isOwner ? (
          <button
            type="button"
            aria-label={`More options for ${authorPerson.name}`}
            onClick={(e) => {
              e.stopPropagation();
              setMenuOpen((v) => !v);
            }}
          >
            <Icon name="more" />
          </button>
        ) : (
          <button
            type="button"
            className="feed-follow-btn"
            disabled={followBusy}
            aria-pressed={isFollowing}
            onClick={(e) => {
              e.stopPropagation();
              void onToggleFollow(post.author_id);
            }}
            style={{
              marginLeft: "auto",
              width: "auto",
              height: "auto",
              minWidth: "max-content",
              minHeight: "32px",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              padding: "6px 14px",
              borderRadius: "999px",
              fontSize: "0.76rem",
              fontWeight: 700,
              lineHeight: 1.1,
              cursor: followBusy ? "wait" : "pointer",
              opacity: followBusy ? 0.65 : 1,
              border: isFollowing
                ? "1px solid rgba(148,163,184,0.45)"
                : "1px solid rgba(216,188,131,0.7)",
              background: isFollowing
                ? "transparent"
                : "rgba(216,188,131,0.18)",
              color: "inherit",
              whiteSpace: "nowrap",
              flexShrink: 0,
            }}
          >
            {isFollowing ? "Following" : "+ Follow"}
          </button>
        )}
      </div>

      {menuOpen && isOwner && (
        <div
          style={{
            display: "flex",
            justifyContent: "flex-end",
            marginBottom: "8px",
          }}
        >
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setMenuOpen(false);
              void onDeletePost(post.id);
            }}
            style={{
              fontSize: "0.82rem",
              color: "#e11d48",
              background: "transparent",
              border: "none",
              cursor: "pointer",
            }}
          >
            Delete post
          </button>
        </div>
      )}

      <div
        className="feed-post__clickable"
        role="button"
        tabIndex={0}
        onClick={() => onOpenPost(post.id)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onOpenPost(post.id);
          }
        }}
      >
        <p className="feed-post__text feed-post__text--clamped">
          {post.content}
        </p>

        {isLongText && <span className="feed-post__readmore">...see more</span>}
      </div>

      {images.length > 0 && (
        <LinkedInMediaGrid
          images={images}
          authorName={authorPerson.name}
          onOpenImage={(idx) =>
            onOpenLightbox(images, idx, authorPerson.name, post.content)
          }
        />
      )}

      <div className="feed-post__actions">
        <button
          type="button"
          className={post.liked_by_me ? "active" : ""}
          onClick={() => void handleLike()}
          disabled={likeBusy}
          aria-label="Like post"
          aria-pressed={post.liked_by_me}
        >
          <Icon name="heart" size={17} />
          <span>{post.like_count}</span>
        </button>
        <button
          type="button"
          className={commentsOpen ? "active" : ""}
          onClick={toggleComments}
          aria-label="Comment on post"
          aria-expanded={commentsOpen}
        >
          <Icon name="chat" size={17} />
          <span>{post.comment_count}</span>
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            void handleShare();
          }}
          aria-label="Share post"
        >
          <Icon name="share" size={17} />
          <span>Share</span>
        </button>
        <button
          type="button"
          className={bookmarked ? "active" : ""}
          onClick={() => setBookmarked((v) => !v)}
          aria-label="Bookmark post"
          aria-pressed={bookmarked}
        >
          <Icon name="bookmark" size={17} />
        </button>
      </div>

      {commentsOpen && (
        <div
          style={{
            marginTop: "10px",
            paddingTop: "10px",
            borderTop: "1px solid rgba(148, 163, 184, 0.2)",
            display: "flex",
            flexDirection: "column",
            gap: "8px",
          }}
        >
          {commentsLoading ? (
            <small style={{ opacity: 0.7 }}>Loading comments…</small>
          ) : comments.length === 0 ? (
            <small style={{ opacity: 0.7 }}>
              No comments yet. Start the conversation.
            </small>
          ) : (
            comments.map((c) => (
              <div
                key={c.id}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "flex-start",
                  gap: "8px",
                  fontSize: "0.86rem",
                }}
              >
                <div>
                  <strong>{c.author?.full_name || "MSGI Member"}</strong>{" "}
                  <span style={{ opacity: 0.65, fontSize: "0.75rem" }}>
                    · {formatRelativeTime(c.created_at)}
                  </span>
                  <div style={{ marginTop: "2px" }}>{c.content}</div>
                </div>
                {currentUserId === c.author_id && (
                  <button
                    type="button"
                    aria-label="Delete comment"
                    onClick={() => void handleDeleteComment(c.id)}
                    style={{
                      background: "transparent",
                      border: "none",
                      opacity: 0.7,
                      cursor: "pointer",
                    }}
                  >
                    <Icon name="close" size={14} />
                  </button>
                )}
              </div>
            ))
          )}
          <div style={{ display: "flex", gap: "6px", marginTop: "4px" }}>
            <input
              type="text"
              value={commentText}
              onChange={(e) => setCommentText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void handleAddComment();
                }
              }}
              placeholder="Write a comment…"
              style={{
                flex: 1,
                padding: "8px 10px",
                borderRadius: "10px",
                border: "1px solid rgba(148, 163, 184, 0.35)",
                background: "transparent",
                color: "inherit",
                fontSize: "0.86rem",
              }}
            />
            <button
              type="button"
              disabled={submittingComment || !commentText.trim()}
              onClick={() => void handleAddComment()}
              style={{
                padding: "8px 12px",
                borderRadius: "10px",
                border: "none",
                cursor: "pointer",
              }}
            >
              {submittingComment ? "…" : "Send"}
            </button>
          </div>
        </div>
      )}
    </article>
  );
}

function PostDetailView({
  post,
  currentUserId,
  isFollowing,
  followBusy,
  onToggleFollow,
  onBack,
  onOpenLightbox,
  onToggleLike,
  onDeletePost,
  onCommentCountDelta,
  onShareNotice,
  notice,
}: {
  post: BackendFeedPost;
  currentUserId: string | null;
  isFollowing: boolean;
  followBusy: boolean;
  onToggleFollow: (authorId: string) => Promise<void>;
  onBack: () => void;
  onOpenLightbox: (
    images: string[],
    startIndex: number,
    authorName: string,
    caption: string,
  ) => void;
  onToggleLike: (postId: string) => Promise<void>;
  onDeletePost: (postId: string) => Promise<boolean>;
  onCommentCountDelta: (postId: string, delta: number) => void;
  onShareNotice: (message: string) => void;
  notice?: string | null;
}) {
  const [comments, setComments] = useState<PostComment[]>([]);
  const [loadingComments, setLoadingComments] = useState(true);
  const [commentText, setCommentText] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [likeBusy, setLikeBusy] = useState(false);
  const images = parsePostImages(post.image_url);
  const isOwner = Boolean(currentUserId && post.author_id === currentUserId);

  const authorPerson: AvatarPerson = {
    name: post.author?.full_name?.trim() || "MSGI Member",
    role: post.author?.headline || "Alumni",
    image: post.author?.avatar_url || "",
  };

  useEffect(() => {
    let active = true;
    setLoadingComments(true);
    void getPostComments(post.id)
      .then((list) => {
        if (active) setComments(list);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoadingComments(false);
      });
    return () => {
      active = false;
    };
  }, [post.id]);

  const handleAddComment = async () => {
    const trimmed = commentText.trim();
    if (!trimmed || submitting) return;
    setSubmitting(true);
    try {
      const created = await addPostComment(post.id, trimmed);
      setComments((prev) =>
        prev.some((c) => c.id === created.id) ? prev : [...prev, created],
      );
      setCommentText("");
      onCommentCountDelta(post.id, 1);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteComment = async (commentId: string) => {
    await deletePostComment(commentId);
    setComments((prev) => prev.filter((c) => c.id !== commentId));
    onCommentCountDelta(post.id, -1);
  };

  const handleShare = async () => {
    const msg = await sharePostContent(
      authorPerson.name,
      post.content,
      post.id,
    );
    if (msg) onShareNotice(msg);
  };

  return (
    <div className="screen feed-screen">
      <TopBar
        title="Post"
        onBack={onBack}
        action={
          isOwner ? (
            <button
              type="button"
              className="save-link"
              style={{ color: "#f87171" }}
              onClick={() => {
                void onDeletePost(post.id).then((ok) => {
                  if (ok) onBack();
                });
              }}
            >
              Delete
            </button>
          ) : undefined
        }
      />
      <div className="content feed-detail-content">
        {notice && (
          <div className="success-banner" role="status">
            <Icon name="check" size={16} />
            <span>{notice}</span>
          </div>
        )}
        <article className="feed-post feed-post--expanded">
          <div className="feed-post__author">
            <Avatar person={authorPerson} size="lg" />
            <div>
              <strong>
                {authorPerson.name}
                {post.author?.is_verified && (
                  <span className="feed-verified" title="Verified alumni">
                    <Icon name="check" size={9} />
                  </span>
                )}
              </strong>
              <small>
                {post.author?.headline || "MSGI Member"}
                {post.author?.company ? ` at ${post.author.company}` : ""}
              </small>
              <small>
                {new Date(post.created_at).toLocaleString("en-IN", {
                  day: "numeric",
                  month: "short",
                  hour: "numeric",
                  minute: "2-digit",
                })}
                {post.category ? ` · ${post.category}` : ""}
              </small>
            </div>
            {!isOwner && (
              <button
                type="button"
                className="feed-follow-btn"
                disabled={followBusy}
                aria-pressed={isFollowing}
                onClick={(e) => {
                  e.stopPropagation();
                  void onToggleFollow(post.author_id);
                }}
                style={{
                  marginLeft: "auto",
                  width: "auto",
                  height: "auto",
                  minWidth: "max-content",
                  minHeight: "32px",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  padding: "6px 14px",
                  borderRadius: "999px",
                  fontSize: "0.76rem",
                  fontWeight: 700,
                  lineHeight: 1.1,
                  cursor: followBusy ? "wait" : "pointer",
                  opacity: followBusy ? 0.65 : 1,
                  border: isFollowing
                    ? "1px solid rgba(148,163,184,0.45)"
                    : "1px solid rgba(216,188,131,0.7)",
                  background: isFollowing
                    ? "transparent"
                    : "rgba(216,188,131,0.18)",
                  color: "inherit",
                  whiteSpace: "nowrap",
                  flexShrink: 0,
                }}
              >
                {isFollowing ? "Following" : "+ Follow"}
              </button>
            )}
          </div>

          <p className="feed-post__text feed-post__text--full">
            {post.content}
          </p>

          {images.length > 0 && (
            <LinkedInMediaGrid
              images={images}
              authorName={authorPerson.name}
              onOpenImage={(idx) =>
                onOpenLightbox(images, idx, authorPerson.name, post.content)
              }
            />
          )}

          <div className="feed-post__actions">
            <button
              type="button"
              className={post.liked_by_me ? "active" : ""}
              disabled={likeBusy}
              onClick={async () => {
                if (likeBusy) return;
                setLikeBusy(true);
                try {
                  await onToggleLike(post.id);
                } finally {
                  setLikeBusy(false);
                }
              }}
            >
              <Icon name="heart" size={17} />
              <span>{post.like_count}</span>
            </button>
            <button className="active" type="button">
              <Icon name="chat" size={17} />
              <span>{comments.length}</span>
            </button>
            <button onClick={() => void handleShare()} type="button">
              <Icon name="share" size={17} />
              <span>Share</span>
            </button>
          </div>

          <div className="feed-detail-comments">
            <p className="eyebrow">COMMENTS</p>
            {loadingComments ? (
              <small style={{ opacity: 0.7 }}>Loading comments…</small>
            ) : comments.length === 0 ? (
              <small style={{ opacity: 0.7 }}>
                No comments yet. Be the first to reply.
              </small>
            ) : (
              comments.map((c) => (
                <div className="feed-detail-comment" key={c.id}>
                  <div>
                    <strong>{c.author?.full_name || "MSGI Member"}</strong>{" "}
                    <span style={{ opacity: 0.65, fontSize: "0.75rem" }}>
                      · {formatRelativeTime(c.created_at)}
                    </span>
                    <div style={{ marginTop: "3px", whiteSpace: "pre-wrap" }}>
                      {c.content}
                    </div>
                  </div>
                  {currentUserId === c.author_id && (
                    <button
                      type="button"
                      aria-label="Delete comment"
                      onClick={() => void handleDeleteComment(c.id)}
                      style={{
                        background: "transparent",
                        border: "none",
                        opacity: 0.7,
                        cursor: "pointer",
                      }}
                    >
                      <Icon name="close" size={14} />
                    </button>
                  )}
                </div>
              ))
            )}

            <div style={{ display: "flex", gap: "8px", marginTop: "8px" }}>
              <input
                type="text"
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void handleAddComment();
                  }
                }}
                placeholder="Write a comment…"
                style={{
                  flex: 1,
                  padding: "10px 12px",
                  borderRadius: "10px",
                  border: "1px solid rgba(148, 163, 184, 0.35)",
                  background: "transparent",
                  color: "inherit",
                  fontSize: "0.88rem",
                }}
              />
              <button
                type="button"
                disabled={submitting || !commentText.trim()}
                onClick={() => void handleAddComment()}
                className="save-link"
                style={{ padding: "8px 14px" }}
              >
                {submitting ? "…" : "Send"}
              </button>
            </div>
          </div>
        </article>
      </div>
    </div>
  );
}

function PublishingOverlay({ message }: { message: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 80,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "rgba(7, 22, 47, 0.45)",
        backdropFilter: "blur(6px)",
        padding: "24px",
      }}
    >
      <div
        className="glass-panel"
        style={{
          display: "flex",
          alignItems: "center",
          gap: "12px",
          padding: "18px 22px",
          maxWidth: "320px",
          width: "100%",
          color: "var(--ink)",
          fontWeight: 600,
          fontSize: "0.92rem",
        }}
      >
        <span
          className="spinner"
          style={{
            width: 20,
            height: 20,
            flexShrink: 0,
            borderColor: "rgba(11, 31, 69, 0.2)",
            borderTopColor: "var(--navy)",
          }}
        />
        <span>{message}</span>
      </div>
    </div>
  );
}

export function CommunityFeed({
  profile,
  onProfile,
  focusPostId,
  onCreationChange,
  onEventPublished,
  onOpportunityPublished,
  communityPreferences,
  onOpenCommunityPreferences,
}: {
  profile: AvatarPerson;
  onProfile: () => void;
  focusPostId?: string | null;
  onCreationChange?: (open: boolean) => void;
  onEventPublished?: () => void;
  onOpportunityPublished?: () => void;
  communityPreferences?: CommunitySettings;
  onOpenCommunityPreferences?: () => void;
}) {
  const { user, profile: authProfile, academicRecords } = useAuth();
  const [filter, setFilter] = useState<FeedFilter>("For You");
  const [posts, setPosts] = useState<BackendFeedPost[]>([]);
  const [seenSnapshot, setSeenSnapshot] = useState<Set<string>>(() =>
    loadSeenPostIds(),
  );
  const [hasNewRemotePosts, setHasNewRemotePosts] = useState(false);
  const [followingIds, setFollowingIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [followBusyIds, setFollowBusyIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [members, setMembers] = useState<AvatarPerson[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [pullDistance, setPullDistance] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);
  const [feedNotice, setFeedNotice] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [workflow, setWorkflow] = useState<CreationKind | null>(null);
  const [openPostId, setOpenPostId] = useState<string | null>(null);
  const [lightbox, setLightbox] = useState<{
    images: string[];
    index: number;
    authorName: string;
    caption: string;
  } | null>(null);
  const [postDraft, setPostDraft] = useState(emptyPost);
  const [eventDraft, setEventDraft] = useState(emptyEvent);
  const [opportunityDraft, setOpportunityDraft] = useState(emptyOpportunity);
  const [companyOptions, setCompanyOptions] = useState<string[]>([]);
  const [initialAttachments, setInitialAttachments] = useState(false);

  const creationMenu = useRef<HTMLDivElement>(null);
  const menuTrigger = useRef<HTMLButtonElement>(null);
  const feedScrollRef = useRef<HTMLElement>(null);
  const touchStartYRef = useRef<number | null>(null);

  const loadFeed = useCallback(async (isRefresh = false) => {
    if (isRefresh) {
      setRefreshing(true);
      // Snapshot currently seen IDs right before pulling fresh posts so unseen items jump to top
      setSeenSnapshot(loadSeenPostIds());
    } else {
      setLoading(true);
    }
    setError(null);
    try {
      const list = await getFeedPosts({ limit: 60 });
      const visible = list.filter((p) => p.category !== "Events");
      setPosts(visible);
      setHasNewRemotePosts(false);

      // Record loaded posts as seen for the *next* refresh cycle after a brief view delay
      window.setTimeout(() => {
        const nextSeen = loadSeenPostIds();
        for (const p of visible) {
          nextSeen.add(p.id);
        }
        persistSeenPostIds(nextSeen);
      }, 1800);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not load community feed from Supabase.",
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadFeed(false);
    void getMyFollowingIds()
      .then((ids) => setFollowingIds(new Set(ids)))
      .catch(() => {});
    void listAlumniDirectory()
      .then((rows) => {
        setMembers(
          rows.map((r) => ({
            name: r.full_name,
            role: r.job_title || r.role || "Alumni",
            image: r.avatar_url || "",
          })),
        );
        setCompanyOptions(
          Array.from(
            new Set(
              rows
                .map((r) => r.company?.trim() || "")
                .filter((c) => c.length > 0 && c !== "MSGI Network"),
            ),
          ),
        );
      })
      .catch(() => {});
  }, [loadFeed]);

  // Real-time live updates for likes, comments, and new posts
  useEffect(() => {
    const channel = supabase
      .channel("feed-realtime-engagement")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "post_likes" },
        (payload) => {
          const row = payload.new as { post_id?: string; user_id?: string };
          if (!row?.post_id || row.user_id === user?.id) return;
          setPosts((curr) =>
            curr.map((p) =>
              p.id === row.post_id ? { ...p, like_count: p.like_count + 1 } : p,
            ),
          );
        },
      )
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "post_comments" },
        (payload) => {
          const row = payload.new as { post_id?: string; author_id?: string };
          if (!row?.post_id || row.author_id === user?.id) return;
          setPosts((curr) =>
            curr.map((p) =>
              p.id === row.post_id
                ? { ...p, comment_count: p.comment_count + 1 }
                : p,
            ),
          );
        },
      )
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "posts" },
        (payload) => {
          const row = payload.new as { id?: string; author_id?: string };
          if (!row?.id || row.author_id === user?.id) return;
          setHasNewRemotePosts(true);
        },
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [user?.id]);

  useEffect(() => {
    if (!feedNotice) return;
    const timer = window.setTimeout(() => setFeedNotice(null), 4000);
    return () => window.clearTimeout(timer);
  }, [feedNotice]);

  useEffect(() => {
    onCreationChange?.(Boolean(workflow || openPostId || lightbox));
    return () => onCreationChange?.(false);
  }, [workflow, openPostId, lightbox, onCreationChange]);

  useEffect(() => {
    if (!createOpen) return;
    creationMenu.current
      ?.querySelector<HTMLElement>('[role="menuitem"]')
      ?.focus();
    const outside = (event: PointerEvent) => {
      if (!creationMenu.current?.contains(event.target as Node))
        setCreateOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [createOpen]);

  useEffect(() => {
    if (!focusPostId || loading) return;
    if (posts.some((p) => p.id === focusPostId)) {
      setOpenPostId(focusPostId);
    }
  }, [focusPostId, loading, posts]);

  function openCreation(kind: CreationKind, attachments = false) {
    setInitialAttachments(attachments);
    setCreateOpen(false);
    setWorkflow(kind);
  }

  const handlePublishFromCreation = async (preview: FeedPreview) => {
    const draftSnapshot = preview.kind === "event" ? eventDraft : postDraft;
    setPublishing(true);
    setUploadStatus(
      preview.kind === "event" ? "Preparing event…" : "Preparing post…",
    );
    setError(null);
    setFeedNotice(null);

    try {
      const uploadedImageUrls = await uploadFeedAttachments(
        preview,
        draftSnapshot,
        (status) => setUploadStatus(status),
      );
      const imageUrl = serializePostImages(uploadedImageUrls);
      const photoCount = uploadedImageUrls.length;

      setUploadStatus(
        preview.kind === "event" ? "Publishing event…" : "Publishing post…",
      );

      if (preview.kind === "event" && preview.event) {
        const ev = preview.event;
        const authUser = await requireAuthenticatedUser();
        const startMs =
          zonedInstant(ev.startDate, ev.startTime, ev.timezone) ?? Date.now();
        const endMs =
          ev.hasEnd && ev.endDate && ev.endTime
            ? zonedInstant(ev.endDate, ev.endTime, ev.timezone)
            : null;

        const { error: evErr } = await supabase.from("events").insert({
          organizer_id: authUser.id,
          title: ev.name.trim(),
          description: ev.description.trim() || null,
          event_type: ev.format || ev.type,
          venue: ev.type === "Online" ? "Online" : "MSGI Campus",
          is_online: ev.type === "Online",
          start_time: new Date(startMs).toISOString(),
          end_time: endMs ? new Date(endMs).toISOString() : null,
          cover_image_url: uploadedImageUrls[0] ?? null,
          status: "published",
        });
        if (evErr) throw evErr;

        setEventDraft(emptyEvent);
        setWorkflow(null);
        onEventPublished?.();
        setFeedNotice(
          photoCount > 0
            ? "Event added to Coming Up with cover photo!"
            : "Event added to Coming Up!",
        );
      } else {
        const extraLines: string[] = [];
        if (preview.collaborators.length > 0) {
          extraLines.push(`With: ${preview.collaborators.join(", ")}`);
        }
        if (preview.partnership) {
          extraLines.push("#BrandPartnership");
        }
        const bodyText = [preview.text.trim(), ...extraLines]
          .filter(Boolean)
          .join("\n\n");

        await createPost({
          content: bodyText || "Shared a photo",
          imageUrl,
          category: preview.audience === "MSGI alumni" ? "Alumni" : "General",
          status: "published",
        });
        setPostDraft(emptyPost);
        setWorkflow(null);
        await loadFeed(true);
        setFeedNotice(
          photoCount > 0
            ? `Post published with ${photoCount} photo${photoCount > 1 ? "s" : ""}!`
            : "Post published successfully!",
        );
      }
    } catch (err) {
      setWorkflow(null);
      setError(
        err instanceof Error
          ? err.message
          : "Could not publish to Supabase. Please try again.",
      );
    } finally {
      setPublishing(false);
      setUploadStatus(null);
    }
  };

  const handlePublishOpportunity = async (draft: OpportunityDraft) => {
    setPublishing(true);
    setUploadStatus("Preparing opportunity…");
    setError(null);
    setFeedNotice(null);

    try {
      let coverImageUrl: string | null = null;
      if (draft.cover) {
        setUploadStatus("Uploading header image…");
        const userAuth = await requireAuthenticatedUser();
        const blob = await toCompressedImageBlob(draft.cover);
        const filePath = `${userAuth.id}/opp-${Date.now()}.jpg`;
        const { error: uploadErr } = await supabase.storage
          .from("post-media")
          .upload(filePath, blob, {
            upsert: false,
            contentType: blob.type || "image/jpeg",
          });
        if (uploadErr) {
          throw new Error(`Header upload failed: ${uploadErr.message}`);
        }
        const { data: urlData } = supabase.storage
          .from("post-media")
          .getPublicUrl(filePath);
        coverImageUrl = urlData.publicUrl || null;
      }

      setUploadStatus("Publishing opportunity…");
      const companyName =
        draft.company === "__other__"
          ? draft.customCompany.trim()
          : draft.company.trim();
      const deadlineMs =
        draft.hasEnd && draft.endDate && draft.endTime
          ? zonedInstant(draft.endDate, draft.endTime, localTimezone())
          : null;
      const isJob = draft.opportunityType === "Job";
      const isPaidStipend = !isJob && draft.compensation === "Paid";
      const numericStipend =
        isPaidStipend && draft.stipendAmount.trim()
          ? Number(draft.stipendAmount.replace(/[^0-9.]/g, ""))
          : null;

      await createOpportunity({
        title: draft.title.trim(),
        description: draft.description.trim(),
        opportunity_type: draft.opportunityType,
        company_name: companyName || null,
        location:
          draft.workMode === "Virtual"
            ? "Virtual"
            : draft.location.trim() || "Chennai",
        work_mode: draft.workMode,
        salary_min:
          numericStipend && Number.isFinite(numericStipend)
            ? numericStipend
            : null,
        deadline: deadlineMs ? new Date(deadlineMs).toISOString() : null,
        cover_image_url: coverImageUrl,
        ctc_range: isJob ? draft.ctcRange || null : null,
        compensation_type: isJob ? null : draft.compensation,
        stipend_amount:
          isPaidStipend && draft.stipendAmount.trim()
            ? draft.stipendAmount.replace(/^₹\s*/, "").trim()
            : null,
        expected_skills: draft.expectedSkills.trim() || null,
        experience_required: draft.experienceRequired || null,
      });

      setOpportunityDraft(emptyOpportunity());
      setWorkflow(null);
      onOpportunityPublished?.();
      setFeedNotice("Opportunity published to Opportunities!");
    } catch (err) {
      setWorkflow(null);
      setError(
        err instanceof Error
          ? err.message
          : "Could not publish opportunity. Please try again.",
      );
    } finally {
      setPublishing(false);
      setUploadStatus(null);
    }
  };

  const handlePublishArticle = async (articleData: {
    title: string;
    introduction: string;
    content: string;
    tags: string[];
    audience: string;
    allowComments: boolean;
    coverImage: string;
  }) => {
    setPublishing(true);
    setUploadStatus("Preparing article…");
    setError(null);
    setFeedNotice(null);

    try {
      let coverUrl: string | null = null;
      const rawCover = articleData.coverImage?.trim() || "";
      if (rawCover.startsWith("blob:") || rawCover.startsWith("data:image/")) {
        setUploadStatus("Uploading cover image…");
        const userAuth = await requireAuthenticatedUser();
        const blob = await toCompressedImageBlob(rawCover);
        const filePath = `${userAuth.id}/article-${Date.now()}.jpg`;
        const { error: uploadErr } = await supabase.storage
          .from("post-media")
          .upload(filePath, blob, {
            upsert: false,
            contentType: blob.type || "image/jpeg",
          });
        if (uploadErr) {
          throw new Error(`Cover upload failed: ${uploadErr.message}`);
        }
        const { data: urlData } = supabase.storage
          .from("post-media")
          .getPublicUrl(filePath);
        coverUrl = urlData.publicUrl || null;
      } else if (/^https?:\/\//i.test(rawCover)) {
        coverUrl = rawCover;
      }

      setUploadStatus("Publishing article…");
      const hashTags = (articleData.tags ?? [])
        .map((t) => `#${t.trim().replace(/\s+/g, "")}`)
        .filter((t) => t.length > 1)
        .join(" ");

      const formattedBody = [
        articleData.title.trim(),
        articleData.introduction.trim(),
        articleData.content.trim(),
        hashTags,
      ]
        .filter(Boolean)
        .join("\n\n");

      await createPost({
        content: formattedBody,
        imageUrl: coverUrl,
        category: "Article",
        status: "published",
      });

      setWorkflow(null);
      await loadFeed(true);
      setFeedNotice("Article published to the Community Feed!");
    } catch (err) {
      setWorkflow(null);
      setError(
        err instanceof Error
          ? err.message
          : "Could not publish article. Please try again.",
      );
    } finally {
      setPublishing(false);
      setUploadStatus(null);
    }
  };

  const handleToggleLike = async (postId: string) => {
    setPosts((current) =>
      current.map((p) =>
        p.id === postId
          ? {
              ...p,
              liked_by_me: !p.liked_by_me,
              like_count: p.like_count + (p.liked_by_me ? -1 : 1),
            }
          : p,
      ),
    );
    try {
      await togglePostLike(postId);
    } catch (err) {
      console.error("Like failed:", err);
      await loadFeed(true);
    }
  };

  const handleToggleFollow = async (targetUserId: string) => {
    if (!targetUserId || targetUserId === user?.id) return;
    if (followBusyIds.has(targetUserId)) return;

    const currentlyFollowing = followingIds.has(targetUserId);
    setFollowBusyIds((prev) => new Set(prev).add(targetUserId));
    setFollowingIds((prev) => {
      const next = new Set(prev);
      if (currentlyFollowing) next.delete(targetUserId);
      else next.add(targetUserId);
      return next;
    });

    try {
      if (currentlyFollowing) await unfollowUser(targetUserId);
      else await followUser(targetUserId);
    } catch (err) {
      setFollowingIds((prev) => {
        const next = new Set(prev);
        if (currentlyFollowing) next.add(targetUserId);
        else next.delete(targetUserId);
        return next;
      });
      setError(
        err instanceof Error ? err.message : "Could not update follow status.",
      );
    } finally {
      setFollowBusyIds((prev) => {
        const next = new Set(prev);
        next.delete(targetUserId);
        return next;
      });
    }
  };

  const handleDeletePost = async (postId: string): Promise<boolean> => {
    try {
      await deletePost(postId);
      setPosts((current) => current.filter((p) => p.id !== postId));
      setFeedNotice("Post deleted.");
      return true;
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not delete this post.",
      );
      return false;
    }
  };

  const handleCommentCountDelta = (postId: string, delta: number) => {
    setPosts((current) =>
      current.map((p) =>
        p.id === postId
          ? { ...p, comment_count: Math.max(0, p.comment_count + delta) }
          : p,
      ),
    );
  };

  const rankedPosts = useMemo(() => {
    if (filter === "Following") {
      return buildFollowingFeed(
        posts,
        followingIds,
        user?.id ?? null,
        seenSnapshot,
        true,
      );
    }
    return rankForYouPosts(posts, {
      community: communityPreferences,
      followingIds,
      currentUserId: user?.id ?? null,
      myCompany: authProfile?.company ?? undefined,
      seenPostIds: seenSnapshot,
      prioritizeUnseen: true,
    });
  }, [
    filter,
    posts,
    followingIds,
    user?.id,
    communityPreferences,
    authProfile?.company,
    seenSnapshot,
  ]);

  const activePrefCount = useMemo(
    () => countActivePreferences(communityPreferences),
    [communityPreferences],
  );

  const activePost = openPostId
    ? (posts.find((p) => p.id === openPostId) ?? null)
    : null;

  if (workflow === "opportunity")
    return (
      <>
        <OpportunityComposer
          draft={opportunityDraft}
          setDraft={setOpportunityDraft}
          companyOptions={companyOptions}
          onClose={() => {
            if (!publishing) setWorkflow(null);
          }}
          onPublish={(draftToSave) => {
            void handlePublishOpportunity(draftToSave);
          }}
        />
        {publishing && uploadStatus && (
          <PublishingOverlay message={uploadStatus} />
        )}
      </>
    );

  if (workflow === "article")
    return (
      <>
        <WriteArticle
          onBack={() => {
            if (!publishing) setWorkflow(null);
          }}
          onPublish={(articleData) => {
            void handlePublishArticle(articleData);
          }}
          currentUser={{
            name: profile.name || "MSGI Member",
            role: profile.role || "Alumni",
            batch: academicRecords[0]?.graduation_year
              ? `Batch ${academicRecords[0].graduation_year}`
              : "MSGI Community",
            avatar: profile.image || "",
          }}
        />
        {publishing && uploadStatus && (
          <PublishingOverlay message={uploadStatus} />
        )}
      </>
    );

  if (workflow)
    return (
      <>
        <FeedCreation
          kind={workflow}
          profile={profile}
          members={members}
          post={postDraft}
          setPost={setPostDraft}
          event={eventDraft}
          setEvent={setEventDraft}
          onClose={() => {
            if (!publishing) setWorkflow(null);
          }}
          initialAttachments={initialAttachments}
          onPreview={(preview) => {
            void handlePublishFromCreation(preview);
          }}
        />
        {publishing && uploadStatus && (
          <PublishingOverlay message={uploadStatus} />
        )}
      </>
    );

  if (activePost)
    return (
      <>
        <PostDetailView
          post={activePost}
          currentUserId={user?.id ?? null}
          isFollowing={followingIds.has(activePost.author_id)}
          followBusy={followBusyIds.has(activePost.author_id)}
          onToggleFollow={handleToggleFollow}
          onBack={() => setOpenPostId(null)}
          onOpenLightbox={(images, index, authorName, caption) =>
            setLightbox({ images, index, authorName, caption })
          }
          onToggleLike={handleToggleLike}
          onDeletePost={handleDeletePost}
          onCommentCountDelta={handleCommentCountDelta}
          onShareNotice={(msg) => setFeedNotice(msg)}
          notice={feedNotice}
        />
        {lightbox && (
          <FeedImageLightbox
            images={lightbox.images}
            initialIndex={lightbox.index}
            authorName={lightbox.authorName}
            caption={lightbox.caption}
            onClose={() => setLightbox(null)}
          />
        )}
      </>
    );

  return (
    <div
      className="screen feed-screen"
      ref={(el) => {
        feedScrollRef.current = el;
      }}
      onTouchStart={(e) => {
        if (refreshing) return;
        const scrollTop = feedScrollRef.current?.scrollTop ?? 0;
        if (scrollTop <= 2) {
          touchStartYRef.current = e.touches[0]?.clientY ?? null;
        } else {
          touchStartYRef.current = null;
        }
      }}
      onTouchMove={(e) => {
        if (touchStartYRef.current === null || refreshing) return;
        const scrollTop = feedScrollRef.current?.scrollTop ?? 0;
        if (scrollTop > 2) {
          touchStartYRef.current = null;
          setPullDistance(0);
          return;
        }
        const currentY = e.touches[0]?.clientY ?? touchStartYRef.current;
        const dy = currentY - touchStartYRef.current;
        if (dy > 0) {
          setPullDistance(Math.min(92, Math.round(dy * 0.52)));
        }
      }}
      onTouchEnd={() => {
        const pulled = pullDistance;
        touchStartYRef.current = null;
        setPullDistance(0);
        if (pulled >= 56 && !refreshing) {
          void loadFeed(true);
        }
      }}
    >
      <section className="feed-hero curved-header">
        <MainHeader person={profile} onProfile={onProfile} />
        <div
          className="feed-heading"
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <h1>
            Community <em>Feed</em>
          </h1>
          <button
            type="button"
            className="icon-button"
            aria-label="Refresh feed for unseen posts"
            title="Refresh feed"
            disabled={refreshing}
            onClick={() => void loadFeed(true)}
          >
            <Icon
              name="refresh"
              size={18}
              className={refreshing ? "feed-spin" : ""}
            />
          </button>
        </div>
        <div className="feed-filters" aria-label="Feed categories">
          {(["For You", "Following"] as FeedFilter[]).map((item) => (
            <button
              className={filter === item ? "active" : ""}
              onClick={() => setFilter(item)}
              aria-pressed={filter === item}
              key={item}
            >
              {item}
            </button>
          ))}
        </div>
      </section>

      <main className="feed-content">
        {(pullDistance > 6 || refreshing) && (
          <div
            className="feed-ptr"
            role="status"
            style={{
              height: refreshing ? "44px" : `${Math.max(28, pullDistance)}px`,
            }}
          >
            <Icon
              name="refresh"
              size={16}
              className={refreshing ? "feed-spin" : ""}
            />
            <span>
              {refreshing
                ? "Pulling unseen posts & screenshots…"
                : pullDistance >= 56
                  ? "Release to load unseen posts"
                  : "Pull down for new posts"}
            </span>
          </div>
        )}

        {hasNewRemotePosts && !refreshing && (
          <button
            type="button"
            className="feed-new-pill"
            onClick={() => {
              feedScrollRef.current?.scrollTo({ top: 0, behavior: "smooth" });
              void loadFeed(true);
            }}
          >
            <Icon name="spark" size={14} />
            <span>New posts available · Tap to load</span>
          </button>
        )}

        <section className="feed-composer" aria-label="Create a post">
          <Avatar person={profile} size="md" />
          <button
            className="feed-composer__prompt"
            disabled={publishing}
            onClick={() => openCreation("post", false)}
          >
            {publishing ? uploadStatus || "Publishing…" : "Create a Post"}
          </button>
          <div className="feed-composer__attachments">
            <button
              aria-label="Attach image"
              disabled={publishing}
              onClick={() => openCreation("post", true)}
            >
              <Icon name="image" />
            </button>
            <button
              aria-label="Attach video"
              disabled={publishing}
              onClick={() => openCreation("post", true)}
            >
              <Icon name="video" />
            </button>
            <button
              aria-label="Attach document"
              disabled={publishing}
              onClick={() => openCreation("post", true)}
            >
              <Icon name="file" />
            </button>
          </div>
        </section>

        {publishing && uploadStatus && (
          <div className="success-banner" role="status">
            <span
              className="spinner"
              style={{
                width: 16,
                height: 16,
                flexShrink: 0,
                borderColor: "rgba(11, 31, 69, 0.25)",
                borderTopColor: "var(--navy)",
              }}
            />
            <span>{uploadStatus}</span>
          </div>
        )}

        {feedNotice && (
          <div className="success-banner" role="status">
            <Icon name="check" size={16} />
            <span>{feedNotice}</span>
          </div>
        )}

        {error && (
          <div className="error-banner" role="alert">
            <span>{error}</span>
            <button
              onClick={() => void loadFeed(true)}
              style={{ marginLeft: "auto" }}
            >
              Retry
            </button>
          </div>
        )}

        {filter === "For You" &&
          onOpenCommunityPreferences &&
          activePrefCount === 0 && (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "8px",
                padding: "8px 12px",
                marginBottom: "10px",
                borderRadius: "12px",
                background: "rgba(15, 36, 72, 0.06)",
                border: "1px solid rgba(148, 163, 184, 0.18)",
                fontSize: "0.78rem",
              }}
            >
              <span style={{ opacity: 0.85 }}>
                Personalize For You with your interests &amp; career goals
              </span>
              <button
                type="button"
                onClick={onOpenCommunityPreferences}
                style={{
                  background: "transparent",
                  border: "none",
                  fontWeight: 700,
                  color: "inherit",
                  textDecoration: "underline",
                  cursor: "pointer",
                  flexShrink: 0,
                }}
              >
                Tune feed
              </button>
            </div>
          )}

        <div className="feed-list">
          {loading ? (
            <div className="empty-state">
              <h3>Loading community feed…</h3>
              <p>Loading alumni posts…</p>
            </div>
          ) : rankedPosts.length === 0 ? (
            <div className="empty-state">
              <h3>
                {filter === "Following"
                  ? "Not following anyone yet"
                  : "No posts yet"}
              </h3>
              <p>
                {filter === "Following"
                  ? "Tap + Follow on alumni in For You to see their updates in chronological order here."
                  : "Be the first to share an update with the MSGI community."}
              </p>
              <button
                onClick={() =>
                  filter === "Following"
                    ? setFilter("For You")
                    : openCreation("post")
                }
              >
                {filter === "Following" ? "Explore For You" : "Create a Post"}
              </button>
            </div>
          ) : (
            rankedPosts.map(({ post, isUnseen }) => (
              <LiveFeedPostCard
                key={post.id}
                post={post}
                currentUserId={user?.id ?? null}
                isFollowing={followingIds.has(post.author_id)}
                followBusy={followBusyIds.has(post.author_id)}
                onToggleFollow={handleToggleFollow}
                isUnseen={isUnseen}
                onOpenPost={(postId) => setOpenPostId(postId)}
                onOpenLightbox={(images, index, authorName, caption) =>
                  setLightbox({ images, index, authorName, caption })
                }
                onToggleLike={handleToggleLike}
                onDeletePost={handleDeletePost}
                onCommentCountDelta={handleCommentCountDelta}
                onShareNotice={(msg) => setFeedNotice(msg)}
              />
            ))
          )}
        </div>
      </main>

      {lightbox && (
        <FeedImageLightbox
          images={lightbox.images}
          initialIndex={lightbox.index}
          authorName={lightbox.authorName}
          caption={lightbox.caption}
          onClose={() => setLightbox(null)}
        />
      )}

      <div
        ref={creationMenu}
        className={`feed-create ${createOpen ? "open" : ""}`}
      >
        {createOpen && (
          <div
            className="feed-create__menu"
            role="menu"
            aria-label="Content creation options"
            onKeyDown={(event) => {
              const items = Array.from(
                event.currentTarget.querySelectorAll<HTMLButtonElement>(
                  '[role="menuitem"]',
                ),
              );
              const current = items.indexOf(
                document.activeElement as HTMLButtonElement,
              );
              if (event.key === "Escape") {
                setCreateOpen(false);
                menuTrigger.current?.focus();
              } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault();
                items[
                  (current +
                    (event.key === "ArrowDown" ? 1 : -1) +
                    items.length) %
                    items.length
                ]?.focus();
              }
            }}
          >
            {creationActions.map((action) => (
              <button
                role="menuitem"
                key={action.key}
                onClick={() => openCreation(action.key)}
              >
                <span>{action.label}</span>
                <i>
                  <Icon name={action.icon} size={17} />
                </i>
              </button>
            ))}
          </div>
        )}
        <button
          ref={menuTrigger}
          className="feed-create__trigger"
          disabled={publishing}
          onClick={() => setCreateOpen((value) => !value)}
          aria-label={createOpen ? "Close creation menu" : "Create a Post"}
          aria-expanded={createOpen}
        >
          <Icon name={createOpen ? "close" : "plus"} />
        </button>
      </div>
    </div>
  );
}
