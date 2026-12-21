import { scrapeOlx } from "./olx.js";
import { scrapeFacebook } from "./facebook.js";

export const SCRAPERS = {
  olx: scrapeOlx,
  facebook: scrapeFacebook,
};

/** Roda todos os sites pedidos por uma busca. Erros de um site não derrubam os outros. */
export async function runSearch(context, search, cfg) {
  const listings = [];
  const errors = [];
  for (const site of search.sites) {
    const fn = SCRAPERS[site];
    if (!fn) {
      errors.push({ site, message: `site desconhecido: ${site}` });
      continue;
    }
    try {
      const found = await fn(context, search, cfg);
      listings.push(...found);
      console.log(`  [${site}] ${found.length} anúncio(s) coletado(s)`);
    } catch (err) {
      console.error(`  [${site}] erro: ${err.message}`);
      errors.push({ site, message: err.message });
    }
  }
  return { listings, errors };
}
