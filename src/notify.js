import { brl, sleep } from "./util.js";

/** Divide mensagens longas respeitando o limite de cada canal. */
function chunk(text, size) {
  if (text.length <= size) return [text];
  const parts = [];
  let rest = text;
  while (rest.length > size) {
    let cut = rest.lastIndexOf("\n\n", size);
    if (cut < size * 0.5) cut = rest.lastIndexOf("\n", size);
    if (cut < size * 0.5) cut = size;
    parts.push(rest.slice(0, cut));
    rest = rest.slice(cut).trimStart();
  }
  if (rest) parts.push(rest);
  return parts;
}

/** Monta a mensagem de notificação de uma busca. */
export function buildMessage(searchName, listings, siteLabel) {
  const head = `🏠 ${listings.length} ${listings.length === 1 ? "imóvel novo" : "imóveis novos"} — ${searchName}`;
  const body = listings
    .map((l) => {
      const meta = [siteLabel(l.site), l.price != null ? brl(l.price) : null, l.location].filter(Boolean).join(" • ");
      return `${l.title}\n${meta}\n${l.url}`;
    })
    .join("\n\n");
  return `${head}\n\n${body}`;
}

/** Monta a notificação de um único imóvel (com foto, no WhatsApp). */
export function buildListingCaption(searchName, listing, siteLabel) {
  const meta = [siteLabel(listing.site), listing.price != null ? brl(listing.price) : null, listing.location]
    .filter(Boolean)
    .join(" • ");
  const title = String(listing.title ?? "Imóvel").slice(0, 220);
  return `🆕 *NOVO ACHADO* — ${searchName}\n${title}\n${meta}\n${listing.url}`;
}

/** Resumo diário com os imóveis achados nas últimas 24h. */
export function buildDigestMessage(listings, siteLabel) {
  const head = `📊 *Resumo do dia* — ${listings.length} ${listings.length === 1 ? "imóvel novo" : "imóveis novos"}`;
  const body = listings
    .map((l) => {
      const meta = [siteLabel(l.site), l.price != null ? brl(l.price) : null, l.location].filter(Boolean).join(" • ");
      return `${l.title}\n${meta}\n${l.url}`;
    })
    .join("\n\n");
  return `${head}\n\n${body}`;
}

/**
 * Notifica os anúncios novos.
 * No WhatsApp manda um card com foto por imóvel (mais fácil de ver do que um
 * bloco enorme). Nos outros canais mantém a mensagem única.
 */
export async function notifyListings(notifyCfg, { searchName, listings, siteLabel, dryRun = false }) {
  const channel = notifyCfg?.channel ?? "console";
  if (dryRun || channel === "console") {
    return notify(notifyCfg, buildMessage(searchName, listings, siteLabel), { dryRun });
  }
  if (channel === "whatsapp-web") {
    const { sendBatch } = await import("./whatsapp-web.js");
    const items = listings.map((l) => ({
      imageUrl: l.image || null,
      caption: buildListingCaption(searchName, l, siteLabel),
    }));
    await sendBatch(items);
    return { ok: true, channel };
  }
  return notify(notifyCfg, buildMessage(searchName, listings, siteLabel));
}

async function withRetry(fn, attempts = 3) {
  let lastErr;
  for (let i = 1; i <= attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (i < attempts) await sleep(1000 * i * 2);
    }
  }
  throw lastErr;
}

/** Telegram: gratuito, mais confiável. */
async function sendTelegram(cfg, text) {
  if (!cfg?.botToken || !cfg?.chatId) throw new Error("telegram: botToken/chatId não configurados");
  for (const part of chunk(text, 3800)) {
    await withRetry(async () => {
      const res = await fetch(`https://api.telegram.org/bot${cfg.botToken}/sendMessage`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          chat_id: cfg.chatId,
          text: part,
          disable_web_page_preview: false,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.ok === false) {
        throw new Error(`telegram ${res.status}: ${data.description ?? "erro"}`);
      }
    });
  }
}

/** WhatsApp via CallMeBot (gratuito, uso pessoal). */
async function sendCallMeBot(cfg, text) {
  if (!cfg?.phone || !cfg?.apiKey) throw new Error("whatsapp: phone/apiKey não configurados");
  const phone = String(cfg.phone).replace(/[^\d+]/g, "");
  for (const part of chunk(text, 1200)) {
    await withRetry(async () => {
      const url = `https://api.callmebot.com/whatsapp.php?phone=${encodeURIComponent(phone)}&apikey=${encodeURIComponent(cfg.apiKey)}&text=${encodeURIComponent(part)}`;
      const res = await fetch(url);
      const body = await res.text();
      const failed = /error|invalid/i.test(body.slice(0, 200)) && !/sent|enviad/i.test(body);
      if (!res.ok || failed) {
        throw new Error(`callmebot ${res.status}: ${body.slice(0, 160)}`);
      }
    });
  }
}

/** WhatsApp/SMS via Twilio (pago, oficial). */
async function sendTwilio(cfg, text) {
  const { accountSid, authToken, from, to, whatsapp = true } = cfg ?? {};
  if (!accountSid || !authToken || !from || !to) throw new Error("twilio: configuração incompleta");
  const prefix = (n) => (whatsapp ? `whatsapp:${n}` : n);
  for (const part of chunk(text, 1400)) {
    await withRetry(async () => {
      const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`, {
        method: "POST",
        headers: {
          authorization: "Basic " + Buffer.from(`${accountSid}:${authToken}`).toString("base64"),
          "content-type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({ From: prefix(from), To: prefix(to), Body: part }),
      });
      if (!res.ok) {
        const body = await res.text();
        throw new Error(`twilio ${res.status}: ${body.slice(0, 200)}`);
      }
    });
  }
}

/** WhatsApp pelo seu próprio número (dispositivo vinculado via Baileys). */
async function sendWhatsAppWeb(cfg, text) {
  const { sendToSelf } = await import("./whatsapp-web.js");
  for (const part of chunk(text, 3500)) {
    await withRetry(() => sendToSelf(part), 2);
  }
}

const CHANNELS = {
  telegram: sendTelegram,
  whatsapp: sendCallMeBot,
  twilio: sendTwilio,
  "whatsapp-web": sendWhatsAppWeb,
};

/**
 * Envia a notificação pelo canal configurado.
 * channel: "telegram" | "whatsapp" | "twilio" | "console"
 */
export async function notify(notifyCfg, text, { dryRun = false } = {}) {
  const channel = notifyCfg?.channel ?? "console";
  if (dryRun || channel === "console") {
    console.log("\n----- NOTIFICAÇÃO (simulação) -----");
    console.log(text);
    console.log("-----------------------------------\n");
    return { ok: true, channel: "console" };
  }
  const fn = CHANNELS[channel];
  if (!fn) throw new Error(`canal desconhecido: ${channel}`);
  await fn(notifyCfg[channel], text);
  return { ok: true, channel };
}
