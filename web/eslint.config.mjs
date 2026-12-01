import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
  {
    // Prohíbe dangerouslySetInnerHTML para evitar XSS (aplica a todos los archivos).
    rules: { "react/no-danger": "error" },
  },
  {
    // admin.ts contiene la clave service_role. Solo prohibido en componentes
    // cliente (src/components/). Las Server Actions y API routes son server-only
    // y pueden importarlo legítimamente. Ver docs/SEGURIDAD.md.
    files: ["src/components/**"],
    rules: {
      "no-restricted-imports": ["error", {
        paths: [{
          name: "@/lib/supabase/admin",
          message: "admin.ts no puede importarse en componentes cliente. Ver docs/SEGURIDAD.md.",
        }],
      }],
    },
  },
]);

export default eslintConfig;
