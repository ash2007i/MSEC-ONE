import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { Icon } from "./chrome";

export type AspectOption = {
  label: string;
  value: number;
};

export const POST_ASPECT_OPTIONS: AspectOption[] = [
  { label: "1:1", value: 1 },
  { label: "4:5", value: 4 / 5 },
  { label: "16:9", value: 16 / 9 },
];

export const EVENT_BANNER_ASPECT_OPTIONS: AspectOption[] = [
  { label: "16:9 Banner", value: 16 / 9 },
];

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function ImageAdjusterModal({
  file,
  title = "Adjust Photo",
  subtitle,
  aspectOptions = POST_ASPECT_OPTIONS,
  outputMaxWidth = 1440,
  onCancel,
  onConfirm,
}: {
  file: File;
  title?: string;
  subtitle?: string;
  aspectOptions?: AspectOption[];
  outputMaxWidth?: number;
  onCancel: () => void;
  onConfirm: (adjustedFile: File) => void;
}) {
  const [selectedAspect, setSelectedAspect] = useState<number>(
    aspectOptions[0]?.value ?? 1,
  );
  const [imageUrl, setImageUrl] = useState("");
  const [naturalSize, setNaturalSize] = useState<{
    width: number;
    height: number;
  } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [processing, setProcessing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [viewportWidth, setViewportWidth] = useState(() =>
    typeof window === "undefined" ? 360 : window.innerWidth,
  );
  const [viewportHeight, setViewportHeight] = useState(() =>
    typeof window === "undefined" ? 720 : window.innerHeight,
  );

  const imgRef = useRef<HTMLImageElement | null>(null);
  const pointersRef = useRef(new Map<number, { x: number; y: number }>());
  const dragStartRef = useRef<{
    x: number;
    y: number;
    offsetX: number;
    offsetY: number;
  } | null>(null);
  const pinchStartRef = useRef<{
    distance: number;
    zoom: number;
  } | null>(null);

  useEffect(() => {
    setSelectedAspect(aspectOptions[0]?.value ?? 1);
    setZoom(1);
    setOffset({ x: 0, y: 0 });
    setLoadError(null);
    setNaturalSize(null);

    const url = URL.createObjectURL(file);
    setImageUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file, aspectOptions]);

  useEffect(() => {
    const onResize = () => {
      setViewportWidth(window.innerWidth);
      setViewportHeight(window.innerHeight);
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const frameSize = useMemo(() => {
    const maxW = Math.min(viewportWidth - 32, 380);
    const maxH = Math.min(viewportHeight * 0.48, 380);
    let width = maxW;
    let height = width / selectedAspect;
    if (height > maxH) {
      height = maxH;
      width = height * selectedAspect;
    }
    return {
      width: Math.max(180, Math.round(width)),
      height: Math.max(120, Math.round(height)),
    };
  }, [viewportWidth, viewportHeight, selectedAspect]);

  const baseScale = useMemo(() => {
    if (!naturalSize) return 1;
    return Math.max(
      frameSize.width / naturalSize.width,
      frameSize.height / naturalSize.height,
    );
  }, [naturalSize, frameSize]);

  const clampOffset = useCallback(
    (nextX: number, nextY: number, nextZoom: number) => {
      if (!naturalSize) return { x: 0, y: 0 };
      const dispW = naturalSize.width * baseScale * nextZoom;
      const dispH = naturalSize.height * baseScale * nextZoom;
      const maxX = Math.max(0, (dispW - frameSize.width) / 2);
      const maxY = Math.max(0, (dispH - frameSize.height) / 2);
      return {
        x: clamp(nextX, -maxX, maxX),
        y: clamp(nextY, -maxY, maxY),
      };
    },
    [naturalSize, baseScale, frameSize],
  );

  useEffect(() => {
    setOffset((curr) => clampOffset(curr.x, curr.y, zoom));
  }, [zoom, frameSize, clampOffset]);

  const applyZoom = (nextZoom: number) => {
    const clampedZoom = clamp(nextZoom, 1, 3);
    setZoom(clampedZoom);
    setOffset((curr) => clampOffset(curr.x, curr.y, clampedZoom));
  };

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!naturalSize) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 1) {
      dragStartRef.current = {
        x: e.clientX,
        y: e.clientY,
        offsetX: offset.x,
        offsetY: offset.y,
      };
      pinchStartRef.current = null;
    } else if (pointersRef.current.size === 2) {
      const [p1, p2] = Array.from(pointersRef.current.values());
      const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      pinchStartRef.current = { distance: Math.max(1, dist), zoom };
      dragStartRef.current = null;
    }
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!pointersRef.current.has(e.pointerId)) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 2 && pinchStartRef.current) {
      const [p1, p2] = Array.from(pointersRef.current.values());
      const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      const ratio = dist / pinchStartRef.current.distance;
      applyZoom(pinchStartRef.current.zoom * ratio);
    } else if (pointersRef.current.size === 1 && dragStartRef.current) {
      const dx = e.clientX - dragStartRef.current.x;
      const dy = e.clientY - dragStartRef.current.y;
      setOffset(
        clampOffset(
          dragStartRef.current.offsetX + dx,
          dragStartRef.current.offsetY + dy,
          zoom,
        ),
      );
    }
  };

  const handlePointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) {
      pinchStartRef.current = null;
    }
    if (pointersRef.current.size === 1) {
      const [remaining] = Array.from(pointersRef.current.values());
      dragStartRef.current = {
        x: remaining.x,
        y: remaining.y,
        offsetX: offset.x,
        offsetY: offset.y,
      };
    } else if (pointersRef.current.size === 0) {
      dragStartRef.current = null;
    }
  };

  const handleConfirm = async () => {
    if (!imgRef.current || !naturalSize || processing) return;
    setProcessing(true);
    try {
      const totalScale = baseScale * zoom;
      const dispW = naturalSize.width * totalScale;
      const dispH = naturalSize.height * totalScale;
      const imgLeft = (frameSize.width - dispW) / 2 + offset.x;
      const imgTop = (frameSize.height - dispH) / 2 + offset.y;

      const sx = clamp(-imgLeft / totalScale, 0, naturalSize.width);
      const sy = clamp(-imgTop / totalScale, 0, naturalSize.height);
      const sw = clamp(frameSize.width / totalScale, 1, naturalSize.width - sx);
      const sh = clamp(
        frameSize.height / totalScale,
        1,
        naturalSize.height - sy,
      );

      const targetWidth = Math.min(
        outputMaxWidth,
        Math.max(720, Math.round(sw)),
      );
      const targetHeight = Math.max(
        320,
        Math.round(targetWidth / selectedAspect),
      );

      const canvas = document.createElement("canvas");
      canvas.width = targetWidth;
      canvas.height = targetHeight;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        onConfirm(file);
        return;
      }

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(
        imgRef.current,
        sx,
        sy,
        sw,
        sh,
        0,
        0,
        targetWidth,
        targetHeight,
      );

      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", 0.9),
      );
      if (!blob) {
        onConfirm(file);
        return;
      }

      const baseName = file.name.replace(/\.[^.]+$/, "") || "photo";
      const adjustedFile = new File([blob], `${baseName}.jpg`, {
        type: "image/jpeg",
        lastModified: Date.now(),
      });
      onConfirm(adjustedFile);
    } finally {
      setProcessing(false);
    }
  };

  const displayWidth = naturalSize ? naturalSize.width * baseScale * zoom : 0;
  const displayHeight = naturalSize ? naturalSize.height * baseScale * zoom : 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 95,
        background: "linear-gradient(160deg, #07162f, #0b1f45 60%, #142e59)",
        color: "#ffffff",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
      }}
    >
      {/* Header */}
      <header
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "12px",
          padding: "16px 16px 12px",
          borderBottom: "1px solid rgba(216, 188, 131, 0.22)",
        }}
      >
        <button
          type="button"
          onClick={onCancel}
          disabled={processing}
          aria-label="Cancel photo adjustment"
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "6px",
            padding: "8px 12px",
            borderRadius: "12px",
            border: "1px solid rgba(255, 255, 255, 0.2)",
            background: "rgba(255, 255, 255, 0.08)",
            color: "#ffffff",
            fontSize: "0.86rem",
            fontWeight: 600,
          }}
        >
          <Icon name="close" size={16} />
          Cancel
        </button>

        <div style={{ textAlign: "center", minWidth: 0 }}>
          <strong style={{ display: "block", fontSize: "1rem" }}>
            {title}
          </strong>
          {subtitle && (
            <small style={{ color: "#d8bc83", fontSize: "0.74rem" }}>
              {subtitle}
            </small>
          )}
        </div>

        <button
          type="button"
          disabled={!naturalSize || processing}
          onClick={() => void handleConfirm()}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "6px",
            padding: "8px 14px",
            borderRadius: "12px",
            border: 0,
            background: "#d8bc83",
            color: "#07162f",
            fontSize: "0.86rem",
            fontWeight: 700,
            opacity: !naturalSize || processing ? 0.6 : 1,
          }}
        >
          <Icon name="check" size={15} />
          {processing ? "Saving…" : "Confirm"}
        </button>
      </header>

      {/* Interactive Crop Frame */}
      <div
        style={{
          flex: 1,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          padding: "16px",
          gap: "12px",
          overflow: "hidden",
        }}
      >
        {loadError ? (
          <p style={{ color: "#fecaca", textAlign: "center" }}>{loadError}</p>
        ) : (
          <div
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            style={{
              position: "relative",
              width: `${frameSize.width}px`,
              height: `${frameSize.height}px`,
              borderRadius: "16px",
              overflow: "hidden",
              background: "#040d1e",
              border: "2px solid rgba(216, 188, 131, 0.85)",
              boxShadow: "0 16px 40px rgba(0, 0, 0, 0.45)",
              touchAction: "none",
              cursor: "grab",
              userSelect: "none",
              WebkitUserSelect: "none",
            }}
          >
            {imageUrl && (
              <img
                ref={imgRef}
                src={imageUrl}
                alt="Adjust preview"
                draggable={false}
                onLoad={(e) => {
                  const target = e.currentTarget;
                  setNaturalSize({
                    width: target.naturalWidth,
                    height: target.naturalHeight,
                  });
                }}
                onError={() =>
                  setLoadError("Could not read this image. Try another photo.")
                }
                style={
                  naturalSize
                    ? {
                        position: "absolute",
                        left: `${(frameSize.width - displayWidth) / 2 + offset.x}px`,
                        top: `${(frameSize.height - displayHeight) / 2 + offset.y}px`,
                        width: `${displayWidth}px`,
                        height: `${displayHeight}px`,
                        maxWidth: "none",
                        maxHeight: "none",
                        pointerEvents: "none",
                      }
                    : { opacity: 0 }
                }
              />
            )}

            {/* Alignment rule-of-thirds grid */}
            <div
              aria-hidden
              style={{
                position: "absolute",
                inset: 0,
                pointerEvents: "none",
                backgroundImage:
                  "linear-gradient(to right, transparent 33.3%, rgba(255,255,255,0.22) 33.3%, rgba(255,255,255,0.22) 33.8%, transparent 33.8%, transparent 66.6%, rgba(255,255,255,0.22) 66.6%, rgba(255,255,255,0.22) 67.1%, transparent 67.1%), linear-gradient(to bottom, transparent 33.3%, rgba(255,255,255,0.22) 33.3%, rgba(255,255,255,0.22) 33.8%, transparent 33.8%, transparent 66.6%, rgba(255,255,255,0.22) 66.6%, rgba(255,255,255,0.22) 67.1%, transparent 67.1%)",
              }}
            />
          </div>
        )}

        <small style={{ color: "rgba(255,255,255,0.72)", fontSize: "0.78rem" }}>
          Drag to align · Pinch or slide below to zoom
        </small>
      </div>

      {/* Bottom Controls */}
      <footer
        style={{
          padding: "14px 18px 20px",
          background: "rgba(7, 22, 47, 0.85)",
          borderTop: "1px solid rgba(216, 188, 131, 0.22)",
          display: "flex",
          flexDirection: "column",
          gap: "12px",
        }}
      >
        {aspectOptions.length > 1 && (
          <div
            style={{
              display: "flex",
              justifyContent: "center",
              gap: "8px",
              flexWrap: "wrap",
            }}
          >
            {aspectOptions.map((opt) => {
              const active = Math.abs(selectedAspect - opt.value) < 0.001;
              return (
                <button
                  key={opt.label}
                  type="button"
                  onClick={() => {
                    setSelectedAspect(opt.value);
                    setZoom(1);
                    setOffset({ x: 0, y: 0 });
                  }}
                  style={{
                    padding: "6px 14px",
                    borderRadius: "999px",
                    border: active
                      ? "1px solid #d8bc83"
                      : "1px solid rgba(255,255,255,0.2)",
                    background: active
                      ? "rgba(216, 188, 131, 0.24)"
                      : "transparent",
                    color: active ? "#d8bc83" : "#ffffff",
                    fontSize: "0.78rem",
                    fontWeight: 700,
                  }}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        )}

        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "10px",
          }}
        >
          <button
            type="button"
            aria-label="Zoom out"
            onClick={() => applyZoom(zoom - 0.15)}
            style={{
              width: "32px",
              height: "32px",
              borderRadius: "10px",
              border: "1px solid rgba(255,255,255,0.22)",
              background: "rgba(255,255,255,0.08)",
              color: "#ffffff",
              fontWeight: 700,
            }}
          >
            −
          </button>
          <input
            type="range"
            min="1"
            max="3"
            step="0.02"
            value={zoom}
            aria-label="Zoom level"
            onChange={(e) => applyZoom(Number(e.target.value))}
            style={{ flex: 1, accentColor: "#d8bc83" }}
          />
          <button
            type="button"
            aria-label="Zoom in"
            onClick={() => applyZoom(zoom + 0.15)}
            style={{
              width: "32px",
              height: "32px",
              borderRadius: "10px",
              border: "1px solid rgba(255,255,255,0.22)",
              background: "rgba(255,255,255,0.08)",
              color: "#ffffff",
              fontWeight: 700,
            }}
          >
            +
          </button>
          <button
            type="button"
            onClick={() => {
              setZoom(1);
              setOffset({ x: 0, y: 0 });
            }}
            style={{
              padding: "6px 10px",
              borderRadius: "10px",
              border: "1px solid rgba(255,255,255,0.22)",
              background: "transparent",
              color: "#d8bc83",
              fontSize: "0.76rem",
              fontWeight: 600,
            }}
          >
            Reset
          </button>
        </div>

        <button
          type="button"
          className="primary-button"
          disabled={!naturalSize || processing}
          onClick={() => void handleConfirm()}
          style={{
            background: "linear-gradient(125deg, #d8bc83, #c5a46d)",
            color: "#07162f",
            fontWeight: 700,
          }}
        >
          {processing ? "Applying adjustments…" : "Confirm Photo"}
        </button>
      </footer>
    </div>
  );
}
