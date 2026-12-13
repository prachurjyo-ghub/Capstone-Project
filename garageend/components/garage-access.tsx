"use client";

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { FiArrowRight, FiBriefcase, FiEye, FiEyeOff, FiLock, FiTool, FiUser } from "react-icons/fi";
import { ThemeToggle } from "./theme-toggle";
import "../app/garage-login.css";
import { garageIdentity, loadWorkspace, login, type GarageRole } from "./workspace-state";

const destination = (role: GarageRole) => role === "OWNER" ? "/owner" : "/mechanic";
const errorText = (error: unknown) => error instanceof Error ? error.message : "Unable to reach the garage service.";

function AccessCard({ children }: { children: ReactNode }) {
  return <main className="access-page"><section className="panel access-card">
    <div className="access-header"><div className="workspace-brand"><span className="brand-mark"><FiTool aria-hidden="true" /></span><div><strong>Parts Arc</strong><span>Garage Workspace</span></div></div><ThemeToggle /></div>
    {children}
  </section></main>;
}

const roleOptions = [
  { value: "OWNER", label: "Garage Owner", icon: FiBriefcase },
  { value: "MECHANIC", label: "Mechanic", icon: FiTool },
] as const;

export function GarageLogin() {
  const router = useRouter();
  const [role, setRole] = useState<GarageRole>("OWNER");
  const [visiblePassword, setVisiblePassword] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      const identity = await login(String(fields.get("username")), String(fields.get("password")), role);
      router.replace(destination(identity.role));
    } catch (error) {
      setError(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="garage-login">
      <section className="garage-login-photo" aria-label="Parts Arc Garage Operations">
        <div className="garage-login-brand"><span><FiTool aria-hidden="true" /></span><strong>Parts Arc</strong></div>
        <div className="garage-login-caption">
          <p>Garage Operations</p>
          <span>Jobs, inspections and workshop records in one place.</span>
        </div>
      </section>
      <section className="garage-login-panel" aria-labelledby="garage-login-title">
        <div className="garage-login-toolbar"><ThemeToggle /></div>
        <div className="garage-login-inner">
          <h1 id="garage-login-title">Sign in to your workspace</h1>
          <form className="garage-login-form" onSubmit={submit}>
            <fieldset className="garage-login-roles">
              <legend>Sign in as</legend>
              {roleOptions.map(({ value, label, icon: Icon }) => <label key={value}>
                <input className="visually-hidden" type="radio" name="role" value={value} checked={role === value} disabled={busy}
                  onChange={() => { setRole(value); setVisiblePassword(false); setError(""); }} />
                <span className="garage-login-role"><Icon aria-hidden="true" />{label}</span>
              </label>)}
            </fieldset>
            <label className="garage-login-field">Email or username
              <span><FiUser aria-hidden="true" /><input key={role} name="username" autoComplete="username" autoCapitalize="none" spellCheck={false}
                placeholder="Enter your email or username" required maxLength={254} /></span>
            </label>
            <div className="garage-login-password">
              <label className="garage-login-field">Password
                <span><FiLock aria-hidden="true" /><input key={role} name="password" type={visiblePassword ? "text" : "password"}
                  autoComplete="current-password" placeholder="Enter your password" required maxLength={128} /></span>
              </label>
              <button className="garage-login-eye" type="button" aria-label={visiblePassword ? "Hide password" : "Show password"}
                onClick={() => setVisiblePassword((current) => !current)}>{visiblePassword ? <FiEyeOff /> : <FiEye />}</button>
            </div>
            <p className="garage-login-help">Forgot your password? Contact PartsArc Operations.</p>
            {error && <p className="form-error" role="alert">{error}</p>}
            <button type="submit" className="garage-login-submit" disabled={busy}>
              {busy ? "Signing in…" : "Sign in"}
              <FiArrowRight aria-hidden="true" />
            </button>
          </form>
        </div>
      </section>
    </main>
  );
}

export function GarageGate({ role, children }: { role: GarageRole; children: ReactNode }) {
  const router = useRouter();
  const [stage, setStage] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState("");

  useEffect(() => {
    let current = true;
    async function open() {
      try {
        const identity = await garageIdentity();
        if (!current) return;
        if (identity.role !== role) {
          router.replace(destination(identity.role));
        } else {
          await loadWorkspace();
          if (current) setStage("ready");
        }
      } catch (error) {
        if (current) {
          setError(errorText(error));
          setStage("error");
        }
      }
    }
    void open();
    return () => { current = false; };
  }, [role, router]);

  if (stage === "ready") return children;
  if (stage === "error") return <AccessCard><h1>Garage access</h1><p role="alert">{error}</p><a href="/login" className="button primary">Go to sign in</a></AccessCard>;
  return <AccessCard><p role="status">Opening workspace…</p></AccessCard>;
}
