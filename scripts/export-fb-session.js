#!/usr/bin/env node
/**
 * Exporta os cookies da sessão do Facebook salva em data/chrome-profile
 * para data/fb-session.json (formato storageState do Playwright).
 *
 * Serve para levar o login do Facebook para rodar em outro lugar
 * (ex.: GitHub Actions), sem precisar logar de novo lá.
 *
 * Uso: npm run export:fb
 */
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { loadConfig } from "../src/config.js";
import { launchBrowser, closeBrowser } from "../src/browser.js";

const cfg = loadConfig();
const context = await launchBrowser({ ...cfg.browser, headless: true, blockAssets: true, storageState: null });

try {
  const all = await context.cookies();
  const fb = all.filter((c) => /(^|\.)(facebook\.com|messenger\.com)$/.test(c.domain));
  if (!fb.some((c) => c.name === "c_user" && c.value)) {
    console.error("Não encontrei sessão do Facebook no perfil. Rode `npm run login:facebook` primeiro.");
    process.exit(1);
  }
  const out = resolve("./data/fb-session.json");
  writeFileSync(out, JSON.stringify({ cookies: fb }, null, 2));
  console.log(`✔ ${fb.length} cookie(s) do Facebook salvos em ${out}`);
} finally {
  await closeBrowser(context);
}
