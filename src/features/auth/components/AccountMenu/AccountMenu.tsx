export interface AccountMenuProps {
  name: string;
  /** Using a guest key: offer signing in with a token instead of signing out. */
  guest: boolean;
  onSignOut: () => void;
}

export function AccountMenu({ name, guest, onSignOut }: AccountMenuProps) {
  return (
    <div className="flex items-center gap-3 text-sm">
      {guest ? (
        <span className="text-muted">Using as a guest</span>
      ) : (
        <span className="text-muted">
          Signed in as <span className="font-semibold text-ink">{name}</span>
        </span>
      )}
      <button
        type="button"
        onClick={onSignOut}
        className="rounded-md px-2 py-1 font-semibold text-signal hover:bg-ground"
      >
        {guest ? "Sign in with a token" : "Sign out"}
      </button>
    </div>
  );
}
