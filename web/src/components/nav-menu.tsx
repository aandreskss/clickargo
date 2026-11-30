"use client";

import { useState } from "react";
import Link from "next/link";

const ROLE_LABELS: Record<string, string> = {
  owner:         "Dueño",
  admin:         "Administrador",
  manager:       "Gerente",
  operator:      "Operador",
  finance:       "Finanzas",
  sales:         "Ventas",
  customs_broker:"Agente aduanal",
  viewer:        "Solo lectura",
};

export function NavMenu({
  slug,
  tenantName,
  userEmail,
  role,
  signOutAction,
}: {
  slug: string;
  tenantName: string;
  userEmail: string;
  role: string;
  signOutAction: (fd: FormData) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const base = `/t/${slug}`;
  const isAdmin = role === "owner" || role === "admin";

  const links = [
    { href: base,                        label: "Inicio"       },
    { href: `${base}/clientes`,          label: "Clientes"     },
    { href: `${base}/cotizaciones`,      label: "Cotizaciones" },
    { href: `${base}/embarques`,         label: "Embarques"    },
    { href: `${base}/masters`,           label: "Masters"      },
    { href: `${base}/almacenaje`,        label: "Almacenaje"   },
    { href: `${base}/reportes`,          label: "Reportes"     },
    ...(isAdmin ? [{ href: `${base}/ajustes/empresa`, label: "Ajustes" }] : []),
  ];

  const roleLabel = ROLE_LABELS[role] ?? role;

  return (
    <header className="border-b border-[var(--color-border)] bg-[var(--color-surface)]">
      <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3">
        {/* Logo + desktop nav */}
        <div className="flex items-center gap-5 min-w-0">
          <Link
            href={base}
            className="shrink-0 font-bold text-[var(--color-text)]"
          >
            {tenantName}
          </Link>
          <nav
            className="hidden lg:flex gap-4 text-sm font-medium text-[var(--color-text-muted)]"
            aria-label="Navegación principal"
          >
            {links.map((l) => (
              <Link key={l.href} href={l.href} className="whitespace-nowrap hover:text-[var(--color-text)]">
                {l.label}
              </Link>
            ))}
          </nav>
        </div>

        {/* Right side */}
        <div className="flex shrink-0 items-center gap-2 text-sm text-[var(--color-text-muted)]">
          <span className="hidden lg:inline whitespace-nowrap">{userEmail} · {roleLabel}</span>

          {/* Hamburger (small/medium screens) */}
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            aria-controls="mobile-nav"
            aria-label={open ? "Cerrar menú" : "Abrir menú"}
            className="flex h-11 w-11 items-center justify-center rounded-[var(--radius)] text-[var(--color-text-muted)] hover:bg-[var(--color-surface-hover)] lg:hidden"
          >
            <span className="text-xl leading-none" aria-hidden="true">{open ? "✕" : "☰"}</span>
          </button>

          <form action={signOutAction}>
            <input type="hidden" name="base" value={base} />
            <button
              type="submit"
              className="hidden lg:inline-flex min-h-[44px] items-center rounded-[var(--radius)] px-4 py-2.5 text-sm font-semibold text-[var(--color-text-muted)] hover:bg-[var(--color-surface-hover)]"
            >
              Salir
            </button>
          </form>
        </div>
      </div>

      {/* Mobile/tablet dropdown */}
      {open && (
        <div
          id="mobile-nav"
          className="border-t border-[var(--color-border)] lg:hidden"
        >
          <nav
            className="mx-auto max-w-5xl flex flex-col px-4 py-2"
            aria-label="Navegación móvil"
          >
            {links.map((l) => (
              <Link
                key={l.href}
                href={l.href}
                onClick={() => setOpen(false)}
                className="block rounded-[var(--radius)] px-3 py-2.5 text-sm font-medium text-[var(--color-text-muted)] hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text)]"
              >
                {l.label}
              </Link>
            ))}
            <div className="mt-2 border-t border-[var(--color-border)] pt-2 px-3">
              <p className="py-1 text-xs text-[var(--color-text-muted)]">{userEmail} · {roleLabel}</p>
              <form action={signOutAction}>
                <input type="hidden" name="base" value={base} />
                <button
                  type="submit"
                  className="mt-1 min-h-[44px] rounded-[var(--radius)] px-3 py-2 text-sm font-semibold text-[var(--color-text-muted)] hover:bg-[var(--color-surface-hover)]"
                >
                  Cerrar sesión
                </button>
              </form>
            </div>
          </nav>
        </div>
      )}
    </header>
  );
}
