import { useState } from "react";
import { sendAuthCode, verifyAuthCode } from "../api";

export function LoginPage({ onSuccess }: { onSuccess: () => void }) {
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"email" | "code">("email");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hint, setHint] = useState<string | null>(null);

  async function handleSendCode(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await sendAuthCode(email);
      setHint(res.message);
      setStep("code");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send code");
    } finally {
      setLoading(false);
    }
  }

  async function handleVerify(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      await verifyAuthCode(email, code);
      onSuccess();
    } catch (err) {
      const e = err as { data?: { error?: string } };
      setError(
        e.data?.error === "invalid_code"
          ? "Invalid or expired code."
          : "Could not sign in.",
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="landing narrow">
      <h1>Sign in</h1>
      <p className="lead">
        Use your work email to access your webhook settings and payment history.
        Your dashboard is private to this account.
      </p>

      {step === "email" ? (
        <form className="login-form" onSubmit={(e) => void handleSendCode(e)}>
          <label>
            Email
            <input
              type="email"
              required
              placeholder="you@company.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          <p className="hint">
            Step 1 of 2 — we’ll show a code field here after you click below. In
            dev, the code is printed in your <strong>server terminal</strong>.
          </p>
          <button type="submit" className="primary full-width" disabled={loading}>
            {loading ? "Sending…" : "Send login code"}
          </button>
        </form>
      ) : (
        <form className="login-form" onSubmit={(e) => void handleVerify(e)}>
          <p className="hint code-step-email">
            Code sent to <strong>{email}</strong>
          </p>
          <label>
            6-digit code
            <input
              type="text"
              inputMode="numeric"
              pattern="[0-9]{6}"
              maxLength={6}
              required
              autoFocus
              placeholder="123456"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
            />
          </label>
          {hint ? <p className="hint">{hint}</p> : null}
          <button type="submit" className="primary full-width" disabled={loading}>
            {loading ? "Verifying…" : "Sign in"}
          </button>
          <button
            type="button"
            className="text-btn block"
            onClick={() => setStep("email")}
          >
            Use a different email
          </button>
        </form>
      )}

      {error ? <p className="error">{error}</p> : null}
    </main>
  );
}
