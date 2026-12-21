import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const DEFAULTS = {
  browser: {
    headless: true,
    profileDir: "./data/chrome-profile",
    timeoutMs: 60000,
    slowMo: 0,
    locale: "pt-BR",
    timezone: "America/Sao_Paulo",
    maxItemsPerSearch: 40,
  },
  notify: { channel: "console", digest: true, maxItemsPerMessage: 8 },
  filters: {
    minPrice: 0,
    maxPrice: Infinity,
    minBedrooms: null,
    kitMinBedrooms: 1,
    mustInclude: [],
    mustExclude: [],
    allowedTypes: null,
  },
  searches: [],
};

/** Mescla raso (objeto a objeto) mantendo os defaults. */
function merge(base, extra) {
  if (Array.isArray(base) || Array.isArray(extra)) return extra ?? base;
  if (typeof base !== "object" || base === null) return extra ?? base;
  if (typeof extra !== "object" || extra === null) return base;
  const out = { ...base };
  for (const [k, v] of Object.entries(extra)) {
    out[k] = k in base ? merge(base[k], v) : v;
  }
  return out;
}

export function loadConfig(file = process.env.CONFIG_PATH ?? "./config.json") {
  const path = resolve(file);
  if (!existsSync(path)) {
    throw new Error(
      `config.json não encontrado em ${path}.\nRode: npm run setup  (ou copie config.example.json para config.json)`,
    );
  }
  let raw;
  try {
    raw = JSON.parse(readFileSync(path, "utf8"));
  } catch (err) {
    throw new Error(`config.json inválido: ${err.message}`);
  }

  const cfg = merge(DEFAULTS, raw);

  // Segredos podem vir do ambiente (mais seguro que deixar no arquivo).
  const env = process.env;
  if (env.TELEGRAM_BOT_TOKEN) cfg.notify.telegram = { ...cfg.notify.telegram, botToken: env.TELEGRAM_BOT_TOKEN };
  if (env.TELEGRAM_CHAT_ID) cfg.notify.telegram = { ...cfg.notify.telegram, chatId: env.TELEGRAM_CHAT_ID };
  if (env.WHATSAPP_PHONE) cfg.notify.whatsapp = { ...cfg.notify.whatsapp, phone: env.WHATSAPP_PHONE };
  if (env.WHATSAPP_APIKEY) cfg.notify.whatsapp = { ...cfg.notify.whatsapp, apiKey: env.WHATSAPP_APIKEY };
  if (env.TWILIO_ACCOUNT_SID) cfg.notify.twilio = { ...cfg.notify.twilio, accountSid: env.TWILIO_ACCOUNT_SID };
  if (env.TWILIO_AUTH_TOKEN) cfg.notify.twilio = { ...cfg.notify.twilio, authToken: env.TWILIO_AUTH_TOKEN };
  if (env.TWILIO_FROM) cfg.notify.twilio = { ...cfg.notify.twilio, from: env.TWILIO_FROM };
  if (env.TWILIO_TO) cfg.notify.twilio = { ...cfg.notify.twilio, to: env.TWILIO_TO };
  if (env.NOTIFY_CHANNEL) cfg.notify.channel = env.NOTIFY_CHANNEL;
  if (env.BROWSER_STORAGE_STATE) cfg.browser.storageState = env.BROWSER_STORAGE_STATE;
  if (env.BROWSER_PROFILE_DIR) cfg.browser.profileDir = env.BROWSER_PROFILE_DIR;
  if (env.BROWSER_CHANNEL) cfg.browser.channel = env.BROWSER_CHANNEL;

  const searches = (cfg.searches ?? []).filter((s) => s.enabled !== false);
  if (!searches.length) throw new Error("nenhuma busca ativa no config.json (verifique o array \"searches\")");
  for (const s of searches) {
    if (!s.name) throw new Error('toda busca precisa de um "name"');
    s.sites = s.sites ?? ["olx"];
    s.filters = merge(DEFAULTS.filters, s.filters ?? {});
  }
  cfg.searches = searches;

  return { ...cfg, _path: path };
}
