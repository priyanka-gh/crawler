import type { CrawlStatus } from "../../types";
import { STATUS_LABEL } from "../../utils/status";

const DOT: Record<CrawlStatus, string> = {
  queued: "border-2 border-muted",
  running: "bg-signal ring-4 ring-signal/20",
  completed: "bg-signal",
  cancelled: "bg-muted",
  failed: "bg-fail",
};

const TEXT: Record<CrawlStatus, string> = {
  queued: "text-muted",
  running: "text-signal",
  completed: "text-ink",
  cancelled: "text-muted",
  failed: "text-fail",
};

export function StatusBadge({ status }: { status: CrawlStatus }) {
  return (
    <span
      className={`inline-flex items-center gap-2 text-sm font-semibold ${TEXT[status]}`}
    >
      <span
        className={`size-2 rounded-full ${DOT[status]}`}
        aria-hidden="true"
      />
      {STATUS_LABEL[status]}
    </span>
  );
}
