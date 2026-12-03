import { useEffect, useRef, useState, type ReactNode } from "react";

export function AutoSlider<T>({
  items,
  renderItem,
  getKey,
  intervalMs = 4500,
  ariaLabel = "Featured slider",
  dotsPadding = false,
}: {
  items: T[];
  renderItem: (item: T, index: number) => ReactNode;
  getKey: (item: T, index: number) => string;
  intervalMs?: number;
  ariaLabel?: string;
  dotsPadding?: boolean;
}) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const touchStartX = useRef<number | null>(null);
  const resumeTimer = useRef<number | null>(null);

  useEffect(() => {
    if (index >= items.length) setIndex(0);
  }, [items.length, index]);

  useEffect(() => {
    if (items.length <= 1 || paused) return;
    const id = window.setInterval(() => {
      setIndex((curr) => (curr + 1) % items.length);
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [items.length, intervalMs, paused]);

  useEffect(() => {
    return () => {
      if (resumeTimer.current !== null) window.clearTimeout(resumeTimer.current);
    };
  }, []);

  if (items.length === 0) return null;

  const pauseBriefly = () => {
    setPaused(true);
    if (resumeTimer.current !== null) window.clearTimeout(resumeTimer.current);
    resumeTimer.current = window.setTimeout(() => setPaused(false), 6000);
  };

  return (
    <div
      className="auto-slider"
      aria-roledescription="carousel"
      aria-label={ariaLabel}
      onTouchStart={(e) => {
        touchStartX.current = e.touches[0]?.clientX ?? null;
        setPaused(true);
      }}
      onTouchEnd={(e) => {
        const start = touchStartX.current;
        touchStartX.current = null;
        if (start !== null && items.length > 1) {
          const dx = (e.changedTouches[0]?.clientX ?? start) - start;
          if (dx < -38) {
            setIndex((curr) => (curr + 1) % items.length);
          } else if (dx > 38) {
            setIndex((curr) => (curr - 1 + items.length) % items.length);
          }
        }
        pauseBriefly();
      }}
    >
      <div className="auto-slider__viewport">
        <div
          className="auto-slider__track"
          style={{ transform: `translate3d(-${index * 100}%, 0, 0)` }}
        >
          {items.map((item, idx) => (
            <div className="auto-slider__slide" key={getKey(item, idx)}>
              {renderItem(item, idx)}
            </div>
          ))}
        </div>
      </div>

      {items.length > 1 && (
        <div
          className={`auto-slider__dots ${dotsPadding ? "auto-slider__dots--padded" : ""}`}
          role="tablist"
        >
          {items.map((item, idx) => (
            <button
              key={`dot-${getKey(item, idx)}`}
              type="button"
              role="tab"
              aria-selected={index === idx}
              aria-label={`Slide ${idx + 1} of ${items.length}`}
              className={index === idx ? "is-active" : ""}
              onClick={() => {
                setIndex(idx);
                pauseBriefly();
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}