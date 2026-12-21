/**
 * Canal "whatsapp-web": usa o SEU próprio WhatsApp (dispositivo vinculado,
 * igual ao WhatsApp Web) para mandar a notificação para você mesmo.
 *
 * - Gratuito, sem bot de terceiros e sem API externa.
 * - A sessão fica salva em data/whatsapp-auth (pareia uma vez com
 *   `npm run link:whatsapp`).
 * - A mensagem cai no seu próprio chat (você mesmo / "Mensagens para mim mesmo").
 *
 * Obs.: é uma conexão não oficial (protocolo do WhatsApp Web via Baileys).
 */
import makeWASocket, {
  Browsers,
  DisconnectReason,
  fetchLatestBaileysVersion,
  jidNormalizedUser,
  useMultiFileAuthState,
} from "@whiskeysockets/baileys";
import pino from "pino";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { sleep } from "./util.js";

export const AUTH_DIR = resolve("./data/whatsapp-auth");
const quietLogger = pino({ level: "silent" });

/** true se já existe uma sessão pareada salva em disco. */
export function isLinked() {
  const creds = resolve(AUTH_DIR, "creds.json");
  if (!existsSync(creds)) return false;
  try {
    const data = JSON.parse(readFileSync(creds, "utf8"));
    return Boolean(data?.me?.id);
  } catch {
    return false;
  }
}

/** Apaga a sessão (para parear de novo). */
export function resetAuth() {
  rmSync(AUTH_DIR, { recursive: true, force: true });
}

/**
 * Abre a conexão com o WhatsApp.
 * onQr: recebe a string do QR a cada atualização
 * onOpen: chamado quando conecta
 */
export async function connect({ onQr, onOpen, onClose } = {}) {
  mkdirSync(AUTH_DIR, { recursive: true });
  const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
  const { version } = await fetchLatestBaileysVersion();

  const sock = makeWASocket({
    auth: state,
    version,
    logger: quietLogger,
    browser: Browsers.macOS("Desktop"),
    syncFullHistory: false,
    markOnlineOnConnect: false,
    emitOwnEvents: false,
  });

  sock.ev.on("creds.update", saveCreds);

  sock.ev.on("connection.update", (update) => {
    const { connection, lastDisconnect, qr } = update;
    if (qr) onQr?.(qr);
    if (connection === "open") onOpen?.(sock);
    if (connection === "close") {
      const code = lastDisconnect?.error?.output?.statusCode;
      onClose?.(sock, code);
    }
  });

  return sock;
}

/** Descobre o JID do próprio usuário (chat "você mesmo"). */
function selfJid(sock) {
  const raw = sock.user?.id;
  if (!raw) throw new Error("WhatsApp não informou o usuário logado");
  const jid = jidNormalizedUser(raw);
  return jid;
}

/**
 * Envia várias mensagens numa única conexão.
 * items: [{ text }] ou [{ imageUrl, caption }]
 */
export async function sendBatch(items, { timeoutMs } = {}) {
  if (!isLinked()) {
    throw new Error("WhatsApp não pareado. Rode `npm run link:whatsapp` e escaneie o QR uma vez.");
  }

  const limit = timeoutMs ?? Math.max(60000, items.length * 12000);

  return new Promise((resolvePromise, rejectPromise) => {
    let sock;
    let finished = false;
    let needsQr = false;

    const done = (err) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      try {
        sock?.end(undefined);
      } catch {}
      err ? rejectPromise(err) : resolvePromise();
    };

    const timer = setTimeout(() => {
      done(new Error(needsQr ? "Sessão do WhatsApp caiu (precisa parear de novo: npm run link:whatsapp)" : "WhatsApp demorou demais para responder"));
    }, limit);

    connect({
      onQr: () => {
        needsQr = true;
      },
      onClose: (_s, code) => {
        if (finished) return;
        if (code === DisconnectReason.loggedOut) {
          done(new Error("WhatsApp desconectou este dispositivo (sessão encerrada). Rode `npm run link:whatsapp` para parear de novo."));
        } else if (needsQr) {
          done(new Error("Sessão do WhatsApp inválida. Rode `npm run link:whatsapp` para parear de novo."));
        } else {
          done(new Error(`Conexão com o WhatsApp fechada (código ${code ?? "?"})`));
        }
      },
      onOpen: async (s) => {
        sock = s;
        try {
          const jid = selfJid(s);
          for (const item of items) {
            if (item.imageUrl) {
              const caption = String(item.caption ?? "").slice(0, 1024);
              try {
                await s.sendMessage(jid, { image: { url: item.imageUrl }, caption });
              } catch {
                // imagem quebrou/expirada: manda só o texto, sem perder o aviso
                await s.sendMessage(jid, { text: caption });
              }
            } else {
              await s.sendMessage(jid, { text: String(item.text ?? "") });
            }
            await sleep(500);
          }
          // Dá tempo do servidor confirmar antes de encerrar a conexão.
          await sleep(1500);
          done(null);
        } catch (err) {
          done(new Error(`falha ao enviar pelo WhatsApp: ${err.message}`));
        }
      },
    }).then((s) => {
      sock = s;
    }).catch((err) => done(err));
  });
}

/**
 * Envia uma mensagem para o próprio número (chat "Mensagens para mim mesmo").
 * Abre a conexão, envia, espera o servidor confirmar e fecha.
 */
export async function sendToSelf(text, { timeoutMs = 45000 } = {}) {
  return sendBatch([{ text }], { timeoutMs });
}

