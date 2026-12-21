import { autoScroll, collectCards, dumpDebug, parseCard } from "./common.js";
import { matchesFilters } from "../filters.js";
import { clean, parseBedrooms, parsePrice, sleep } from "../util.js";

/** Monta a URL de busca do Marketplace. */
export function buildFacebookUrl(search) {
  const f = search.facebook ?? {};
  if (f.url) return f.url;

  const city = f.city ?? "saopaulo";
  const params = new URLSearchParams();
  if (f.query) params.set("query", f.query);
  const { minPrice, maxPrice } = search.filters ?? {};
  if (minPrice) params.set("minPrice", String(minPrice));
  if (Number.isFinite(maxPrice)) params.set("maxPrice", String(maxPrice));
  if (f.daysSinceListed) params.set("daysSinceListed", String(f.daysSinceListed));
  params.set("exact", "false");
  return `https://www.facebook.com/marketplace/${city}/search/?${params.toString()}`;
}

async function assertLoggedIn(page, context) {
  const cookies = await context.cookies("https://www.facebook.com").catch(() => []);
  const hasSession = cookies.some((c) => c.name === "c_user" && c.value);
  const url = page.url();
  const needsLogin =
    /\/login|checkpoint/i.test(url) ||
    !hasSession ||
    (await page
      .locator('input[name="pass"], form[action*="login"]')
      .first()
      .isVisible()
      .catch(() => false));
  if (needsLogin) {
    throw new Error("Sessão do Facebook expirada. Rode `npm run login:facebook` para entrar novamente.");
  }
}

/**
 * Lê o anúncio no detalhe (a página do item). O card da busca só traz título,
 * preço e cidade — o bairro e o resto da descrição só aparecem aqui.
 */
export async function readItemDetail(page, href, timeout) {
  await page.goto(href, { waitUntil: "domcontentloaded", timeout });
  await sleep(1800);

  // Se o Facebook redirecionou (login/checkpoint/item removido), a página não
  // é o anúncio: os metadados viriam genéricos ("(5) Marketplace") e o preço
  // seria de outro imóvel. Melhor falhar e tentar de novo na próxima rodada.
  if (!/\/marketplace\/item\//.test(page.url())) {
    throw new Error("Facebook não abriu o anúncio (redirecionou para outra página).");
  }

  // Expande a descrição ("… Ver mais"), quando existir.
  await page
    .evaluate(() => {
      const btn = [...document.querySelectorAll('div[role="button"], span[role="button"]')].find(
        (e) => (e.innerText || "").trim() === "Ver mais",
      );
      btn?.click();
    })
    .catch(() => {});
  await sleep(400);

  const info = await page.evaluate(() => {
    const cleanText = (s) => String(s || "").replace(/\s+/g, " ").trim();
    const meta = (prop) => document.querySelector(`meta[property="${prop}"]`)?.getAttribute("content") || "";

    const title = cleanText(meta("og:title") || document.title.split(" — ")[0] || "");
    let desc = cleanText(meta("og:description") || "");
    const body = (document.body.innerText || "").replace(/\u00a0/g, " ");
    const lines = body.split("\n").map((l) => l.trim()).filter(Boolean);

    // Texto da descrição expandida (se o "Ver mais" abriu de fato).
    const start = desc.replace(/[…\.]+\s*$/, "").slice(0, 40).trim().toLowerCase();
    if (start) {
      const spans = [...document.querySelectorAll("span, div")].filter((e) => {
        const t = (e.innerText || "").toLowerCase();
        return t.includes(start) && t.length > desc.length && t.length < 4000;
      });
      spans.sort((a, b) => a.innerText.length - b.innerText.length);
      if (spans[0]) desc = cleanText(spans[0].innerText.replace(/\s*Ver mais\s*$/i, ""));
    }

    const priceLine =
      lines.find((l) => /^R\$\s*[\d.]+/.test(l)) || lines.find((l) => /R\$\s*[\d.]+/.test(l)) || null;

    let location = null;
    for (const l of lines) {
      if (/^R\$/.test(l)) continue;
      const m =
        l.match(/^Anunciado (?:há .+? )?em ([^,]+,\s*[A-Z]{2})\b/) ||
        l.match(/^([^,·]+,\s*[A-Z]{2})(?:\s*·|$)/);
      if (m) {
        location = m[1].trim();
        break;
      }
    }
    return { title, desc, priceLine, location, image: meta("og:image") || "" };
  });

  if (!info.title || info.title.length < 4 || /^\(\d+\)\s*Marketplace\b/i.test(info.title)) {
    throw new Error("Facebook devolveu uma página genérica em vez do anúncio.");
  }

  return {
    title: info.title,
    description: info.desc,
    price: parsePrice(info.priceLine),
    location: info.location,
    bedrooms: parseBedrooms(`${info.title} ${info.desc}`),
    image: info.image || null,
  };
}

/** Busca anúncios no Facebook Marketplace (precisa de login salvo no perfil). */
export async function scrapeFacebook(context, search, cfg) {
  const url = buildFacebookUrl(search);
  const page = await context.newPage();
  const items = [];
  try {
    console.log(`  [facebook] abrindo ${url}`);
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: cfg.browser.timeoutMs });
    await sleep(2500);
    await assertLoggedIn(page, context);

    // Fecha eventuais pop-ups ("Agora não", "Fechar").
    for (const name of [/agora não/i, /not now/i, /^fechar$/i, /^close$/i]) {
      const b = page.getByRole("button", { name }).first();
      if (await b.isVisible().catch(() => false)) await b.click().catch(() => {});
    }

    await page.keyboard.press("Escape").catch(() => {});
    await autoScroll(page, { steps: 5, delay: 1000 });

    const body = (await page.content()).toLowerCase();
    if (body.includes("marketplace não está disponível") || body.includes("marketplace isn't available")) {
      throw new Error("O Marketplace não está disponível para esta conta/região.");
    }

    const cards = await collectCards(page, {
      hrefIncludes: "/marketplace/item/",
      maxUp: 7,
    });

    // O card do Facebook não mostra o bairro. Então:
    // 1) descartamos o que já dá para saber pelo card (preço, quartos, kitnet...);
    // 2) abrimos o anúncio em detalhe para conferir bairro/descrição.
    const seenUid = cfg.isSeen ?? (() => false);
    const wasChecked = cfg.isChecked ?? (() => false);
    const markChecked = cfg.markChecked ?? (() => {});
    const preFilters = { ...search.filters, mustInclude: [] };
    const candidates = [];
    const seen = new Set();
    for (const card of cards) {
      const parsed = parseCard(card, "facebook");
      if (!parsed.url || seen.has(parsed.uid) || seenUid(parsed.uid) || wasChecked(parsed.uid)) continue;
      seen.add(parsed.uid);
      if (matchesFilters(parsed, preFilters).ok) candidates.push(parsed);
    }

    const limit = Math.min(search.maxItems ?? cfg.browser.maxItemsPerSearch, search.facebook?.maxDetailChecks ?? 15);
    console.log(
      `  [facebook] ${cards.length} card(s); conferindo ${Math.min(candidates.length, limit)} anúncio(s) em detalhe`,
    );

    for (const parsed of candidates.slice(0, limit)) {
      let detail;
      try {
        detail = await readItemDetail(page, parsed.url, cfg.browser.timeoutMs);
      } catch {
        continue; // anúncio removido/instável: tenta de novo na próxima rodada
      }
      // Guarda que este anúncio já foi conferido (aprovado ou não), para as
      // próximas rodadas irem avançando para os seguintes da lista.
      if (!cfg.dryRun) markChecked(parsed.uid, "facebook");
      const listing = {
        ...parsed,
        title: detail.title || parsed.title,
        price: detail.price ?? parsed.price,
        location: detail.location ?? parsed.location,
        bedrooms: detail.bedrooms ?? parsed.bedrooms,
        image: detail.image ?? parsed.image,
        description: clean(
          `${detail.title} ${detail.description} ${detail.location ?? ""} ${parsed.description}`,
        ).slice(0, 3000),
        search: search.name,
      };
      if (matchesFilters(listing, search.filters).ok) items.push(listing);
    }

    if (!items.length) console.log("  [facebook] nenhum anúncio aprovado");
  } catch (err) {
    if (cfg.debug) await dumpDebug(page, "facebook");
    throw err;
  } finally {
    await page.close().catch(() => {});
  }
  return items;
}
