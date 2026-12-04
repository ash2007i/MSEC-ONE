import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { Avatar, Icon } from "../ui/chrome";
import "./WriteArticle.css";

export interface ArticlePublishPayload {
  title: string;
  introduction: string;
  content: string;
  tags: string[];
  audience: string;
  allowComments: boolean;
  coverImage: string;
  createdAt: string;
}

interface WriteArticleProps {
  onBack: () => void;
  onPublish?: (articleData: ArticlePublishPayload) => void;
  currentUser?: {
    name: string;
    role: string;
    batch: string;
    avatar: string;
  };
}

const DRAFT_STORAGE_KEY = "msgi_article_draft_v1";
const CROP_OUTPUT_WIDTH = 1200;
const CROP_OUTPUT_HEIGHT = 600; // 2:1 cover banner aspect ratio

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function getAppTheme(): "light" | "dark" {
  if (typeof document === "undefined") return "light";
  return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

/** Interactive cover image cropper supporting drag-to-align, pinch-to-zoom, and slider zoom */
function CoverImageCropperModal({
  imageSrc,
  theme,
  onCancel,
  onApply,
}: {
  imageSrc: string;
  theme: "light" | "dark";
  onCancel: () => void;
  onApply: (croppedBlobUrl: string) => void;
}) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const initialPointers: Map<number, { x: number; y: number }> = new Map();
  const pointersRef = useRef(initialPointers);
  const pinchStartRef = useRef<{ dist: number; zoom: number } | null>(null);
  const [vpSize, setVpSize] = useState({ w: 320, h: 160 });
  const [natSize, setNatSize] = useState({ w: 0, h: 0 });
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const measure = () => {
      if (!viewportRef.current) return;
      const rect = viewportRef.current.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setVpSize({ w: rect.width, h: rect.height });
      }
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);

  const baseScale =
    natSize.w > 0 && natSize.h > 0
      ? Math.max(vpSize.w / natSize.w, vpSize.h / natSize.h)
      : 1;

  const getBounds = useCallback(
    (z: number) => {
      const dispW = natSize.w * baseScale * z;
      const dispH = natSize.h * baseScale * z;
      return {
        dispW,
        dispH,
        maxX: Math.max(0, (dispW - vpSize.w) / 2),
        maxY: Math.max(0, (dispH - vpSize.h) / 2),
      };
    },
    [natSize.w, natSize.h, baseScale, vpSize.w, vpSize.h],
  );

  const updateZoom = useCallback(
    (nextZoomRaw: number) => {
      const nextZoom = clamp(Number(nextZoomRaw.toFixed(3)), 1, 3);
      const { maxX, maxY } = getBounds(nextZoom);
      setZoom(nextZoom);
      setOffset((prev) => ({
        x: clamp(prev.x, -maxX, maxX),
        y: clamp(prev.y, -maxY, maxY),
      }));
    },
    [getBounds],
  );

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 2) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      pinchStartRef.current = { dist: Math.max(1, dist), zoom };
    } else {
      pinchStartRef.current = null;
    }
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const prev = pointersRef.current.get(e.pointerId);
    if (!prev) return;

    const dx = e.clientX - prev.x;
    const dy = e.clientY - prev.y;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 2 && pinchStartRef.current) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const ratio = dist / pinchStartRef.current.dist;
      updateZoom(pinchStartRef.current.zoom * ratio);
      return;
    }

    if (pointersRef.current.size === 1) {
      const { maxX, maxY } = getBounds(zoom);
      setOffset((curr) => ({
        x: clamp(curr.x + dx, -maxX, maxX),
        y: clamp(curr.y + dy, -maxY, maxY),
      }));
    }
  };

  const handlePointerEnd = (e: ReactPointerEvent<HTMLDivElement>) => {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) {
      pinchStartRef.current = null;
    }
  };

  const alignPreset = (mode: "top" | "center" | "bottom" | "reset") => {
    if (mode === "reset") {
      setZoom(1);
      setOffset({ x: 0, y: 0 });
      return;
    }
    const { maxY } = getBounds(zoom);
    if (mode === "top") setOffset((curr) => ({ ...curr, y: maxY }));
    else if (mode === "bottom") setOffset((curr) => ({ ...curr, y: -maxY }));
    else setOffset({ x: 0, y: 0 });
  };

  const handleConfirmCrop = async () => {
    const img = imgRef.current;
    if (!img || natSize.w === 0 || natSize.h === 0 || applying) return;

    setApplying(true);
    setError(null);
    try {
      const canvas = document.createElement("canvas");
      canvas.width = CROP_OUTPUT_WIDTH;
      canvas.height = CROP_OUTPUT_HEIGHT;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas is unavailable on this device.");

      const totalScale = baseScale * zoom;
      const dispW = natSize.w * totalScale;
      const dispH = natSize.h * totalScale;
      const imgLeftInVp = (vpSize.w - dispW) / 2 + offset.x;
      const imgTopInVp = (vpSize.h - dispH) / 2 + offset.y;

      const sx = clamp(-imgLeftInVp / totalScale, 0, natSize.w);
      const sy = clamp(-imgTopInVp / totalScale, 0, natSize.h);
      const sWidth = Math.min(vpSize.w / totalScale, natSize.w - sx);
      const sHeight = Math.min(vpSize.h / totalScale, natSize.h - sy);

      ctx.drawImage(
        img,
        sx,
        sy,
        sWidth,
        sHeight,
        0,
        0,
        CROP_OUTPUT_WIDTH,
        CROP_OUTPUT_HEIGHT,
      );

      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", 0.88),
      );
      if (!blob) throw new Error("Could not process cropped image.");

      const croppedUrl = URL.createObjectURL(blob);
      onApply(croppedUrl);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not crop this image. Try choosing a photo from your device.",
      );
    } finally {
      setApplying(false);
    }
  };

  const { dispW, dispH } = getBounds(zoom);
  const isRemote = /^https?:\/\//i.test(imageSrc);

  return (
    <div
      className="wa-modal-backdrop"
      data-article-theme={theme}
      role="dialog"
      aria-modal="true"
      aria-label="Align and zoom cover image"
      onClick={() => !applying && onCancel()}
    >
      <div className="wa-crop-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="wa-crop-sheet__head">
          <div>
            <span className="wa-crop-eyebrow">COVER IMAGE</span>
            <h2>Align &amp; Zoom</h2>
          </div>
          <button
            type="button"
            className="wa-icon-pill"
            onClick={onCancel}
            disabled={applying}
            aria-label="Cancel crop"
          >
            <Icon name="close" size={18} />
          </button>
        </div>

        <p className="wa-crop-hint">
          Drag to align and pinch or slide to zoom into the exact cover area.
        </p>

        <div
          ref={viewportRef}
          className="wa-crop-viewport"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerEnd}
          onPointerCancel={handlePointerEnd}
        >
          <img
            ref={imgRef}
            src={imageSrc}
            alt="Cover adjustment preview"
            crossOrigin={isRemote ? "anonymous" : undefined}
            draggable={false}
            onLoad={(e) => {
              const el = e.currentTarget;
              setNatSize({ w: el.naturalWidth, h: el.naturalHeight });
              setZoom(1);
              setOffset({ x: 0, y: 0 });
            }}
            style={
              natSize.w > 0
                ? {
                    width: `${dispW}px`,
                    height: `${dispH}px`,
                    transform: `translate(-50%, -50%) translate3d(${offset.x}px, ${offset.y}px, 0)`,
                  }
                : { opacity: 0 }
            }
          />
          <div className="wa-crop-grid" aria-hidden />
        </div>

        <div className="wa-crop-zoom-row">
          <button
            type="button"
            className="wa-crop-step-btn"
            aria-label="Zoom out"
            onClick={() => updateZoom(zoom - 0.15)}
          >
            <Icon name="minus" size={15} />
          </button>
          <input
            type="range"
            min={1}
            max={3}
            step={0.02}
            value={zoom}
            aria-label="Cover image zoom"
            onChange={(e) => updateZoom(Number(e.target.value))}
          />
          <button
            type="button"
            className="wa-crop-step-btn"
            aria-label="Zoom in"
            onClick={() => updateZoom(zoom + 0.15)}
          >
            <Icon name="plus" size={15} />
          </button>
          <span className="wa-crop-zoom-val">{Math.round(zoom * 100)}%</span>
        </div>

        <div className="wa-crop-presets" role="group" aria-label="Quick align">
          <button type="button" onClick={() => alignPreset("top")}>
            Align Top
          </button>
          <button type="button" onClick={() => alignPreset("center")}>
            Center
          </button>
          <button type="button" onClick={() => alignPreset("bottom")}>
            Align Bottom
          </button>
          <button type="button" onClick={() => alignPreset("reset")}>
            Reset
          </button>
        </div>

        {error && (
          <p className="wa-inline-error" role="alert">
            {error}
          </p>
        )}

        <div className="wa-crop-actions">
          <button
            type="button"
            className="wa-btn-secondary"
            disabled={applying}
            onClick={onCancel}
          >
            Cancel
          </button>
          <button
            type="button"
            className="wa-btn-primary"
            disabled={applying || natSize.w === 0}
            onClick={() => void handleConfirmCrop()}
          >
            <Icon name="check" size={16} />
            {applying ? "Applying…" : "Apply Cover"}
          </button>
        </div>
      </div>
    </div>
  );
}

export function WriteArticle({
  onBack,
  onPublish,
  currentUser,
}: WriteArticleProps) {
  // Sync with app Light/Dark theme, with an optional in-page Light/Dark toggle
  const [theme, setTheme] = useState<"light" | "dark">(getAppTheme);

  useEffect(() => {
    const observer = new MutationObserver(() => {
      setTheme(getAppTheme());
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });
    return () => observer.disconnect();
  }, []);

  const [savedDraft] = useState<{
    title?: string;
    introduction?: string;
    content?: string;
    tags?: string[];
    audience?: string;
    allowComments?: boolean;
  } | null>(() => {
    try {
      const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  });

  const [coverImage, setCoverImage] = useState<string>("");
  const [rawCoverSource, setRawCoverSource] = useState<string | null>(null);
  const [cropSource, setCropSource] = useState<string | null>(null);

  const [title, setTitle] = useState(savedDraft?.title ?? "");
  const [introduction, setIntroduction] = useState(
    savedDraft?.introduction ?? "",
  );
  const [content, setContent] = useState(savedDraft?.content ?? "");
  const [tags, setTags] = useState<string[]>(
    savedDraft?.tags ?? ["Alumni Stories", "Community"],
  );
  const [newTagInput, setNewTagInput] = useState("");
  const [showTagField, setShowTagField] = useState(false);
  const [audience, setAudience] = useState(savedDraft?.audience ?? "all");
  const [allowComments, setAllowComments] = useState(
    savedDraft?.allowComments ?? true,
  );

  const [previewOpen, setPreviewOpen] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const contentRef = useRef<HTMLTextAreaElement>(null);
  const ownedBlobUrlsRef = useRef<string[]>([]);

  useEffect(() => {
    return () => {
      ownedBlobUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
    };
  }, []);

  useEffect(() => {
    if (!statusNotice) return;
    const t = window.setTimeout(() => setStatusNotice(null), 3000);
    return () => window.clearTimeout(t);
  }, [statusNotice]);

  const author = currentUser || {
    name: "MSGI Member",
    role: "Alumni",
    batch: "MSGI Community",
    avatar: "",
  };

  const trackBlobUrl = (url: string) => {
    ownedBlobUrlsRef.current.push(url);
    return url;
  };

  const handleImagePicked = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.currentTarget.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setFormError("Please choose a valid image file (JPG, PNG, or WebP).");
      return;
    }
    setFormError(null);
    const objectUrl = trackBlobUrl(URL.createObjectURL(file));
    setRawCoverSource(objectUrl);
    setCropSource(objectUrl);
  };

  const handleAddTag = () => {
    const formatted = newTagInput.trim().replace(/^#/, "");
    if (formatted && !tags.includes(formatted) && tags.length < 8) {
      setTags([...tags, formatted]);
    }
    setNewTagInput("");
    setShowTagField(false);
  };

  const handleRemoveTag = (tagToRemove: string) => {
    setTags(tags.filter((tag) => tag !== tagToRemove));
  };

  const applyFormat = (prefix: string, suffix = "", placeholder = "text") => {
    const el = contentRef.current;
    if (!el) return;
    const start = el.selectionStart ?? content.length;
    const end = el.selectionEnd ?? content.length;
    const selected = content.slice(start, end) || placeholder;
    const next =
      content.slice(0, start) + prefix + selected + suffix + content.slice(end);
    setContent(next);
    window.requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(
        start + prefix.length,
        start + prefix.length + selected.length,
      );
    });
  };

  const handleSaveDraft = () => {
    try {
      localStorage.setItem(
        DRAFT_STORAGE_KEY,
        JSON.stringify({
          title,
          introduction,
          content,
          tags,
          audience,
          allowComments,
        }),
      );
      setStatusNotice("Draft saved on this device.");
    } catch {
      setFormError("Could not save draft locally.");
    }
  };

  const handlePublish = () => {
    if (!title.trim()) {
      setFormError("Please enter an article title before publishing.");
      return;
    }
    if (!introduction.trim()) {
      setFormError("Please add a short introduction.");
      return;
    }
    if (!content.trim()) {
      setFormError("Please write your article content.");
      return;
    }

    setFormError(null);
    try {
      localStorage.removeItem(DRAFT_STORAGE_KEY);
    } catch {
      // Ignore storage cleanup failure
    }

    const payload: ArticlePublishPayload = {
      title: title.trim(),
      introduction: introduction.trim(),
      content: content.trim(),
      tags,
      audience,
      allowComments,
      coverImage,
      createdAt: new Date().toISOString(),
    };

    if (onPublish) onPublish(payload);
    else onBack();
  };

  return (
    <div
      className="screen wa-screen"
      data-article-theme={theme}
      style={{ paddingBottom: 0 }}
    >
      <div className="wa-scroll">
        <header className="wa-header">
          <div className="wa-header__bar">
            <button
              type="button"
              className="wa-icon-pill"
              onClick={onBack}
              aria-label="Back to Feed"
            >
              <Icon name="arrow" size={18} className="back-icon" />
            </button>

            <button
              type="button"
              className="wa-theme-pill"
              onClick={() =>
                setTheme((curr) => (curr === "dark" ? "light" : "dark"))
              }
              aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
            >
              <Icon name={theme === "dark" ? "sun" : "moon"} size={15} />
              <span>{theme === "dark" ? "Light" : "Dark"}</span>
            </button>
          </div>

          <h1>Write an Article</h1>
          <p className="wa-subtitle">
            Share your experiences, insights and stories with the MSGI
            community.
          </p>
        </header>

        {statusNotice && (
          <div className="wa-banner wa-banner--ok" role="status">
            <Icon name="check" size={16} />
            <span>{statusNotice}</span>
          </div>
        )}

        {formError && (
          <div className="wa-banner wa-banner--err" role="alert">
            <Icon name="alert" size={16} />
            <span>{formError}</span>
          </div>
        )}

        {/* Cover Image Uploader + Align/Zoom Controls */}
        <section className="wa-cover-card" aria-label="Cover image">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            style={{ display: "none" }}
            onChange={handleImagePicked}
          />

          {coverImage ? (
            <>
              <div className="wa-cover-pill wa-cover-pill--left">
                <Icon name="image" size={14} />
                <span>Cover Image</span>
              </div>
              <div className="wa-cover-controls">
                <button
                  type="button"
                  className="wa-cover-pill"
                  onClick={() => setCropSource(rawCoverSource ?? coverImage)}
                >
                  <Icon name="sliders" size={13} />
                  <span>Align / Zoom</span>
                </button>
                <button
                  type="button"
                  className="wa-cover-pill"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Icon name="refresh" size={13} />
                  <span>Replace</span>
                </button>
              </div>
              <div className="wa-cover-preview">
                <img src={coverImage} alt="Article cover" />
              </div>
            </>
          ) : (
            <button
              type="button"
              className="wa-cover-empty"
              onClick={() => fileInputRef.current?.click()}
            >
              <span className="wa-cover-empty__icon">
                <Icon name="image" size={24} />
              </span>
              <strong>Add Cover Image</strong>
              <small>Tap to upload, align &amp; zoom (2:1 banner)</small>
            </button>
          )}
        </section>

        <form onSubmit={(e) => e.preventDefault()} className="wa-form">
          {/* Article Title */}
          <div className="wa-field">
            <label className="wa-label" htmlFor="wa-title">
              <Icon name="edit" size={14} className="wa-label-icon" />
              Article Title <span className="wa-req">*</span>
            </label>
            <input
              id="wa-title"
              type="text"
              className="wa-input wa-input--title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Building Connections Beyond Campus"
              maxLength={140}
              required
            />
          </div>

          {/* Short Introduction */}
          <div className="wa-field">
            <label className="wa-label" htmlFor="wa-intro">
              <Icon name="file" size={14} className="wa-label-icon" />
              Short Introduction <span className="wa-req">*</span>
            </label>
            <textarea
              id="wa-intro"
              className="wa-textarea wa-textarea--intro"
              value={introduction}
              onChange={(e) => setIntroduction(e.target.value)}
              placeholder="How our alumni network is creating opportunities, friendships and a stronger community."
              rows={2}
              maxLength={280}
              required
            />
          </div>

          {/* Article Content + Working Formatting Toolbar */}
          <div className="wa-field">
            <label className="wa-label" htmlFor="wa-content">
              <Icon name="edit" size={14} className="wa-label-icon" />
              Article Content <span className="wa-req">*</span>
            </label>
            <div className="wa-editor">
              <div className="wa-toolbar">
                <select
                  aria-label="Heading style"
                  defaultValue=""
                  className="wa-toolbar__select"
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val === "h1") applyFormat("# ", "", "Heading");
                    else if (val === "h2") applyFormat("## ", "", "Subheading");
                    e.currentTarget.value = "";
                  }}
                >
                  <option value="" disabled>
                    Heading 1
                  </option>
                  <option value="h1">Heading 1</option>
                  <option value="h2">Heading 2</option>
                </select>
                <span className="wa-toolbar__sep" />
                <button
                  type="button"
                  className="wa-toolbar__btn wa-bold"
                  aria-label="Bold"
                  onClick={() => applyFormat("**", "**", "bold text")}
                >
                  B
                </button>
                <button
                  type="button"
                  className="wa-toolbar__btn wa-italic"
                  aria-label="Italic"
                  onClick={() => applyFormat("_", "_", "italic text")}
                >
                  I
                </button>
                <button
                  type="button"
                  className="wa-toolbar__btn wa-underline"
                  aria-label="Highlight"
                  onClick={() => applyFormat("__", "__", "underlined")}
                >
                  U
                </button>
                <span className="wa-toolbar__sep" />
                <button
                  type="button"
                  className="wa-toolbar__btn"
                  aria-label="Bullet list"
                  onClick={() => applyFormat("\n• ", "", "List item")}
                >
                  •≡
                </button>
                <button
                  type="button"
                  className="wa-toolbar__btn"
                  aria-label="Numbered list"
                  onClick={() => applyFormat("\n1. ", "", "First point")}
                >
                  1≡
                </button>
                <span className="wa-toolbar__sep" />
                <button
                  type="button"
                  className="wa-toolbar__btn"
                  aria-label="Pull quote"
                  onClick={() =>
                    applyFormat(
                      "\n“",
                      "”\n",
                      "Once an MSGIan, always an MSGIan.",
                    )
                  }
                >
                  “”
                </button>
                <button
                  type="button"
                  className="wa-toolbar__btn"
                  aria-label="Insert link"
                  onClick={() => applyFormat("[", "](https://)", "Link text")}
                >
                  <Icon name="link" size={14} />
                </button>
              </div>

              <textarea
                ref={contentRef}
                id="wa-content"
                className="wa-editor__area"
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder="Share your experiences, lessons, and advice with fellow MSGI students and alumni..."
                rows={9}
                required
              />
            </div>
          </div>

          {/* Topics / Tags */}
          <div className="wa-field">
            <span className="wa-label">
              <Icon name="bookmark" size={14} className="wa-label-icon" />
              Topics / Tags
            </span>
            <div className="wa-tags">
              {tags.map((tag) => (
                <span key={tag} className="wa-tag">
                  <span>{tag}</span>
                  <button
                    type="button"
                    onClick={() => handleRemoveTag(tag)}
                    aria-label={`Remove ${tag}`}
                  >
                    <Icon name="close" size={11} />
                  </button>
                </span>
              ))}

              {!showTagField ? (
                <button
                  type="button"
                  className="wa-add-tag"
                  onClick={() => setShowTagField(true)}
                >
                  <Icon name="plus" size={12} />
                  Add Tag
                </button>
              ) : (
                <div className="wa-tag-input">
                  <input
                    type="text"
                    value={newTagInput}
                    onChange={(e) => setNewTagInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        handleAddTag();
                      } else if (e.key === "Escape") {
                        setShowTagField(false);
                      }
                    }}
                    placeholder="Topic name"
                    maxLength={24}
                    autoFocus
                  />
                  <button type="button" onClick={handleAddTag}>
                    Add
                  </button>
                  <button
                    type="button"
                    aria-label="Cancel tag"
                    onClick={() => setShowTagField(false)}
                  >
                    <Icon name="close" size={12} />
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Author Information */}
          <div className="wa-field">
            <span className="wa-label">
              <Icon name="user" size={14} className="wa-label-icon" />
              Author Information
            </span>
            <div className="wa-author-card">
              <Avatar
                person={{
                  name: author.name,
                  role: author.role,
                  image: author.avatar,
                }}
                size="md"
              />
              <div>
                <strong>{author.name}</strong>
                <p>
                  {author.role} · {author.batch}
                </p>
              </div>
            </div>
          </div>

          {/* Audience & Comments */}
          <div className="wa-meta-row">
            <div className="wa-field">
              <label className="wa-label" htmlFor="wa-audience">
                <Icon name="lock" size={14} className="wa-label-icon" />
                Audience
              </label>
              <select
                id="wa-audience"
                className="wa-select"
                value={audience}
                onChange={(e) => setAudience(e.target.value)}
              >
                <option value="all">All alumni</option>
                <option value="verified">Verified only</option>
                <option value="batch">My batch only</option>
              </select>
            </div>

            <div className="wa-comments-col">
              <span className="wa-label">
                <Icon name="chat" size={14} className="wa-label-icon" />
                Allow Comments
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={allowComments}
                aria-label="Allow comments on this article"
                className={`wa-switch ${allowComments ? "is-on" : ""}`}
                onClick={() => setAllowComments((v) => !v)}
              >
                <span />
              </button>
            </div>
          </div>
        </form>
      </div>

      {/* Persistent Footer Bar */}
      <footer className="wa-footer">
        <button
          type="button"
          className="wa-btn-secondary"
          onClick={handleSaveDraft}
        >
          <Icon name="bookmark" size={15} />
          <span>Save draft</span>
        </button>
        <button
          type="button"
          className="wa-btn-secondary"
          onClick={() => setPreviewOpen(true)}
        >
          <Icon name="eye" size={15} />
          <span>Preview</span>
        </button>
        <button
          type="button"
          className="wa-btn-primary"
          onClick={handlePublish}
        >
          <Icon name="send" size={15} />
          <span>Publish article</span>
        </button>
      </footer>

      {/* Cover Align & Zoom Modal */}
      {cropSource && (
        <CoverImageCropperModal
          imageSrc={cropSource}
          theme={theme}
          onCancel={() => setCropSource(null)}
          onApply={(croppedUrl) => {
            trackBlobUrl(croppedUrl);
            setCoverImage(croppedUrl);
            setCropSource(null);
            setStatusNotice("Cover image aligned & saved.");
          }}
        />
      )}

      {/* Live Article Preview Modal */}
      {previewOpen && (
        <div
          className="wa-modal-backdrop"
          data-article-theme={theme}
          role="dialog"
          aria-modal="true"
          aria-label="Article preview"
          onClick={() => setPreviewOpen(false)}
        >
          <article
            className="wa-preview-sheet"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="wa-crop-sheet__head">
              <div>
                <span className="wa-crop-eyebrow">ARTICLE PREVIEW</span>
                <h2>{title.trim() || "Untitled Article"}</h2>
              </div>
              <button
                type="button"
                className="wa-icon-pill"
                onClick={() => setPreviewOpen(false)}
                aria-label="Close preview"
              >
                <Icon name="close" size={18} />
              </button>
            </div>

            {coverImage && (
              <img
                src={coverImage}
                alt="Article cover preview"
                className="wa-preview-cover"
              />
            )}

            <div className="wa-author-card" style={{ marginBottom: "14px" }}>
              <Avatar
                person={{
                  name: author.name,
                  role: author.role,
                  image: author.avatar,
                }}
                size="sm"
              />
              <div>
                <strong>{author.name}</strong>
                <p>
                  {author.role} · {author.batch}
                </p>
              </div>
            </div>

            {introduction.trim() && (
              <p className="wa-preview-intro">{introduction.trim()}</p>
            )}

            <div className="wa-preview-body">
              {content.trim() || "Start writing your article content…"}
            </div>

            {tags.length > 0 && (
              <div className="wa-tags" style={{ marginTop: "14px" }}>
                {tags.map((tag) => (
                  <span key={tag} className="wa-tag">
                    #{tag}
                  </span>
                ))}
              </div>
            )}

            <button
              type="button"
              className="wa-btn-primary"
              style={{ width: "100%", marginTop: "18px" }}
              onClick={() => setPreviewOpen(false)}
            >
              Back to Editor
            </button>
          </article>
        </div>
      )}
    </div>
  );
}
