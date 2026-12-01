"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

const ROLE_LABELS: Record<string, string> = {
  owner:          "Dueño",
  admin:          "Administrador",
  manager:        "Gerente",
  operator:       "Operador",
  finance:        "Finanzas",
  sales:          "Ventas",
  customs_broker: "Agente aduanal",
  viewer:         "Solo lectura",
};

function Icon({ d }: { d: string }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

const NAV_ICONS: Record<string, string> = {
  inicio:       "M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z",
  clientes:     "M16 19v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1M9 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6M22 19v-1a4 4 0 0 0-3-3.9M16 4.1a3 3 0 0 1 0 5.8",
  cotizaciones: "M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9zM14 3v6h6M8 13h8M8 17h5",
  embarques:    "M3 7h13v10H3zM16 10h4l1 3v4h-5M7 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4M17 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4",
  masters:      "M4 6h16M4 12h16M4 18h10",
  almacenaje:   "M3 9l9-5 9 5v11H3zM8 20v-7h8v7",
  facturacion:  "M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6",
  reportes:     "M4 20V10M10 20V4M16 20v-7M22 20H2",
  ajustes:      "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1-.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z",
};

type NavLink = { key: string; href: string; label: string; exact?: boolean };

function SidebarLinks({
  links,
  isActive,
  onNavigate,
}: {
  links: NavLink[];
  isActive: (href: string, exact?: boolean) => boolean;
  onNavigate?: () => void;
}) {
  return (
    <nav className="flex flex-col gap-0.5" aria-label="Navegación principal">
      {links.map((l) => {
        const active = isActive(l.href, l.exact);
        return (
          <Link
            key={l.href}
            href={l.href}
            onClick={onNavigate}
            className="flex items-center gap-3 rounded-lg px-3 py-2.5 text-[15px] font-medium min-h-[44px] transition-colors"
            style={{
              color: active ? "#ffffff" : "#C7CDE4",
              background: active ? "#283F88" : "transparent",
              boxShadow: active ? "inset 3px 0 0 #C8F850" : "none",
            }}
          >
            <Icon d={NAV_ICONS[l.key]} />
            <span className="flex-1">{l.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}

function UserFooter({
  initials,
  roleLabel,
  userEmail,
  base,
  signOutAction,
}: {
  initials: string;
  roleLabel: string;
  userEmail: string;
  base: string;
  signOutAction: (fd: FormData) => Promise<void>;
}) {
  return (
    <div className="mt-auto flex flex-col gap-3">
      <div className="flex items-center gap-2.5 px-2">
        <div
          className="flex shrink-0 items-center justify-center rounded-full text-[13px] font-bold"
          style={{ width: 34, height: 34, background: "#97BF27", color: "#121C44" }}
        >
          {initials}
        </div>
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="truncate text-sm font-semibold text-white">{userEmail}</span>
          <span className="text-xs" style={{ color: "#A9B2D3" }}>{roleLabel}</span>
        </div>
      </div>
      <form action={signOutAction}>
        <input type="hidden" name="base" value={base} />
        <button
          type="submit"
          className="px-2 text-[11px] hover:underline"
          style={{ color: "#7E88AE", background: "none", border: "none", cursor: "pointer" }}
        >
          Cerrar sesión
        </button>
      </form>
      <span className="px-2 text-[11px]" style={{ color: "#7E88AE" }}>
        Con tecnología ClicKargo
      </span>
    </div>
  );
}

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
  const pathname = usePathname();
  const base = `/t/${slug}`;
  const isAdmin = role === "owner" || role === "admin";

  const links: NavLink[] = [
    { key: "inicio",       href: base,                         label: "Inicio",        exact: true },
    { key: "clientes",     href: `${base}/clientes`,           label: "Clientes" },
    { key: "cotizaciones", href: `${base}/cotizaciones`,       label: "Cotizaciones" },
    { key: "embarques",    href: `${base}/embarques`,          label: "Embarques" },
    { key: "masters",      href: `${base}/masters`,            label: "Masters" },
    { key: "almacenaje",   href: `${base}/almacenaje`,         label: "Almacenaje" },
    { key: "facturacion",  href: `${base}/prefacturas`,        label: "Facturación" },
    { key: "reportes",     href: `${base}/reportes`,           label: "Reportes" },
    ...(isAdmin ? [{ key: "ajustes", href: `${base}/ajustes/empresa`, label: "Ajustes" }] : []),
  ];

  const isActive = (href: string, exact = false) =>
    exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);

  const initials = (userEmail[0] ?? "?").toUpperCase();
  const roleLabel = ROLE_LABELS[role] ?? role;

  return (
    <>
      {/* ── Desktop sidebar ── */}
      <aside
        className="hidden lg:flex flex-col gap-7"
        style={{
          width: 236,
          flexShrink: 0,
          background: "#121C44",
          color: "#fff",
          padding: "24px 16px",
          boxSizing: "border-box",
          position: "sticky",
          top: 0,
          height: "100vh",
          overflowY: "auto",
        }}
      >
        {/* Logo */}
        <div className="flex items-center gap-3 px-2">
          <div
            className="flex shrink-0 items-center justify-center rounded-lg text-[15px] font-extrabold"
            style={{ width: 40, height: 40, background: "#283F88", color: "#97BF27", letterSpacing: "-0.5px" }}
          >
            Box
          </div>
          <div className="flex min-w-0 flex-col gap-0.5">
            <span className="truncate text-[15px] font-bold text-white">{tenantName}</span>
            <span className="text-[11px] uppercase tracking-[1.4px]" style={{ color: "#A9B2D3" }}>
              Operaciones
            </span>
          </div>
        </div>

        <SidebarLinks links={links} isActive={isActive} />
        <UserFooter initials={initials} roleLabel={roleLabel} userEmail={userEmail} base={base} signOutAction={signOutAction} />
      </aside>

      {/* ── Mobile: fixed top bar ── */}
      <header
        className="lg:hidden fixed top-0 inset-x-0 z-30 flex h-14 items-center justify-between px-4"
        style={{ background: "#121C44" }}
      >
        <div className="flex items-center gap-3">
          <div
            className="flex shrink-0 items-center justify-center rounded-md text-[13px] font-extrabold"
            style={{ width: 32, height: 32, background: "#283F88", color: "#97BF27" }}
          >
            Box
          </div>
          <span className="text-[15px] font-bold text-white">{tenantName}</span>
        </div>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-controls="mobile-nav"
          aria-label={open ? "Cerrar menú" : "Abrir menú"}
          className="flex h-11 w-11 items-center justify-center rounded-lg text-white"
        >
          <span className="text-xl leading-none" aria-hidden="true">{open ? "✕" : "☰"}</span>
        </button>
      </header>

      {/* ── Mobile: drawer overlay ── */}
      {open && (
        <div
          id="mobile-nav"
          className="lg:hidden fixed inset-0 z-40 flex"
          onClick={() => setOpen(false)}
        >
          <aside
            className="flex flex-col gap-7 overflow-y-auto"
            style={{
              width: 280,
              height: "100%",
              background: "#121C44",
              color: "#fff",
              padding: "24px 16px",
              boxSizing: "border-box",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Logo */}
            <div className="flex items-center gap-3 px-2">
              <div
                className="flex shrink-0 items-center justify-center rounded-lg text-[15px] font-extrabold"
                style={{ width: 40, height: 40, background: "#283F88", color: "#97BF27" }}
              >
                Box
              </div>
              <div className="flex min-w-0 flex-col gap-0.5">
                <span className="truncate text-[15px] font-bold text-white">{tenantName}</span>
                <span className="text-[11px] uppercase tracking-[1.4px]" style={{ color: "#A9B2D3" }}>
                  Operaciones
                </span>
              </div>
            </div>
            <SidebarLinks links={links} isActive={isActive} onNavigate={() => setOpen(false)} />
            <UserFooter initials={initials} roleLabel={roleLabel} userEmail={userEmail} base={base} signOutAction={signOutAction} />
          </aside>
          <div className="flex-1 bg-black/40" />
        </div>
      )}
    </>
  );
}
