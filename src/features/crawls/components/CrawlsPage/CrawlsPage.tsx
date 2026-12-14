import { CrawlList } from "../CrawlList/CrawlList";
import { NewCrawlForm } from "../NewCrawlForm/NewCrawlForm";

export function CrawlsPage() {
  return (
    <div className="grid items-start gap-10 lg:grid-cols-[minmax(0,7fr)_minmax(0,4fr)]">
      <NewCrawlForm />
      <CrawlList />
    </div>
  );
}
