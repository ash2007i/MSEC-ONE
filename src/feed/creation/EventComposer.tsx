import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Icon } from "../../ui/chrome";
import {
  Button,
  InlineMessage,
  SelectField,
  TextAreaField,
  TextField,
} from "../../settings/ui";
import { CreationHeader, useLocalFileUrl } from "./ui";
import {
  emptyEvent,
  eventErrors,
  eventFormats,
  localTimezone,
  type EventDraft,
  type FeedPreview,
} from "./model";
import {
  EVENT_BANNER_ASPECT_OPTIONS,
  ImageAdjusterModal,
} from "../../ui/ImageAdjusterModal";

function EventCoverBanner({
  file,
  height = 176,
}: {
  file: File;
  height?: number;
}) {
  const url = useLocalFileUrl(file);
  if (!url) return null;
  return (
    <div
      style={{
        width: "100%",
        height: `${height}px`,
        borderRadius: "16px",
        overflow: "hidden",
        background: "#0b1f45",
      }}
    >
      <img
        src={url}
        alt={file.name}
        style={{
          width: "100%",
          height: "100%",
          objectFit: "cover",
          display: "block",
        }}
      />
    </div>
  );
}

export function EventComposer({
  draft,
  setDraft,
  onClose,
  onPreview,
}: {
  draft: EventDraft;
  setDraft: (event: EventDraft) => void;
  onClose: () => void;
  onPreview: (event: FeedPreview) => void;
}) {
  const [review, setReview] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [coverError, setCoverError] = useState("");
  const [coverBusy, setCoverBusy] = useState(false);
  const [pendingCoverFile, setPendingCoverFile] = useState<File | null>(null);
  const [originalCoverFile, setOriginalCoverFile] = useState<File | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const coverRequest = useRef(0);
  const mounted = useRef(true);
  const latestDraft = useRef(draft);
  latestDraft.current = draft;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (attempt)
      form.current
        ?.querySelector<HTMLElement>('[aria-invalid="true"]')
        ?.focus();
  }, [attempt]);

  const timezones = useMemo(() => {
    const api = Intl as typeof Intl & {
      supportedValuesOf?: (key: "timeZone") => string[];
    };
    return [
      ...new Set([
        "UTC",
        localTimezone(),
        ...(api.supportedValuesOf?.("timeZone") ?? [
          "Asia/Kolkata",
          "Asia/Singapore",
          "Europe/London",
          "America/New_York",
          "Australia/Sydney",
        ]),
      ]),
    ];
  }, []);

  const errors = eventErrors(draft);
  const show = (key: keyof EventDraft) => (attempt ? errors[key] : undefined);
  const set = <K extends keyof EventDraft>(key: K, value: EventDraft[K]) =>
    setDraft({ ...latestDraft.current, [key]: value });

  async function addCover(file: File) {
    const request = ++coverRequest.current;
    if (
      !file.type.startsWith("image/") ||
      !file.size ||
      file.size > 10 * 1024 * 1024
    ) {
      setCoverBusy(false);
      setCoverError("Choose an image file no larger than 10 MB.");
      return;
    }
    setCoverBusy(true);
    setCoverError("");
    const url = URL.createObjectURL(file);
    try {
      const width = await new Promise<number>((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image.naturalWidth);
        image.onerror = () => reject(new Error("Unreadable image"));
        image.src = url;
      });
      if (!mounted.current || request !== coverRequest.current) return;
      if (width < 480) {
        setCoverError("Choose an image at least 480 pixels wide.");
      } else {
        setOriginalCoverFile(file);
        setPendingCoverFile(file);
      }
    } catch {
      if (mounted.current && request === coverRequest.current)
        setCoverError(
          "This image could not be read. Please choose another file.",
        );
    } finally {
      URL.revokeObjectURL(url);
      if (mounted.current && request === coverRequest.current)
        setCoverBusy(false);
    }
  }

  function next(event: FormEvent) {
    event.preventDefault();
    setAttempt((value) => value + 1);
    if (coverBusy || coverError || Object.keys(eventErrors(draft)).length)
      return;
    setReview(true);
  }

  if (review)
    return (
      <main className="screen fc-screen">
        <CreationHeader title="Review event" onBack={() => setReview(false)} />
        <div className="fc-event-review">
          {draft.cover && <EventCoverBanner file={draft.cover} height={190} />}
          <p className="eyebrow">
            {draft.type} · {draft.format}
          </p>
          <h2>{draft.name}</h2>
          <dl className="fc-event-summary">
            <div>
              <dt>Timezone</dt>
              <dd>{draft.timezone}</dd>
            </div>
            <div>
              <dt>Starts</dt>
              <dd>
                {draft.startDate} · {draft.startTime}
              </dd>
            </div>
            {draft.hasEnd && (
              <div>
                <dt>Ends</dt>
                <dd>
                  {draft.endDate} · {draft.endTime}
                </dd>
              </div>
            )}
          </dl>
          {draft.description && (
            <p className="fc-review-description">{draft.description}</p>
          )}
          {Object.keys(errors).length > 0 && (
            <InlineMessage tone="error">
              The event dates are no longer valid. Go back to update them.
            </InlineMessage>
          )}
          <Button
            className="set-button--block"
            disabled={Boolean(Object.keys(errors).length)}
            onClick={() => {
              if (Object.keys(eventErrors(draft)).length) {
                setReview(false);
                setAttempt((value) => value + 1);
                return;
              }
              onPreview({
                id: crypto.randomUUID(),
                kind: "event",
                text: draft.name,
                files: [],
                audience: "MSGI alumni",
                comments: "Anyone",
                collaborators: [],
                partnership: false,
                scheduledAt: "",
                event: { ...draft },
              });
              setOriginalCoverFile(null);
              setDraft(emptyEvent());
            }}
          >
            Confirm &amp; Publish Event
          </Button>
          <Button
            variant="ghost"
            className="set-button--block"
            onClick={() => setReview(false)}
          >
            Edit event
          </Button>
        </div>
      </main>
    );

  return (
    <main className="screen fc-screen fc-event-screen">
      <form ref={form} onSubmit={next} noValidate>
        <CreationHeader
          title="Create an event"
          onBack={onClose}
          action={
            <Button type="submit" className="fc-publish" disabled={coverBusy}>
              Next
            </Button>
          }
        />
        <div className="fc-cover">
          {draft.cover ? (
            <div
              style={{
                width: "100%",
                display: "flex",
                flexDirection: "column",
                gap: "8px",
              }}
            >
              <EventCoverBanner file={draft.cover} height={176} />
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: "8px",
                  flexWrap: "wrap",
                }}
              >
                <small style={{ color: "var(--muted)", fontSize: "12px" }}>
                  Header banner ready
                </small>
                <div
                  style={{ display: "flex", gap: "6px", alignItems: "center" }}
                >
                  <Button
                    variant="ghost"
                    className="set-button--compact"
                    onClick={() =>
                      setPendingCoverFile(originalCoverFile ?? draft.cover)
                    }
                  >
                    Adjust
                  </Button>
                  <label
                    htmlFor="fc-event-cover-input"
                    style={{
                      padding: "6px 10px",
                      fontSize: "13px",
                      fontWeight: 600,
                      cursor: "pointer",
                    }}
                  >
                    Change
                  </label>
                  <Button
                    variant="ghost"
                    className="set-button--compact"
                    onClick={() => {
                      set("cover", null);
                      setOriginalCoverFile(null);
                      setCoverError("");
                    }}
                  >
                    Remove
                  </Button>
                </div>
              </div>
            </div>
          ) : (
            <label
              htmlFor="fc-event-cover-input"
              className="fc-cover-upload"
              style={{
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                gap: "6px",
                width: "100%",
                padding: "24px 16px",
                cursor: coverBusy ? "wait" : "pointer",
                textAlign: "center",
              }}
            >
              <Icon name="image" size={27} />
              <b>
                {coverBusy ? "Reading image…" : "Upload event header image"}
              </b>
              <small>Minimum width 480 pixels · Adjust &amp; zoom next</small>
            </label>
          )}
          <input
            id="fc-event-cover-input"
            type="file"
            style={{ display: "none" }}
            accept="image/*"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void addCover(file);
              event.target.value = "";
            }}
          />
        </div>
        <div className="fc-event-fields">
          {coverError && (
            <InlineMessage tone="error">{coverError}</InlineMessage>
          )}
          <fieldset className="fc-event-type">
            <legend>Event type</legend>
            {(["Online", "In person"] as const).map((type) => (
              <label key={type}>
                <input
                  type="radio"
                  name="event-type"
                  value={type}
                  checked={draft.type === type}
                  onChange={() => setDraft({ ...draft, type, format: "" })}
                />
                {type}
              </label>
            ))}
          </fieldset>
          <SelectField
            id="fc-event-format"
            label="Event format"
            required
            value={draft.format}
            onChange={(event) => set("format", event.target.value)}
            error={show("format")}
          >
            <option value="" disabled>
              Select a format
            </option>
            {eventFormats[draft.type].map((format) => (
              <option key={format}>{format}</option>
            ))}
          </SelectField>
          <TextField
            id="fc-event-name"
            label="Event name"
            required
            maxLength={75}
            value={draft.name}
            hint={`${draft.name.length}/75`}
            onChange={(event) => set("name", event.target.value)}
            error={show("name")}
          />
          <SelectField
            id="fc-event-timezone"
            label="Timezone"
            required
            value={draft.timezone}
            onChange={(event) => set("timezone", event.target.value)}
            error={show("timezone")}
          >
            {timezones.map((zone) => (
              <option key={zone} value={zone}>
                {zone.replace(/_/g, " ")}
              </option>
            ))}
          </SelectField>
          <div className="fc-date-row">
            <TextField
              id="fc-event-start-date"
              label="Start date"
              type="date"
              required
              value={draft.startDate}
              onChange={(event) => set("startDate", event.target.value)}
              error={show("startDate")}
            />
            <TextField
              id="fc-event-start-time"
              label="Start time"
              type="time"
              required
              value={draft.startTime}
              onChange={(event) => set("startTime", event.target.value)}
              error={show("startTime")}
            />
          </div>
          <label className="fc-check">
            <input
              type="checkbox"
              checked={draft.hasEnd}
              onChange={(event) => set("hasEnd", event.target.checked)}
            />
            Add end date and time
          </label>
          {draft.hasEnd && (
            <div className="fc-date-row">
              <TextField
                id="fc-event-end-date"
                label="End date"
                type="date"
                required
                value={draft.endDate}
                onChange={(event) => set("endDate", event.target.value)}
                error={show("endDate")}
              />
              <TextField
                id="fc-event-end-time"
                label="End time"
                type="time"
                required
                value={draft.endTime}
                onChange={(event) => set("endTime", event.target.value)}
                error={show("endTime")}
              />
            </div>
          )}
          <TextAreaField
            id="fc-event-description"
            label="Description"
            value={draft.description}
            rows={5}
            placeholder="Tell attendees what to expect"
            onChange={(event) => set("description", event.target.value)}
          />
        </div>
      </form>

      {pendingCoverFile && (
        <ImageAdjusterModal
          file={pendingCoverFile}
          title="Adjust Event Header"
          subtitle="Align & zoom your 16:9 event banner"
          aspectOptions={EVENT_BANNER_ASPECT_OPTIONS}
          outputMaxWidth={1280}
          onCancel={() => setPendingCoverFile(null)}
          onConfirm={(adjusted) => {
            set("cover", adjusted);
            setPendingCoverFile(null);
          }}
        />
      )}
    </main>
  );
}
