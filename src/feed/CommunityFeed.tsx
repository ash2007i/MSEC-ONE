import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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

type FeedFilter = "For You" | "Following";

export const feedPostExists = (id: string) => Boolean(id && id.trim());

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
  const shareUrl = `${window.location.origin}/#post-${postId}`;
  const shareText = `${authorName} on MSGI One:\n${content}\n\n${shareUrl}`;

  if (
    typeof navigator !== "undefined" &&
    typeof navigator.share === "function"
  ) {
    try {
      await navigator.share({
        title: `Post by ${authorName} · MSGI One`,
        text: `${authorName}: ${content}`,
        url: shareUrl,
      });
      return "Post shared!";
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        return "";
      }
      // Fall through to clipboard copy if WebView blocks navigator.share
    }
  }

  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(shareText);
      return "Post link copied to clipboard!";
    }
  } catch {
    // Fall through to execCommand fallback
  }

  try {
    const ta = document.createElement("textarea");
    ta.value = shareText;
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

function LiveFeedPostCard({
  post,
  currentUserId,
  isFollowing,
  followBusy,
  onToggleFollow,
  matchReasons,
  onOpenPost,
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
  matchReasons: string[];
  onOpenPost: (postId: string) => void;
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
    post.content.length > 140 || post.content.split("\n").length > 3;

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
    if (next && comments.length === 0) {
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
      setComments((prev) => [...prev, created]);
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
    <article className="feed-post" id={`network-post-${post.id}`} tabIndex={-1}>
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

      {matchReasons.length > 0 && (
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: "6px",
            marginBottom: "6px",
          }}
        >
          {matchReasons.map((reason) => (
            <span
              key={reason}
              style={{
                fontSize: "0.7rem",
                fontWeight: 600,
                padding: "2px 8px",
                borderRadius: "999px",
                background: "rgba(216, 188, 131, 0.16)",
                border: "1px solid rgba(216, 188, 131, 0.35)",
              }}
            >
              Matches {reason}
            </span>
          ))}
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

        {images.length > 0 && (
          <div className="feed-post__thumbs">
            {images.slice(0, 4).map((url, idx) => (
              <span
                className="feed-post__thumb"
                key={`${post.id}-thumb-${idx}`}
              >
                <img
                  src={url}
                  alt={`Attachment ${idx + 1} from ${authorPerson.name}`}
                />
                {idx === 3 && images.length > 4 && (
                  <b className="feed-post__thumb-more">+{images.length - 4}</b>
                )}
              </span>
            ))}
          </div>
        )}

        {(isLongText || images.length > 0) && (
          <span className="feed-post__readmore">
            {isLongText ? "Read full post" : "Open post"}
          </span>
        )}
      </div>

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
      setComments((prev) => [...prev, created]);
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
            <div className="feed-detail-gallery">
              {images.map((url, idx) => (
                <img
                  key={`${post.id}-full-${idx}`}
                  className="feed-detail-image"
                  src={url}
                  alt={`Attachment ${idx + 1} from ${authorPerson.name}`}
                />
              ))}
            </div>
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
  const { user, profile: authProfile } = useAuth();
  const [filter, setFilter] = useState<FeedFilter>("For You");
  const [posts, setPosts] = useState<BackendFeedPost[]>([]);
  const [followingIds, setFollowingIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [followBusyIds, setFollowBusyIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [members, setMembers] = useState<AvatarPerson[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);
  const [feedNotice, setFeedNotice] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [workflow, setWorkflow] = useState<CreationKind | null>(null);
  const [openPostId, setOpenPostId] = useState<string | null>(null);
  const [postDraft, setPostDraft] = useState(emptyPost);
  const [eventDraft, setEventDraft] = useState(emptyEvent);
  const [opportunityDraft, setOpportunityDraft] = useState(emptyOpportunity);
  const [companyOptions, setCompanyOptions] = useState<string[]>([]);
  const [initialAttachments, setInitialAttachments] = useState(false);
  const creationMenu = useRef<HTMLDivElement>(null);
  const menuTrigger = useRef<HTMLButtonElement>(null);

  const loadFeed = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await getFeedPosts({ limit: 50 });
      setPosts(list.filter((p) => p.category !== "Events"));
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not load community feed from Supabase.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadFeed();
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

  useEffect(() => {
    if (!feedNotice) return;
    const timer = window.setTimeout(() => setFeedNotice(null), 4000);
    return () => window.clearTimeout(timer);
  }, [feedNotice]);

  useEffect(() => {
    onCreationChange?.(Boolean(workflow || openPostId));
    return () => onCreationChange?.(false);
  }, [workflow, openPostId, onCreationChange]);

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
    // Capture the matching draft snapshot BEFORE closing FeedCreation so blob URLs stay valid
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
        await loadFeed();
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
      const numericStipend =
        draft.compensation === "Paid" && draft.stipendAmount.trim()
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
        ctc_range: draft.ctcRange || null,
        compensation_type: draft.compensation,
        stipend_amount:
          draft.compensation === "Paid" && draft.stipendAmount.trim()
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
      await loadFeed();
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
      return buildFollowingFeed(posts, followingIds, user?.id ?? null);
    }
    return rankForYouPosts(posts, {
      community: communityPreferences,
      followingIds,
      currentUserId: user?.id ?? null,
      myCompany: authProfile?.company ?? undefined,
    });
  }, [
    filter,
    posts,
    followingIds,
    user?.id,
    communityPreferences,
    authProfile?.company,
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
      <PostDetailView
        post={activePost}
        currentUserId={user?.id ?? null}
        isFollowing={followingIds.has(activePost.author_id)}
        followBusy={followBusyIds.has(activePost.author_id)}
        onToggleFollow={handleToggleFollow}
        onBack={() => setOpenPostId(null)}
        onToggleLike={handleToggleLike}
        onDeletePost={handleDeletePost}
        onCommentCountDelta={handleCommentCountDelta}
        onShareNotice={(msg) => setFeedNotice(msg)}
        notice={feedNotice}
      />
    );

  return (
    <div className="screen feed-screen">
      <section className="feed-hero curved-header">
        <MainHeader person={profile} onProfile={onProfile} />
        <div className="feed-heading">
          <h1>
            Community <em>Feed</em>
          </h1>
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
              onClick={() => void loadFeed()}
              style={{ marginLeft: "auto" }}
            >
              Retry
            </button>
          </div>
        )}

        {filter === "For You" && onOpenCommunityPreferences && (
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
              {activePrefCount > 0
                ? `Tuned to ${activePrefCount} community preference${activePrefCount === 1 ? "" : "s"}`
                : "Personalize For You with your interests & career goals"}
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
            rankedPosts.map(({ post, matchReasons }) => (
              <LiveFeedPostCard
                key={post.id}
                post={post}
                currentUserId={user?.id ?? null}
                isFollowing={followingIds.has(post.author_id)}
                followBusy={followBusyIds.has(post.author_id)}
                onToggleFollow={handleToggleFollow}
                matchReasons={filter === "For You" ? matchReasons : []}
                onOpenPost={(postId) => setOpenPostId(postId)}
                onToggleLike={handleToggleLike}
                onDeletePost={handleDeletePost}
                onCommentCountDelta={handleCommentCountDelta}
                onShareNotice={(msg) => setFeedNotice(msg)}
              />
            ))
          )}
        </div>
      </main>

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
