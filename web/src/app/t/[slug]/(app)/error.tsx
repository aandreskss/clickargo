"use client";

import { useEffect } from "react";

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[AppError]", error.digest, error.message);
  }, [error]);

  return (
    <div className="flex min-h-[40vh] flex-col items-center justify-center gap-4 text-center">
      <p className="text-lg font-semibold text-[var(--color-text)]">
        Ocurrió un error inesperado
      </p>
      <p className="max-w-sm text-sm text-[var(--color-text-muted)]">
        No pudimos completar la operación. Por favor intenta de nuevo. Si el
        problema continúa, contacta al administrador.
      </p>
      {error.digest && (
        <p className="font-mono text-xs text-[var(--color-text-muted)]">
          Ref: {error.digest}
        </p>
      )}
      <button
        onClick={reset}
        className="rounded-[var(--radius)] bg-[var(--color-primary)] px-4 py-2 text-sm font-medium text-white hover:opacity-90"
      >
        Intentar de nuevo
      </button>
    </div>
  );
}
