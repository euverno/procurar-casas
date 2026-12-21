#!/usr/bin/env node
/**
 * Abre o Chrome com o perfil salvo para você entrar no Facebook uma única vez.
 * Depois disso o monitor reutiliza a sessão (não precisa logar de novo).
 *
 * Importante: usa o MESMO navegador/canal do monitor (launchBrowser), senão
 * o Chromium empacotado e o Chrome instalado bagunçam os cookies do perfil.
 */
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { loadConfig } from "../src/config.js";
import { launchBrowser, closeBrowser } from "../src/browser.js";

const cfg = loadConfig();
const PROFILE = resolve(cfg.browser.profileDir ?? "./data/chrome-profile");
mkdirSync(PROFILE, { recursive: true });

const context = await launchBrowser({ ...cfg.browser, headless: false, blockAssets: false });
const page = context.pages()[0] ?? (await context.newPage());
await page.goto("https://www.facebook.com/marketplace/saopaulo", { waitUntil: "domcontentloaded" });

console.log(`
──────────────────────────────────────────────────────────
  Faça login no Facebook nesta janela que abriu.

  • Entre com sua conta normalmente
  • Se pedir, resolva a verificação em duas etapas
  • Quando o login for detectado, eu fecho sozinho

  (Ctrl+C cancela)
──────────────────────────────────────────────────────────
`);

const deadline = Date.now() + 5 * 60 * 1000;
let logged = false;

while (Date.now() < deadline) {
  const cookies = await context.cookies("https://www.facebook.com");
  if (cookies.some((c) => c.name === "c_user" && c.value)) {
    logged = true;
    break;
  }
  await new Promise((r) => setTimeout(r, 2000));
}

if (logged) {
  // Espera um pouco para o Facebook terminar de gravar todos os cookies da sessão.
  await new Promise((r) => setTimeout(r, 4000));
  console.log(`✔ Login detectado (sessão salva em ${PROFILE}) — pode fechar.\n`);
} else {
  console.log("⚠ Não detectei o login. Se você entrou, tente rodar o monitor; se não, repita o comando.\n");
}

await closeBrowser(context);
