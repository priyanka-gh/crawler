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
    return `${error.message}: ${errorCode(cause) ?? cause.message}`;
  }
  return error.message;
}

/** The first error code (like ECONNRESET) in an error's cause chain. */
function errorCode(error: unknown): string | undefined {
  for (let current = error, depth = 0; current && depth < 6; depth++) {
    const code = (current as { code?: unknown }).code;
    if (typeof code === "string") return code;
    current = (current as { cause?: unknown }).cause;
  }
  return undefined;
}
