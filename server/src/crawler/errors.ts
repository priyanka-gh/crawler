/** A short, readable message for a fetch or parse failure. */
export function describeError(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  if (error.name === "TimeoutError") return "Request timed out";
  if (error.name === "BlockedAddressError") return error.message;
  if (
    error.cause instanceof Error &&
    error.cause.name === "BlockedAddressError"
  ) {
    return error.cause.message;
  }
  const cause: unknown = error.cause;
  if (cause instanceof Error) {
    const code = (cause as { code?: unknown }).code;
    return `${error.message}: ${typeof code === "string" ? code : cause.message}`;
  }
  return error.message;
}
