import { Outlet } from "react-router";

export function AppLayout() {
  return (
    <main className="mx-auto max-w-5xl px-4 py-8">
      <Outlet />
    </main>
  );
}
