#!/usr/bin/env node
/** Assistente interativo que cria/atualiza o config.json. */
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const rl = createInterface({ input: stdin, output: stdout });
const ask = async (q, def = "") => {
  const a = (await rl.question(def ? `${q} [${def}]: ` : `${q}: `)).trim();
  return a || def;
};
const askNumber = async (q, def = "") => {
  const a = await ask(q, def);
  const n = Number(String(a).replace(/[^\d.]/g, ""));
  return Number.isFinite(n) && n > 0 ? n : null;
};

const CITIES = {
  "são paulo": { fb: "saopaulo", uf: "sp", olx: "sao-paulo-e-regiao" },
  "sao paulo": { fb: "saopaulo", uf: "sp", olx: "sao-paulo-e-regiao" },
  "rio de janeiro": { fb: "riodejaneiro", uf: "rj", olx: "rio-de-janeiro-e-regiao" },
  "belo horizonte": { fb: "belohorizonte", uf: "mg", olx: "belo-horizonte-e-regiao" },
  curitiba: { fb: "curitiba", uf: "pr", olx: "curitiba-e-regiao" },
  "porto alegre": { fb: "portoalegre", uf: "rs", olx: "porto-alegre-e-regiao" },
  salvador: { fb: "salvador", uf: "ba", olx: "salvador-e-regiao" },
  recife: { fb: "recife", uf: "pe", olx: "recife-e-regiao" },
  fortaleza: { fb: "fortaleza", uf: "ce", olx: "fortaleza-e-regiao" },
  brasília: { fb: "brasilia", uf: "df", olx: "brasilia-e-regiao" },
  brasilia: { fb: "brasilia", uf: "df", olx: "brasilia-e-regiao" },
  campinas: { fb: "campinas", uf: "sp", olx: "campinas-e-regiao" },
  florianópolis: { fb: "florianopolis", uf: "sc", olx: "florianopolis-e-regiao" },
  florianopolis: { fb: "florianopolis", uf: "sc", olx: "florianopolis-e-regiao" },
  goiânia: { fb: "goiania", uf: "go", olx: "goiania-e-regiao" },
  goiania: { fb: "goiania", uf: "go", olx: "goiania-e-regiao" },
};

console.log(`
────────────────────────────────────────────────────────
  Procurar Casas — configuração
────────────────────────────────────────────────────────
`);

const config = existsSync("./config.json") ? JSON.parse(readFileSync("./config.json", "utf8")) : { searches: [] };
config.searches ??= [];
config.browser ??= { headless: true, profileDir: "./data/chrome-profile", timeoutMs: 60000 };

const name = await ask("Nome desta busca (ex: Casa 2q Pinheiros)");
const cityRaw = (await ask("Cidade (ex: São Paulo)", "São Paulo")).toLowerCase();
const city = CITIES[cityRaw] ?? { fb: cityRaw.replace(/\s+/g, ""), uf: "", olx: "" };

const query = await ask("Palavras-chave (ex: casa aluguel 2 quartos)", "casa aluguel");
const maxPrice = await askNumber("Preço máximo do aluguel (R$, Enter = sem limite)");
const minBedrooms = await askNumber("Quartos mínimos (Enter = qualquer)");

const sitesRaw = (await ask("Sites (olx, facebook, olx+facebook)", "olx+facebook")).toLowerCase();
const sites = sitesRaw.includes("+") ? sitesRaw.split("+").map((s) => s.trim()) : [sitesRaw];

let olxUrl = "";
if (sites.includes("olx")) {
  olxUrl = await ask("Cole a URL da busca na OLX (Enter = montar automático)");
}

const search = {
  name,
  enabled: true,
  sites,
  olx: olxUrl
    ? { url: olxUrl }
    : { category: "imoveis/aluguel", state: city.uf || "sp", region: city.olx || "", query },
  facebook: { city: city.fb, query },
  filters: {
    minPrice: 0,
    maxPrice: maxPrice ?? Infinity,
    minBedrooms: minBedrooms ?? null,
    mustExclude: [],
    mustInclude: [],
  },
};
// Infinity não existe em JSON: vira null (sem limite).
if (search.filters.maxPrice === Infinity) search.filters.maxPrice = null;

config.searches.push(search);

// ── Canal de notificação ─────────────────────────────────
config.notify ??= { channel: "console" };
const channel = (
  await ask("Notificar por: whatsapp-web (grátis, seu número), telegram, whatsapp (CallMeBot, fora do ar) ou console", config.notify.channel)
).toLowerCase();

if (channel === "whatsapp-web") {
  config.notify.channel = "whatsapp-web";
  config.notify.whatsappWeb ??= {};
  console.log("\n  Depois de sair daqui rode: npm run link:whatsapp (pareia com QR, uma vez só)");
} else if (channel === "whatsapp") {
  console.log(`
  WhatsApp gratuito via CallMeBot:
  1. Salve o número +34 621 33 13 33
  2. Mande a mensagem: "I allow callmebot to send me messages"
  3. Você recebe uma API key no próprio WhatsApp
`);
  config.notify.channel = "whatsapp";
  config.notify.whatsapp = {
    phone: await ask("Seu WhatsApp com DDI+DDD (ex: +5511999999999)"),
    apiKey: await ask("API key do CallMeBot"),
  };
} else if (channel === "telegram") {
  console.log(`
  Telegram:
  1. Fale com @BotFather, crie um bot (/newbot) e copie o token
  2. Mande qualquer mensagem para o seu bot
  3. Abra https://api.telegram.org/bot<TOKEN>/getUpdates e copie o "chat":{"id":...}
`);
  config.notify.channel = "telegram";
  config.notify.telegram = {
    botToken: await ask("Token do bot"),
    chatId: await ask("Seu chat_id"),
  };
} else if (channel === "twilio") {
  config.notify.channel = "twilio";
  config.notify.twilio = {
    accountSid: await ask("Twilio Account SID"),
    authToken: await ask("Twilio Auth Token"),
    from: await ask("Número Twilio (ex: +14155238886)"),
    to: await ask("Seu número (ex: +5511999999999)"),
    whatsapp: true,
  };
} else {
  config.notify.channel = "console";
}

writeFileSync("./config.json", JSON.stringify(config, null, 2));
console.log(`
✔ config.json salvo com ${config.searches.length} busca(s).

Próximos passos:
  1. npm run dry              → testa a coleta sem notificar
  2. npm run login:facebook   → se for usar o Marketplace
  3. npm run schedule:install → roda sozinho a cada 30 min
`);
rl.close();
