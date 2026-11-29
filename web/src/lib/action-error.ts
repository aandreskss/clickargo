import * as Sentry from "@sentry/nextjs";

export function handleActionError(err: unknown, context?: Record<string, string>): string {
  Sentry.captureException(err, { tags: context });
  if (process.env.NODE_ENV === "development") return String(err);
  return "Ocurrió un error. Por favor intenta de nuevo.";
}
