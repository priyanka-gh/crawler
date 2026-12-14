export interface AccountMenuProps {
  name: string;
  onSignOut: () => void;
}

export function AccountMenu({ name, onSignOut }: AccountMenuProps) {
  return (
    <div className="flex items-center gap-3 text-sm">
      <span className="text-muted">
        Signed in as <span className="font-semibold text-ink">{name}</span>
      </span>
      <button
        type="button"
        onClick={onSignOut}
        className="rounded-md px-2 py-1 font-semibold text-signal hover:bg-ground"
      >
        Sign out
      </button>
    </div>
  );
}
