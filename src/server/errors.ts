export type AppErrorCode = "forbidden" | "not_found" | "invalid" | "conflict" | "confirm" | "unavailable";

/** A failure whose message is safe and useful to show to the user. */
export class AppError extends Error {
  override readonly name = "AppError";
  constructor(readonly code: AppErrorCode, message: string) {
    super(message);
  }
}

export const notFound = (what: string) => new AppError("not_found", `${what} was not found. It may have been removed.`);

export function isUniqueViolation(error: unknown, constraint?: string): boolean {
  const e = error as { code?: string; constraint?: string } | null;
  return e?.code === "23505" && (!constraint || e.constraint === constraint);
}
