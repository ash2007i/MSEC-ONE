import { useEffect, useRef } from "react";
import { Logo } from "./chrome";

const ENV = (
  import.meta as unknown as { env?: Record<string, string | undefined> }
).env;

const ANDROID_PACKAGE_ID =
  ENV?.VITE_ANDROID_PACKAGE_ID?.trim() || "com.msgi.one";
const APK_DOWNLOAD_URL =
  ENV?.VITE_APK_DOWNLOAD_URL?.trim() ||
  "https://github.com/roshan-jeffrin-r/MSEC_Alumini_Connect_Web/releases/latest/download/msgi-one.apk";

export function isAndroidBrowser(): boolean {
  if (typeof navigator === "undefined") return false;
  return /Android/i.test(navigator.userAgent);
}

export function buildAndroidIntentUrl(alumniParam: string): string {
  const safeParam = encodeURIComponent(alumniParam);
  const safeFallback = encodeURIComponent(APK_DOWNLOAD_URL);
  return `intent://profile?alumni=${safeParam}#Intent;scheme=msgione;package=${ANDROID_PACKAGE_ID};S.browser_fallback_url=${safeFallback};end`;
}

export function AppRedirectGate({
  alumniParam,
  onContinueWeb,
}: {
  alumniParam: string;
  onContinueWeb: () => void;
}) {
  const android = isAndroidBrowser();
  const intentUrl = buildAndroidIntentUrl(alumniParam);
  const attemptedRef = useRef(false);

  useEffect(() => {
    if (!android || attemptedRef.current) return;
    attemptedRef.current = true;

    // Attempt automatic handoff to MSGI One (falls back to APK download if not installed)
    const timer = window.setTimeout(() => {
      window.location.href = intentUrl;
    }, 300);

    return () => window.clearTimeout(timer);
  }, [android, intentUrl]);

  return (
    <div className="app-stage">
      <div
        className="phone-shell"
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          padding: "28px 22px",
          textAlign: "center",
          gap: "18px",
        }}
      >
        <Logo />
        <div
          className="glass-panel"
          style={{
            width: "100%",
            padding: "22px 18px",
            display: "flex",
            flexDirection: "column",
            gap: "12px",
          }}
        >
          <p className="eyebrow" style={{ margin: 0 }}>
            MSGI ONE ALUMNI PROFILE
          </p>
          <h2 style={{ margin: 0, fontSize: "1.25rem" }}>
            {android ? "Opening in MSGI One…" : "View this profile on MSGI One"}
          </h2>
          <p style={{ margin: 0, opacity: 0.8, fontSize: "0.9rem" }}>
            {android
              ? "If the app is installed, this profile opens automatically. Otherwise, download the MSGI One APK below."
              : "Install the Android APK on your phone or continue on the web."}
          </p>

          {android && (
            <a
              href={intentUrl}
              className="primary-button"
              style={{
                textDecoration: "none",
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              Open in MSGI One App
            </a>
          )}

          <a
            href={APK_DOWNLOAD_URL}
            className={android ? "save-link" : "primary-button"}
            style={{
              textDecoration: "none",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              padding: "12px 16px",
              borderRadius: "12px",
              border: android ? "1px solid rgba(216,188,131,0.4)" : "none",
            }}
          >
            Download MSGI One APK
          </a>

          <button
            type="button"
            onClick={onContinueWeb}
            style={{
              background: "transparent",
              border: 0,
              color: "inherit",
              opacity: 0.72,
              fontSize: "0.85rem",
              cursor: "pointer",
              marginTop: "4px",
            }}
          >
            Continue in browser instead
          </button>
        </div>
      </div>
    </div>
  );
}
