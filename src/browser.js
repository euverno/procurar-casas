import { chromium } from "playwright";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

/**
 * User-agent de um Chrome normal. Sem isso, o modo headless manda
 * "HeadlessChrome/..." e a Cloudflare da OLX bloqueia com 403.
 */
const DEFAULT_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36";

/**
 * Abre um Chrome persistente (perfil salvo em disco).
 * O perfil guarda o login do Facebook e os cookies da OLX — faça o login
 * uma vez com `npm run login:facebook` e ele continua valendo.
 */
export async function launchBrowser(browserCfg = {}) {
  const {
    headless = true,
    profileDir = "./data/chrome-profile",
    slowMo = 0,
    locale = "pt-BR",
    timezone = "America/Sao_Paulo",
    blockAssets = true,
    channel = "chrome",
    userAgent = DEFAULT_UA,
    proxy,
  } = browserCfg;

  const options = {
    headless,
    slowMo,
    locale,
    timezoneId: timezone,
    proxy: proxy ? { server: proxy } : undefined,
    viewport: { width: 1400, height: 950 },
    userAgent,
    args: ["--disable-blink-features=AutomationControlled", "--no-first-run", "--no-default-browser-check"],
    ignoreDefaultArgs: ["--enable-automation"],
  };

  let context;
  try {
    // Usa o Google Chrome instalado (mais "de verdade" que o Chromium empacotado).
    context = await chromium.launchPersistentContext(resolve(profileDir), { ...options, channel: channel || undefined });
  } catch (err) {
    const msg = String(err?.message ?? err);

    // Perfil em uso = já existe outra execução aberta. NÃO cair para o Chromium
    // empacotado aqui: dois navegadores no mesmo perfil derrubam a sessão do Facebook.
    if (/ProcessSingleton|already in use|profile.*in use|SingletonLock/i.test(msg)) {
      throw new Error(
        "O perfil do Chrome já está em uso (feche outra janela do robô/login e tente de novo).",
      );
    }

    const missingChannel = /distribution|not found|Executable doesn't exist|channel/i.test(msg);
    if (!channel || !missingChannel) throw err;

    console.warn(
      `[browser] não consegui abrir o canal "${channel}" (${msg.split("\n")[0]}). Usando o Chromium do Playwright.`,
    );
    context = await chromium.launchPersistentContext(resolve(profileDir), options);
  }

  // Sessão do Facebook vinda de outro computador (ex.: GitHub Actions).
  // O arquivo é gerado por `npm run export:fb` (cookies do Facebook).
  if (browserCfg.storageState) {
    try {
      const statePath = resolve(browserCfg.storageState);
      if (existsSync(statePath)) {
        const saved = JSON.parse(readFileSync(statePath, "utf8"));
        if (Array.isArray(saved.cookies) && saved.cookies.length) {
          await context.addCookies(saved.cookies);
        }
      }
    } catch (err) {
      console.warn(`[browser] não consegui carregar a sessão de ${browserCfg.storageState}: ${err.message}`);
    }
  }

  // Reduz o "cheiro" de automação.
  await context.addInitScript(() => {
    Object.defineProperty(navigator, "webdriver", { get: () => undefined });
    Object.defineProperty(navigator, "languages", { get: () => ["pt-BR", "pt", "en"] });
  });

  if (blockAssets) {
    await context.route("**/*", (route) => {
      const type = route.request().resourceType();
      if (type === "image" || type === "media" || type === "font") return route.abort();
      return route.continue();
    });
  }

  context.setDefaultTimeout(browserCfg.timeoutMs ?? 60000);
  return context;
}

/** Fecha o navegador sem estourar erro se já estiver fechado. */
export async function closeBrowser(context) {
  try {
    await context?.close();
  } catch {
    /* ignora */
  }
}
