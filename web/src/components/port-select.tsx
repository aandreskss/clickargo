"use client";

import { useState, useTransition } from "react";

export type Port = {
  code:         string;
  name:         string;
  country_code: string;
  type:         "sea" | "air" | "both";
  is_featured:  boolean;
  source?:      "global" | "own";
  tce_id?:      string;
};

export type TenantPort = {
  id:           string;
  code:         string;
  name:         string;
  country_code?: string | null;
  metadata?:    { port_type?: string; country_code?: string } | null;
};

function mergePorts(global: Port[], tenant: TenantPort[]): Port[] {
  const ownPorts: Port[] = tenant.map((t) => ({
    code:         t.code,
    name:         t.name,
    country_code: t.country_code ?? (t.metadata?.country_code ?? "??"),
    type:         (t.metadata?.port_type as "sea" | "air" | "both") ?? "both",
    is_featured:  false,
    source:       "own" as const,
    tce_id:       t.id,
  }));
  return [
    ...ownPorts,
    ...global.map((p) => ({ ...p, source: "global" as const })),
  ];
}

function filterPorts(ports: Port[], q: string): Port[] {
  if (!q.trim()) return ports.filter((p) => p.is_featured || p.source === "own");
  const term = q.toLowerCase();
  return ports.filter(
    (p) =>
      p.code.toLowerCase().includes(term) ||
      p.name.toLowerCase().includes(term) ||
      p.country_code.toLowerCase().includes(term),
  );
}

const FLAG: Record<string, string> = {
  DO:"🇩🇴", US:"🇺🇸", CN:"🇨🇳", PA:"🇵🇦", NL:"🇳🇱", BE:"🇧🇪",
  DE:"🇩🇪", ES:"🇪🇸", IT:"🇮🇹", BR:"🇧🇷", CO:"🇨🇴", MX:"🇲🇽",
  TR:"🇹🇷", KR:"🇰🇷",
};

export function PortSelect({
  name,
  label,
  defaultValue  = "",
  defaultTceId  = "",
  initialPorts,
  tenantPorts   = [],
  addEntryPath,
  required      = true,
}: {
  name:          string;
  label:         string;
  defaultValue?: string;
  defaultTceId?: string;
  initialPorts:  Port[];
  tenantPorts?:  TenantPort[];
  addEntryPath?: string;
  required?:     boolean;
}) {
  const allPorts = mergePorts(initialPorts, tenantPorts);

  const [query, setQuery]       = useState("");
  const [open, setOpen]         = useState(false);
  const [selected, setSelected] = useState<Port | null>(() => {
    if (defaultTceId) return allPorts.find((p) => p.tce_id === defaultTceId) ?? null;
    if (defaultValue) return allPorts.find((p) => p.code === defaultValue) ?? null;
    return null;
  });
  const [, startTransition] = useTransition();

  const results = filterPorts(allPorts, query);
  const isOwn   = selected?.source === "own";

  function choose(port: Port) {
    startTransition(() => {
      setSelected(port);
      setQuery("");
      setOpen(false);
    });
  }

  return (
    <div className="relative block">
      <span className="mb-1 block text-sm font-medium text-[var(--color-text)]">
        {label}
        {!required && (
          <span className="font-normal text-[var(--color-text-muted)]"> (opcional)</span>
        )}
      </span>

      {/* Exactamente uno de los dos hidden inputs tiene valor */}
      <input type="hidden" name={name}             value={isOwn ? "" : (selected?.code ?? "")} />
      <input type="hidden" name={`${name}_tce_id`} value={isOwn ? (selected?.tce_id ?? "") : ""} />

      {/* Campo de búsqueda */}
      <input
        type="text"
        value={open ? query : (selected ? `[${selected.code}] ${selected.name}` : "")}
        onChange={(e) => { setQuery(e.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        placeholder="Buscar por código o nombre…"
        required={required && !selected}
        className="w-full rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2.5 text-base text-[var(--color-text)] outline-none transition focus:border-[var(--color-border-focus)] focus:ring-2 focus:ring-[var(--color-border-focus)]/20"
      />

      {/* Dropdown */}
      {open && (
        <ul className="absolute z-20 mt-1 max-h-56 w-full overflow-y-auto rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)] shadow-[var(--shadow-card)]">
          {results.length === 0 ? (
            <li className="px-3 py-2 text-sm text-[var(--color-text-muted)]">
              Sin resultados.{" "}
              {addEntryPath && (
                <a
                  href={`${addEntryPath}&query=${encodeURIComponent(query)}`}
                  className="text-[var(--color-primary)] underline"
                >
                  Agregar como entrada propia →
                </a>
              )}
            </li>
          ) : (
            <>
              {results.map((p) => (
                <li key={p.tce_id ?? p.code}>
                  <button
                    type="button"
                    onMouseDown={() => choose(p)}
                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-[var(--color-surface-muted)]"
                  >
                    <span className="shrink-0 text-base">
                      {FLAG[p.country_code] ?? "🌐"}
                    </span>
                    <span>
                      <span className="font-mono font-medium text-[var(--color-text)]">
                        {p.code}
                      </span>
                      {" — "}
                      <span className="text-[var(--color-text-muted)]">{p.name}</span>
                    </span>
                    {p.source === "own" ? (
                      <span className="ml-auto rounded bg-[var(--color-primary)]/10 px-1.5 py-0.5 text-xs font-medium text-[var(--color-primary)]">
                        Propio
                      </span>
                    ) : p.is_featured ? (
                      <span className="ml-auto text-xs text-[var(--color-text-muted)]">
                        frecuente
                      </span>
                    ) : null}
                  </button>
                </li>
              ))}
              {addEntryPath && (
                <li className="border-t border-[var(--color-border)] px-3 py-2">
                  <a
                    href={`${addEntryPath}&query=${encodeURIComponent(query)}`}
                    className="text-xs text-[var(--color-primary)] hover:underline"
                  >
                    + Agregar como entrada propia
                  </a>
                </li>
              )}
            </>
          )}
        </ul>
      )}
    </div>
  );
}
