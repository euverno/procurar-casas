#!/usr/bin/env node
/**
 * Pareia o seu WhatsApp uma única vez (igual ao WhatsApp Web).
 *
 *   npm run link:whatsapp            → pareia (ou conclui/verifica se já pareado)
 *   npm run link:whatsapp -- --force → esquece a sessão e pareia de novo
 *
 * Escaneie o QR que aparece aqui com o celular:
 *   WhatsApp → Configurações → Dispositivos conectados → Conectar dispositivo
 *
 * A sessão fica salva em data/whatsapp-auth e o robô manda as notificações
 * para o seu próprio chat ("Mensagens para mim mesmo"). Custo zero.
 */
import qrcode from "qrcode-terminal";
import QRCode from "qrcode";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { DisconnectReason } from "@whiskeysockets/baileys";
import { connect, isLinked, AUTH_DIR, resetAuth } from "../src/whatsapp-web.js";

const force = process.argv.includes("--force");
const QR_HTML = resolve("./data/qr.html");
const QR_PNG = resolve("./data/qr.png");
const CONFIG = "./config.json";

// ── QR: terminal + imagem + página que se atualiza sozinha ────────────────
async function saveQrFiles(qr) {
  mkdirSync(resolve("./data"), { recursive: true });
  const dataUrl = await QRCode.toDataURL(qr, { width: 360, margin: 2 });
  writeFileSync(QR_PNG, Buffer.from(dataUrl.split(",")[1], "base64"));
  writeFileSync(
    QR_HTML,
    `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<meta http-equiv="refresh" content="4">
<title>WhatsApp — escaneie o QR</title>
<style>
 body{margin:0;height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;
      font-family:-apple-system,system-ui,sans-serif;background:#0b141a;color:#e9edef;text-align:center}
 h1{font-size:22px;margin:0 0 6px} p{margin:0 0 18px;color:#aebac1;max-width:540px;line-height:1.45}
 .box{background:#fff;padding:18px;border-radius:16px;box-shadow:0 10px 40px #0009}
 img{display:block;width:340px;height:340px}
 .hint{margin-top:16px;font-size:13px;color:#8696a0}
</style></head><body>
<h1>📱 Escaneie com o WhatsApp</h1>
<p>WhatsApp → <b>Configurações</b> → <b>Dispositivos conectados</b> → <b>Conectar dispositivo</b></p>
<div class="box"><img src="${dataUrl}" alt="QR Code"></div>
<div class="hint">Esta página se atualiza sozinha a cada 4s. O QR muda a cada ~20s — use o mais recente.</div>
</body></html>`,
  );
}

function writeDonePage(message) {
  try {
    writeFileSync(
      QR_HTML,
      `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>WhatsApp conectado</title>
<style>body{margin:0;height:100vh;display:flex;align-items:center;justify-content:center;background:#0b141a;color:#e9edef;font-family:-apple-system,system-ui,sans-serif;text-align:center}</style></head>
<body><div><div style="font-size:64px">✅</div><h1>WhatsApp conectado!</h1><p>${message}</p></div></body></html>`,
    );
  } catch {}
}

/** Grava o canal no config.json e envia a mensagem de teste para você mesmo. */
async function finishPairing(sock) {
  const jid = sock.user?.id ?? "";
  const phone = jid.split(":")[0].split("@")[0];
  const selfJid = `${phone}@s.whatsapp.net`;

  console.log(`\n✔ WhatsApp conectado! Número: +${phone}`);
  console.log(`  Sessão salva em ${AUTH_DIR}`);

  if (existsSync(CONFIG)) {
    const cfg = JSON.parse(readFileSync(CONFIG, "utf8"));
    cfg.notify = { ...(cfg.notify ?? {}), channel: "whatsapp-web", whatsappWeb: { phone: `+${phone}` } };
    writeFileSync(CONFIG, JSON.stringify(cfg, null, 2));
    console.log("  config.json atualizado: canal = whatsapp-web");
  }

  console.log("\n  Enviando mensagem de teste para o seu WhatsApp...");
  await sock.sendMessage(selfJid, {
    text: "🏠 *Procurar Casas* conectado!\nVou te avisar aqui quando aparecer casa nova nos seus filtros.",
  });
  await new Promise((r) => setTimeout(r, 2500));
  writeDonePage("Pode fechar esta aba.");
  console.log("✔ Mensagem de teste enviada. Olhe o chat \"você mesmo\" no WhatsApp.");
  console.log("\nPróximos passos:\n  npm run dry               → testar a coleta\n  npm run schedule:install  → rodar sozinho a cada 30 min\n");
}

// ── Fluxo principal (com reconexão automática no código 515) ─────────────────
if (force) {
  resetAuth();
  console.log("Sessão anterior apagada (--force).");
} else if (isLinked()) {
  console.log("WhatsApp já pareado — conectando para verificar e mandar o teste...\n");
} else {
  console.log(`
──────────────────────────────────────────────────────────
  Vinculando seu WhatsApp (grátis, sem bot de terceiros)

  1. Abra o WhatsApp no celular
  2. Configurações → Dispositivos conectados → Conectar dispositivo
  3. Aponte a câmera para o QR abaixo

  (Ctrl+C cancela)
──────────────────────────────────────────────────────────
`);
}

let lastQr = "";
let opened = false;
let retries = 0;

async function start() {
  await connect({
    onQr: (qr) => {
      if (qr === lastQr) return;
      lastQr = qr;
      process.stdout.write("\n");
      qrcode.generate(qr, { small: true });
      process.stdout.write("\n");
      saveQrFiles(qr).catch(() => {});
      console.log(`  QR também em: data/qr.png e data/qr.html`);
    },
    onClose: (_s, code) => {
      if (opened) return;
      // 515 = "reiniciar conexão": é o que o WhatsApp manda logo após o pareamento.
      if ((code === DisconnectReason.restartRequired || code === 428) && retries < 5) {
        retries++;
        setTimeout(() => start().catch(fatal), 1200);
        return;
      }
      console.error(`\n✘ Conexão fechada antes de concluir (código ${code ?? "?"}). Rode de novo: npm run link:whatsapp`);
      process.exit(1);
    },
    onOpen: async (s) => {
      opened = true;
      try {
        await finishPairing(s);
        try {
          s.end(undefined);
        } catch {}
        process.exit(0);
      } catch (err) {
        console.error(`✘ Conectou, mas o teste falhou: ${err.message}`);
        try {
          s.end(undefined);
        } catch {}
        process.exit(1);
      }
    },
  });
}

function fatal(err) {
  console.error(`✘ ${err.message}`);
  process.exit(1);
}

start().catch(fatal);
