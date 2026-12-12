"use client";

import * as React from "react";
import Link from "next/link";
import { AlertCircle, CheckCircle2, Eye, EyeOff, KeyRound, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/common/misc";
import { api, errorMessage } from "@/lib/api";

/** Mirrors the server's password policy so the form can say what is missing before submitting. */
function policyGaps(p: string): string[] {
  const v: string[] = [];
  if (p.length < 12) v.push("12+ characters");
  if (!/[A-Z]/.test(p)) v.push("an upper-case letter");
  if (!/[a-z]/.test(p)) v.push("a lower-case letter");
  if (!/[0-9]/.test(p)) v.push("a digit");
  if (!/[^A-Za-z0-9]/.test(p)) v.push("a symbol");
  return v;
}

type State =
  | { kind: "checking" }
  | { kind: "invalid"; message: string }
  | { kind: "ready"; token: string; displayName: string; email: string }
  | { kind: "done"; email: string };

export default function ResetPasswordPage() {
  const [state, setState] = React.useState<State>({ kind: "checking" });
  const [password, setPassword] = React.useState("");
  const [confirmPw, setConfirmPw] = React.useState("");
  const [show, setShow] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const started = React.useRef(false);
  React.useEffect(() => {
    // Read the link once (React may run effects twice in development).
    if (started.current) return;
    started.current = true;
    // The token is in the fragment (#t=…), which browsers never send to a server.
    const token = new URLSearchParams(window.location.hash.slice(1)).get("t") ?? "";
    // Drop it from the address bar and history straight away.
    window.history.replaceState(null, "", window.location.pathname);
    if (!token) {
      setState({ kind: "invalid", message: "This link is incomplete. Open the full link you were sent, or ask IT for a new one." });
      return;
    }
    api
      .post<{ displayName: string; email: string }>("/auth/password-link/inspect", { token })
      .then((r) => setState({ kind: "ready", token, displayName: r.displayName, email: r.email }))
      .catch((e) => setState({ kind: "invalid", message: errorMessage(e, "This link is not valid.") }));
  }, []);

  const gaps = policyGaps(password);
  const mismatch = confirmPw.length > 0 && confirmPw !== password;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (state.kind !== "ready" || gaps.length || password !== confirmPw) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api.post<{ email: string }>("/auth/password-link/complete", { token: state.token, password });
      setState({ kind: "done", email: r.email });
    } catch (err) {
      setError(errorMessage(err, "Could not set the password"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto grid w-full max-w-sm gap-6">
      <div className="grid gap-1">
        <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
          <KeyRound className="size-5 text-primary" /> Set your password
        </h1>
        <p className="text-sm text-muted-foreground">SecureEndpoint Manager</p>
      </div>

      {state.kind === "checking" && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> Checking your link…
        </p>
      )}

      {state.kind === "invalid" && (
        <div className="grid gap-4">
          <div role="alert" className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/8 px-3 py-2 text-sm text-destructive">
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            <span>{state.message}</span>
          </div>
          <Button asChild variant="outline">
            <Link href="/login">Go to sign in</Link>
          </Button>
        </div>
      )}

      {state.kind === "ready" && (
        <form onSubmit={submit} className="grid gap-4" noValidate>
          <p className="text-sm">
            Hello <b>{state.displayName}</b>, choose a password for <b>{state.email}</b>.
          </p>
          {/* Lets password managers save the new password against the right account. */}
          <input type="email" name="username" autoComplete="username" value={state.email} readOnly hidden />
          <Field label="New password" htmlFor="np" hint={password && gaps.length ? `Still needs: ${gaps.join(", ")}` : "At least 12 characters with upper- and lower-case letters, a digit and a symbol."}>
            <div className="relative">
              <Input
                id="np"
                type={show ? "text" : "password"}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                maxLength={256}
                className="pr-9"
                autoFocus
              />
              <button
                type="button"
                onClick={() => setShow((s) => !s)}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground"
                aria-label={show ? "Hide password" : "Show password"}
              >
                {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </button>
            </div>
          </Field>
          <Field label="Repeat password" htmlFor="cp" error={mismatch ? "The passwords do not match" : undefined}>
            <Input id="cp" type={show ? "text" : "password"} autoComplete="new-password" value={confirmPw} onChange={(e) => setConfirmPw(e.target.value)} maxLength={256} />
          </Field>
          {error && (
            <div role="alert" className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/8 px-3 py-2 text-xs text-destructive">
              <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}
          <Button type="submit" disabled={busy || gaps.length > 0 || password !== confirmPw}>
            {busy ? <Loader2 className="animate-spin" /> : <KeyRound />} Set password
          </Button>
        </form>
      )}

      {state.kind === "done" && (
        <div className="grid gap-4">
          <p className="flex items-start gap-2 text-sm">
            <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-sev-none" />
            <span>
              Your password is set. Sign in as <b>{state.email}</b>. Any other open sessions were signed out.
            </span>
          </p>
          <Button asChild>
            <Link href="/login">Sign in</Link>
          </Button>
        </div>
      )}
    </div>
  );
}
