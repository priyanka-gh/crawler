import { useLocation, useNavigate } from "react-router";
import { readCopied } from "../../utils/rerun";
import { CrawlList } from "../CrawlList/CrawlList";
import { NewCrawlForm } from "../NewCrawlForm/NewCrawlForm";

export function CrawlsPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const copied = readCopied(location.state);

  return (
    <div className="grid items-start gap-10 lg:grid-cols-[minmax(0,7fr)_minmax(0,4fr)]">
      <NewCrawlForm
        // A different copy (or none) starts the form afresh.
        key={location.key}
        copied={copied}
        onClearCopy={() => void navigate("/", { replace: true, state: null })}
      />
      <CrawlList />
    </div>
  );
}
