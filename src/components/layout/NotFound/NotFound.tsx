import { Link } from "react-router";

export function NotFound() {
  return (
    <div className="max-w-xl">
      <h1 className="text-[1.75rem] font-bold tracking-tight">
        Page not found
      </h1>
      <p className="mt-2 text-muted">
        Nothing lives at this address.{" "}
        <Link to="/" className="font-semibold text-signal hover:underline">
          Go to your crawls
        </Link>
        .
      </p>
    </div>
  );
}
