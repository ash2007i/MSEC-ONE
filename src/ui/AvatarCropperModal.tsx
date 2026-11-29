import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";

const CROP_SIZE = 260;
const OUTPUT_SIZE = 512;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function dataUrlToBlob(dataUrl: string): Blob {
  const [header, base64] = dataUrl.split(",");
  const mime = header.match(/:(.*?);/)?.[1] || "image/jpeg";
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

export function AvatarCropperModal({
  file,
  busy,
  onCancel,
  onConfirm,
}: {
  file: File;
  busy: boolean;
  onCancel: () => void;
  onConfirm: (croppedBlob: Blob) => Promise<void>;
}) {
  const [imageUrl, setImageUrl] = useState<string>("");
  const [naturalSize, setNaturalSize] = useState<{
    w: number;
    h: number;
  } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [localError, setLocalError] = useState<string | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);

  useEffect(() => {
    const url = URL.createObjectURL(file);
    setImageUrl(url);
    setNaturalSize(null);
    setZoom(1);
    setOffset({ x: 0, y: 0 });
    setLocalError(null);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [file]);

  const baseScale = naturalSize
    ? Math.max(CROP_SIZE / naturalSize.w, CROP_SIZE / naturalSize.h)
    : 1;
  const displayW = naturalSize ? naturalSize.w * baseScale * zoom : CROP_SIZE;
  const displayH = naturalSize ? naturalSize.h * baseScale * zoom : CROP_SIZE;
  const maxX = Math.max(0, (displayW - CROP_SIZE) / 2);
  const maxY = Math.max(0, (displayH - CROP_SIZE) / 2);
  const clampedX = clamp(offset.x, -maxX, maxX);
  const clampedY = clamp(offset.y, -maxY, maxY);

  const handleZoomChange = (nextZoom: number) => {
    const z = clamp(nextZoom, 1, 3);
    setZoom(z);
    if (naturalSize) {
      const nextW = naturalSize.w * baseScale * z;
      const nextH = naturalSize.h * baseScale * z;
      const nextMaxX = Math.max(0, (nextW - CROP_SIZE) / 2);
      const nextMaxY = Math.max(0, (nextH - CROP_SIZE) / 2);
      setOffset((prev) => ({
        x: clamp(prev.x, -nextMaxX, nextMaxX),
        y: clamp(prev.y, -nextMaxY, nextMaxY),
      }));
    }
  };

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (busy || !naturalSize) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: clampedX,
      originY: clampedY,
    };
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    setOffset({
      x: clamp(drag.originX + dx, -maxX, maxX),
      y: clamp(drag.originY + dy, -maxY, maxY),
    });
  };

  const handlePointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId === e.pointerId) {
      dragRef.current = null;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    }
  };

  const handleUploadClick = async () => {
    const img = imgRef.current;
    if (!img || !naturalSize || busy) return;
    setLocalError(null);

    try {
      const canvas = document.createElement("canvas");
      canvas.width = OUTPUT_SIZE;
      canvas.height = OUTPUT_SIZE;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas is unavailable on this device.");

      const imgLeft = (CROP_SIZE - displayW) / 2 + clampedX;
      const imgTop = (CROP_SIZE - displayH) / 2 + clampedY;
      const ratio = OUTPUT_SIZE / CROP_SIZE;

      ctx.fillStyle = "#0b1f45";
      ctx.fillRect(0, 0, OUTPUT_SIZE, OUTPUT_SIZE);
      ctx.drawImage(
        img,
        imgLeft * ratio,
        imgTop * ratio,
        displayW * ratio,
        displayH * ratio,
      );

      const blob = await new Promise<Blob>((resolve) => {
        if (typeof canvas.toBlob === "function") {
          canvas.toBlob(
            (out) => {
              if (out) resolve(out);
              else resolve(dataUrlToBlob(canvas.toDataURL("image/jpeg", 0.86)));
            },
            "image/jpeg",
            0.86,
          );
        } else {
          resolve(dataUrlToBlob(canvas.toDataURL("image/jpeg", 0.86)));
        }
      });

      await onConfirm(blob);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : typeof err === "object" && err !== null && "message" in err
            ? String((err as { message?: unknown }).message)
            : "Could not crop image.";
      setLocalError(msg);
    }
  };

  const imgLeft = (CROP_SIZE - displayW) / 2 + clampedX;
  const imgTop = (CROP_SIZE - displayH) / 2 + clampedY;

  return (
    <div
      className="avatar-cropper-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Adjust profile photo"
    >
      <div className="avatar-cropper-card">
        <div className="avatar-cropper-head">
          <div>
            <p className="eyebrow">PROFILE PHOTO</p>
            <h3>Drag to align &amp; zoom</h3>
          </div>
          <button
            type="button"
            className="avatar-cropper-close"
            disabled={busy}
            onClick={onCancel}
            aria-label="Cancel photo crop"
          >
            ✕
          </button>
        </div>

        <div
          className="avatar-cropper-stage"
          style={{ width: `${CROP_SIZE}px`, height: `${CROP_SIZE}px` }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
        >
          {imageUrl && (
            <img
              ref={imgRef}
              src={imageUrl}
              alt="Crop preview"
              draggable={false}
              onLoad={(e) => {
                const target = e.currentTarget;
                if (target.naturalWidth && target.naturalHeight) {
                  setNaturalSize({
                    w: target.naturalWidth,
                    h: target.naturalHeight,
                  });
                }
              }}
              onError={() =>
                setLocalError(
                  "Could not read this image format. Try a JPG or PNG.",
                )
              }
              style={{
                position: "absolute",
                left: `${imgLeft}px`,
                top: `${imgTop}px`,
                width: `${displayW}px`,
                height: `${displayH}px`,
                maxWidth: "none",
                userSelect: "none",
                pointerEvents: "none",
              }}
            />
          )}
          <div className="avatar-cropper-ring" aria-hidden="true" />
        </div>

        <div className="avatar-cropper-zoom">
          <button
            type="button"
            disabled={busy || zoom <= 1}
            onClick={() => handleZoomChange(zoom - 0.2)}
            aria-label="Zoom out"
          >
            −
          </button>
          <input
            type="range"
            min={1}
            max={3}
            step={0.02}
            value={zoom}
            disabled={busy || !naturalSize}
            onChange={(e) => handleZoomChange(Number(e.target.value))}
            aria-label="Zoom level"
          />
          <button
            type="button"
            disabled={busy || zoom >= 3}
            onClick={() => handleZoomChange(zoom + 0.2)}
            aria-label="Zoom in"
          >
            +
          </button>
        </div>

        {localError && (
          <p className="field-error" role="alert" style={{ margin: 0 }}>
            {localError}
          </p>
        )}

        <div className="avatar-cropper-actions">
          <button
            type="button"
            className="avatar-cropper-btn avatar-cropper-btn--ghost"
            disabled={busy}
            onClick={() => {
              setZoom(1);
              setOffset({ x: 0, y: 0 });
            }}
          >
            Reset
          </button>
          <button
            type="button"
            className="avatar-cropper-btn avatar-cropper-btn--primary"
            disabled={busy || !naturalSize}
            onClick={() => void handleUploadClick()}
          >
            {busy ? "Uploading…" : "Upload photo"}
          </button>
        </div>
      </div>
    </div>
  );
}
