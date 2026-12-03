import { useState } from "react";
import type { FormEvent } from "react";
import { Button, FieldError, Input, Label, TextField } from "react-aria-components";
import { LogIn } from "lucide-react";
import { useAuth } from "../auth/AuthContext";
import { PageHeading } from "../components/PageHeading";
import { DEMO_CODES } from "../demoCodes";
import { homeFor } from "../routes";
import { useRouter } from "../router";

export const EMPTY_CODE_MESSAGE = "Enter your access code.";
export const UNKNOWN_CODE_MESSAGE = "That access code was not recognised";
export const UNAVAILABLE_MESSAGE = "Sign-in is unavailable right now. Try again in a moment.";

/** Only same-app routes may be returned to after sign-in. */
function safeNext(search: string): string | null {
  const next = new URLSearchParams(search).get("next");
  return next && next.startsWith("/app/") && !next.startsWith("//") && !next.startsWith("/app/sign-in") ? next : null;
}

export function SignIn() {
  const { signIn } = useAuth();
  const { navigate, search } = useRouter();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function attempt(raw: string) {
    const value = raw.trim();
    if (!value) {
      setError(EMPTY_CODE_MESSAGE);
      return;
    }
    setBusy(true);
    const result = await signIn(value);
    setBusy(false);
    if (result.ok) {
      setError(null);
      navigate(safeNext(search) ?? homeFor(result.me.role), { replace: true });
    } else {
      setError(result.reason === "unrecognised" ? UNKNOWN_CODE_MESSAGE : UNAVAILABLE_MESSAGE);
    }
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    void attempt(code);
  }

  return (
    <div className="stack">
      <PageHeading title="Sign in" />
      <p>Enter the access code you were given to see your progress.</p>
      <form onSubmit={onSubmit} noValidate className="sign-in-form">
        <TextField
          className="field"
          value={code}
          onChange={(v) => {
            setCode(v);
            if (error) setError(null);
          }}
          isInvalid={error !== null}
          autoComplete="off"
        >
          <Label>Access code</Label>
          <Input className="input" autoCapitalize="none" spellCheck={false} />
          <FieldError className="field-error">{error}</FieldError>
        </TextField>
        <Button type="submit" className="btn btn-primary" isDisabled={busy}>
          <LogIn size={16} aria-hidden={true} />
          Sign in
        </Button>
      </form>

      <section className="card demo-codes" aria-labelledby="demo-codes-title">
        <h2 id="demo-codes-title" className="card-title">
          Demo access codes
        </h2>
        <p className="card-body">Demo only. Choose a code to sign in as that person.</p>
        <ul className="demo-code-list">
          {DEMO_CODES.map((demo) => (
            <li key={demo.code}>
              <Button className="btn btn-secondary" onPress={() => void attempt(demo.code)} isDisabled={busy}>
                <code>{demo.code}</code>{" "}
                <span>{demo.description}</span>
              </Button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
