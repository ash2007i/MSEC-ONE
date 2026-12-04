import { useState, type FormEvent } from "react";
import { Icon } from "../ui/chrome";
import { assignPassword } from "../backend/passwordStatus";

export function AssignPasswordModal({
  onComplete,
  onSkip,
}: {
  onComplete: () => void;
  onSkip: () => void;
}) {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (
      password.length < 8 ||
      !/[A-Za-z]/.test(password) ||
      !/\d/.test(password)
    ) {
      setError("Use at least 8 characters with a letter and a number.");
      return;
    }
    if (password !== confirm) {
      setError("Passwords do not match.");
      return;
    }

    setBusy(true);
    setError(null);
    try {
      await assignPassword(password);
      onComplete();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not assign password.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="sheet-backdrop">
      <section
        className="bottom-sheet"
        role="dialog"
        aria-modal="true"
        aria-label="Assign a password"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sheet-handle" />
        <div className="sheet-head">
          <div>
            <p className="eyebrow">ACCOUNT SECURITY</p>
            <h2>Assign a password</h2>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onSkip}
            aria-label="Skip for now"
          >
            <Icon name="close" />
          </button>
        </div>

        <p
          style={{
            margin: "0 0 18px",
            color: "var(--muted)",
            fontSize: "13px",
          }}
        >
          You signed in with Google. Set a password so you can also log in with
          your email anytime.
        </p>

        {error && (
          <div className="error-banner" role="alert">
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e)} noValidate>
          <label className="field">
            <span>New Password</span>
            <div className="input-wrap">
              <Icon name="lock" size={18} />
              <input
                type={showPass ? "text" : "password"}
                value={password}
                disabled={busy}
                autoComplete="new-password"
                placeholder="At least 8 chars, letter & number"
                onChange={(e) => setPassword(e.target.value)}
              />
              <button
                type="button"
                aria-label={showPass ? "Hide password" : "Show password"}
                onClick={() => setShowPass((v) => !v)}
              >
                <Icon name={showPass ? "eyeOff" : "eye"} size={18} />
              </button>
            </div>
          </label>

          <label className="field">
            <span>Confirm Password</span>
            <div className="input-wrap">
              <Icon name="lock" size={18} />
              <input
                type={showPass ? "text" : "password"}
                value={confirm}
                disabled={busy}
                autoComplete="new-password"
                placeholder="Re-enter your password"
                onChange={(e) => setConfirm(e.target.value)}
              />
            </div>
          </label>

          <button type="submit" className="primary-button" disabled={busy}>
            {busy ? "Saving password…" : "Assign Password"}
          </button>

          <button
            type="button"
            className="google-auth-button"
            disabled={busy}
            onClick={onSkip}
          >
            Skip for now
          </button>
        </form>
      </section>
    </div>
  );
}
