import { useRef, useState } from "react";
import { Avatar, Icon, type AvatarPerson } from "../../ui/chrome";
import { Button, InlineMessage, TextField } from "../../settings/ui";
import { ActionIcon, CreationHeader, CreationSheet, LocalMedia } from "./ui";
import {
  attachmentError,
  emptyPost,
  postError,
  type FeedPreview,
  type PostDraft,
} from "./model";
import {
  ImageAdjusterModal,
  POST_ASPECT_OPTIONS,
} from "../../ui/ImageAdjusterModal";

type Sheet =
  | "settings"
  | "audience"
  | "comments"
  | "collaborators"
  | "schedule"
  | "improve"
  | "attachments"
  | "partnership"
  | "profile"
  | "close"
  | null;
const audiences = ["Anyone", "MSGI alumni", "Connections", "Only me"];
const permissions = ["Anyone", "Connections", "No one"];

const sheetPickerStyle = {
  display: "flex",
  alignItems: "center",
  gap: "12px",
  width: "100%",
  padding: "13px 10px",
  borderRadius: "12px",
  cursor: "pointer",
  fontSize: "0.95rem",
  fontWeight: 600,
  color: "inherit",
} as const;

const footerPickerStyle = {
  display: "inline-flex",
  alignItems: "center",
  gap: "6px",
  padding: "8px 12px",
  borderRadius: "999px",
  border: "1px solid rgba(197, 164, 109, 0.35)",
  background: "rgba(255, 255, 255, 0.08)",
  color: "inherit",
  fontSize: "0.8rem",
  fontWeight: 600,
  cursor: "pointer",
  whiteSpace: "nowrap",
} as const;

export function PostComposer({
  profile,
  members,
  draft,
  setDraft,
  onClose,
  onPreview,
  initialAttachments = false,
}: {
  profile: AvatarPerson;
  members: AvatarPerson[];
  draft: PostDraft;
  setDraft: (draft: PostDraft) => void;
  onClose: () => void;
  onPreview: (post: FeedPreview) => void;
  initialAttachments?: boolean;
}) {
  const [sheet, setSheet] = useState<Sheet>(
    initialAttachments ? "attachments" : null,
  );
  const [review, setReview] = useState(false);
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const [schedule, setSchedule] = useState(draft.scheduledAt);
  const [cropQueue, setCropQueue] = useState<File[]>([]);
  const [cropTotal, setCropTotal] = useState(0);
  const [editingImageIndex, setEditingImageIndex] = useState<number | null>(
    null,
  );
  const latestDraft = useRef(draft);
  latestDraft.current = draft;

  const set = <K extends keyof PostDraft>(key: K, value: PostDraft[K]) =>
    setDraft({ ...latestDraft.current, [key]: value });
  const invalid = postError(draft);

  const requestClose = () => {
    if (
      draft.text ||
      draft.files.length ||
      draft.collaborators.length ||
      draft.scheduledAt
    )
      setSheet("close");
    else onClose();
  };

  function addFiles(files: File[]) {
    if (!files.length) return;
    const problem = files.map(attachmentError).find(Boolean);
    if (problem) {
      setError(problem);
      setSheet(null);
      return;
    }
    if (latestDraft.current.files.length + files.length > 5) {
      setError("Add up to five attachments per post.");
      setSheet(null);
      return;
    }

    const images: File[] = [];
    const others: File[] = [];
    for (const file of files) {
      if (file.type.startsWith("image/")) images.push(file);
      else others.push(file);
    }

    if (others.length > 0) {
      set("files", [...latestDraft.current.files, ...others]);
    }
    if (images.length > 0) {
      setCropQueue(images);
      setCropTotal(images.length);
    }
    setError("");
    setSheet(null);
  }

  const activeAdjustFile =
    editingImageIndex !== null
      ? (draft.files[editingImageIndex] ?? null)
      : (cropQueue[0] ?? null);

  const handleConfirmAdjustedPhoto = (adjustedFile: File) => {
    if (editingImageIndex !== null) {
      const nextFiles = latestDraft.current.files.map((item, idx) =>
        idx === editingImageIndex ? adjustedFile : item,
      );
      set("files", nextFiles);
      setEditingImageIndex(null);
      return;
    }

    set("files", [...latestDraft.current.files, adjustedFile]);
    setCropQueue((prev) => prev.slice(1));
  };

  const handleCancelAdjustPhoto = () => {
    if (editingImageIndex !== null) {
      setEditingImageIndex(null);
      return;
    }
    setCropQueue((prev) => prev.slice(1));
  };

  const row = (
    icon: "globe" | "users" | "user" | "clock",
    title: string,
    subtitle: string,
    next: Sheet,
  ) => (
    <Button
      variant="ghost"
      className="fc-setting-row"
      onClick={() => setSheet(next)}
    >
      <span className="fc-setting-icon">
        <Icon name={icon} />
      </span>
      <span>
        <b>{title}</b>
        <small>{subtitle}</small>
      </span>
      <Icon name="chevron" size={16} />
    </Button>
  );

  if (review) {
    return (
      <main className="screen fc-screen">
        <CreationHeader title="Review post" onBack={() => setReview(false)} />
        <div
          className="fc-event-review"
          style={{ display: "flex", flexDirection: "column", gap: "14px" }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <Avatar person={profile} size="md" />
            <div>
              <strong style={{ display: "block" }}>{profile.name}</strong>
              <small style={{ opacity: 0.78 }}>
                {draft.audience} · Comments: {draft.comments}
              </small>
            </div>
          </div>

          {draft.text.trim() && (
            <p
              className="fc-review-description"
              style={{ whiteSpace: "pre-wrap", margin: 0 }}
            >
              {draft.text.trim()}
            </p>
          )}

          {draft.files.length > 0 && (
            <div className="fc-attachments">
              {draft.files.map((file, index) => (
                <div
                  className="fc-attachment"
                  key={`review-${file.name}-${index}`}
                >
                  <LocalMedia file={file} />
                </div>
              ))}
            </div>
          )}

          {draft.collaborators.length > 0 && (
            <small style={{ opacity: 0.8 }}>
              With: {draft.collaborators.join(", ")}
            </small>
          )}

          {draft.scheduledAt && (
            <small style={{ opacity: 0.8 }}>
              Scheduled: {new Date(draft.scheduledAt).toLocaleString()}
            </small>
          )}

          <Button
            className="set-button--block"
            onClick={() => {
              const problem = postError(draft);
              if (problem) {
                setError(problem);
                setReview(false);
                return;
              }
              onPreview({ ...draft, kind: "post", id: crypto.randomUUID() });
              setDraft(emptyPost());
            }}
          >
            Confirm &amp; Post
          </Button>
          <Button
            variant="ghost"
            className="set-button--block"
            onClick={() => setReview(false)}
          >
            Edit Post
          </Button>
        </div>
      </main>
    );
  }

  return (
    <main className="screen fc-screen fc-post-screen">
      <header className="fc-post-header">
        <ActionIcon
          name="close"
          label="Close post composer"
          onClick={requestClose}
        />
        <div className="fc-author">
          <Avatar person={profile} size="sm" />
          <div>
            <Button
              variant="ghost"
              className="fc-audience"
              onClick={() => setSheet("settings")}
            >
              {draft.audience}
              <Icon name="chevron" size={12} />
            </Button>
            <Button
              variant="ghost"
              className="fc-collaborator-link"
              onClick={() => setSheet("collaborators")}
            >
              {draft.collaborators.length
                ? `${draft.collaborators.length} collaborator${draft.collaborators.length > 1 ? "s" : ""}`
                : "Add collaborators"}
            </Button>
          </div>
        </div>
        <ActionIcon
          name="clock"
          label="Schedule post"
          onClick={() => {
            setSchedule(draft.scheduledAt);
            setSheet("schedule");
          }}
        />
        <Button
          className="fc-publish"
          disabled={Boolean(invalid)}
          onClick={() => {
            const problem = postError(draft);
            if (problem) {
              setError(problem);
              return;
            }
            setReview(true);
          }}
        >
          Next
        </Button>
      </header>
      <h1 className="set-visually-hidden">Create a Post</h1>
      <div className="fc-composition">
        <textarea
          aria-label="Post content"
          placeholder="Share your thoughts ..."
          value={draft.text}
          onChange={(event) => set("text", event.target.value)}
        />
        {draft.files.length > 0 && (
          <div className="fc-attachments">
            {draft.files.map((file, index) => (
              <div className="fc-attachment" key={`${file.name}-${index}`}>
                <LocalMedia file={file} />
                {file.type.startsWith("image/") && (
                  <button
                    type="button"
                    onClick={() => setEditingImageIndex(index)}
                    style={{
                      position: "absolute",
                      left: "8px",
                      bottom: "8px",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "4px",
                      padding: "5px 10px",
                      borderRadius: "999px",
                      border: "1px solid rgba(216, 188, 131, 0.7)",
                      background: "rgba(7, 22, 47, 0.85)",
                      color: "#ffffff",
                      fontSize: "0.74rem",
                      fontWeight: 600,
                      cursor: "pointer",
                    }}
                  >
                    <Icon name="edit" size={12} />
                    Adjust
                  </button>
                )}
                <ActionIcon
                  name="close"
                  label={`Remove ${file.name}`}
                  onClick={() =>
                    set(
                      "files",
                      draft.files.filter((_, i) => i !== index),
                    )
                  }
                />
              </div>
            ))}
          </div>
        )}
      </div>
      {draft.scheduledAt && (
        <div className="fc-schedule-summary">
          <Icon name="clock" size={15} />
          Scheduled: {new Date(draft.scheduledAt).toLocaleString()}
        </div>
      )}
      {draft.partnership && (
        <p className="fc-schedule-summary">
          Brand partnership disclosure enabled
        </p>
      )}
      {error && <InlineMessage tone="error">{error}</InlineMessage>}

      <footer className="fc-post-footer">
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "8px",
            flexWrap: "wrap",
          }}
        >
          <label htmlFor="fc-pick-image" style={footerPickerStyle}>
            <Icon name="image" size={16} />
            Photo
          </label>
          <label htmlFor="fc-pick-video" style={footerPickerStyle}>
            <Icon name="video" size={16} />
            Video
          </label>
          <label htmlFor="fc-pick-pdf" style={footerPickerStyle}>
            <Icon name="file" size={16} />
            PDF
          </label>
          <ActionIcon
            name="plus"
            label="More attachments"
            onClick={() => setSheet("attachments")}
          />
        </div>
      </footer>

      {/* Three dedicated native inputs so Android WebView always opens the right picker */}
      <input
        id="fc-pick-image"
        type="file"
        multiple
        accept="image/*"
        style={{ display: "none" }}
        onChange={(event) => {
          addFiles(Array.from(event.target.files ?? []));
          event.target.value = "";
        }}
      />
      <input
        id="fc-pick-video"
        type="file"
        accept="video/*"
        style={{ display: "none" }}
        onChange={(event) => {
          addFiles(Array.from(event.target.files ?? []));
          event.target.value = "";
        }}
      />
      <input
        id="fc-pick-pdf"
        type="file"
        accept=".pdf,application/pdf"
        style={{ display: "none" }}
        onChange={(event) => {
          addFiles(Array.from(event.target.files ?? []));
          event.target.value = "";
        }}
      />

      {activeAdjustFile && (
        <ImageAdjusterModal
          file={activeAdjustFile}
          title="Adjust Photo"
          subtitle={
            editingImageIndex !== null
              ? "Re-align or zoom before posting"
              : cropTotal > 1
                ? `Photo ${cropTotal - cropQueue.length + 1} of ${cropTotal}`
                : "Zoom & align before adding to post"
          }
          aspectOptions={POST_ASPECT_OPTIONS}
          onCancel={handleCancelAdjustPhoto}
          onConfirm={handleConfirmAdjustedPhoto}
        />
      )}

      {sheet === "settings" && (
        <CreationSheet title="Post settings" onClose={() => setSheet(null)}>
          <Button
            variant="ghost"
            className="fc-setting-row"
            onClick={() => setSheet("profile")}
          >
            <Avatar person={profile} size="sm" />
            <span>
              <b>{profile.name}</b>
            </span>
            <Icon name="chevron" size={16} />
          </Button>
          {row("globe", "Who can see your post?", draft.audience, "audience")}
          {row(
            "globe",
            "Who can comment on your post?",
            draft.comments,
            "comments",
          )}
          {row(
            "users",
            "Add collaborators",
            draft.collaborators.length
              ? draft.collaborators.join(", ")
              : "Invite members or pages",
            "collaborators",
          )}
          <div className="fc-partnership">
            <div>
              <b>Brand Partnership</b>
              <Button variant="ghost" onClick={() => setSheet("partnership")}>
                Learn more
              </Button>
            </div>
            <Button
              variant="ghost"
              role="switch"
              aria-checked={draft.partnership}
              aria-label="Brand Partnership"
              onClick={() => set("partnership", !draft.partnership)}
            >
              <span>{draft.partnership ? "On" : "Off"}</span>
              <span
                className={`toggle ${draft.partnership ? "on" : ""}`}
                aria-hidden
              >
                <span />
              </span>
            </Button>
          </div>
        </CreationSheet>
      )}
      {(sheet === "audience" || sheet === "comments") && (
        <CreationSheet
          title={
            sheet === "audience"
              ? "Who can see your post?"
              : "Who can comment on your post?"
          }
          onClose={() => setSheet("settings")}
        >
          <div
            role="radiogroup"
            aria-label={
              sheet === "audience" ? "Post audience" : "Comment permissions"
            }
          >
            {(sheet === "audience" ? audiences : permissions).map((option) => (
              <Button
                key={option}
                variant="ghost"
                className="fc-setting-row"
                role="radio"
                aria-checked={
                  (sheet === "audience" ? draft.audience : draft.comments) ===
                  option
                }
                onClick={() => {
                  set(sheet === "audience" ? "audience" : "comments", option);
                  setSheet("settings");
                }}
              >
                <Icon
                  name={
                    option === "Only me" || option === "No one"
                      ? "lock"
                      : "globe"
                  }
                />
                <span>{option}</span>
                {(sheet === "audience" ? draft.audience : draft.comments) ===
                  option && <Icon name="check" size={18} />}
              </Button>
            ))}
          </div>
        </CreationSheet>
      )}
      {sheet === "collaborators" && (
        <CreationSheet title="Add collaborators" onClose={() => setSheet(null)}>
          <TextField
            id="fc-collaborator-search"
            label="Find members"
            placeholder="Search your network"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <p className="fc-note">
            Tag alumni collaborating with you on this post.
          </p>
          {members
            .filter((member) =>
              member.name.toLowerCase().includes(query.toLowerCase()),
            )
            .map((member) => (
              <Button
                key={member.name}
                variant="ghost"
                className="fc-setting-row"
                aria-pressed={draft.collaborators.includes(member.name)}
                onClick={() =>
                  set(
                    "collaborators",
                    draft.collaborators.includes(member.name)
                      ? draft.collaborators.filter(
                          (name) => name !== member.name,
                        )
                      : [...draft.collaborators, member.name],
                  )
                }
              >
                <Avatar person={member} size="sm" />
                <span>{member.name}</span>
                {draft.collaborators.includes(member.name) && (
                  <Icon name="check" />
                )}
              </Button>
            ))}
          {!members.some((member) =>
            member.name.toLowerCase().includes(query.toLowerCase()),
          ) && <p className="fc-note">No members match this search.</p>}
          <Button className="set-button--block" onClick={() => setSheet(null)}>
            Done
          </Button>
        </CreationSheet>
      )}
      {sheet === "schedule" && (
        <CreationSheet
          title="Schedule your post"
          onClose={() => setSheet(null)}
        >
          <TextField
            id="fc-post-schedule"
            type="datetime-local"
            label="Date and time"
            value={schedule}
            onChange={(event) => setSchedule(event.target.value)}
          />
          <p className="fc-note">
            Your device timezone:{" "}
            {Intl.DateTimeFormat().resolvedOptions().timeZone}.
          </p>
          {schedule &&
            (!Number.isFinite(new Date(schedule).getTime()) ||
              new Date(schedule).getTime() <= Date.now()) && (
              <InlineMessage tone="error">
                Choose a future date and time.
              </InlineMessage>
            )}
          <Button
            className="set-button--block"
            disabled={
              !schedule ||
              !Number.isFinite(new Date(schedule).getTime()) ||
              new Date(schedule).getTime() <= Date.now()
            }
            onClick={() => {
              set("scheduledAt", schedule);
              setSheet(null);
            }}
          >
            Apply date
          </Button>
          {draft.scheduledAt && (
            <Button
              variant="ghost"
              onClick={() => {
                set("scheduledAt", "");
                setSheet(null);
              }}
            >
              Remove schedule
            </Button>
          )}
        </CreationSheet>
      )}
      {sheet === "attachments" && (
        <CreationSheet title="Add to your post" onClose={() => setSheet(null)}>
          <label htmlFor="fc-pick-image" style={sheetPickerStyle}>
            <Icon name="image" size={20} />
            <span>Add images</span>
          </label>
          <label htmlFor="fc-pick-video" style={sheetPickerStyle}>
            <Icon name="video" size={20} />
            <span>Add a video</span>
          </label>
          <label htmlFor="fc-pick-pdf" style={sheetPickerStyle}>
            <Icon name="file" size={20} />
            <span>Add a PDF</span>
          </label>
          <p className="fc-note">Up to 5 files, 25 MB each.</p>
        </CreationSheet>
      )}
      {sheet === "improve" && (
        <CreationSheet title="Improve your post" onClose={() => setSheet(null)}>
          <p className="fc-note">
            Start with your main idea, add useful context and finish with a
            clear question or invitation.
          </p>
          <Button
            className="set-button--block"
            disabled={!draft.text.trim()}
            onClick={() => {
              set(
                "text",
                draft.text
                  .trim()
                  .replace(/[ \t]+/g, " ")
                  .replace(/\n{3,}/g, "\n\n"),
              );
              setSheet(null);
            }}
          >
            Tidy spacing
          </Button>
        </CreationSheet>
      )}
      {sheet === "partnership" && (
        <CreationSheet
          title="Brand Partnership"
          onClose={() => setSheet("settings")}
        >
          <p className="fc-note">
            Enable this disclosure when your post includes a paid or sponsored
            partnership.
          </p>
        </CreationSheet>
      )}
      {sheet === "profile" && (
        <CreationSheet title="Posting as" onClose={() => setSheet("settings")}>
          <div className="fc-profile-summary">
            <Avatar person={profile} size="lg" />
            <b>{profile.name}</b>
            <p>{profile.role}</p>
          </div>
        </CreationSheet>
      )}
      {sheet === "close" && (
        <CreationSheet title="Leave this post?" onClose={() => setSheet(null)}>
          <p className="fc-note">
            Your draft stays here until you publish or discard it.
          </p>
          <Button className="set-button--block" onClick={() => setSheet(null)}>
            Keep editing
          </Button>
          <Button
            variant="secondary"
            className="set-button--block"
            onClick={onClose}
          >
            Keep draft and close
          </Button>
          <Button
            variant="ghost"
            className="set-button--block"
            onClick={() => {
              setDraft(emptyPost());
              onClose();
            }}
          >
            Discard draft
          </Button>
        </CreationSheet>
      )}
    </main>
  );
}
