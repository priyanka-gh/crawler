import { useState } from "react";
import { useNavigate } from "react-router";
import { Button } from "@/components/ui/Button/Button";
import { createCrawl, errorMessage } from "../../services/crawlsApi";
import type { CrawlSettings } from "../../types";
import { copyToForm, rerunRequest } from "../../utils/rerun";

export interface RerunActionsProps {
  settings: CrawlSettings;
  /** Someone else's shared crawl: they can only copy its settings. */
  readOnly: boolean;
}

/** Starts a crawl again, as it was or with changes. */
export function RerunActions({ settings, readOnly }: RerunActionsProps) {
  const navigate = useNavigate();
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const editAndRun = () => void navigate("/", { state: copyToForm(settings) });

  if (readOnly) {
    return (
      <Button onClick={editAndRun} className="shrink-0">
        Run this crawl yourself
      </Button>
    );
  }

  const runAgain = async () => {
    setStarting(true);
    setError(null);
    try {
      const crawl = await createCrawl(rerunRequest(settings));
      void navigate(`/crawls/${crawl.id}`);
    } catch (caught) {
      setError(errorMessage(caught));
      setStarting(false);
    }
  };

  return (
    <div className="flex shrink-0 flex-col gap-2 sm:items-end">
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" onClick={runAgain} disabled={starting}>
          {starting ? "Starting…" : "Run again"}
        </Button>
        <Button onClick={editAndRun}>Edit and run again</Button>
      </div>
      {error && (
        <p role="alert" className="max-w-sm text-sm text-fail sm:text-right">
          {error}
        </p>
      )}
    </div>
  );
}
