import { createBrowserRouter } from "react-router";
import { AppLayout } from "@/components/layout/AppLayout/AppLayout";
import { Home } from "@/features/home";

export const router = createBrowserRouter([
  {
    path: "/",
    element: <AppLayout />,
    children: [{ index: true, element: <Home /> }],
  },
]);
