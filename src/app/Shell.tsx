import { Outlet } from "react-router";
import { Button } from "@/components/ui/Button/Button";
import { AppLayout } from "@/components/layout/AppLayout/AppLayout";
import { AccountMenu, SignInPage, useSession } from "@/features/auth";

/** The app's frame: the pages for someone signed in, otherwise the sign-in form. */
export function Shell() {
  const { session, signIn, signOut, retry, continueAsGuest } = useSession();

  return (
    <AppLayout
      account={
        session.status === "signed-in" && (
          <AccountMenu
            name={session.name}
            guest={session.guest}
            onSignOut={signOut}
          />
        )
      }
    >
      {session.status === "signed-in" && <Outlet />}
      {session.status === "checking" && (
        <p className="text-muted">Getting things ready…</p>
      )}
      {session.status === "signed-out" && (
        <SignInPage
          onSignIn={signIn}
          tokenRejected={session.reason === "token-rejected"}
          onContinueAsGuest={
            session.guestAvailable ? () => void continueAsGuest() : undefined
          }
        />
      )}
      {session.status === "unreachable" && (
        <div className="max-w-xl">
          <p role="alert" className="text-fail">
            {session.message}
          </p>
          <Button className="mt-4" onClick={retry}>
            Try again
          </Button>
        </div>
      )}
    </AppLayout>
  );
}
