import { useCallback, useEffect, useRef, useState } from "react";
import { FeedCreation } from "./creation/FeedCreation";
import {
  emptyEvent,
  emptyPost,
  zonedInstant,
  type CreationKind,
  type FeedPreview,
} from "./creation/model";
import {
  Avatar,
  Icon,
  MainHeader,
  type AvatarPerson,
  type IconName,
} from "../ui/chrome";
import { useAuth } from "../backend/AuthContext";
import {
  addPostComment,
  createPost,
  deletePost,
  deletePostComment,
  getFeedPosts,
  getPostComments,
  togglePostLike,
  type FeedPost as BackendFeedPost,
  type PostComment,
} from "../backend/feed";
import { listAlumniDirectory } from "../backend/profile";
import { requireAuthenticatedUser, supabase } from "../backend/supabase";
import "./feed.css";

type FeedFilter = "For You" | "Following";

export const feedPostExists = (id: string) => Boolean(id && id.trim());

const creationActions: { key: CreationKind; label: string; icon: IconName }[] =
  [
    { key: "post", label: "Create a Post", icon: "image" },
    { key: "event", label: "Create an Event", icon: "calendar" },
    { key: "opportunity", label: "Find an Opportunity", icon: "briefcase" },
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

function LiveFeedPostCard({
  post,
  currentUserId,
  onToggleLike,
  onDeletePost,
  onCommentCountDelta,
}: {
  post: BackendFeedPost;
  currentUserId: string | null;
  onToggleLike: (postId: string) => Promise<void>;
  onDeletePost: (postId: string) => Promise<void>;
  onCommentCountDelta: (postId: string, delta: number) => void;
}) {
  const [bookmarked, setBookmarked] = useState(false);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [comments, setComments] = useState<PostComment[]>([]);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [commentText, setCommentText] = useState("");
  const [submittingComment, setSubmittingComment] = useState(false);
  const [likeBusy, setLikeBusy] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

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

  const handleShare = () => {
    const shareText = `${authorPerson.name}: ${post.content}`;
    if (navigator.share) {
      void navigator.share({ title: "MSGI One Post", text: shareText });
    } else if (navigator.clipboard) {
      void navigator.clipboard.writeText(shareText);
    }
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
        {isOwner && (
          <button
            aria-label={`More options for ${authorPerson.name}`}
            onClick={() => setMenuOpen((v) => !v)}
          >
            <Icon name="more" />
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
            onClick={() => {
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

      <p className="feed-post__text" style={{ whiteSpace: "pre-wrap" }}>
        {post.content}
      </p>
      {post.image_url && (
        <img
          className="feed-post__media"
          src={post.image_url}
          alt={`Attachment from ${authorPerson.name}`}
        />
      )}

      <div className="feed-post__actions">
        <button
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
          className={commentsOpen ? "active" : ""}
          onClick={toggleComments}
          aria-label="Comment on post"
          aria-expanded={commentsOpen}
        >
          <Icon name="chat" size={17} />
          <span>{post.comment_count}</span>
        </button>
        <button onClick={handleShare} aria-label="Share post">
          <Icon name="share" size={17} />
          <span>Share</span>
        </button>
        <button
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

export function CommunityFeed({
  profile,
  onProfile,
  focusPostId,
  onCreationChange,
}: {
  profile: AvatarPerson;
  onProfile: () => void;
  focusPostId?: string | null;
  onCreationChange?: (open: boolean) => void;
}) {
  const { user } = useAuth();
  const [filter, setFilter] = useState<FeedFilter>("For You");
  const [posts, setPosts] = useState<BackendFeedPost[]>([]);
  const [members, setMembers] = useState<AvatarPerson[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [workflow, setWorkflow] = useState<CreationKind | null>(null);
  const [postDraft, setPostDraft] = useState(emptyPost);
  const [eventDraft, setEventDraft] = useState(emptyEvent);
  const [initialAttachments, setInitialAttachments] = useState(false);
  const creationMenu = useRef<HTMLDivElement>(null);
  const menuTrigger = useRef<HTMLButtonElement>(null);

  const loadFeed = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await getFeedPosts({ limit: 30 });
      setPosts(list);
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
    void listAlumniDirectory()
      .then((rows) => {
        setMembers(
          rows.map((r) => ({
            name: r.full_name,
            role: r.job_title || r.role || "Alumni",
            image: r.avatar_url || "",
          })),
        );
      })
      .catch(() => {});
  }, [loadFeed]);

  useEffect(() => {
    onCreationChange?.(Boolean(workflow));
    return () => onCreationChange?.(false);
  }, [workflow, onCreationChange]);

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
    const post = document.getElementById(`network-post-${focusPostId}`);
    post?.scrollIntoView({ block: "center" });
    post?.focus({ preventScroll: true });
  }, [focusPostId, loading]);

  function openCreation(kind: CreationKind, attachments = false) {
    setInitialAttachments(attachments);
    setCreateOpen(false);
    setWorkflow(kind);
  }

  const handlePublishFromCreation = async (preview: FeedPreview) => {
    setWorkflow(null);
    setPublishing(true);
    setError(null);
    try {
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
          status: "published",
        });
        if (evErr) throw evErr;

        await createPost({
          content: `New Event: ${ev.name.trim()}\n${ev.type} · ${ev.format}\n${ev.startDate} at ${ev.startTime}${ev.description.trim() ? `\n\n${ev.description.trim()}` : ""}`,
          category: "Events",
          status: "published",
        });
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
          content: bodyText || "Shared an update",
          category: preview.audience === "MSGI alumni" ? "Alumni" : "General",
          status: "published",
        });
      }
      await loadFeed();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not publish to Supabase. Please try again.",
      );
    } finally {
      setPublishing(false);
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

  const handleDeletePost = async (postId: string) => {
    try {
      await deletePost(postId);
      setPosts((current) => current.filter((p) => p.id !== postId));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not delete this post.",
      );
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

  const visiblePosts =
    filter === "Following"
      ? posts.filter((p) => p.author?.is_verified || p.author_id === user?.id)
      : posts;

  if (workflow)
    return (
      <FeedCreation
        kind={workflow}
        profile={profile}
        members={members}
        post={postDraft}
        setPost={setPostDraft}
        event={eventDraft}
        setEvent={setEventDraft}
        onClose={() => setWorkflow(null)}
        initialAttachments={initialAttachments}
        onPreview={(preview) => {
          void handlePublishFromCreation(preview);
        }}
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
            onClick={() => setCreateOpen(true)}
          >
            {publishing ? "Publishing to Supabase…" : "Create a Post"}
          </button>
          <div className="feed-composer__attachments">
            <button
              aria-label="Attach image"
              onClick={() => openCreation("post", true)}
            >
              <Icon name="image" />
            </button>
            <button
              aria-label="Attach video"
              onClick={() => openCreation("post", true)}
            >
              <Icon name="video" />
            </button>
            <button
              aria-label="Attach document"
              onClick={() => openCreation("post", true)}
            >
              <Icon name="file" />
            </button>
          </div>
        </section>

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

        <div className="feed-list">
          {loading ? (
            <div className="empty-state">
              <h3>Loading community feed…</h3>
              <p>Fetching live alumni posts from Supabase.</p>
            </div>
          ) : visiblePosts.length === 0 ? (
            <div className="empty-state">
              <h3>No posts yet</h3>
              <p>Be the first to share an update with the MSGI community.</p>
              <button onClick={() => openCreation("post")}>
                Create a Post
              </button>
            </div>
          ) : (
            visiblePosts.map((post) => (
              <LiveFeedPostCard
                key={post.id}
                post={post}
                currentUserId={user?.id ?? null}
                onToggleLike={handleToggleLike}
                onDeletePost={handleDeletePost}
                onCommentCountDelta={handleCommentCountDelta}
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
