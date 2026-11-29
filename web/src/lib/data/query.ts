import * as Sentry from "@sentry/nextjs";

export class DbError extends Error {
  constructor(
    message: string,
    public readonly context?: Record<string, string>,
  ) {
    super(message);
    this.name = "DbError";
  }
}

export function requireData<T>(
  data: T | null | undefined,
  context?: Record<string, string>,
): T {
  if (data == null) {
    const err = new DbError("No se encontraron datos", context);
    Sentry.captureException(err, { tags: context });
    throw err;
  }
  return data;
}

export function handleQueryError(
  err: unknown,
  context?: Record<string, string>,
): never {
  Sentry.captureException(err, { tags: context });
  if (process.env.NODE_ENV === "development") {
    throw err instanceof Error ? err : new Error(String(err));
  }
  throw new DbError("Error al consultar los datos", context);
}
