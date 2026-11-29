import { test as setup, expect } from "@playwright/test";
import path from "path";
import fs from "fs";

const AUTH_FILE = path.join(__dirname, ".auth/user.json");

const BASE   = process.env.PLAYWRIGHT_TEST_BASE_URL ?? "http://localhost:3000";
const SLUG   = process.env.E2E_TENANT_SLUG  ?? "";
const EMAIL  = process.env.E2E_USER_EMAIL   ?? "";
const PASS   = process.env.E2E_USER_PASSWORD ?? "";

setup("autenticar usuario de prueba", async ({ page }) => {
  if (!SLUG || !EMAIL || !PASS) {
    console.warn("E2E: variables E2E_TENANT_SLUG / E2E_USER_EMAIL / E2E_USER_PASSWORD no configuradas — saltando auth");
    fs.mkdirSync(path.dirname(AUTH_FILE), { recursive: true });
    fs.writeFileSync(AUTH_FILE, JSON.stringify({ cookies: [], origins: [] }));
    return;
  }

  const loginUrl = BASE.includes("localhost")
    ? `${BASE}/t/${SLUG}/login`
    : `${BASE}/login`;

  await page.goto(loginUrl);
  await page.getByLabel(/correo|email/i).fill(EMAIL);
  await page.getByLabel(/contraseña|password/i).fill(PASS);
  await page.getByRole("button", { name: /iniciar|entrar|login/i }).click();

  await page.waitForURL((url) => !url.toString().includes("/login"), { timeout: 15_000 });
  await expect(page).not.toHaveURL(/login/);

  await page.context().storageState({ path: AUTH_FILE });
});
