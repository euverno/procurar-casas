#!/usr/bin/env node
/**
 * Configura notificação pelo Telegram e manda uma mensagem de teste.
 *
 *   npm run set:telegram -- 123456:ABC-DEF
 *   npm run set:telegram -- 123456:ABC-DEF 987654321
 *
 * Se você não passar o chatId, o script fica esperando você mandar
 * qualquer mensagem para o seu bot e descobre o chatId sozinho.
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";

const [token, chatArg] = process.argv.slice(2);
if (!token || !/^\d+:[\w-]{20,}$/.test(token.trim())) {
  console.error("Uso: npm run set:telegram -- <TOKEN_DO_BOTFATHER> [chatId]");
  console.error("Exemplo: npm run set:telegram -- 123456789:AAH...xyz");
  process.exit(1);
}

const api = (method, qs = "") => `https://api.telegram.org/bot${token.trim()}/${method}${qs}`;

async function tg(method, params) {
  const res = await fetch(api(method), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(params ?? {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) {
    throw new Error(`Telegram ${res.status}: ${data.description ?? "erro"}`);
  }
  return data.result;
}

let chatId = chatArg?.trim();

// 1. valida o token
let me;
try {
  me = await tg("getMe");
} catch (err) {
  console.error(`✘ Token inválido ou sem internet: ${err.message}`);
  process.exit(1);
}
console.log(`✔ Bot válido: @${me.username}`);

// 2. descobre o chatId se não foi passado
if (!chatId) {
  console.log(`\n  Agora abra o Telegram, procure @${me.username} e mande qualquer mensagem (ex: oi).`);
  console.log("  Estou esperando por até 90 segundos...\n");
  const deadline = Date.now() + 90_000;
  outer: while (Date.now() < deadline) {
    const updates = await tg("getUpdates", { timeout: 10, allowed_updates: ["message"] }).catch(() => []);
    for (const u of updates.reverse()) {
      const from = u.message?.chat?.id;
      if (from) {
        chatId = String(from);
        break outer;
      }
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  if (!chatId) {
    console.error("✘ Não recebi nenhuma mensagem. Mande um 'oi' para o bot e rode de novo.");
    process.exit(1);
  }
  console.log(`✔ chatId encontrado: ${chatId}`);
}

// 3. grava no config.json
const path = "./config.json";
if (!existsSync(path)) {
  console.error("config.json não existe. Rode npm run setup primeiro.");
  process.exit(1);
}
const cfg = JSON.parse(readFileSync(path, "utf8"));
cfg.notify = { ...(cfg.notify ?? {}), channel: "telegram", telegram: { botToken: token.trim(), chatId } };
writeFileSync(path, JSON.stringify(cfg, null, 2));
console.log("✔ Telegram configurado no config.json");

// 4. testa
try {
  await tg("sendMessage", {
    chat_id: chatId,
    text: "🏠 Procurar Casas: notificação de teste!\nSe você recebeu isso, o robô vai te avisar quando aparecer casa nova.",
  });
  console.log("✔ Mensagem de teste enviada. Confira o Telegram do celular.");
} catch (err) {
  console.error(`✘ Salvei a config, mas o teste falhou: ${err.message}`);
  process.exitCode = 1;
}
