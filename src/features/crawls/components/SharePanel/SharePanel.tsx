import { useState } from "react";
import { Button } from "@/components/ui/Button/Button";
import { inputClass } from "@/components/ui/inputClass";
import { errorMessage } from "../../services/crawlsApi";

export interface SharePanelProps {
  shareId: string | null;
  /** Turns the public link on (true) or off (false). */
  onChange: (on: boolean) => Promise<void>;
}

function shareUrl(shareId: string): string {
  return `${window.location.origin}/s/${shareId}`;
}

/** Turns a crawl's read-only public link on or off, and copies it. */
export function SharePanel({ shareId, onChange }: SharePanelProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const change = async (on: boolean) => {
    setBusy(true);
    setError(null);
    setCopied(false);
    try {
      await onChange(on);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  const copy = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      setError("Couldn't copy automatically. Select the link and copy it.");
    }
  };

  if (!shareId) {
    return (
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Button onClick={() => void change(true)} disabled={busy}>
          {busy ? "Making link…" : "Share"}
        </Button>
        <span className="text-sm text-muted">
          Makes a read-only link anyone can open.
        </span>
        {error && (
          <p role="alert" className="w-full text-sm text-fail">
            {error}
          </p>
        )}
      </div>
    );
  }

  const url = shareUrl(shareId);
  return (
    <div className="rounded-[10px] border border-signal/30 bg-signal/5 p-4">
      <p className="text-sm font-semibold">
        Shared: anyone with this link can see the crawl and its results.
      </p>
      <div className="mt-2 flex flex-col gap-2 sm:flex-row">
        <input
          readOnly
          value={url}
          aria-label="Share link"
          onFocus={(event) => event.target.select()}
          className={`${inputClass} font-mono text-sm sm:flex-1`}
        />
        <div className="flex gap-2">
          <Button variant="primary" onClick={() => void copy(url)}>
            {copied ? "Copied" : "Copy link"}
          </Button>
          <Button onClick={() => void change(false)} disabled={busy}>
            {busy ? "Turning off…" : "Stop sharing"}
          </Button>
        </div>
      </div>
      <p className="mt-2 text-sm text-muted" aria-live="polite">
        {error ? (
          <span role="alert" className="text-fail">
            {error}
          </span>
        ) : (
          "They can't change or stop it. Stop sharing and the link stops working."
        )}
      </p>
    </div>
  );
}
