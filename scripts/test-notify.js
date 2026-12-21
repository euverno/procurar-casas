#!/usr/bin/env node
/** Envia uma notificação de teste pelo canal configurado. Rode: npm run test:notify */
import { loadConfig } from "../src/config.js";
import { buildMessage, notify } from "../src/notify.js";

const cfg = loadConfig();

const fake = [
  {
    site: "olx",
    title: "Casa para alugar com 2 quartos — teste de notificação",
    price: 2200,
    location: "Pinheiros, São Paulo - SP",
    url: "https://www.olx.com.br/",
  },
  {
    site: "facebook",
    title: "Sobrado 3 quartos com quintal — teste de notificação",
    price: 3100,
    location: "Vila Mariana, São Paulo - SP",
    url: "https://www.facebook.com/marketplace/",
  },
];

console.log(`Canal: ${cfg.notify.channel}`);
const text = buildMessage("Teste de notificação", fake, (s) => (s === "olx" ? "OLX" : "Marketplace"));

try {
  await notify(cfg.notify, text);
  console.log("\n✔ Se a mensagem chegou no seu celular, está tudo certo.");
} catch (err) {
  console.error(`\n✘ Falhou: ${err.message}`);
  process.exitCode = 1;
}
