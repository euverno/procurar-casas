import { absolutize, clean, idFromUrl, lines, parseBedrooms, parsePrice, sleep } from "../util.js";

/**
 * Coleta genérica de "cards" a partir dos links de anúncio.
 * Funciona para OLX e Facebook, que mudam as classes CSS toda hora
 * mas mantêm o padrão de URL dos anúncios.
 */
export async function collectCards(page, { hrefIncludes, hrefRegex, maxUp = 5 }) {
  return page.evaluate(
    ({ hrefIncludes, hrefRegex, maxUp }) => {
      const re = hrefRegex ? new RegExp(hrefRegex) : null;
      const out = [];
      const seen = new Set();
      for (const a of document.querySelectorAll("a[href]")) {
        const href = a.href;
        if (!href) continue;
        if (hrefIncludes && !href.includes(hrefIncludes)) continue;
        if (re && !re.test(href)) continue;
        if (seen.has(href)) continue;

        let node = a;
        let text = "";
        for (let i = 0; i < maxUp; i++) {
          node = node.parentElement;
          if (!node) break;
          const t = node.innerText || "";
          if (t.trim().length > 25) {
            text = t;
            break;
          }
        }
        if (!text.trim()) text = a.innerText || a.getAttribute("aria-label") || "";

        const img = a.querySelector("img")?.src || node?.querySelector("img")?.src || null;
        seen.add(href);
        out.push({ href, text, img, label: a.getAttribute("aria-label") || "" });
      }
      return out;
    },
    { hrefIncludes, hrefRegex, maxUp },
  );
}

const NOISE =
  /^(patrocinado|sponsored|anúncio|publicidade|ver mais|ver detalhes|destaque|novo|usado|slide \d+|adicionar aos favoritos|direto com o proprietário|online)$/i;
const PRICE_RE = /R\$\s*[\d.]+/i;

/** Extrai título, preço, local e quartos do texto bruto de um card. */
export function parseCard({ text, label, href, img }, site) {
  const ls = lines(text).filter((l) => !NOISE.test(l));
  const isDate = (l) => /^(hoje|ontem|amanh[aã]|\d{1,2}\s+de\s+[a-zç]{3,})/i.test(l);

  const priceLine = ls.find((l) => PRICE_RE.test(l));
  const price = parsePrice(priceLine);

  const location =
    ls.find((l) => /-\s*[A-Z]{2}\s*$/.test(l) && !PRICE_RE.test(l) && !isDate(l)) ??
    ls.find((l) => /^[^,]+,\s*[^,]+/.test(l) && !/\d/.test(l) && !PRICE_RE.test(l) && !isDate(l)) ??
    null;

  const candidates = ls
    .filter((l) => l !== priceLine && l !== location)
    .filter((l) => !/^\d[\d.,]*\s*m²$/i.test(l))
    .filter((l) => !isDate(l))
    .filter((l) => l.length >= 4 && l.length <= 140);

  // O texto do card costuma ser mais fiel que o aria-label (que às vezes
  // junta título + preço + bairro).
  const bestLine = candidates.sort((a, b) => scoreTitle(b) - scoreTitle(a))[0];
  const cleanLabel = clean(label).replace(PRICE_RE, "").replace(/\s*[•·|]\s*$/, "").trim();
  let title = bestLine ?? (cleanLabel.length >= 4 ? cleanLabel : ls[0]) ?? "Imóvel sem título";

  const bedrooms = parseBedrooms(`${text} ${label}`);
  const uid = `${site}:${idFromUrl(href) ?? href}`;

  return {
    uid,
    site,
    title: clean(title).slice(0, 160),
    url: href,
    price,
    priceText: priceLine ? clean(priceLine) : null,
    location: location ? clean(location).slice(0, 120) : null,
    bedrooms,
    // Texto completo do card + label: usado pelos filtros (bairro, palavras proibidas).
    description: clean(`${text} ${label}`).slice(0, 600),
    image: img ?? null,
  };
}

/** Títulos costumam ser a linha mais "descritiva" do card. */
function scoreTitle(line) {
  let score = 0;
  if (/casa|apartamento|kitnet|sobrado|studio|chácara|sitio|terreno|quarto/i.test(line)) score += 5;
  if (/alug|locac|locação/i.test(line)) score += 2;
  if (/\d+\s*(m²|quartos?|qts?)/i.test(line)) score += 2;
  score += Math.min(line.length, 80) / 40;
  return score;
}

/** Rola a página para carregar mais resultados (scroll infinito). */
export async function autoScroll(page, { steps = 4, delay = 900 } = {}) {
  for (let i = 0; i < steps; i++) {
    await page.mouse.wheel(0, 1800);
    await sleep(delay);
  }
}

export function normalizeHref(href, base) {
  return absolutize(href, base);
}

/**
 * Salva screenshot + HTML da página para investigar quando a coleta falha.
 * Fica em data/debug/.
 */
export async function dumpDebug(page, label) {
  try {
    const { mkdirSync, writeFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const dir = resolve("./data/debug");
    mkdirSync(dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const base = resolve(dir, `${label}-${stamp}`);
    await page.screenshot({ path: `${base}.png`, fullPage: false }).catch(() => {});
    writeFileSync(`${base}.html`, await page.content());
    console.log(`  [debug] evidências salvas em ${base}.{png,html}`);
  } catch {
    /* debug nunca deve quebrar a execução */
  }
}
