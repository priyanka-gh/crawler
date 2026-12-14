import { createBrowserRouter } from "react-router";
import { NotFound } from "@/components/layout/NotFound/NotFound";
import { CrawlDetailPage, CrawlsPage } from "@/features/crawls";
import { Shell } from "./Shell";

export const router = createBrowserRouter([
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
