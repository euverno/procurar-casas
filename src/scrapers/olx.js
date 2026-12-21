import { autoScroll, dumpDebug, parseCard } from "./common.js";
import { sleep } from "../util.js";

/** Monta a URL de busca da OLX a partir da config. */
export function buildOlxUrl(search) {
  const o = search.olx ?? {};
  if (o.url) return o.url;

  // Padrão da OLX: /imoveis/aluguel/casas/estado-pe/grande-recife/recife/pina
  const parts = ["https://www.olx.com.br", (o.category ?? "imoveis/aluguel").replace(/^\/|\/$/g, "")];
  if (o.subtype) parts.push(o.subtype);
  if (o.state) parts.push(`estado-${o.state}`);
  if (o.region) parts.push(o.region);
  if (o.city) parts.push(o.city);
  if (o.neighborhood) parts.push(o.neighborhood);

  const params = new URLSearchParams();
  if (o.query) params.set("q", o.query);
  const { minPrice, maxPrice } = search.filters ?? {};
  if (minPrice) params.set("ps", String(minPrice));
  if (Number.isFinite(maxPrice)) params.set("pe", String(maxPrice));

  const qs = params.toString();
  return parts.join("/") + (qs ? `?${qs}` : "");
}

const CONSENT = [/aceitar todos/i, /^aceitar$/i, /concordo/i, /entendi/i];

async function dismissConsent(page) {
  for (const re of CONSENT) {
    const btn = page.getByRole("button", { name: re }).first();
    if (await btn.isVisible().catch(() => false)) {
      await btn.click().catch(() => {});
      await sleep(400);
    }
  }
}

/**
 * Coleta os cards direto dos elementos <section class="olx-adcard">.
 * É mais confiável que subir o DOM a partir do link: evita pegar o texto do
 * card vizinho (e o preço errado) quando o card está fora da tela.
 */
async function collectOlxCards(page) {
  return page.evaluate(() => {
    const secs = [...document.querySelectorAll('section[class*="olx-adcard"]')];
    // Cards abaixo da dobra usam content-visibility:auto e o innerText vem vazio.
    for (const s of secs) s.style.contentVisibility = "visible";

    const out = [];
    const seen = new Set();
    for (const sec of secs) {
      const a = sec.querySelector('a[data-testid="adcard-link"], a[href*="olx.com.br"]');
      const href = a?.href;
      if (!href) continue;
      if (!/-\d{7,}(?:\?|$)/.test(href)) continue;
      if (/\/lancamentos\//i.test(href)) continue; // lançamentos (venda) não interessam
      if (seen.has(href)) continue;
      seen.add(href);

      const details = [...sec.querySelectorAll("[aria-label]")]
        .map((e) => e.getAttribute("aria-label"))
        .filter((v) => v && v.length < 60); // "22m²", "1 Quarto", "1 Banheiro", ...
      const titleAttr = (a.getAttribute("title") || sec.querySelector("h2")?.innerText || "").trim();
      const text = sec.innerText || "";
      const img = sec.querySelector("img")?.src || null;

      out.push({
        href,
        text,
        label: [...details, titleAttr].filter(Boolean).join(", "),
        img,
      });
    }
    return out;
  });
}

/** Busca anúncios de aluguel na OLX. */
export async function scrapeOlx(context, search, cfg) {
  const url = buildOlxUrl(search);
  const page = await context.newPage();
  const items = [];
  try {
    console.log(`  [olx] abrindo ${url}`);
    let res = await page.goto(url, { waitUntil: "domcontentloaded", timeout: cfg.browser.timeoutMs });
    if (res && res.status() === 403) {
      // Às vezes o primeiro acesso cai no bloqueio e o segundo passa.
      console.log("  [olx] 403 na primeira tentativa, tentando de novo...");
      await sleep(3000);
      res = await page.reload({ waitUntil: "domcontentloaded" }).catch(() => res);
    }
    if (res && res.status() >= 400) throw new Error(`OLX respondeu HTTP ${res.status()}`);

    await dismissConsent(page);
    await page.waitForSelector('a[href*="olx.com.br"]', { timeout: 15000 }).catch(() => {});
    await sleep(1200);
    await autoScroll(page, { steps: 3 });

    // Detecta bloqueio de verdade (página/título do Cloudflare), sem confundir
    // com o iframe do reCAPTCHA que existe em todas as páginas da OLX.
    const title = (await page.title().catch(() => "")).toLowerCase();
    const visible = ((await page.locator("body").innerText().catch(() => "")) || "").toLowerCase();
    const blocked =
      title.includes("attention required") ||
      title.includes("just a moment") ||
      visible.includes("acesso negado") ||
      visible.includes("unusual traffic") ||
      visible.includes("verifique se você é humano") ||
      visible.includes("confirme que você não é um robô");
    if (blocked) {
      throw new Error("OLX bloqueou o acesso (captcha/bloqueio). Tente com --headful ou mais tarde.");
    }

    const cards = await collectOlxCards(page);
    const max = search.maxItems ?? cfg.browser.maxItemsPerSearch;
    for (const card of cards) {
      if (items.length >= max) break;
      const parsed = parseCard(card, "olx");
      if (!parsed.url || !parsed.title) continue;
      if (/\/imoveis\/aluguel\/?$/.test(parsed.url)) continue;
      items.push({ ...parsed, search: search.name });
    }

    if (!items.length) console.log("  [olx] nenhum anúncio encontrado (layout mudou ou sem resultados)");
  } catch (err) {
    if (cfg.debug) await dumpDebug(page, "olx");
    throw err;
  } finally {
    await page.close().catch(() => {});
  }
  return items;
}
