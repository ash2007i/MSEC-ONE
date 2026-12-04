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
  ctcRanges,
  defaultCompanyOptions,
  experienceRanges,
  opportunityErrors,
  opportunityTypes,
  type OpportunityDraft,
  type OpportunityType,
} from "./model";
import {
  EVENT_BANNER_ASPECT_OPTIONS,
  ImageAdjusterModal,
} from "../../ui/ImageAdjusterModal";

function OpportunityBanner({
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

function LaptopSvg() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <rect x="3" y="4" width="18" height="12" rx="2" />
      <line x1="2" y1="20" x2="22" y2="20" />
    </svg>
  );
}

function CircleSvg() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      aria-hidden
    >
      <circle cx="12" cy="12" r="9" />
    </svg>
  );
}

const pillGroupStyle = {
  display: "flex",
  flexWrap: "wrap",
  gap: "10px",
  marginBottom: "18px",
} as const;

function pillStyle(active: boolean) {
  return {
    display: "inline-flex",
    alignItems: "center",
    gap: "8px",
    padding: "9px 18px",
    borderRadius: "999px",
    border: active
      ? "1.5px solid rgba(147, 197, 253, 0.9)"
      : "1px solid rgba(148, 163, 184, 0.35)",
    background: active
      ? "linear-gradient(135deg, rgba(37, 99, 235, 0.45), rgba(14, 116, 144, 0.45))"
      : "rgba(255, 255, 255, 0.06)",
    color: "inherit",
    fontSize: "0.86rem",
    fontWeight: 600,
    cursor: "pointer",
  } as const;
}

export function OpportunityComposer({
  draft,
  setDraft,
  companyOptions = [],
  onClose,
  onPublish,
}: {
  draft: OpportunityDraft;
  setDraft: (draft: OpportunityDraft) => void;
  companyOptions?: string[];
  onClose: () => void;
  onPublish: (draft: OpportunityDraft) => void;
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

  const isJob = draft.opportunityType === "Job";
  const isStipendRole =
    draft.opportunityType === "Internship" ||
    draft.opportunityType === "Fellowship";

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (attempt) {
      form.current
        ?.querySelector<HTMLElement>('[aria-invalid="true"]')
        ?.focus();
    }
  }, [attempt]);

  const companies = useMemo(() => {
    const merged = new Set<string>([
      ...companyOptions.map((c) => c.trim()).filter(Boolean),
      ...defaultCompanyOptions,
    ]);
    return Array.from(merged).sort((a, b) => a.localeCompare(b));
  }, [companyOptions]);

  const sanitizedDraft: OpportunityDraft = {
    ...draft,
    ctcRange: isJob ? draft.ctcRange : "",
    compensation: isJob ? "Paid" : draft.compensation,
    stipendAmount:
      isStipendRole && draft.compensation === "Paid" ? draft.stipendAmount : "",
  };

  const errors = opportunityErrors(sanitizedDraft);
  const show = (key: keyof OpportunityDraft) =>
    attempt ? errors[key] : undefined;
  const set = <K extends keyof OpportunityDraft>(
    key: K,
    value: OpportunityDraft[K],
  ) => setDraft({ ...latestDraft.current, [key]: value });

  const handleTypeChange = (nextType: OpportunityType) => {
    const nextIsJob = nextType === "Job";
    setDraft({
      ...latestDraft.current,
      opportunityType: nextType,
      ctcRange: nextIsJob ? latestDraft.current.ctcRange : "",
      compensation: nextIsJob ? "Paid" : latestDraft.current.compensation,
      stipendAmount: nextIsJob ? "" : latestDraft.current.stipendAmount,
    });
  };

  const handleCompensationChange = (nextComp: "Paid" | "Unpaid") => {
    setDraft({
      ...latestDraft.current,
      compensation: nextComp,
      stipendAmount:
        nextComp === "Paid" ? latestDraft.current.stipendAmount : "",
    });
  };

  const resolvedCompany =
    draft.company === "__other__"
      ? draft.customCompany.trim()
      : draft.company.trim();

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
      if (mounted.current && request === coverRequest.current) {
        setCoverError(
          "This image could not be read. Please choose another file.",
        );
      }
    } finally {
      URL.revokeObjectURL(url);
      if (mounted.current && request === coverRequest.current) {
        setCoverBusy(false);
      }
    }
  }

  function handleNext(event: FormEvent) {
    event.preventDefault();
    setAttempt((v) => v + 1);
    if (
      coverBusy ||
      coverError ||
      Object.keys(opportunityErrors(sanitizedDraft)).length
    ) {
      return;
    }
    setReview(true);
  }

  if (review) {
    return (
      <main className="screen fc-screen">
        <CreationHeader
          title="Review opportunity"
          onBack={() => setReview(false)}
        />
        <div
          className="fc-event-review"
          style={{ display: "flex", flexDirection: "column", gap: "14px" }}
        >
          {draft.cover && <OpportunityBanner file={draft.cover} height={190} />}
          <p className="eyebrow">
            {draft.opportunityType.toUpperCase()} ·{" "}
            {draft.workMode.toUpperCase()}
            {isStipendRole ? ` · ${draft.compensation.toUpperCase()}` : ""}
          </p>
          <h2 style={{ margin: 0 }}>{draft.title.trim()}</h2>
          <dl className="fc-event-summary">
            <div>
              <dt>Company / Organization</dt>
              <dd>{resolvedCompany}</dd>
            </div>
            {isJob && draft.ctcRange && (
              <div>
                <dt>CTC (per annum)</dt>
                <dd>{draft.ctcRange}</dd>
              </div>
            )}
            {isStipendRole && (
              <div>
                <dt>Compensation</dt>
                <dd>{draft.compensation}</dd>
              </div>
            )}
            {isStipendRole &&
              draft.compensation === "Paid" &&
              draft.stipendAmount.trim() && (
                <div>
                  <dt>Stipend (per month)</dt>
                  <dd>₹{draft.stipendAmount.replace(/^₹\s*/, "").trim()}</dd>
                </div>
              )}
            {draft.workMode === "On-site" && draft.location.trim() && (
              <div>
                <dt>Location</dt>
                <dd>{draft.location.trim()}</dd>
              </div>
            )}
            {draft.experienceRequired && (
              <div>
                <dt>Experience required</dt>
                <dd>{draft.experienceRequired}</dd>
              </div>
            )}
            {draft.expectedSkills.trim() && (
              <div>
                <dt>Expected skills</dt>
                <dd>{draft.expectedSkills.trim()}</dd>
              </div>
            )}
            {draft.hasEnd && (
              <div>
                <dt>Application deadline</dt>
                <dd>
                  {draft.endDate} · {draft.endTime}
                </dd>
              </div>
            )}
          </dl>
          <p
            className="fc-review-description"
            style={{ whiteSpace: "pre-wrap" }}
          >
            {draft.description.trim()}
          </p>
          <Button
            className="set-button--block"
            onClick={() => onPublish(sanitizedDraft)}
          >
            Confirm &amp; Publish Opportunity
          </Button>
          <Button
            variant="ghost"
            className="set-button--block"
            onClick={() => setReview(false)}
          >
            Edit opportunity
          </Button>
        </div>
      </main>
    );
  }

  return (
    <main className="screen fc-screen fc-event-screen">
      <form ref={form} onSubmit={handleNext} noValidate>
        <CreationHeader
          title="Create an opportunity"
          onBack={onClose}
          action={
            <Button type="submit" className="fc-publish" disabled={coverBusy}>
              Next
            </Button>
          }
        />

        {/* 16:9 Header Image Uploader */}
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
              <OpportunityBanner file={draft.cover} height={176} />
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
                    htmlFor="fc-opp-cover-input"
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
              htmlFor="fc-opp-cover-input"
              className="fc-cover-upload"
              style={{
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                gap: "6px",
                width: "100%",
                padding: "26px 16px",
                cursor: coverBusy ? "wait" : "pointer",
                textAlign: "center",
              }}
            >
              <Icon name="image" size={28} />
              <b>{coverBusy ? "Reading image…" : "Upload header image"}</b>
              <small>Minimum width 480 pixels, 16:9 recommended</small>
            </label>
          )}
          <input
            id="fc-opp-cover-input"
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

          {/* Opportunity Type Radios */}
          <fieldset className="fc-event-type">
            <legend>Opportunity type</legend>
            {opportunityTypes.map((type) => (
              <label key={type}>
                <input
                  type="radio"
                  name="opportunity-type"
                  value={type}
                  checked={draft.opportunityType === type}
                  onChange={() => handleTypeChange(type)}
                />
                {type}
              </label>
            ))}
          </fieldset>

          {/* Role Title */}
          <TextField
            id="fc-opp-title"
            label={`${draft.opportunityType} title`}
            required
            maxLength={90}
            placeholder={
              draft.opportunityType === "Job"
                ? "e.g. Software Engineer"
                : draft.opportunityType === "Internship"
                  ? "e.g. Cybersecurity Intern"
                  : "e.g. AI Research Fellow"
            }
            value={draft.title}
            onChange={(e) => set("title", e.target.value)}
            error={show("title")}
          />

          {/* CTC (per annum) — Jobs only */}
          {isJob && (
            <SelectField
              id="fc-opp-ctc"
              label="CTC (per annum)"
              optional
              value={draft.ctcRange}
              onChange={(e) => set("ctcRange", e.target.value)}
            >
              <option value="">Select CTC range</option>
              {ctcRanges.map((range) => (
                <option key={range} value={range}>
                  {range}
                </option>
              ))}
            </SelectField>
          )}

          {/* Work mode toggle pills */}
          <div>
            <p className="set-field-label">Work mode</p>
            <div
              style={pillGroupStyle}
              role="radiogroup"
              aria-label="Work mode"
            >
              <button
                type="button"
                role="radio"
                aria-checked={draft.workMode === "Virtual"}
                style={pillStyle(draft.workMode === "Virtual")}
                onClick={() => set("workMode", "Virtual")}
              >
                <LaptopSvg />
                Virtual
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={draft.workMode === "On-site"}
                style={pillStyle(draft.workMode === "On-site")}
                onClick={() => set("workMode", "On-site")}
              >
                <Icon name="pin" size={15} />
                On-site
              </button>
            </div>
          </div>

          {draft.workMode === "On-site" && (
            <TextField
              id="fc-opp-location"
              label="Location"
              optional
              placeholder="e.g. Chennai, Bengaluru"
              value={draft.location}
              onChange={(e) => set("location", e.target.value)}
            />
          )}

          {/* Compensation toggle pills — Internships & Fellowships only */}
          {isStipendRole && (
            <div>
              <p className="set-field-label">Compensation</p>
              <div
                style={pillGroupStyle}
                role="radiogroup"
                aria-label="Compensation"
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={draft.compensation === "Paid"}
                  style={pillStyle(draft.compensation === "Paid")}
                  onClick={() => handleCompensationChange("Paid")}
                >
                  <span style={{ fontWeight: 700 }}>₹</span>
                  Paid
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={draft.compensation === "Unpaid"}
                  style={pillStyle(draft.compensation === "Unpaid")}
                  onClick={() => handleCompensationChange("Unpaid")}
                >
                  <CircleSvg />
                  Unpaid
                </button>
              </div>
            </div>
          )}

          {/* Stipend amount (per month) — Paid Internships & Fellowships only */}
          {isStipendRole && draft.compensation === "Paid" && (
            <TextField
              id="fc-opp-stipend"
              label="Stipend amount (per month)"
              optional
              inputMode="numeric"
              placeholder="Enter stipend amount"
              value={draft.stipendAmount}
              onChange={(e) => set("stipendAmount", e.target.value)}
              error={show("stipendAmount")}
            />
          )}

          {/* Company / Organization */}
          <SelectField
            id="fc-opp-company"
            label="Company / Organization"
            required
            value={draft.company}
            onChange={(e) => set("company", e.target.value)}
            error={show("company")}
          >
            <option value="" disabled>
              Select company
            </option>
            {companies.map((company) => (
              <option key={company} value={company}>
                {company}
              </option>
            ))}
            <option value="__other__">Other (enter company name)</option>
          </SelectField>

          {draft.company === "__other__" && (
            <TextField
              id="fc-opp-custom-company"
              label="Enter company / organization name"
              required
              placeholder="e.g. Acme Corp"
              value={draft.customCompany}
              onChange={(e) => set("customCompany", e.target.value)}
              error={show("customCompany")}
            />
          )}

          {/* Description */}
          <TextAreaField
            id="fc-opp-description"
            label={`${draft.opportunityType} description`}
            required
            rows={4}
            placeholder="Tell us more about the opportunity..."
            value={draft.description}
            onChange={(e) => set("description", e.target.value)}
            error={show("description")}
          />

          {/* Expected skills */}
          <TextField
            id="fc-opp-skills"
            label="Expected skills"
            optional
            placeholder="e.g. Python, Machine Learning, Communication"
            value={draft.expectedSkills}
            onChange={(e) => set("expectedSkills", e.target.value)}
          />

          {/* Experience required */}
          <SelectField
            id="fc-opp-experience"
            label="Experience required"
            optional
            value={draft.experienceRequired}
            onChange={(e) => set("experienceRequired", e.target.value)}
          >
            <option value="">Select experience range</option>
            {experienceRanges.map((exp) => (
              <option key={exp} value={exp}>
                {exp}
              </option>
            ))}
          </SelectField>

          {/* Add end date and time */}
          <label className="fc-check">
            <input
              type="checkbox"
              checked={draft.hasEnd}
              onChange={(e) => set("hasEnd", e.target.checked)}
            />
            Add end date and time
          </label>
          {draft.hasEnd && (
            <div className="fc-date-row">
              <TextField
                id="fc-opp-end-date"
                label="End date"
                type="date"
                required
                value={draft.endDate}
                onChange={(e) => set("endDate", e.target.value)}
                error={show("endDate")}
              />
              <TextField
                id="fc-opp-end-time"
                label="End time"
                type="time"
                required
                value={draft.endTime}
                onChange={(e) => set("endTime", e.target.value)}
                error={show("endTime")}
              />
            </div>
          )}
        </div>
      </form>

      {pendingCoverFile && (
        <ImageAdjusterModal
          file={pendingCoverFile}
          title="Adjust Header Image"
          subtitle="Align & zoom your 16:9 opportunity banner"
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
