#!/usr/bin/env node
/**
 * Grava telefone + API key do CallMeBot no config.json e testa na hora.
 *
 *   node scripts/set-whatsapp.js +5511999999999 SUA_APIKEY
 *   node scripts/set-whatsapp.js +5511999999999 SUA_APIKEY --no-test
 */
import { readFileSync, writeFileSync } from "node:fs";

const [phone, apiKey, ...flags] = process.argv.slice(2);
if (!phone || !apiKey) {
  console.error("Uso: node scripts/set-whatsapp.js +55DDD9XXXXXXXX APIKEY");
  process.exit(1);
}

const normalized = phone.replace(/[^\d+]/g, "");
if (!/^\+\d{10,15}$/.test(normalized)) {
  console.error(`Telefone inválido: "${phone}". Use o formato +5511999999999.`);
  process.exit(1);
}

const cfg = JSON.parse(readFileSync("./config.json", "utf8"));
cfg.notify = { ...(cfg.notify ?? {}), channel: "whatsapp", whatsapp: { phone: normalized, apiKey: apiKey.trim() } };
writeFileSync("./config.json", JSON.stringify(cfg, null, 2));
console.log(`✔ WhatsApp configurado: ${normalized} (API key salva no config.json)`);

if (!flags.includes("--no-test")) {
  const { buildMessage, notify } = await import("../src/notify.js");
  const text = buildMessage("Teste de notificação", [
    { site: "olx", title: "Casa para alugar — teste", price: 2200, location: "Pinheiros, São Paulo", url: "https://www.olx.com.br/" },
  ], (s) => (s === "olx" ? "OLX" : "Marketplace"));
  try {
    await notify(cfg.notify, text);
    console.log("✔ Notificação de teste enviada. Confira o WhatsApp do seu celular.");
  } catch (err) {
    console.error(`✘ Falhou ao enviar: ${err.message}`);
    process.exitCode = 1;
  }
}
