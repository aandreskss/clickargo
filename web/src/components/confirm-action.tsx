"use client";

import { useRef, useState } from "react";
import { Dialog, Button, SubmitButton } from "@/components/ui";

export function ConfirmAction({
  action,
  hiddenInputs,
  triggerLabel,
  triggerClassName,
  title,
  description,
  confirmLabel = "Confirmar",
  confirmVariant = "danger",
}: {
  action: (fd: FormData) => Promise<void>;
  hiddenInputs: Record<string, string>;
  triggerLabel: string;
  triggerClassName?: string;
  title: string;
  description: string;
  confirmLabel?: string;
  confirmVariant?: "primary" | "secondary" | "ghost" | "danger";
}) {
  const [open, setOpen] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={triggerClassName ?? "text-sm text-[var(--color-danger)] hover:underline"}
      >
        {triggerLabel}
      </button>

      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={title}
        footer={
          <>
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            <form ref={formRef} action={action} onSubmit={() => setOpen(false)}>
              {Object.entries(hiddenInputs).map(([k, v]) => (
                <input key={k} type="hidden" name={k} value={v} />
              ))}
              <SubmitButton variant={confirmVariant} pendingText="Procesando…">
                {confirmLabel}
              </SubmitButton>
            </form>
          </>
        }
      >
        <p className="text-sm text-[var(--color-text-muted)]">{description}</p>
      </Dialog>
    </>
  );
}
