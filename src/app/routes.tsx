import { createBrowserRouter } from "react-router";
import { AppLayout } from "@/components/layout/AppLayout/AppLayout";
import { NotFound } from "@/components/layout/NotFound/NotFound";
import { CrawlDetailPage, CrawlsPage } from "@/features/crawls";

export const router = createBrowserRouter([
  {
    path: "/",
    element: <AppLayout />,
    children: [
      { index: true, element: <CrawlsPage /> },
      { path: "crawls/:id", element: <CrawlDetailPage /> },
      { path: "*", element: <NotFound /> },
    ],
  },
]);
