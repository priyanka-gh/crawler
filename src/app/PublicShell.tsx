import { Outlet } from "react-router";
import { AppLayout } from "@/components/layout/AppLayout/AppLayout";

/** The frame for pages anyone can open, such as a shared crawl: no sign-in. */
export function PublicShell() {
  return (
    <AppLayout>
      <Outlet />
    </AppLayout>
  );
}
