import { Button, Field, Select, Textarea } from "@/components/ui";
import { ACCOUNT_KINDS, packFor } from "@/lib/field-packs";
import { TAX_ID_TYPES } from "@/lib/schemas/account.schema";

type Account = {
  id?: string; kind?: string; name?: string;
  tax_id_type?: string | null; tax_id?: string | null;
  email?: string | null; phone?: string | null;
  address?: string | null;
  credit_days?: number | null;
  data?: Record<string, string> | null;
};

const TAX_ID_TYPE_OPTIONS = [
  { value: "", label: "— Sin tipo —" },
  ...TAX_ID_TYPES.map((t) => ({ value: t, label: t })),
];

const CREDIT_DAYS_OPTIONS = [
  { value: "0",  label: "Contado (0 días)" },
  { value: "15", label: "15 días" },
  { value: "21", label: "21 días" },
  { value: "30", label: "30 días" },
];

export function AccountForm({ action, country, account, submitLabel }: {
  action: (fd: FormData) => Promise<void>; country: string; account?: Account; submitLabel: string;
}) {
  const pack = packFor(country);
  const data = account?.data ?? {};
  return (
    <form action={action} className="space-y-6">
      {account?.id && <input type="hidden" name="id" value={account.id} />}

      <div className="grid gap-4 sm:grid-cols-2">
        <Select label="¿Qué es?" name="kind" options={ACCOUNT_KINDS} defaultValue={account?.kind ?? "customer"} />
        <Field label="Nombre o razón social" name="name" defaultValue={account?.name} placeholder="Importadora Ejemplo SRL" />
        <Select
          label="Tipo de ID fiscal"
          name="tax_id_type"
          options={TAX_ID_TYPE_OPTIONS}
          defaultValue={account?.tax_id_type ?? ""}
          required={false}
        />
        <Field
          label={pack.taxIdLabel}
          name="tax_id"
          required={false}
          defaultValue={account?.tax_id ?? ""}
          hint={pack.taxIdHint}
        />
        <Field label="Teléfono o WhatsApp" name="phone" type="tel" required={false} defaultValue={account?.phone ?? ""} />
        <Field label="Correo" name="email" type="email" required={false} defaultValue={account?.email ?? ""} />
        <Select
          label="Condición de pago"
          name="credit_days"
          options={CREDIT_DAYS_OPTIONS}
          defaultValue={String(account?.credit_days ?? 0)}
        />
      </div>

      <Textarea
        label="Dirección postal"
        name="address"
        required={false}
        rows={2}
        defaultValue={account?.address ?? ""}
        hint="Usada en BL, AWB y otros documentos de embarque."
      />

      <div className="grid gap-4 sm:grid-cols-2">
        {pack.fields.map((f) => (
          <Field key={f.key} label={f.label} name={`data_${f.key}`} required={false}
            placeholder={f.placeholder} hint={f.hint} defaultValue={data[f.key] ?? ""} />
        ))}
      </div>

      <div className="flex items-center gap-3">
        <Button>{submitLabel}</Button>
        <a href="/clientes" className="text-sm text-[var(--color-text-muted)] hover:underline">Cancelar</a>
      </div>
    </form>
  );
}
