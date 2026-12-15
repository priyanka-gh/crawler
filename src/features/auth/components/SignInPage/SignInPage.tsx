import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button/Button";
import { inputClass } from "@/components/ui/inputClass";
import { errorMessage } from "@/lib/api";

export interface SignInPageProps {
  onSignIn: (token: string) => Promise<void>;
  /** Set when the app signed the person out because their token stopped working. */
  tokenRejected: boolean;
  /** Offered when the server hands out guest keys. */
  onContinueAsGuest?: () => void;
}

export function SignInPage({
  onSignIn,
  tokenRejected,
  onContinueAsGuest,
}: SignInPageProps) {
  const [token, setToken] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const candidate = token.trim();
    if (!candidate) {
      setError("Paste your access token first.");
      return;
    }
    setChecking(true);
    setError(null);
    try {
      await onSignIn(candidate);
    } catch (caught) {
      setError(errorMessage(caught));
      setChecking(false);
    }
  };

  return (
    <form
      onSubmit={onSubmit}
      noValidate
      className="mx-auto max-w-md rounded-[10px] border border-line bg-panel p-6 sm:mt-6 sm:p-8"
    >
      <h1 className="text-[1.75rem] leading-tight font-bold tracking-tight">
        Sign in
      </h1>
      <p className="mt-2 text-muted">
        Paste the access token you were given. It stays in this browser until
        you sign out.
      </p>

      {tokenRejected && (
        <p
          role="status"
          className="mt-4 rounded-md border border-skip/40 bg-skip/10 px-4 py-3 text-sm"
        >
          Your access token stopped working, so you were signed out. It may have
          been replaced or revoked. Sign in with your new token.
        </p>
      )}

      <label htmlFor="access-token" className="mt-6 block font-semibold">
        Access token
      </label>
      <input
        id="access-token"
        type="password"
        value={token}
        onChange={(event) => {
          setToken(event.target.value);
          setError(null);
        }}
        autoComplete="off"
        spellCheck={false}
        autoCapitalize="off"
        placeholder="crw_…"
        aria-describedby={error ? "sign-in-error" : undefined}
        aria-invalid={error ? true : undefined}
        className={`${inputClass} mt-2 font-mono text-sm`}
      />

      {error && (
        <p id="sign-in-error" role="alert" className="mt-3 text-sm text-fail">
          {error}
        </p>
      )}

      <Button
        type="submit"
        variant="primary"
        disabled={checking}
        className="mt-6"
      >
        {checking ? "Signing in…" : "Sign in"}
      </Button>

      {onContinueAsGuest ? (
        <p className="mt-6 border-t border-line pt-4 text-sm text-muted">
          No token? You don't need one.{" "}
          <button
            type="button"
            onClick={onContinueAsGuest}
            className="font-semibold text-signal underline-offset-2 hover:underline"
          >
            Continue as a guest
          </button>
        </p>
      ) : (
        <p className="mt-6 border-t border-line pt-4 text-sm text-muted">
          No token yet? Ask the person who runs this crawler to create one for
          you.
        </p>
      )}
    </form>
  );
}
