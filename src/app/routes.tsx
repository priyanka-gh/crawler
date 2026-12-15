import { createBrowserRouter } from "react-router";
import { NotFound } from "@/components/layout/NotFound/NotFound";
import {
  CrawlDetailPage,
  CrawlsPage,
  SharedCrawlPage,
} from "@/features/crawls";
import { PublicShell } from "./PublicShell";
import { Shell } from "./Shell";

export const router = createBrowserRouter([
  {
    // Shared crawls open without signing in.
    path: "/s/:shareId",
    element: <PublicShell />,
    children: [{ index: true, element: <SharedCrawlPage /> }],
  },
  {
    path: "/",
    element: <Shell />,
    children: [
      { index: true, element: <CrawlsPage /> },
      { path: "crawls/:id", element: <CrawlDetailPage /> },
      { path: "*", element: <NotFound /> },
    ],
  },
]);
